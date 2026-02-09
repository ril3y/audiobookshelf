/**
 * Metadata Enricher
 * Cross-references external providers to fill in missing metadata fields
 */

class MetadataEnricher {
  /**
   * @param {Object} Logger
   * @param {Object} Database
   */
  constructor(Logger, Database) {
    this.Logger = Logger
    this.Database = Database
  }

  /**
   * Find items missing key metadata fields in a library
   * @param {string} libraryId
   * @returns {Promise<Object[]>}
   */
  async findItemsMissingMetadata(libraryId) {
    const items = await this.Database.libraryItemModel.findAll({
      where: { libraryId, mediaType: 'book' },
      attributes: ['id', 'mediaId'],
      include: [
        {
          model: this.Database.bookModel,
          attributes: ['id', 'title', 'isbn', 'asin', 'description', 'publisher', 'publishedYear', 'language', 'coverPath']
        }
      ]
    })

    const missing = []
    for (const item of items) {
      const book = item.book
      if (!book) continue

      const missingFields = []
      if (!book.isbn) missingFields.push('isbn')
      if (!book.asin) missingFields.push('asin')
      if (!book.description || book.description.length < 10) missingFields.push('description')
      if (!book.publisher) missingFields.push('publisher')
      if (!book.publishedYear) missingFields.push('publishedYear')
      if (!book.language) missingFields.push('language')
      if (!book.coverPath) missingFields.push('cover')

      if (missingFields.length > 0) {
        missing.push({
          libraryItemId: item.id,
          title: book.title,
          missingFields,
          missingCount: missingFields.length
        })
      }
    }

    // Sort by most missing fields first
    missing.sort((a, b) => b.missingCount - a.missingCount)
    return missing
  }

  /**
   * Generate a summary report of metadata gaps in a library
   * @param {string} libraryId
   * @returns {Promise<Object>}
   */
  async generateGapReport(libraryId) {
    const missing = await this.findItemsMissingMetadata(libraryId)

    const fieldCounts = {}
    for (const item of missing) {
      for (const field of item.missingFields) {
        fieldCounts[field] = (fieldCounts[field] || 0) + 1
      }
    }

    return {
      libraryId,
      totalItemsWithGaps: missing.length,
      fieldGaps: fieldCounts,
      topMissing: missing.slice(0, 20)
    }
  }
}

module.exports = MetadataEnricher
