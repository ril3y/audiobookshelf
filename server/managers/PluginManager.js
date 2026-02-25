const Path = require('path')
const Logger = require('../Logger')
const Database = require('../Database')
const SocketAuthority = require('../SocketAuthority')
const PluginEventBus = require('./PluginEventBus')
const TaskManager = require('./TaskManager')
const ShareManager = require('./ShareManager')
const RssFeedManager = require('./RssFeedManager')
const fs = require('../libs/fsExtra')
const { PluginEvents, isValidEvent, isPreHookEvent } = require('../utils/pluginEvents')

class PluginManager {
  constructor() {
    /** @type {Map<string, Object>} pluginId -> plugin module instance */
    this.loadedPlugins = new Map()
    /** @type {Map<string, Object>} pluginId -> manifest */
    this.manifests = new Map()
    /** @type {Map<string, Object>} pluginId -> scheduled task timers */
    this.scheduledTasks = new Map()
    /** @type {Map<string, {root: string, data: string, cache: string, models: string}>} pluginId -> storage dirs */
    this.pluginDirs = new Map()
    /** @type {Map<string, import('../models/Plugin')>} pluginId -> Sequelize plugin instance (same ref passed to plugins) */
    this.pluginInstances = new Map()
  }

  /**
   * Initialize the plugin manager - scan for plugins and load them
   * @param {Object} podcastManager
   */
  async init(podcastManager) {
    if (!global.AllowPlugins) {
      Logger.info('[PluginManager] Plugins are disabled (ALLOW_PLUGINS not set)')
      return
    }

    Logger.info('[PluginManager] Initializing plugin system')

    this.podcastManager = podcastManager
    const pluginDirs = await this.getPluginDirectories()

    for (const pluginDir of pluginDirs) {
      try {
        await this.loadPlugin(pluginDir)
      } catch (error) {
        Logger.error(`[PluginManager] Failed to load plugin from "${pluginDir}": ${error.message}`)
      }
    }

    Logger.info(`[PluginManager] Loaded ${this.loadedPlugins.size} plugin(s)`)
  }

  /**
   * Get all plugin directories from metadata/plugins and dev plugins path
   * @returns {Promise<string[]>}
   */
  async getPluginDirectories() {
    const dirs = []
    const pluginsPath = Path.join(global.MetadataPath, 'plugins')

    if (await fs.pathExists(pluginsPath)) {
      const entries = await fs.readdir(pluginsPath, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isDirectory()) {
          dirs.push(Path.join(pluginsPath, entry.name))
        }
      }
    } else {
      await fs.mkdir(pluginsPath, { recursive: true })
    }

    // Dev plugins path for development
    if (global.DevPluginsPath && (await fs.pathExists(global.DevPluginsPath))) {
      const entries = await fs.readdir(global.DevPluginsPath, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isDirectory()) {
          dirs.push(Path.join(global.DevPluginsPath, entry.name))
        }
      }
    }

    return dirs
  }

  /**
   * Validate a plugin manifest
   * @param {Object} manifest
   * @returns {{valid: boolean, errors: string[]}}
   */
  validateManifest(manifest) {
    const errors = []
    if (!manifest.name) errors.push('Missing "name"')
    if (!manifest.version) errors.push('Missing "version"')

    if (manifest.events) {
      if (manifest.events.subscribe) {
        for (const event of manifest.events.subscribe) {
          if (!isValidEvent(event)) {
            Logger.warn(`[PluginManager] Plugin "${manifest.name}" subscribes to unknown event "${event}"`)
          }
        }
      }
      if (manifest.events.preHooks) {
        for (const event of manifest.events.preHooks) {
          if (!isPreHookEvent(event)) {
            errors.push(`"${event}" is not a valid pre-hook event`)
          }
        }
      }
    }

    return { valid: errors.length === 0, errors }
  }

  /**
   * Ensure per-plugin storage directories exist
   * @param {string} pluginDir - Root directory of the plugin
   * @returns {Promise<{root: string, data: string, cache: string, models: string}>}
   */
  async ensurePluginStorageDirs(pluginDir) {
    const dirs = {
      root: pluginDir,
      data: Path.join(pluginDir, 'data'),
      cache: Path.join(pluginDir, 'cache'),
      models: Path.join(pluginDir, 'models')
    }
    await fs.ensureDir(dirs.data)
    await fs.ensureDir(dirs.cache)
    await fs.ensureDir(dirs.models)
    return dirs
  }

  /**
   * Install plugin dependencies from manifest
   * @param {string} pluginDir
   * @param {Object} manifest
   */
  async installPluginDependencies(pluginDir, manifest) {
    if (!manifest.dependencies || !Object.keys(manifest.dependencies).length) return

    const pkgPath = Path.join(pluginDir, 'package.json')
    const pkg = {
      name: manifest.name.toLowerCase(),
      version: manifest.version,
      private: true,
      dependencies: manifest.dependencies
    }

    // Only reinstall if package.json doesn't exist or dependencies changed
    let needsInstall = true
    if (await fs.pathExists(pkgPath)) {
      try {
        const existing = JSON.parse(await fs.readFile(pkgPath, 'utf8'))
        if (JSON.stringify(existing.dependencies) === JSON.stringify(manifest.dependencies)) {
          needsInstall = !(await fs.pathExists(Path.join(pluginDir, 'node_modules')))
        }
      } catch (e) {
        // Corrupted package.json, reinstall
      }
    }

    if (needsInstall) {
      await fs.writeFile(pkgPath, JSON.stringify(pkg, null, 2))
      Logger.info(`[PluginManager] Installing dependencies for "${manifest.name}"...`)
      const { execSync } = require('child_process')
      execSync('npm install --production', { cwd: pluginDir, timeout: 300000, stdio: 'pipe' })
      Logger.info(`[PluginManager] Dependencies installed for "${manifest.name}"`)
    }
  }

  /**
   * Load a single plugin from a directory
   * @param {string} pluginDir
   */
  async loadPlugin(pluginDir) {
    const manifestPath = Path.join(pluginDir, 'manifest.json')
    if (!(await fs.pathExists(manifestPath))) {
      throw new Error(`No manifest.json found in ${pluginDir}`)
    }

    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    const { valid, errors } = this.validateManifest(manifest)
    if (!valid) {
      throw new Error(`Invalid manifest: ${errors.join(', ')}`)
    }

    // Ensure storage directories exist
    const dirs = await this.ensurePluginStorageDirs(pluginDir)

    // Install dependencies if declared
    await this.installPluginDependencies(pluginDir, manifest)

    // Get or create plugin record in DB
    let pluginInstance = await Database.pluginModel.findOne({ where: { name: manifest.name } })
    if (!pluginInstance) {
      pluginInstance = await Database.pluginModel.create({
        name: manifest.name,
        version: manifest.version,
        isEnabled: true,
        config: manifest.defaultConfig || {},
        state: {}
      })
      Logger.info(`[PluginManager] Created DB record for plugin "${manifest.name}"`)
    } else if (pluginInstance.version !== manifest.version) {
      pluginInstance.version = manifest.version
      await pluginInstance.save()
      Logger.info(`[PluginManager] Updated plugin "${manifest.name}" from ${pluginInstance.version} to ${manifest.version}`)
    }

    if (!pluginInstance.isEnabled) {
      Logger.info(`[PluginManager] Plugin "${manifest.name}" is disabled, skipping`)
      this.manifests.set(pluginInstance.id, manifest)
      this.pluginDirs.set(pluginInstance.id, dirs)
      return
    }

    // Load the plugin module
    const indexPath = Path.join(pluginDir, 'index.js')
    if (!(await fs.pathExists(indexPath))) {
      throw new Error(`No index.js found in ${pluginDir}`)
    }

    const pluginModule = require(indexPath)

    // Build plugin context
    const context = this.buildPluginContext(pluginInstance, manifest, dirs)

    // Initialize the plugin
    if (typeof pluginModule.init === 'function') {
      await pluginModule.init(context)
    }

    this.loadedPlugins.set(pluginInstance.id, pluginModule)
    this.manifests.set(pluginInstance.id, manifest)
    this.pluginDirs.set(pluginInstance.id, dirs)
    this.pluginInstances.set(pluginInstance.id, pluginInstance)

    // Set up scheduled tasks
    if (manifest.scheduledTasks && manifest.scheduledTasks.length > 0) {
      this.setupScheduledTasks(pluginInstance.id, manifest, pluginModule)
    }

    Logger.info(`[PluginManager] Loaded plugin "${manifest.name}" v${manifest.version}`)
  }

  /**
   * Build the context object passed to plugin init()
   * @param {import('../models/Plugin')} pluginInstance
   * @param {Object} manifest
   * @param {{root: string, data: string, cache: string, models: string}} dirs
   * @returns {Object}
   */
  buildPluginContext(pluginInstance, manifest, dirs) {
    const allowedSubscriptions = new Set(manifest.events?.subscribe || [])
    const allowedPreHooks = new Set(manifest.events?.preHooks || [])

    return {
      Logger,
      Database,
      SocketAuthority,
      TaskManager,
      ShareManager,
      RssFeedManager,
      PodcastManager: this.podcastManager,
      pluginInstance,
      dirs,
      utils: {
        Ffmpeg: require('../libs/fluentFfmpeg'),
        fsExtra: fs
      },
      events: {
        on: (eventName, handler) => {
          if (!allowedSubscriptions.has(eventName)) {
            Logger.warn(`[PluginManager] Plugin "${manifest.name}" tried to subscribe to "${eventName}" which is not in its manifest`)
            return
          }
          PluginEventBus.on(eventName, pluginInstance.id, handler)
        },
        before: (eventName, handler) => {
          if (!allowedPreHooks.has(eventName)) {
            Logger.warn(`[PluginManager] Plugin "${manifest.name}" tried to register pre-hook for "${eventName}" which is not in its manifest`)
            return
          }
          PluginEventBus.before(eventName, pluginInstance.id, handler)
        },
        off: (eventName) => {
          PluginEventBus.off(eventName, pluginInstance.id)
        },
        PluginEvents
      }
    }
  }

  /**
   * Setup scheduled tasks (cron-like) for a plugin using simple interval timers
   * @param {string} pluginId
   * @param {Object} manifest
   * @param {Object} pluginModule
   */
  setupScheduledTasks(pluginId, manifest, pluginModule) {
    const timers = []

    for (const task of manifest.scheduledTasks) {
      if (!task.name || !task.cronExpression || !task.handler) {
        Logger.warn(`[PluginManager] Plugin "${manifest.name}" has invalid scheduled task`)
        continue
      }

      if (typeof pluginModule[task.handler] !== 'function') {
        Logger.warn(`[PluginManager] Plugin "${manifest.name}" scheduled task handler "${task.handler}" is not a function`)
        continue
      }

      const intervalMs = this.cronToIntervalMs(task.cronExpression)
      if (!intervalMs) {
        Logger.warn(`[PluginManager] Plugin "${manifest.name}" has unsupported cron expression "${task.cronExpression}"`)
        continue
      }

      const timer = setInterval(async () => {
        try {
          Logger.debug(`[PluginManager] Running scheduled task "${task.name}" for plugin "${manifest.name}"`)
          await pluginModule[task.handler]()
        } catch (error) {
          Logger.error(`[PluginManager] Scheduled task "${task.name}" for plugin "${manifest.name}" failed: ${error.message}`)
        }
      }, intervalMs)

      timers.push(timer)
      Logger.info(`[PluginManager] Scheduled task "${task.name}" for plugin "${manifest.name}" (every ${intervalMs / 1000}s)`)
    }

    this.scheduledTasks.set(pluginId, timers)
  }

  /**
   * Convert simple cron expressions to interval milliseconds
   * Supports: "0 * * * *" (hourly), "0 2 * * *" (daily at 2am -> every 24h), etc.
   * @param {string} cron
   * @returns {number|null}
   */
  cronToIntervalMs(cron) {
    const parts = cron.trim().split(/\s+/)
    if (parts.length !== 5) return null

    const [min, hour, dayOfMonth, month, dayOfWeek] = parts

    // Every minute: * * * * *
    if (min === '*' && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
      return 60 * 1000
    }
    // Every N minutes: */N * * * *
    if (min.startsWith('*/') && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
      const n = parseInt(min.slice(2))
      return n * 60 * 1000
    }
    // Hourly: 0 * * * *
    if (min !== '*' && hour === '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
      return 60 * 60 * 1000
    }
    // Daily: 0 N * * *
    if (min !== '*' && hour !== '*' && dayOfMonth === '*' && month === '*' && dayOfWeek === '*') {
      return 24 * 60 * 60 * 1000
    }

    return null
  }

  /**
   * Get all plugin manifests for client display
   * @returns {Object[]}
   */
  async getPluginsForClient() {
    const plugins = await Database.pluginModel.findAll()
    return plugins.map((p) => {
      const manifest = this.manifests.get(p.id)
      return {
        ...p.toJSONForClient(),
        manifest: manifest || null,
        isLoaded: this.loadedPlugins.has(p.id)
      }
    })
  }

  /**
   * Get a single plugin for client display
   * @param {string} pluginId
   * @returns {Promise<Object|null>}
   */
  async getPluginForClient(pluginId) {
    const plugin = await Database.pluginModel.findByPk(pluginId)
    if (!plugin) return null
    const manifest = this.manifests.get(pluginId)
    return {
      ...plugin.toJSONForClient(),
      manifest: manifest || null,
      isLoaded: this.loadedPlugins.has(pluginId)
    }
  }

  /**
   * Update plugin config
   * @param {string} pluginId
   * @param {Object} config
   * @returns {Promise<Object|null>}
   */
  async updatePluginConfig(pluginId, config) {
    // Use the same Sequelize instance the plugin holds so config updates are visible immediately
    const plugin = this.pluginInstances.get(pluginId) || (await Database.pluginModel.findByPk(pluginId))
    if (!plugin) return null
    plugin.config = config
    plugin.changed('config', true)
    await plugin.save()

    // Notify the loaded plugin of config change
    const pluginModule = this.loadedPlugins.get(pluginId)
    if (pluginModule && typeof pluginModule.onConfigSave === 'function') {
      try {
        await pluginModule.onConfigSave(config)
      } catch (error) {
        Logger.error(`[PluginManager] Plugin "${plugin.name}" onConfigSave error: ${error.message}`)
      }
    }

    return this.getPluginForClient(pluginId)
  }

  /**
   * Enable or disable a plugin
   * @param {string} pluginId
   * @param {boolean} isEnabled
   * @returns {Promise<Object|null>}
   */
  async setPluginEnabled(pluginId, isEnabled) {
    const plugin = await Database.pluginModel.findByPk(pluginId)
    if (!plugin) return null
    plugin.isEnabled = isEnabled
    await plugin.save()

    if (!isEnabled) {
      // Unload plugin
      const pluginModule = this.loadedPlugins.get(pluginId)
      if (pluginModule && typeof pluginModule.onDestroy === 'function') {
        try {
          await pluginModule.onDestroy()
        } catch (error) {
          Logger.error(`[PluginManager] Plugin "${plugin.name}" onDestroy error: ${error.message}`)
        }
      }
      PluginEventBus.removeAllForPlugin(pluginId)
      this.loadedPlugins.delete(pluginId)

      // Clear scheduled tasks
      const timers = this.scheduledTasks.get(pluginId)
      if (timers) {
        timers.forEach((t) => clearInterval(t))
        this.scheduledTasks.delete(pluginId)
      }
    }

    return this.getPluginForClient(pluginId)
  }

  /**
   * Execute a plugin action
   * @param {string} pluginId
   * @param {string} actionName
   * @param {Object} data
   * @returns {Promise<Object>}
   */
  async executePluginAction(pluginId, actionName, data) {
    const pluginModule = this.loadedPlugins.get(pluginId)
    if (!pluginModule) {
      throw new Error('Plugin not loaded')
    }
    if (typeof pluginModule.onAction !== 'function') {
      throw new Error('Plugin does not support actions')
    }

    return pluginModule.onAction(actionName, data)
  }

  /**
   * Get models declared in a plugin's manifest with download status
   * @param {string} pluginId
   * @returns {Promise<Object[]|null>}
   */
  async getPluginModels(pluginId) {
    const manifest = this.manifests.get(pluginId)
    if (!manifest || !manifest.models) return []

    const dirs = this.pluginDirs.get(pluginId)
    if (!dirs) return manifest.models.map((m) => ({ ...m, downloaded: false }))

    const models = []
    for (const model of manifest.models) {
      const modelDir = Path.join(dirs.models, model.id)
      const downloaded = await fs.pathExists(modelDir)
      models.push({ ...model, downloaded, localPath: modelDir })
    }
    return models
  }

  /**
   * Get the local path for a plugin model
   * @param {string} pluginId
   * @param {string} modelId
   * @returns {string|null}
   */
  getModelPath(pluginId, modelId) {
    const dirs = this.pluginDirs.get(pluginId)
    if (!dirs) return null
    return Path.join(dirs.models, modelId)
  }

  /**
   * Shutdown all plugins
   */
  async shutdown() {
    for (const [pluginId, pluginModule] of this.loadedPlugins) {
      if (typeof pluginModule.onDestroy === 'function') {
        try {
          await pluginModule.onDestroy()
        } catch (error) {
          Logger.error(`[PluginManager] Error destroying plugin ${pluginId}: ${error.message}`)
        }
      }
    }

    // Clear all scheduled tasks
    for (const [, timers] of this.scheduledTasks) {
      timers.forEach((t) => clearInterval(t))
    }

    this.loadedPlugins.clear()
    this.manifests.clear()
    this.scheduledTasks.clear()
    this.pluginDirs.clear()
    this.pluginInstances.clear()
    Logger.info('[PluginManager] All plugins shut down')
  }
}

module.exports = PluginManager
