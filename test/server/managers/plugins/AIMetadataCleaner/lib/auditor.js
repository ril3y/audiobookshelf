/**
 * Metadata Quality Auditor
 * Scores each book's metadata completeness and flags issues
 */

const FIELD_WEIGHTS = {
  title: 15,
  authors: 15,
  narrator: 10,
  series: 5,
  description: 10,
  cover: 10,
  genres: 5,
  publishedYear: 5,
  publisher: 5,
  isbn: 5,
  asin: 5,
  language: 5,
  subtitle: 5
}

const MAX_SCORE = Object.values(FIELD_WEIGHTS).reduce((a, b) => a + b, 0)

class MetadataAuditor {
  /**
   * @param {Object} Logger
   * @param {Object} Database
   */
  constructor(Logger, Database) {
    this.Logger = Logger
    this.Database = Database
  }

  /**
   * Audit a single library item's metadata quality
   * @param {string} libraryItemId
   * @returns {Promise<Object>} audit result with score and issues
   */
  async auditItem(libraryItemId) {
    const libraryItem = await this.Database.libraryItemModel.getExpandedById(libraryItemId)
    if (!libraryItem) return null

    const media = libraryItem.media
    if (!media) return null

    const issues = []
    let score = 0

    // Check title
    if (media.title && media.title.trim()) {
      score += FIELD_WEIGHTS.title
    } else {
      issues.push({ field: 'title', severity: 'critical', message: 'Missing title' })
    }

    // Check authors
    if (media.authors && media.authors.length > 0) {
      score += FIELD_WEIGHTS.authors
    } else {
      issues.push({ field: 'authors', severity: 'critical', message: 'Missing author(s)' })
    }

    // Check narrator (books only)
    if (media.narrators && media.narrators.length > 0) {
      score += FIELD_WEIGHTS.narrator
    } else {
      issues.push({ field: 'narrator', severity: 'warning', message: 'Missing narrator' })
    }

    // Check series
    if (media.series && media.series.length > 0) {
      score += FIELD_WEIGHTS.series
    } else {
      issues.push({ field: 'series', severity: 'info', message: 'No series information' })
    }

    // Check description
    if (media.description && media.description.trim().length > 10) {
      score += FIELD_WEIGHTS.description
    } else {
      issues.push({ field: 'description', severity: 'warning', message: 'Missing or very short description' })
    }

    // Check cover
    if (libraryItem.media.coverPath) {
      score += FIELD_WEIGHTS.cover
    } else {
      issues.push({ field: 'cover', severity: 'warning', message: 'Missing cover image' })
    }

    // Check genres
    if (media.genres && media.genres.length > 0) {
      score += FIELD_WEIGHTS.genres
    } else {
      issues.push({ field: 'genres', severity: 'info', message: 'No genres' })
    }

    // Check published year
    if (media.publishedYear) {
      score += FIELD_WEIGHTS.publishedYear
    } else {
      issues.push({ field: 'publishedYear', severity: 'info', message: 'Missing published year' })
    }

    // Check publisher
    if (media.publisher) {
      score += FIELD_WEIGHTS.publisher
    } else {
      issues.push({ field: 'publisher', severity: 'info', message: 'Missing publisher' })
    }

    // Check ISBN
    if (media.isbn) {
      score += FIELD_WEIGHTS.isbn
    } else {
      issues.push({ field: 'isbn', severity: 'info', message: 'Missing ISBN' })
    }

    // Check ASIN
    if (media.asin) {
      score += FIELD_WEIGHTS.asin
    } else {
      issues.push({ field: 'asin', severity: 'info', message: 'Missing ASIN' })
    }

    // Check language
    if (media.language) {
      score += FIELD_WEIGHTS.language
    } else {
      issues.push({ field: 'language', severity: 'info', message: 'Missing language' })
    }

    // Check subtitle
    if (media.subtitle) {
      score += FIELD_WEIGHTS.subtitle
    } else {
      issues.push({ field: 'subtitle', severity: 'info', message: 'Missing subtitle' })
    }

    // Check for folder name vs metadata mismatch
    const folderMismatch = this.checkFolderMismatch(libraryItem, media)
    if (folderMismatch) {
      issues.push(folderMismatch)
    }

    const percentage = Math.round((score / MAX_SCORE) * 100)

    return {
      libraryItemId,
      title: media.title,
      score: percentage,
      maxScore: 100,
      issues,
      criticalCount: issues.filter((i) => i.severity === 'critical').length,
      warningCount: issues.filter((i) => i.severity === 'warning').length,
      infoCount: issues.filter((i) => i.severity === 'info').length
    }
  }

  /**
   * Check if folder name doesn't match the metadata
   * @param {Object} libraryItem
   * @param {Object} media
   * @returns {Object|null}
   */
  checkFolderMismatch(libraryItem, media) {
    if (!libraryItem.relPath || !media.title) return null

    const folderName = libraryItem.relPath.split('/').pop() || ''
    const title = media.title.toLowerCase().replace(/[^a-z0-9]/g, '')
    const folder = folderName.toLowerCase().replace(/[^a-z0-9]/g, '')

    // Simple check: if the title doesn't appear in the folder name at all
    if (title.length > 3 && !folder.includes(title.substring(0, Math.min(title.length, 15)))) {
      return {
        field: 'folderName',
        severity: 'warning',
        message: `Folder name "${folderName}" may not match title "${media.title}"`
      }
    }
    return null
  }

  /**
   * Audit all items in a library
   * @param {string} libraryId
   * @returns {Promise<Object>} summary with all audit results
   */
  async auditLibrary(libraryId) {
    const libraryItems = await this.Database.libraryItemModel.findAll({
      where: { libraryId },
      attributes: ['id']
    })

    const results = []
    for (const item of libraryItems) {
      const result = await this.auditItem(item.id)
      if (result) results.push(result)
    }

    results.sort((a, b) => a.score - b.score)

    const avgScore = results.length ? Math.round(results.reduce((sum, r) => sum + r.score, 0) / results.length) : 0

    return {
      libraryId,
      totalItems: results.length,
      averageScore: avgScore,
      criticalItems: results.filter((r) => r.criticalCount > 0).length,
      results
    }
  }
}

module.exports = MetadataAuditor
