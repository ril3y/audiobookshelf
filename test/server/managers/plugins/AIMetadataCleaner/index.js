const OllamaClient = require('./lib/ollama')
const MetadataAuditor = require('./lib/auditor')
const MetadataNormalizer = require('./lib/normalizer')
const DuplicateDetector = require('./lib/duplicates')
const MetadataEnricher = require('./lib/enricher')
const SpeechToText = require('./lib/stt')

let Logger, Database, pluginInstance, events
let ollamaClient, auditor, normalizer, duplicateDetector, enricher, stt

/** @type {string[]} Queue of library item IDs to audit */
const auditQueue = []

/**
 * Plugin initialization - called by PluginManager
 * @param {Object} context
 */
async function init(context) {
  Logger = context.Logger
  Database = context.Database
  pluginInstance = context.pluginInstance
  events = context.events

  const config = pluginInstance.config || {}

  // Initialize sub-modules
  ollamaClient = new OllamaClient(config.ollamaUrl || 'http://localhost:11434', config.ollamaModel || 'llama3.2')
  auditor = new MetadataAuditor(Logger, Database)
  normalizer = new MetadataNormalizer(Logger, ollamaClient)
  duplicateDetector = new DuplicateDetector(Logger, Database)
  enricher = new MetadataEnricher(Logger, Database)
  stt = new SpeechToText(Logger, context.dirs.models, context.utils.Ffmpeg, context.utils.fsExtra)

  // Subscribe to events
  events.on('item.added', handleItemAdded)
  events.on('item.updated', handleItemUpdated)
  events.on('scan.completed', handleScanCompleted)
  events.on('progress.finished', handleProgressFinished)

  Logger.info('[AIMetadataCleaner] Plugin initialized')

  // Check Ollama health on startup
  const health = await ollamaClient.checkHealth()
  if (health.available) {
    Logger.info('[AIMetadataCleaner] Ollama connection verified')
  } else {
    Logger.warn(`[AIMetadataCleaner] Ollama not available: ${health.error}`)
  }
}

/**
 * Handle config updates from the UI
 * @param {Object} newConfig
 */
async function onConfigSave(newConfig) {
  ollamaClient = new OllamaClient(newConfig.ollamaUrl || 'http://localhost:11434', newConfig.ollamaModel || 'llama3.2')
  // Dispose STT pipeline so it reloads with potentially new model on next use
  if (stt) stt.dispose()
  Logger.info('[AIMetadataCleaner] Configuration updated')
}

/**
 * Handle plugin actions from the UI
 * @param {string} actionName
 * @param {Object} data
 * @returns {Promise<Object>}
 */
async function onAction(actionName, data) {
  switch (actionName) {
    case 'testOllamaConnection': {
      const health = await ollamaClient.checkHealth()
      if (health.available) {
        // Also check that the configured model exists
        try {
          const testResult = await ollamaClient.generate('Respond with only the word "ok".')
          return { ok: true, message: `Connected. Model responded: "${testResult.substring(0, 50)}"` }
        } catch (err) {
          return { ok: false, message: `Server reachable but model failed: ${err.message}` }
        }
      }
      return { ok: false, message: `Cannot reach Ollama: ${health.error}` }
    }

    case 'auditItem': {
      if (!data.libraryItemId) throw new Error('libraryItemId is required')
      const result = await auditor.auditItem(data.libraryItemId)
      return { message: `Audit complete: score ${result?.score || 0}/100`, data: result }
    }

    case 'findDuplicates': {
      if (!data.libraryId) throw new Error('libraryId is required')
      const books = await duplicateDetector.findDuplicateBooks(data.libraryId)
      const authors = await duplicateDetector.findDuplicateAuthors(data.libraryId)
      const series = await duplicateDetector.findDuplicateSeries(data.libraryId)
      return {
        message: `Found ${books.length} duplicate book groups, ${authors.length} duplicate author groups, ${series.length} duplicate series groups`,
        data: { books, authors, series }
      }
    }

    case 'auditLibrary': {
      if (!data.libraryId) throw new Error('libraryId is required')
      const result = await auditor.auditLibrary(data.libraryId)
      return { message: `Library audit complete: ${result.totalItems} items, avg score ${result.averageScore}/100`, data: result }
    }

    case 'verifyBook': {
      if (!data.libraryItemId) throw new Error('libraryItemId is required')
      const result = await verifyBookIdentity(data.libraryItemId)
      return result
    }

    case 'fullAudit': {
      if (!data.libraryItemId) throw new Error('libraryItemId is required')
      // Run static audit first
      let staticAudit = null
      try {
        staticAudit = await auditor.auditItem(data.libraryItemId)
      } catch (err) {
        Logger.error(`[AIMetadataCleaner] Static audit failed: ${err.message}`)
      }
      // Run LLM verification
      let verification = null
      try {
        verification = await verifyBookIdentity(data.libraryItemId)
      } catch (err) {
        Logger.error(`[AIMetadataCleaner] LLM verification failed: ${err.message}`)
      }
      const messages = []
      if (staticAudit) messages.push(`Audit score: ${staticAudit.score}/100`)
      if (verification?.data?.confidence != null) messages.push(`LLM confidence: ${verification.data.confidence}%`)
      return {
        message: messages.join(', ') || 'Audit complete',
        data: {
          staticAudit,
          verification: verification?.data || null,
          libraryItemId: data.libraryItemId
        }
      }
    }

    default:
      throw new Error(`Unknown action: ${actionName}`)
  }
}

/**
 * Verify a book's identity by combining:
 * 1. First ~60s of audio transcription (STT, if available)
 * 2. File/folder names
 * 3. Existing metadata (title, author, series, tags)
 * Then send everything to Ollama for analysis.
 *
 * @param {string} libraryItemId
 * @returns {Promise<Object>} verification result with suggested metadata
 */
async function verifyBookIdentity(libraryItemId) {
  const libraryItem = await Database.libraryItemModel.findByPk(libraryItemId)
  if (!libraryItem || libraryItem.mediaType !== 'book') {
    throw new Error('Library item not found or is not a book')
  }

  const book = await libraryItem.getMedia({
    include: [
      { model: Database.authorModel, through: { attributes: [] } },
      { model: Database.seriesModel, through: { attributes: ['id', 'sequence'] } }
    ]
  })
  if (!book) {
    throw new Error('Book media not found for this library item')
  }
  const existingMeta = {
    title: book.title || '',
    subtitle: book.subtitle || '',
    authors: (book.authors || []).map((a) => a.name),
    narrators: book.narrators || [],
    series: (book.series || []).map((s) => ({ name: s.name, sequence: s.bookSeries?.sequence || s.bookSeries?.id || '' })),
    publishedYear: book.publishedYear || '',
    publisher: book.publisher || '',
    isbn: book.isbn || '',
    asin: book.asin || '',
    description: book.description ? book.description.substring(0, 300) : '',
    language: book.language || ''
  }

  // Get file and folder info
  const relPath = libraryItem.relPath || ''
  const pathParts = relPath.split('/').filter(Boolean)
  const folderName = pathParts.length > 1 ? pathParts[pathParts.length - 2] : ''
  const itemFolder = pathParts[pathParts.length - 1] || ''

  // Get audio file names and embedded tags
  let audioFileNames = []
  let embeddedTags = {}

  // Try to get audio metadata from the book's audioFiles
  if (book.audioFiles && book.audioFiles.length > 0) {
    audioFileNames = book.audioFiles.map((af) => af.metadata?.filename || af.ino || '').filter(Boolean)
    const firstFile = book.audioFiles[0]
    if (firstFile.metaTags) {
      embeddedTags = {
        tagTitle: firstFile.metaTags.tagTitle || '',
        tagArtist: firstFile.metaTags.tagArtist || '',
        tagAlbum: firstFile.metaTags.tagAlbum || '',
        tagAlbumArtist: firstFile.metaTags.tagAlbumArtist || '',
        tagGenre: firstFile.metaTags.tagGenre || '',
        tagSeries: firstFile.metaTags.tagSeries || '',
        tagSeriesPart: firstFile.metaTags.tagSeriesPart || '',
        tagComposer: firstFile.metaTags.tagComposer || '',
        tagDate: firstFile.metaTags.tagDate || '',
        tagPublisher: firstFile.metaTags.tagPublisher || ''
      }
    }
  }

  // Get transcription if STT is enabled
  let transcription = ''
  const config = pluginInstance.config || {}
  if (config.enableSpeechToText && stt) {
    const manifestPath = require('path').join(__dirname, 'manifest.json')
    try {
      const manifest = JSON.parse(require('fs').readFileSync(manifestPath, 'utf8'))
      const modelDef = (manifest.models || []).find((m) => m.id === (config.sttModel || 'whisper-tiny'))
      if (modelDef) {
        transcription = await stt.transcribeFromBook(book, modelDef.source, config.sttDuration || 60)
        Logger.info(`[AIMetadataCleaner] STT transcribed ${transcription.length} chars from "${existingMeta.title}"`)
      } else {
        Logger.warn(`[AIMetadataCleaner] STT model "${config.sttModel}" not found in manifest`)
      }
    } catch (sttErr) {
      Logger.warn(`[AIMetadataCleaner] STT failed for "${existingMeta.title}": ${sttErr.message}`)
      transcription = `[STT failed: ${sttErr.message}]`
    }
  }

  // Build the verification prompt
  const prompt = `You are a metadata verification expert for audiobooks. Analyze the following data about an audiobook and determine if the metadata is correct. If anything is wrong or mismatched, provide the corrected metadata.

FOLDER STRUCTURE:
- Parent folder: "${folderName}"
- Item folder: "${itemFolder}"
- Audio files: ${audioFileNames.length > 0 ? audioFileNames.slice(0, 5).join(', ') : 'unknown'}

EMBEDDED AUDIO TAGS:
${Object.entries(embeddedTags).filter(([, v]) => v).map(([k, v]) => `- ${k}: "${v}"`).join('\n') || '- No embedded tags available'}

CURRENT DATABASE METADATA:
- Title: "${existingMeta.title}"
- Subtitle: "${existingMeta.subtitle}"
- Authors: ${existingMeta.authors.join(', ') || 'none'}
- Narrators: ${existingMeta.narrators.join(', ') || 'none'}
- Series: ${existingMeta.series.map((s) => `${s.name} #${s.sequence || '?'}`).join(', ') || 'none'}
- Published Year: "${existingMeta.publishedYear}"
- Publisher: "${existingMeta.publisher}"
- ISBN: "${existingMeta.isbn}"
- ASIN: "${existingMeta.asin}"
- Language: "${existingMeta.language}"
- Description excerpt: "${existingMeta.description}"
${transcription ? `\nAUDIO TRANSCRIPTION (first 60 seconds):\n"${transcription}"` : ''}

Respond ONLY with valid JSON in this exact format:
{
  "isCorrect": true/false,
  "confidence": 0-100,
  "issues": ["list of issues found"],
  "suggestedMetadata": {
    "title": "corrected title or same if correct",
    "subtitle": "corrected subtitle",
    "authors": ["corrected author names"],
    "narrators": ["corrected narrator names"],
    "series": [{"name": "series name", "sequence": "number"}],
    "publishedYear": "year",
    "publisher": "publisher name",
    "language": "language code"
  },
  "explanation": "brief explanation of findings"
}`

  Logger.info(`[AIMetadataCleaner] Verifying book identity for "${existingMeta.title}" (${libraryItemId})`)

  let analysis
  let rawResponse = ''
  try {
    rawResponse = await ollamaClient.generate(prompt)
    Logger.debug(`[AIMetadataCleaner] Ollama raw response (${rawResponse.length} chars)`)
    // Extract JSON from the response
    const jsonMatch = rawResponse.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      // Sanitize control characters inside JSON string values
      const sanitized = jsonMatch[0].replace(/[\x00-\x1F\x7F]/g, (ch) => {
        if (ch === '\n' || ch === '\r' || ch === '\t') return ' '
        return ''
      })
      analysis = JSON.parse(sanitized)
    } else {
      throw new Error('Ollama did not return valid JSON')
    }
  } catch (err) {
    Logger.error(`[AIMetadataCleaner] Ollama verification failed: ${err.message}`)
    return {
      message: `Verification failed: ${err.message}`,
      data: { existingMeta, folderName, itemFolder, embeddedTags, llmRawResponse: rawResponse || null }
    }
  }

  const statusMsg = analysis.isCorrect
    ? `Metadata looks correct (confidence: ${analysis.confidence}%)`
    : `Metadata issues found (confidence: ${analysis.confidence}%): ${analysis.issues?.join('; ')}`

  return {
    message: statusMsg,
    data: {
      libraryItemId,
      isCorrect: analysis.isCorrect,
      confidence: analysis.confidence,
      issues: analysis.issues || [],
      currentMetadata: existingMeta,
      suggestedMetadata: analysis.suggestedMetadata || {},
      explanation: analysis.explanation || '',
      embeddedTags,
      folderInfo: { folderName, itemFolder, audioFileNames },
      llmRawResponse: rawResponse
    }
  }
}

// Event handlers

function handleItemAdded(data) {
  const config = pluginInstance.config || {}
  if (!config.enableAudit) return

  Logger.debug(`[AIMetadataCleaner] Item added: ${data.libraryItemId}, queuing for audit`)
  if (!auditQueue.includes(data.libraryItemId)) {
    auditQueue.push(data.libraryItemId)
  }
}

function handleItemUpdated(data) {
  const config = pluginInstance.config || {}
  if (!config.enableAudit) return

  Logger.debug(`[AIMetadataCleaner] Item updated: ${data.libraryItemId}, queuing for re-audit`)
  if (!auditQueue.includes(data.libraryItemId)) {
    auditQueue.push(data.libraryItemId)
  }
}

async function handleScanCompleted(data) {
  const config = pluginInstance.config || {}
  if (!config.enableAudit) return

  Logger.info(`[AIMetadataCleaner] Scan completed for library "${data.libraryName}", running batch audit`)
  try {
    const result = await auditor.auditLibrary(data.libraryId)
    Logger.info(`[AIMetadataCleaner] Post-scan audit: ${result.totalItems} items, avg score ${result.averageScore}/100, ${result.criticalItems} with critical issues`)

    // Store the latest audit results in plugin state
    const state = pluginInstance.state || {}
    state.lastAudit = {
      libraryId: data.libraryId,
      timestamp: Date.now(),
      totalItems: result.totalItems,
      averageScore: result.averageScore,
      criticalItems: result.criticalItems
    }
    pluginInstance.state = state
    pluginInstance.changed('state', true)
    await pluginInstance.save()
  } catch (error) {
    Logger.error(`[AIMetadataCleaner] Post-scan audit failed: ${error.message}`)
  }
}

function handleProgressFinished(data) {
  // Track completed items for future stats
  Logger.debug(`[AIMetadataCleaner] Progress finished for media item ${data.mediaItemId}`)
}

// Scheduled task handlers

async function onNightlyAudit() {
  const config = pluginInstance.config || {}
  if (!config.enableAudit) return

  Logger.info('[AIMetadataCleaner] Running nightly audit')
  try {
    const libraries = await Database.libraryModel.findAll({ attributes: ['id', 'name'] })
    for (const library of libraries) {
      if (library.mediaType === 'podcast') continue
      const result = await auditor.auditLibrary(library.id)
      Logger.info(`[AIMetadataCleaner] Nightly audit for "${library.name}": ${result.totalItems} items, avg score ${result.averageScore}/100`)
    }
  } catch (error) {
    Logger.error(`[AIMetadataCleaner] Nightly audit failed: ${error.message}`)
  }
}

async function onProcessQueue() {
  if (auditQueue.length === 0) return

  const config = pluginInstance.config || {}
  const batchSize = config.batchSize || 50
  const batch = auditQueue.splice(0, batchSize)

  Logger.info(`[AIMetadataCleaner] Processing audit queue: ${batch.length} items`)

  for (const libraryItemId of batch) {
    try {
      const result = await auditor.auditItem(libraryItemId)
      if (result && result.criticalCount > 0) {
        Logger.warn(`[AIMetadataCleaner] Item "${result.title}" has ${result.criticalCount} critical metadata issues (score: ${result.score}/100)`)
      }
    } catch (error) {
      Logger.error(`[AIMetadataCleaner] Failed to audit item ${libraryItemId}: ${error.message}`)
    }
  }
}

function onDestroy() {
  Logger.info('[AIMetadataCleaner] Plugin shutting down')
  if (stt) stt.dispose()
  auditQueue.length = 0
}

module.exports = {
  init,
  onConfigSave,
  onAction,
  onNightlyAudit,
  onProcessQueue,
  onDestroy
}
