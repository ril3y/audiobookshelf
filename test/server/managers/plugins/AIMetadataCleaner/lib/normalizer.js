/**
 * Metadata Normalizer
 * Uses Ollama to normalize author names, series names, and parse messy filenames
 */

class MetadataNormalizer {
  /**
   * @param {Object} Logger
   * @param {import('./ollama')} ollamaClient
   */
  constructor(Logger, ollamaClient) {
    this.Logger = Logger
    this.ollama = ollamaClient
  }

  /**
   * Normalize an author name using AI
   * e.g. "King, Stephen" -> "Stephen King"
   *      "J.R.R Tolkien" -> "J.R.R. Tolkien"
   * @param {string} authorName
   * @returns {Promise<{normalized: string, confidence: number}>}
   */
  async normalizeAuthorName(authorName) {
    if (!authorName || !authorName.trim()) return { normalized: authorName, confidence: 0 }

    const prompt = `You are a metadata normalization tool. Given an author name, return ONLY the properly formatted name in "FirstName LastName" format. Fix capitalization, spacing, and punctuation. Do not add any explanation.

Input: "${authorName}"
Output:`

    try {
      const result = await this.ollama.generate(prompt)
      const normalized = result.trim().replace(/^["']|["']$/g, '')

      // Simple confidence: if it's very different from input, lower confidence
      const confidence = this.calculateSimilarity(authorName, normalized)

      return { normalized, confidence: Math.round(confidence * 100) }
    } catch (error) {
      this.Logger.error(`[Normalizer] Failed to normalize author name "${authorName}": ${error.message}`)
      return { normalized: authorName, confidence: 0 }
    }
  }

  /**
   * Normalize a series name using AI
   * @param {string} seriesName
   * @returns {Promise<{normalized: string, confidence: number}>}
   */
  async normalizeSeriesName(seriesName) {
    if (!seriesName || !seriesName.trim()) return { normalized: seriesName, confidence: 0 }

    const prompt = `You are a metadata normalization tool. Given a book series name, return ONLY the properly formatted series name. Fix capitalization and remove extra characters. Do not add any explanation.

Input: "${seriesName}"
Output:`

    try {
      const result = await this.ollama.generate(prompt)
      const normalized = result.trim().replace(/^["']|["']$/g, '')
      const confidence = this.calculateSimilarity(seriesName, normalized)
      return { normalized, confidence: Math.round(confidence * 100) }
    } catch (error) {
      this.Logger.error(`[Normalizer] Failed to normalize series name "${seriesName}": ${error.message}`)
      return { normalized: seriesName, confidence: 0 }
    }
  }

  /**
   * Parse a messy filename to extract metadata
   * @param {string} filename
   * @returns {Promise<Object>}
   */
  async parseFilename(filename) {
    const prompt = `You are a metadata extraction tool. Given an audiobook filename or folder name, extract the metadata and return it as JSON. Only include fields you are confident about. Return ONLY valid JSON, no explanation.

Fields: title, author, series, seriesNumber, year, narrator

Input: "${filename}"
Output:`

    try {
      const result = await this.ollama.generate(prompt)
      const jsonMatch = result.match(/\{[\s\S]*\}/)
      if (!jsonMatch) return {}
      return JSON.parse(jsonMatch[0])
    } catch (error) {
      this.Logger.error(`[Normalizer] Failed to parse filename "${filename}": ${error.message}`)
      return {}
    }
  }

  /**
   * Calculate similarity between two strings (0-1)
   * @param {string} a
   * @param {string} b
   * @returns {number}
   */
  calculateSimilarity(a, b) {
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
   * Levenshtein distance between two strings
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

module.exports = MetadataNormalizer
