/**
 * Duplicate Detector
 * Fuzzy matching to find duplicate books, authors, and series
 */

class DuplicateDetector {
  /**
   * @param {Object} Logger
   * @param {Object} Database
   */
  constructor(Logger, Database) {
    this.Logger = Logger
    this.Database = Database
  }

  /**
   * Find potential duplicate books in a library
   * @param {string} libraryId
   * @param {number} [threshold=0.85] similarity threshold (0-1)
   * @returns {Promise<Object[]>} array of duplicate groups
   */
  async findDuplicateBooks(libraryId, threshold = 0.85) {
    const items = await this.Database.libraryItemModel.findAll({
      where: { libraryId, mediaType: 'book' },
      attributes: ['id', 'mediaId'],
      include: [
        {
          model: this.Database.bookModel,
          attributes: ['id', 'title'],
          include: [
            {
              model: this.Database.authorModel,
              attributes: ['id', 'name'],
              through: { attributes: [] }
            }
          ]
        }
      ]
    })

    const duplicateGroups = []
    const processed = new Set()

    for (let i = 0; i < items.length; i++) {
      if (processed.has(items[i].id)) continue
      const book = items[i].book
      if (!book || !book.title) continue

      const group = [items[i].id]

      for (let j = i + 1; j < items.length; j++) {
        if (processed.has(items[j].id)) continue
        const otherBook = items[j].book
        if (!otherBook || !otherBook.title) continue

        const titleSimilarity = this.similarity(book.title, otherBook.title)
        if (titleSimilarity < threshold) continue

        // Also check author overlap
        const authorOverlap = this.getAuthorOverlap(book.authors || [], otherBook.authors || [])
        if (titleSimilarity >= threshold && authorOverlap > 0) {
          group.push(items[j].id)
          processed.add(items[j].id)
        }
      }

      if (group.length > 1) {
        processed.add(items[i].id)
        duplicateGroups.push({
          title: book.title,
          authors: (book.authors || []).map((a) => a.name).join(', '),
          itemIds: group,
          count: group.length
        })
      }
    }

    return duplicateGroups
  }

  /**
   * Find potential duplicate authors in a library
   * @param {string} libraryId
   * @param {number} [threshold=0.85]
   * @returns {Promise<Object[]>}
   */
  async findDuplicateAuthors(libraryId, threshold = 0.85) {
    const authors = await this.Database.authorModel.findAll({
      where: { libraryId },
      attributes: ['id', 'name']
    })

    const duplicateGroups = []
    const processed = new Set()

    for (let i = 0; i < authors.length; i++) {
      if (processed.has(authors[i].id)) continue

      const group = [{ id: authors[i].id, name: authors[i].name }]

      for (let j = i + 1; j < authors.length; j++) {
        if (processed.has(authors[j].id)) continue

        const sim = this.similarity(authors[i].name, authors[j].name)
        if (sim >= threshold) {
          group.push({ id: authors[j].id, name: authors[j].name })
          processed.add(authors[j].id)
        }
      }

      if (group.length > 1) {
        processed.add(authors[i].id)
        duplicateGroups.push({
          names: group.map((a) => a.name),
          authorIds: group.map((a) => a.id),
          count: group.length
        })
      }
    }

    return duplicateGroups
  }

  /**
   * Find potential duplicate series in a library
   * @param {string} libraryId
   * @param {number} [threshold=0.85]
   * @returns {Promise<Object[]>}
   */
  async findDuplicateSeries(libraryId, threshold = 0.85) {
    const series = await this.Database.seriesModel.findAll({
      where: { libraryId },
      attributes: ['id', 'name']
    })

    const duplicateGroups = []
    const processed = new Set()

    for (let i = 0; i < series.length; i++) {
      if (processed.has(series[i].id)) continue

      const group = [{ id: series[i].id, name: series[i].name }]

      for (let j = i + 1; j < series.length; j++) {
        if (processed.has(series[j].id)) continue

        const sim = this.similarity(series[i].name, series[j].name)
        if (sim >= threshold) {
          group.push({ id: series[j].id, name: series[j].name })
          processed.add(series[j].id)
        }
      }

      if (group.length > 1) {
        processed.add(series[i].id)
        duplicateGroups.push({
          names: group.map((s) => s.name),
          seriesIds: group.map((s) => s.id),
          count: group.length
        })
      }
    }

    return duplicateGroups
  }

  /**
   * Calculate overlap between two author lists
   * @param {Object[]} authors1
   * @param {Object[]} authors2
   * @returns {number} number of matching authors
   */
  getAuthorOverlap(authors1, authors2) {
    let overlap = 0
    for (const a1 of authors1) {
      for (const a2 of authors2) {
        if (a1.id === a2.id || this.similarity(a1.name, a2.name) > 0.85) {
          overlap++
          break
        }
      }
    }
    return overlap
  }

  /**
   * Calculate similarity between two strings (0-1)
   * @param {string} a
   * @param {string} b
   * @returns {number}
   */
  similarity(a, b) {
    if (!a || !b) return 0
    const la = a.toLowerCase().trim()
    const lb = b.toLowerCase().trim()
    if (la === lb) return 1

    const longer = la.length > lb.length ? la : lb
    const shorter = la.length > lb.length ? lb : la
    if (longer.length === 0) return 1

    const distance = this.levenshteinDistance(longer, shorter)
    return (longer.length - distance) / longer.length
  }

  /**
   * @param {string} a
   * @param {string} b
   * @returns {number}
   */
  levenshteinDistance(a, b) {
    const matrix = []
    for (let i = 0; i <= b.length; i++) matrix[i] = [i]
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j

    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b[i - 1] === a[j - 1]) {
          matrix[i][j] = matrix[i - 1][j - 1]
        } else {
          matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1)
        }
      }
    }
    return matrix[b.length][a.length]
  }
}

module.exports = DuplicateDetector
