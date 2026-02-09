const os = require('os')
const Path = require('path')

/**
 * Speech-to-Text engine using @huggingface/transformers Whisper pipeline.
 * Extracts audio samples via ffmpeg and transcribes them locally.
 */
class SpeechToText {
  /**
   * @param {Object} Logger - ABS Logger instance
   * @param {string} modelsDir - Directory for cached model files
   * @param {Function} Ffmpeg - ABS's bundled fluent-ffmpeg constructor
   * @param {Object} fsExtra - ABS's fs-extra instance
   */
  constructor(Logger, modelsDir, Ffmpeg, fsExtra) {
    this.Logger = Logger
    this.modelsDir = modelsDir
    this.Ffmpeg = Ffmpeg
    this.fs = fsExtra
    /** @type {Object|null} Cached Whisper pipeline */
    this.pipeline = null
    /** @type {string|null} Model source for the cached pipeline */
    this.loadedModelSource = null
  }

  /**
   * Extract first N seconds of audio as 16kHz mono WAV (required by Whisper).
   * Uses ABS's bundled fluent-ffmpeg.
   * @param {string} audioFilePath - Path to source audio file
   * @param {number} durationSeconds - Seconds of audio to extract
   * @returns {Promise<string>} Path to temporary WAV file
   */
  async extractAudioSample(audioFilePath, durationSeconds = 60) {
    const tmpDir = os.tmpdir()
    const outputPath = Path.join(tmpDir, `abs-stt-${Date.now()}.wav`)

    return new Promise((resolve, reject) => {
      this.Ffmpeg(audioFilePath)
        .inputOptions([`-t ${durationSeconds}`])
        .outputOptions(['-acodec pcm_s16le', '-ar 16000', '-ac 1', '-f wav'])
        .output(outputPath)
        .on('end', () => resolve(outputPath))
        .on('error', (err) => reject(err))
        .run()
    })
  }

  /**
   * Load or reuse the Whisper ASR pipeline.
   * @huggingface/transformers is ESM-only, loaded via dynamic import.
   * @param {string} modelSource - HuggingFace model ID (e.g. "onnx-community/whisper-tiny.en")
   * @returns {Promise<Object>} The pipeline instance
   */
  async getPipeline(modelSource) {
    if (this.pipeline && this.loadedModelSource === modelSource) {
      return this.pipeline
    }

    this.Logger.info(`[STT] Loading Whisper model "${modelSource}"...`)

    // Dynamic import required because @huggingface/transformers is ESM-only
    const { pipeline } = await import('@huggingface/transformers')

    this.pipeline = await pipeline('automatic-speech-recognition', modelSource, {
      cache_dir: this.modelsDir,
      dtype: 'q4' // quantized for speed and lower memory
    })
    this.loadedModelSource = modelSource
    this.Logger.info(`[STT] Model "${modelSource}" loaded successfully`)
    return this.pipeline
  }

  /**
   * Transcribe a WAV file using the Whisper pipeline.
   * @param {string} wavPath - Path to 16kHz mono WAV file
   * @param {string} modelSource - HuggingFace model ID
   * @returns {Promise<string>} Transcribed text
   */
  async transcribe(wavPath, modelSource) {
    const pipe = await this.getPipeline(modelSource)
    const result = await pipe(wavPath)
    return result.text || ''
  }

  /**
   * Full pipeline: find first audio file -> extract sample -> transcribe -> cleanup.
   * @param {Object} book - Book model instance (must have audioFiles with metadata.path)
   * @param {string} modelSource - HuggingFace model ID
   * @param {number} durationSeconds - Seconds of audio to sample
   * @returns {Promise<string>} Transcribed text
   */
  async transcribeFromBook(book, modelSource, durationSeconds = 60) {
    if (!book.audioFiles || book.audioFiles.length === 0) {
      throw new Error('Book has no audio files')
    }

    const firstFile = book.audioFiles[0]
    const audioPath = firstFile.metadata?.path
    if (!audioPath) {
      throw new Error('Audio file path not available')
    }

    this.Logger.info(`[STT] Extracting ${durationSeconds}s audio sample from "${Path.basename(audioPath)}"`)
    const wavPath = await this.extractAudioSample(audioPath, durationSeconds)

    try {
      this.Logger.info(`[STT] Transcribing audio sample...`)
      const text = await this.transcribe(wavPath, modelSource)
      this.Logger.info(`[STT] Transcription complete: ${text.length} chars`)
      return text
    } finally {
      // Clean up temp WAV file
      try {
        await this.fs.remove(wavPath)
      } catch (e) {
        // Ignore cleanup errors
      }
    }
  }

  /**
   * Release the cached pipeline to free memory.
   */
  dispose() {
    if (this.pipeline) {
      this.pipeline = null
      this.loadedModelSource = null
      this.Logger.info('[STT] Pipeline disposed')
    }
  }
}

module.exports = SpeechToText
