/**
 * Plugin Event Registry
 * Single source of truth for all hookable events in the plugin system.
 * Events use dot-notation naming: category.action
 */

const PluginEvents = {
  // Library Items
  ITEM_ADDED: 'item.added',
  ITEM_UPDATED: 'item.updated',
  ITEM_REMOVED: 'item.removed',
  ITEM_BEFORE_REMOVE: 'item.before_remove',

  // Media Progress
  PROGRESS_UPDATED: 'progress.updated',
  PROGRESS_FINISHED: 'progress.finished',
  PROGRESS_REMOVED: 'progress.removed',

  // Playback Sessions
  SESSION_STARTED: 'session.started',
  SESSION_SYNCED: 'session.synced',
  SESSION_CLOSED: 'session.closed',

  // Podcasts
  PODCAST_EPISODE_DOWNLOAD_QUEUED: 'podcast.episode_download_queued',
  PODCAST_EPISODE_DOWNLOAD_STARTED: 'podcast.episode_download_started',
  PODCAST_EPISODE_DOWNLOAD_FINISHED: 'podcast.episode_download_finished',
  PODCAST_EPISODE_ADDED: 'podcast.episode_added',

  // Scanner
  SCAN_STARTED: 'scan.started',
  SCAN_COMPLETED: 'scan.completed',

  // Authors
  AUTHOR_ADDED: 'author.added',
  AUTHOR_UPDATED: 'author.updated',
  AUTHOR_REMOVED: 'author.removed',

  // Series
  SERIES_ADDED: 'series.added',
  SERIES_UPDATED: 'series.updated',
  SERIES_REMOVED: 'series.removed',

  // Users
  USER_ADDED: 'user.added',
  USER_UPDATED: 'user.updated',
  USER_REMOVED: 'user.removed',
  USER_ONLINE: 'user.online',
  USER_OFFLINE: 'user.offline',
  USER_BEFORE_REMOVE: 'user.before_remove',

  // Collections
  COLLECTION_ADDED: 'collection.added',
  COLLECTION_UPDATED: 'collection.updated',
  COLLECTION_REMOVED: 'collection.removed',

  // Playlists
  PLAYLIST_ADDED: 'playlist.added',
  PLAYLIST_UPDATED: 'playlist.updated',
  PLAYLIST_REMOVED: 'playlist.removed',

  // Libraries
  LIBRARY_ADDED: 'library.added',
  LIBRARY_UPDATED: 'library.updated',
  LIBRARY_REMOVED: 'library.removed',

  // Tasks
  TASK_STARTED: 'task.started',
  TASK_FINISHED: 'task.finished',

  // RSS Feeds
  RSS_FEED_OPENED: 'rssFeed.opened',
  RSS_FEED_CLOSED: 'rssFeed.closed',

  // Shares
  SHARE_OPENED: 'share.opened',
  SHARE_CLOSED: 'share.closed',

  // Backups
  BACKUP_APPLIED: 'backup.applied'
}

// Build a Set for fast lookup
const ALL_EVENTS = new Set(Object.values(PluginEvents))

// Pre-hook events (sequential, can influence outcome)
const PRE_HOOK_EVENTS = new Set([
  PluginEvents.ITEM_BEFORE_REMOVE,
  PluginEvents.USER_BEFORE_REMOVE
])

/**
 * Check if an event name is valid
 * @param {string} eventName
 * @returns {boolean}
 */
function isValidEvent(eventName) {
  return ALL_EVENTS.has(eventName)
}

/**
 * Check if an event is a pre-hook
 * @param {string} eventName
 * @returns {boolean}
 */
function isPreHookEvent(eventName) {
  return PRE_HOOK_EVENTS.has(eventName)
}

module.exports = {
  PluginEvents,
  ALL_EVENTS,
  PRE_HOOK_EVENTS,
  isValidEvent,
  isPreHookEvent
}
