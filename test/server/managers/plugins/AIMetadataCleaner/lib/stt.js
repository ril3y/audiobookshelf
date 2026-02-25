const os = require('os')
const Path = require('path')

/**
 * Speech-to-Text engine using @huggingface/transformers Whisper pipeline.
 * Extracts audio samples via ffmpeg and transcribes them locally.
 * Models must be explicitly downloaded before use.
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
   * Check if a model has been downloaded to the cache directory.
   * @huggingface/transformers (JS) stores models under {cache_dir}/{org}/{model}/
   * @param {string} modelSource - HuggingFace model ID (e.g. "onnx-community/whisper-tiny.en")
   * @returns {Promise<boolean>}
   */
  async isModelDownloaded(modelSource) {
    // JS transformers.js uses {cache_dir}/{org}/{model}/ format
    const modelCachePath = Path.join(this.modelsDir, modelSource)
    if (await this.fs.pathExists(modelCachePath)) {
      const entries = await this.fs.readdir(modelCachePath)
      return entries.length > 0
    }
    return false
  }

  /**
   * Explicitly download a model to the cache directory.
   * This triggers @huggingface/transformers to fetch and cache the model files.
   * @param {string} modelSource - HuggingFace model ID
   * @returns {Promise<void>}
   */
  async downloadModel(modelSource) {
    this.Logger.info(`[STT] Downloading model "${modelSource}" to ${this.modelsDir}...`)

    const { pipeline } = await import('@huggingface/transformers')

    // Creating the pipeline triggers the download
    const pipe = await pipeline('automatic-speech-recognition', modelSource, {
      cache_dir: this.modelsDir,
      dtype: 'q4'
    })

    // Dispose immediately — we only wanted to download, not keep it loaded
    if (pipe.dispose) pipe.dispose()
    this.Logger.info(`[STT] Model "${modelSource}" downloaded successfully`)
  }

  /**
   * Get download status for a list of models.
   * @param {Array<{id: string, source: string, name: string, size: string}>} modelDefs - Models from manifest
   * @returns {Promise<Array<Object>>} Models with downloaded status
   */
  async getModelStatus(modelDefs) {
    const results = []
    for (const model of modelDefs) {
      const downloaded = await this.isModelDownloaded(model.source)
      results.push({
        ...model,
        downloaded
      })
    }
    return results
  }

  /**
   * Resolve a file path for the current platform.
   * On Windows, translates Linux paths to WSL UNC paths so ffmpeg can access them.
   * @param {string} filePath
   * @returns {string}
   */
  resolveFilePath(filePath) {
    if (process.platform === 'win32' && filePath.startsWith('/')) {
      // Convert Linux path to WSL UNC path: /home/... -> \\wsl$\Ubuntu\home\...
      return `\\\\wsl$\\Ubuntu${filePath.replace(/\//g, '\\')}`
    }
    return filePath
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
    const resolvedPath = this.resolveFilePath(audioFilePath)

    return new Promise((resolve, reject) => {
      this.Ffmpeg(resolvedPath)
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
   * Refuses to run if the model has not been explicitly downloaded.
   * @param {string} modelSource - HuggingFace model ID (e.g. "onnx-community/whisper-tiny.en")
   * @returns {Promise<Object>} The pipeline instance
   */
  async getPipeline(modelSource) {
    if (this.pipeline && this.loadedModelSource === modelSource) {
      return this.pipeline
    }

    // Guard: refuse to auto-download
    const downloaded = await this.isModelDownloaded(modelSource)
    if (!downloaded) {
      throw new Error(`Model "${modelSource}" is not downloaded. Download it from the plugin settings page before enabling Speech-to-Text.`)
    }

    this.Logger.info(`[STT] Loading Whisper model "${modelSource}"...`)

    const { pipeline } = await import('@huggingface/transformers')

    this.pipeline = await pipeline('automatic-speech-recognition', modelSource, {
      cache_dir: this.modelsDir,
      dtype: 'q4'
    })
    this.loadedModelSource = modelSource
    this.Logger.info(`[STT] Model "${modelSource}" loaded successfully`)
    return this.pipeline
  }

  /**
   * Read a 16kHz mono 16-bit PCM WAV file and return Float32Array audio data.
   * Node.js has no AudioContext, so we parse the WAV manually.
   * @param {string} wavPath - Path to WAV file
   * @returns {Promise<Float32Array>}
   */
  async readWavAsFloat32(wavPath) {
    const buffer = await this.fs.readFile(wavPath)
    // WAV header: first 44 bytes (standard), PCM data starts after
    // Find 'data' chunk marker
    let dataOffset = 44
    for (let i = 12; i < buffer.length - 8; i++) {
      if (buffer[i] === 0x64 && buffer[i + 1] === 0x61 && buffer[i + 2] === 0x74 && buffer[i + 3] === 0x61) {
        dataOffset = i + 8 // skip 'data' + 4-byte size
        break
      }
    }
    const pcm16 = new Int16Array(buffer.buffer, buffer.byteOffset + dataOffset, Math.floor((buffer.length - dataOffset) / 2))
    const float32 = new Float32Array(pcm16.length)
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768.0
    }
    return float32
  }

  /**
   * Transcribe a WAV file using the Whisper pipeline.
   * Reads the WAV as raw audio data since Node.js has no AudioContext.
   * @param {string} wavPath - Path to 16kHz mono WAV file
   * @param {string} modelSource - HuggingFace model ID
   * @param {Object} [options] - Additional transcription options
   * @param {string} [options.initial_prompt] - Prompt to bias Whisper toward expected content
   * @returns {Promise<string>} Transcribed text
   */
  async transcribe(wavPath, modelSource, options = {}) {
    const pipe = await this.getPipeline(modelSource)
    const audioData = await this.readWavAsFloat32(wavPath)
    const pipeOptions = {
      chunk_length_s: 30,
      stride_length_s: 5
    }
    if (options.initial_prompt) {
      pipeOptions.initial_prompt = options.initial_prompt
    }
    const result = await pipe(audioData, pipeOptions)
    return result.text || ''
  }

  /**
   * Full pipeline: find first audio file -> extract sample -> transcribe -> cleanup.
   * @param {Object} book - Book model instance (must have audioFiles with metadata.path)
   * @param {string} modelSource - HuggingFace model ID
   * @param {number} durationSeconds - Seconds of audio to sample
   * @param {Object} [options] - Additional transcription options
   * @param {string} [options.initial_prompt] - Prompt to bias Whisper toward expected content
   * @returns {Promise<string>} Transcribed text
   */
  async transcribeFromBook(book, modelSource, durationSeconds = 60, options = {}) {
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
      this.Logger.info(`[STT] Transcribing audio sample...${options.initial_prompt ? ' (with initial prompt)' : ''}`)
      const text = await this.transcribe(wavPath, modelSource, options)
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
