<template>
  <div v-if="extensions.length" class="plugin-ext-point inline-flex items-center gap-1">
    <!-- Inline buttons -->
    <ui-btn v-for="ext in extensions" :key="ext.key" color="bg-bg" small :loading="runningAction === ext.key" @click.stop.prevent="runExtensionAction(ext)">
      <span v-if="ext.icon" class="material-symbols text-sm mr-1">{{ ext.icon }}</span>
      {{ ext.label }}
    </ui-btn>

    <!-- Results modal -->
    <modals-modal v-model="showModal" name="plugin-ext-results" :width="700" :height="550" :processing="isLoading" :z-index="60">
      <div class="w-full h-full bg-bg rounded-lg border border-black-300 overflow-hidden flex flex-col">
        <!-- Header -->
        <div class="flex items-center justify-between px-4 py-3 border-b border-white/5 relative z-20">
          <div class="flex items-center gap-3">
            <h3 class="text-base font-semibold text-white">{{ activeLabel }} Results</h3>
            <span v-if="activeResult && activeResult.staticAudit" class="text-xs px-1.5 py-0.5 rounded" :class="scoreClass(activeResult.staticAudit.score)">
              Score: {{ activeResult.staticAudit.score }}/100
            </span>
            <span v-if="activeResult && activeResult.verification && activeResult.verification.confidence != null" class="text-xs px-1.5 py-0.5 rounded" :class="activeResult.verification.isCorrect ? 'bg-green-400/10 text-green-400' : 'bg-yellow-400/10 text-yellow-400'">
              {{ activeResult.verification.isCorrect ? 'Correct' : 'Issues Found' }} ({{ activeResult.verification.confidence }}%)
            </span>
          </div>
          <button class="text-gray-400 hover:text-white transition-colors p-1 z-10" @click.stop="showModal = false" aria-label="Close">
            <span class="material-symbols text-xl">close</span>
          </button>
        </div>

        <!-- Scrollable body -->
        <div class="flex-1 overflow-y-auto p-4 space-y-4">

          <!-- Loading progress steps -->
          <div v-if="isLoading" class="space-y-3 py-4">
            <div v-for="(step, idx) in progressSteps" :key="idx" class="flex items-center gap-3">
              <div v-if="step.status === 'done'" class="w-5 h-5 rounded-full bg-green-500/20 flex items-center justify-center">
                <span class="material-symbols text-green-400 text-sm">check</span>
              </div>
              <div v-else-if="step.status === 'skipped'" class="w-5 h-5 rounded-full bg-gray-600/20 flex items-center justify-center">
                <span class="material-symbols text-gray-500 text-sm">remove</span>
              </div>
              <div v-else-if="step.status === 'failed'" class="w-5 h-5 rounded-full bg-red-500/20 flex items-center justify-center">
                <span class="material-symbols text-red-400 text-sm">close</span>
              </div>
              <div v-else-if="step.status === 'active'" class="w-5 h-5 rounded-full bg-yellow-500/20 flex items-center justify-center">
                <svg class="animate-spin h-3.5 w-3.5 text-yellow-400" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
                  <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
              </div>
              <div v-else class="w-5 h-5 rounded-full bg-gray-700 flex items-center justify-center">
                <span class="w-1.5 h-1.5 rounded-full bg-gray-500" />
              </div>
              <span class="text-sm" :class="step.status === 'active' ? 'text-yellow-400' : step.status === 'done' ? 'text-gray-300' : step.status === 'failed' ? 'text-red-400' : step.status === 'skipped' ? 'text-gray-500 line-through' : 'text-gray-600'">
                {{ step.label }}{{ step.status === 'skipped' ? ' (skipped)' : '' }}
              </span>
              <span v-if="step.status === 'active' && step.elapsed" class="text-xs text-gray-600">{{ step.elapsed }}s</span>
            </div>
          </div>

          <!-- Warnings -->
          <div v-if="activeResult && activeResult.warnings && activeResult.warnings.length" class="text-sm p-3 bg-yellow-400/10 border border-yellow-400/20 rounded space-y-1">
            <div v-for="(warn, idx) in activeResult.warnings" :key="'w-'+idx" class="flex items-start gap-2 text-yellow-400">
              <span class="material-symbols text-sm mt-0.5">warning</span>
              <span>{{ warn }}</span>
            </div>
          </div>

          <!-- Error -->
          <div v-if="activeResult && activeResult.error" class="text-red-400 text-sm p-3 bg-red-400/10 rounded">{{ activeResult.error }}</div>

          <!-- Static Audit Section -->
          <div v-if="activeResult && activeResult.staticAudit" class="space-y-2">
            <h4 class="text-sm font-semibold text-gray-300">Static Metadata Audit</h4>
            <div v-if="activeResult.staticAudit.issues && activeResult.staticAudit.issues.length" class="text-xs space-y-0.5">
              <div v-for="(issue, idx) in activeResult.staticAudit.issues" :key="'si-'+idx" class="flex items-start gap-2">
                <span class="shrink-0 mt-0.5" :class="issue.severity === 'critical' ? 'text-red-400' : issue.severity === 'warning' ? 'text-yellow-400' : 'text-blue-400'">&#9679;</span>
                <span class="text-gray-300"><span class="text-gray-500">{{ issue.field }}:</span> {{ issue.message }}</span>
              </div>
            </div>
            <p v-else class="text-xs text-green-400">No quality issues found.</p>
          </div>

          <!-- LLM Verification Section -->
          <div v-if="activeResult && activeResult.verification" class="space-y-2">
            <h4 class="text-sm font-semibold text-gray-300">AI Verification</h4>

            <p v-if="activeResult.verification.explanation" class="text-sm text-gray-400">{{ activeResult.verification.explanation }}</p>

            <div v-if="activeResult.verification.issues && activeResult.verification.issues.length" class="text-xs space-y-0.5">
              <div v-for="(issue, idx) in activeResult.verification.issues" :key="'vi-'+idx" class="text-yellow-400/90">- {{ issue }}</div>
            </div>

            <!-- Comparison table -->
            <div v-if="comparisonFields.length" class="border border-white/10 rounded overflow-hidden">
              <table class="w-full text-xs">
                <thead>
                  <tr class="bg-white/5">
                    <th class="text-left p-2 text-gray-400 w-24">Field</th>
                    <th class="text-left p-2 text-gray-400">Current</th>
                    <th class="text-left p-2 text-gray-400">Suggested</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="field in comparisonFields" :key="field.key" :class="field.changed ? 'bg-yellow-400/5' : ''">
                    <td class="p-2 text-gray-500 font-semibold">{{ field.label }}</td>
                    <td class="p-2 text-gray-400">{{ field.current }}</td>
                    <td class="p-2" :class="field.changed ? 'text-green-400' : 'text-gray-400'">{{ field.suggested }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Apply button -->
            <div v-if="!activeResult.verification.isCorrect && activeResult.verification.suggestedMetadata" class="flex items-center gap-2 pt-1">
              <ui-btn color="bg-success/80" small @click="applyMetadata(activeResult.verification)" :loading="applying">Apply Suggested Metadata</ui-btn>
              <span v-if="applyMsg" class="text-xs" :class="applyMsg.ok ? 'text-green-400' : 'text-red-400'">{{ applyMsg.message }}</span>
            </div>
          </div>

          <!-- Speech-to-Text Section (collapsible) -->
          <div v-if="activeResult && activeResult.verification" class="space-y-1">
            <button class="text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1" @click="showTranscription = !showTranscription">
              <span class="material-symbols text-sm">{{ showTranscription ? 'expand_less' : 'expand_more' }}</span>
              {{ showTranscription ? 'Hide' : 'Show' }} Speech-to-Text
              <span v-if="sttEnabled" class="ml-1" :class="sttTranscription ? 'text-green-400/60' : 'text-yellow-400/60'">({{ sttTranscription ? 'Available' : 'No data' }})</span>
              <span v-else class="ml-1 text-gray-600">(Disabled)</span>
            </button>
            <div v-if="showTranscription" class="text-xs bg-black/30 rounded p-3 space-y-2">
              <div>
                <span class="text-gray-500 font-semibold">STT Enabled:</span>
                <span class="ml-1" :class="sttEnabled ? 'text-green-400' : 'text-gray-500'">{{ sttEnabled ? 'Yes' : 'No' }}</span>
              </div>
              <div v-if="sttModelUsed">
                <span class="text-gray-500 font-semibold">Model:</span>
                <span class="text-gray-400 ml-1">{{ sttModelUsed }}</span>
              </div>
              <div v-if="sttTranscription">
                <span class="text-gray-500 font-semibold">Transcription:</span>
                <p class="text-gray-400 mt-1 whitespace-pre-wrap max-h-48 overflow-y-auto font-mono">{{ sttTranscription }}</p>
              </div>
              <div v-else-if="sttEnabled">
                <span class="text-gray-500">No transcription data returned.</span>
              </div>
            </div>
          </div>

          <!-- LLM Raw Response (collapsible) -->
          <div v-if="activeResult && llmRawResponse" class="space-y-1">
            <button class="text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1" @click="showRaw = !showRaw">
              <span class="material-symbols text-sm">{{ showRaw ? 'expand_less' : 'expand_more' }}</span>
              {{ showRaw ? 'Hide' : 'Show' }} LLM Raw Response
            </button>
            <pre v-if="showRaw" class="text-xs text-gray-500 bg-black/30 rounded p-3 whitespace-pre-wrap max-h-64 overflow-y-auto font-mono">{{ llmRawResponse }}</pre>
          </div>

          <!-- Input data (collapsible) -->
          <div v-if="activeResult && (activeResult.verification || activeResult.staticAudit)" class="space-y-1">
            <button class="text-xs text-gray-500 hover:text-gray-300 flex items-center gap-1" @click="showInput = !showInput">
              <span class="material-symbols text-sm">{{ showInput ? 'expand_less' : 'expand_more' }}</span>
              {{ showInput ? 'Hide' : 'Show' }} Input Data
            </button>
            <div v-if="showInput" class="text-xs bg-black/30 rounded p-3 space-y-2">
              <div v-if="folderInfo">
                <span class="text-gray-500 font-semibold">Folder:</span>
                <span class="text-gray-400 ml-1">{{ folderInfo.itemFolder }}</span>
              </div>
              <div v-if="folderInfo && folderInfo.audioFileNames && folderInfo.audioFileNames.length">
                <span class="text-gray-500 font-semibold">Audio Files:</span>
                <span class="text-gray-400 ml-1">{{ folderInfo.audioFileNames.join(', ') }}</span>
              </div>
              <div v-if="embeddedTags && Object.keys(embeddedTags).filter(k => embeddedTags[k]).length">
                <span class="text-gray-500 font-semibold">Embedded Tags:</span>
                <div v-for="(val, key) in embeddedTags" :key="key" class="ml-2 text-gray-400">
                  <template v-if="val">{{ key }}: {{ val }}</template>
                </div>
              </div>
            </div>
          </div>

          <!-- Generic fallback for non-verification results -->
          <div v-if="activeResult && activeResult.raw && !activeResult.verification && !activeResult.staticAudit" class="text-xs">
            <pre class="text-gray-400 whitespace-pre-wrap max-h-64 overflow-y-auto">{{ formatResult(activeResult.raw) }}</pre>
          </div>
        </div>
      </div>
    </modals-modal>
  </div>
</template>

<script>
export default {
  props: {
    name: {
      type: String,
      required: true
    },
    context: {
      type: Object,
      default: () => ({})
    }
  },
  data() {
    return {
      plugins: [],
      runningAction: null,
      activeResult: null,
      activeLabel: '',
      showModal: false,
      isLoading: false,
      applying: false,
      applyMsg: null,
      showRaw: false,
      showInput: false,
      showTranscription: false,
      currentStep: 0,
      failedSteps: new Set(),
      skippedSteps: new Set(),
      stepStartTime: 0,
      elapsedTimer: null,
      elapsedSeconds: 0
    }
  },
  watch: {
    showModal(newVal) {
      this.$store.commit('setInnerModalOpen', newVal)
    }
  },
  computed: {
    extensions() {
      const exts = []
      for (const plugin of this.plugins) {
        if (!plugin.isLoaded || !plugin.manifest?.extensions) continue
        for (const ext of plugin.manifest.extensions) {
          if (ext.point !== this.name) continue
          if (ext.mediaTypes && ext.mediaTypes.length && this.context.mediaType) {
            if (!ext.mediaTypes.includes(this.context.mediaType)) continue
          }
          exts.push({
            ...ext,
            pluginId: plugin.id,
            pluginName: plugin.name,
            key: plugin.name + '.' + ext.action
          })
        }
      }
      return exts
    },
    progressSteps() {
      const steps = [
        { label: 'Gathering metadata and file info' },
        { label: 'Extracting audio sample (STT)' },
        { label: 'Analyzing with AI model' },
        { label: 'Processing results' }
      ]
      return steps.map((s, idx) => {
        let status = 'pending'
        if (this.skippedSteps.has(idx)) status = 'skipped'
        else if (this.failedSteps.has(idx)) status = 'failed'
        else if (idx < this.currentStep) status = 'done'
        else if (idx === this.currentStep) status = 'active'
        return {
          ...s,
          status,
          elapsed: idx === this.currentStep ? this.elapsedSeconds : null
        }
      })
    },
    comparisonFields() {
      const v = this.activeResult?.verification
      if (!v?.suggestedMetadata) return []
      return this.buildComparisonFields(v.currentMetadata || {}, v.suggestedMetadata || {})
    },
    llmRawResponse() {
      if (!this.activeResult) return null
      return this.activeResult.verification?.llmRawResponse || this.activeResult.llmRawResponse || null
    },
    folderInfo() {
      return this.activeResult?.verification?.folderInfo || null
    },
    embeddedTags() {
      return this.activeResult?.verification?.embeddedTags || null
    },
    sttTranscription() {
      return this.activeResult?.verification?.transcription || null
    },
    sttEnabled() {
      return this.activeResult?.verification?.sttEnabled || false
    },
    sttModelUsed() {
      return this.activeResult?.verification?.sttModelUsed || null
    }
  },
  mounted() {
    this.loadPlugins()
  },
  beforeDestroy() {
    this.stopElapsedTimer()
  },
  methods: {
    async loadPlugins() {
      try {
        const data = await this.$axios.$get('/api/plugins')
        this.plugins = data.plugins || []
      } catch (error) {
        // Plugins API not available
      }
    },
    startElapsedTimer() {
      this.elapsedSeconds = 0
      this.stepStartTime = Date.now()
      this.elapsedTimer = setInterval(() => {
        this.elapsedSeconds = Math.round((Date.now() - this.stepStartTime) / 1000)
      }, 1000)
    },
    stopElapsedTimer() {
      if (this.elapsedTimer) {
        clearInterval(this.elapsedTimer)
        this.elapsedTimer = null
      }
    },
    advanceStep() {
      this.currentStep++
      this.stepStartTime = Date.now()
      this.elapsedSeconds = 0
    },
    async runExtensionAction(ext) {
      this.runningAction = ext.key
      this.activeResult = null
      this.activeLabel = ext.label || ext.action
      this.applyMsg = null
      this.showRaw = false
      this.showInput = false
      this.showTranscription = false
      this.isLoading = true
      this.currentStep = 0
      this.failedSteps = new Set()
      this.skippedSteps = new Set()
      this.showModal = true
      this.startElapsedTimer()

      // Simulate step progression based on typical timing
      // Step 0: Gathering metadata (fast, ~1s)
      // Step 1: STT extraction (~3-5s)
      // Step 2: AI analysis (~10-30s)
      // Step 3: Processing results (fast)
      const stepTimer1 = setTimeout(() => { if (this.isLoading) this.advanceStep() }, 1500)
      const stepTimer2 = setTimeout(() => { if (this.isLoading) this.advanceStep() }, 5000)

      try {
        const data = { actionName: ext.action }
        if (this.context.libraryItemId) data.libraryItemId = this.context.libraryItemId
        if (this.context.libraryId) data.libraryId = this.context.libraryId

        console.log(`[ExtensionPoint] Running ${ext.pluginName}.${ext.action}`, data)

        const resp = await this.$axios.$post(`/api/plugins/${ext.pluginId}/action`, data)
        const result = resp.result || {}

        console.log(`[ExtensionPoint] Result received:`, result)

        // Jump to final step
        this.currentStep = 3
        this.elapsedSeconds = 0

        this.activeResult = {
          extensionLabel: ext.label,
          staticAudit: result.data?.staticAudit || null,
          verification: result.data?.verification || null,
          warnings: result.data?.warnings || [],
          llmRawResponse: result.data?.llmRawResponse || null,
          raw: result,
          error: null,
          libraryItemId: result.data?.libraryItemId || this.context.libraryItemId
        }

        // Mark STT step as failed if there was an STT error
        const sttError = result.data?.verification?.sttError || result.data?.sttError
        const hasSTTWarning = (result.data?.warnings || []).some((w) => w.toLowerCase().includes('speech-to-text failed'))
        if (sttError || hasSTTWarning) {
          this.failedSteps.add(1)
          console.log(`[ExtensionPoint] STT failed:`, sttError || 'warning detected')
        } else if (result.data?.verification?.sttEnabled) {
          console.log(`[ExtensionPoint] STT ran, transcription length: ${result.data.verification.transcription?.length || 0}`)
        } else if (result.data?.verification && !result.data.verification.sttEnabled) {
          this.skippedSteps.add(1)
          console.log(`[ExtensionPoint] STT disabled, step skipped`)
        }

        if (result.message) this.$toast.success(result.message)
      } catch (error) {
        console.error('Plugin extension action failed', error)
        this.activeResult = {
          extensionLabel: ext.label,
          error: error.response?.data?.error || 'Action failed'
        }
        this.$toast.error(error.response?.data?.error || 'Action failed')
      }

      clearTimeout(stepTimer1)
      clearTimeout(stepTimer2)
      this.stopElapsedTimer()
      this.isLoading = false
      this.runningAction = null
    },
    buildComparisonFields(current, suggested) {
      const fields = []
      const add = (label, key, formatter) => {
        const cur = formatter ? formatter(current[key]) : (current[key] || '')
        const sug = formatter ? formatter(suggested[key]) : (suggested[key] || '')
        const curStr = Array.isArray(cur) ? cur.join(', ') : String(cur)
        const sugStr = Array.isArray(sug) ? sug.join(', ') : String(sug)
        if (curStr || sugStr) {
          fields.push({ key, label, current: curStr, suggested: sugStr, changed: curStr !== sugStr })
        }
      }
      add('Title', 'title')
      add('Subtitle', 'subtitle')
      add('Authors', 'authors', (v) => Array.isArray(v) ? v : [v].filter(Boolean))
      add('Narrators', 'narrators', (v) => Array.isArray(v) ? v : [v].filter(Boolean))
      add('Series', 'series', (v) => {
        if (!v || !Array.isArray(v)) return ''
        return v.map((s) => s.name + (s.sequence ? ` #${s.sequence}` : '')).join(', ')
      })
      add('Year', 'publishedYear')
      add('Publisher', 'publisher')
      add('Language', 'language')
      return fields
    },
    async applyMetadata(verification) {
      const suggested = verification?.suggestedMetadata
      if (!suggested) return
      this.applying = true
      this.applyMsg = null
      try {
        const payload = {}
        if (suggested.title) payload.title = suggested.title
        if (suggested.subtitle) payload.subtitle = suggested.subtitle
        if (suggested.publishedYear) payload.publishedYear = suggested.publishedYear
        if (suggested.publisher) payload.publisher = suggested.publisher
        if (suggested.language) payload.language = suggested.language
        if (suggested.narrators && suggested.narrators.length) payload.narrators = suggested.narrators
        if (suggested.authors && suggested.authors.length) payload.authors = suggested.authors.map((name) => ({ name }))
        if (suggested.series && suggested.series.length) payload.series = suggested.series.map((s) => ({ name: s.name, sequence: s.sequence || '' }))

        const itemId = this.activeResult?.libraryItemId || this.context.libraryItemId
        await this.$axios.$patch(`/api/items/${itemId}/media`, payload)
        this.applyMsg = { ok: true, message: 'Metadata updated successfully' }
        this.$toast.success('Metadata updated')
      } catch (error) {
        console.error('Failed to apply metadata', error)
        this.applyMsg = { ok: false, message: error.response?.data?.error || 'Failed to apply' }
        this.$toast.error('Failed to apply metadata')
      }
      this.applying = false
    },
    scoreClass(score) {
      if (score >= 80) return 'bg-green-400/10 text-green-400'
      if (score >= 50) return 'bg-yellow-400/10 text-yellow-400'
      return 'bg-red-400/10 text-red-400'
    },
    formatResult(result) {
      if (!result) return ''
      return typeof result === 'string' ? result : JSON.stringify(result, null, 2)
    }
  }
}
</script>
