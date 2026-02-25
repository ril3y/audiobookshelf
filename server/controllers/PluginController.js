const Logger = require('../Logger')

class PluginController {
  constructor() {}

  /**
   * Admin middleware - only admins can manage plugins
   *
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {import('express').NextFunction} next
   */
  static middleware(req, res, next) {
    if (!req.user.isAdminOrUp) {
      Logger.error(`[PluginController] Non-admin user "${req.user.username}" attempted to access plugins API`)
      return res.sendStatus(403)
    }
    if (!global.AllowPlugins) {
      return res.status(404).json({ error: 'Plugins are not enabled' })
    }
    next()
  }

  /**
   * GET: /api/plugins
   *
   * @this {import('../routers/ApiRouter')}
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  static async getAll(req, res) {
    try {
      const plugins = await req.pluginManager.getPluginsForClient()
      res.json({ plugins })
    } catch (error) {
      Logger.error(`[PluginController] Error getting plugins: ${error.message}`)
      res.status(500).json({ error: 'Failed to get plugins' })
    }
  }

  /**
   * GET: /api/plugins/:id
   *
   * @this {import('../routers/ApiRouter')}
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  static async getOne(req, res) {
    try {
      const plugin = await req.pluginManager.getPluginForClient(req.params.id)
      if (!plugin) return res.sendStatus(404)
      res.json(plugin)
    } catch (error) {
      Logger.error(`[PluginController] Error getting plugin: ${error.message}`)
      res.status(500).json({ error: 'Failed to get plugin' })
    }
  }

  /**
   * PATCH: /api/plugins/:id/config
   *
   * @this {import('../routers/ApiRouter')}
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  static async updateConfig(req, res) {
    try {
      const plugin = await req.pluginManager.updatePluginConfig(req.params.id, req.body)
      if (!plugin) return res.sendStatus(404)
      res.json(plugin)
    } catch (error) {
      Logger.error(`[PluginController] Error updating plugin config: ${error.message}`)
      res.status(500).json({ error: 'Failed to update plugin config' })
    }
  }

  /**
   * PATCH: /api/plugins/:id/enable
   *
   * @this {import('../routers/ApiRouter')}
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  static async setEnabled(req, res) {
    try {
      const { isEnabled } = req.body
      if (typeof isEnabled !== 'boolean') {
        return res.status(400).json({ error: 'isEnabled must be a boolean' })
      }
      const plugin = await req.pluginManager.setPluginEnabled(req.params.id, isEnabled)
      if (!plugin) return res.sendStatus(404)
      res.json(plugin)
    } catch (error) {
      Logger.error(`[PluginController] Error setting plugin enabled: ${error.message}`)
      res.status(500).json({ error: 'Failed to update plugin' })
    }
  }

  /**
   * GET: /api/plugins/:id/models
   *
   * @this {import('../routers/ApiRouter')}
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  static async getModels(req, res) {
    try {
      const models = await req.pluginManager.getPluginModels(req.params.id)
      if (models === null) return res.sendStatus(404)
      res.json({ models })
    } catch (error) {
      Logger.error(`[PluginController] Error getting plugin models: ${error.message}`)
      res.status(500).json({ error: 'Failed to get plugin models' })
    }
  }

  /**
   * POST: /api/plugins/:id/action
   *
   * @this {import('../routers/ApiRouter')}
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   */
  static async executeAction(req, res) {
    try {
      const { actionName, ...data } = req.body
      if (!actionName) {
        return res.status(400).json({ error: 'actionName is required' })
      }
      const result = await req.pluginManager.executePluginAction(req.params.id, actionName, data)
      res.json({ result })
    } catch (error) {
      Logger.error(`[PluginController] Error executing plugin action: ${error.message}`)
      res.status(500).json({ error: error.message })
    }
  }
}

module.exports = PluginController
