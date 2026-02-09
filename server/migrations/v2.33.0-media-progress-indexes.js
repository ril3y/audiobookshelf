/**
 * @typedef MigrationContext
 * @property {import('sequelize').QueryInterface} queryInterface - a sequelize QueryInterface object.
 * @property {import('../Logger')} logger - a Logger object.
 *
 * @typedef MigrationOptions
 * @property {MigrationContext} context - an object containing the migration context.
 */

const migrationVersion = '2.33.0'
const migrationName = `${migrationVersion}-media-progress-indexes`
const loggerPrefix = `[${migrationVersion} migration]`

/**
 * This upward migration adds critical indexes to the mediaProgresses table to improve query performance.
 * These indexes are essential for large libraries (1000+ books) where progress-related queries
 * (Continue Listening, Listen Again, filtering by progress) become very slow without proper indexing.
 *
 * The mediaProgresses table is frequently queried with filters on:
 * - userId (every progress query filters by user)
 * - mediaItemId (when loading specific item progress)
 * - isFinished (for progress filtering)
 * - combinations of the above
 *
 * @param {MigrationOptions} options - an object containing the migration context.
 * @returns {Promise<void>} - A promise that resolves when the migration is complete.
 */
async function up({ context: { queryInterface, logger } }) {
  logger.info(`${loggerPrefix} UPGRADE BEGIN: ${migrationName}`)

  // Index for filtering by userId - used in every progress-related query
  await addIndex(queryInterface, logger, 'mediaProgresses', ['userId'])

  // Index for filtering by mediaItemId - used when loading progress for specific items
  await addIndex(queryInterface, logger, 'mediaProgresses', ['mediaItemId'])

  // Composite index for the most common query pattern: user's progress for an item
  await addIndex(queryInterface, logger, 'mediaProgresses', ['userId', 'mediaItemId'])

  // Composite index for filtering user's finished/unfinished items (Continue Listening, Listen Again)
  await addIndex(queryInterface, logger, 'mediaProgresses', ['userId', 'isFinished'])

  // Index for sorting by finishedAt (Listen Again shelf sorts by this)
  await addIndex(queryInterface, logger, 'mediaProgresses', ['finishedAt'])

  logger.info(`${loggerPrefix} UPGRADE END: ${migrationName}`)
}

/**
 * This downward migration script removes the indexes added in the upward migration script
 *
 * @param {MigrationOptions} options - an object containing the migration context.
 * @returns {Promise<void>} - A promise that resolves when the migration is complete.
 */
async function down({ context: { queryInterface, logger } }) {
  logger.info(`${loggerPrefix} DOWNGRADE BEGIN: ${migrationName}`)

  await removeIndex(queryInterface, logger, 'mediaProgresses', ['userId'])
  await removeIndex(queryInterface, logger, 'mediaProgresses', ['mediaItemId'])
  await removeIndex(queryInterface, logger, 'mediaProgresses', ['userId', 'mediaItemId'])
  await removeIndex(queryInterface, logger, 'mediaProgresses', ['userId', 'isFinished'])
  await removeIndex(queryInterface, logger, 'mediaProgresses', ['finishedAt'])

  logger.info(`${loggerPrefix} DOWNGRADE END: ${migrationName}`)
}

/**
 * Utility function to add an index to a table. If the index already exists, it logs a message and continues.
 *
 * @param {import('sequelize').QueryInterface} queryInterface
 * @param {import ('../Logger')} logger
 * @param {string} tableName
 * @param {string[]} columns
 */
async function addIndex(queryInterface, logger, tableName, columns) {
  try {
    logger.info(`${loggerPrefix} adding index [${columns.join(', ')}] to table "${tableName}"`)
    await queryInterface.addIndex(tableName, columns)
    logger.info(`${loggerPrefix} added index [${columns.join(', ')}] to table "${tableName}"`)
  } catch (error) {
    if (error.name === 'SequelizeDatabaseError' && error.message.includes('already exists')) {
      logger.info(`${loggerPrefix} index [${columns.join(', ')}] for table "${tableName}" already exists`)
    } else {
      throw error
    }
  }
}

/**
 * Utility function to remove an index from a table.
 * Sequelize implements it using DROP INDEX IF EXISTS, so it won't throw an error if the index doesn't exist.
 *
 * @param {import('sequelize').QueryInterface} queryInterface
 * @param {import ('../Logger')} logger
 * @param {string} tableName
 * @param {string[]} columns
 */
async function removeIndex(queryInterface, logger, tableName, columns) {
  logger.info(`${loggerPrefix} removing index [${columns.join(', ')}] from table "${tableName}"`)
  await queryInterface.removeIndex(tableName, columns)
  logger.info(`${loggerPrefix} removed index [${columns.join(', ')}] from table "${tableName}"`)
}

module.exports = { up, down }
