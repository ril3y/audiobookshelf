const Logger = require('../Logger')
const { isValidEvent, isPreHookEvent } = require('../utils/pluginEvents')

const POST_HOOK_TIMEOUT_MS = 10000
const PRE_HOOK_TIMEOUT_MS = 5000

class PluginEventBus {
  constructor() {
    /** @type {Map<string, Array<{pluginId: string, handler: Function}>>} */
    this.postHookListeners = new Map()
    /** @type {Map<string, Array<{pluginId: string, handler: Function}>>} */
    this.preHookListeners = new Map()
  }

  /**
   * Register a post-hook listener for an event
   * @param {string} eventName
   * @param {string} pluginId
   * @param {Function} handler
   */
  on(eventName, pluginId, handler) {
    if (!isValidEvent(eventName)) {
      Logger.warn(`[PluginEventBus] Plugin "${pluginId}" subscribed to unknown event "${eventName}"`)
    }
    if (!this.postHookListeners.has(eventName)) {
      this.postHookListeners.set(eventName, [])
    }
    this.postHookListeners.get(eventName).push({ pluginId, handler })
    Logger.debug(`[PluginEventBus] Plugin "${pluginId}" subscribed to "${eventName}"`)
  }

  /**
   * Register a pre-hook listener for an event
   * @param {string} eventName
   * @param {string} pluginId
   * @param {Function} handler
   */
  before(eventName, pluginId, handler) {
    if (!isPreHookEvent(eventName)) {
      Logger.warn(`[PluginEventBus] Plugin "${pluginId}" tried to register pre-hook on non-pre-hook event "${eventName}"`)
      return
    }
    if (!this.preHookListeners.has(eventName)) {
      this.preHookListeners.set(eventName, [])
    }
    this.preHookListeners.get(eventName).push({ pluginId, handler })
    Logger.debug(`[PluginEventBus] Plugin "${pluginId}" registered pre-hook for "${eventName}"`)
  }

  /**
   * Remove all listeners for a plugin
   * @param {string} pluginId
   */
  removeAllForPlugin(pluginId) {
    for (const [event, listeners] of this.postHookListeners) {
      this.postHookListeners.set(event, listeners.filter((l) => l.pluginId !== pluginId))
    }
    for (const [event, listeners] of this.preHookListeners) {
      this.preHookListeners.set(event, listeners.filter((l) => l.pluginId !== pluginId))
    }
    Logger.debug(`[PluginEventBus] Removed all listeners for plugin "${pluginId}"`)
  }

  /**
   * Remove a specific event listener for a plugin
   * @param {string} eventName
   * @param {string} pluginId
   */
  off(eventName, pluginId) {
    if (this.postHookListeners.has(eventName)) {
      this.postHookListeners.set(eventName, this.postHookListeners.get(eventName).filter((l) => l.pluginId !== pluginId))
    }
    if (this.preHookListeners.has(eventName)) {
      this.preHookListeners.set(eventName, this.preHookListeners.get(eventName).filter((l) => l.pluginId !== pluginId))
    }
  }

  /**
   * Emit an event only if plugins are enabled. Zero-cost no-op when disabled.
   * Post-hooks are fire-and-forget via setImmediate.
   * @param {string} eventName
   * @param {Object} data - Event payload (will be frozen)
   */
  emitIfEnabled(eventName, data) {
    if (!global.AllowPlugins) return

    const listeners = this.postHookListeners.get(eventName)
    if (!listeners || listeners.length === 0) return

    const frozenData = Object.freeze({ ...data })

    // Fire-and-forget, non-blocking
    setImmediate(() => {
      for (const { pluginId, handler } of listeners) {
        this._runWithTimeout(handler, frozenData, pluginId, eventName, POST_HOOK_TIMEOUT_MS)
      }
    })
  }

  /**
   * Emit a pre-hook event. Runs handlers sequentially.
   * Errors fail-open (broken plugin never blocks server).
   * @param {string} eventName
   * @param {Object} data
   * @returns {Promise<void>}
   */
  async emitPreHookIfEnabled(eventName, data) {
    if (!global.AllowPlugins) return

    const listeners = this.preHookListeners.get(eventName)
    if (!listeners || listeners.length === 0) return

    const frozenData = Object.freeze({ ...data })

    for (const { pluginId, handler } of listeners) {
      await this._runWithTimeout(handler, frozenData, pluginId, eventName, PRE_HOOK_TIMEOUT_MS)
    }
  }

  /**
   * Run a handler with a timeout, catching all errors
   * @param {Function} handler
   * @param {Object} data
   * @param {string} pluginId
   * @param {string} eventName
   * @param {number} timeoutMs
   * @returns {Promise<void>}
   */
  async _runWithTimeout(handler, data, pluginId, eventName, timeoutMs) {
    try {
      const result = handler(data)
      if (result && typeof result.then === 'function') {
        await Promise.race([
          result,
          new Promise((_, reject) => setTimeout(() => reject(new Error('Plugin handler timed out')), timeoutMs))
        ])
      }
    } catch (error) {
      Logger.error(`[PluginEventBus] Plugin "${pluginId}" error handling "${eventName}": ${error.message}`)
    }
  }

  /**
   * Get count of listeners for diagnostics
   * @returns {Object}
   */
  getStats() {
    const stats = { postHooks: {}, preHooks: {} }
    for (const [event, listeners] of this.postHookListeners) {
      if (listeners.length > 0) stats.postHooks[event] = listeners.length
    }
    for (const [event, listeners] of this.preHookListeners) {
      if (listeners.length > 0) stats.preHooks[event] = listeners.length
    }
    return stats
  }
}

module.exports = new PluginEventBus()
