<template>
  <div v-if="extensions.length" class="plugin-ext-point inline-flex items-center gap-1">
    <!-- Inline buttons -->
    <ui-btn v-for="ext in extensions" :key="ext.key" color="bg-bg" small :loading="runningAction === ext.key" @click.stop.prevent="runExtensionAction(ext)">
      <span v-if="ext.icon" class="material-symbols text-sm mr-1">{{ ext.icon }}</span>
      {{ ext.label }}
    </ui-btn>

    <!-- Results modal -->
    <modals-modal v-model="showModal" name="plugin-ext-results" :width="700" :height="550">
      <div class="w-full h-full bg-bg rounded-lg border border-black-300 overflow-hidden flex flex-col">
        <!-- Header -->
        <div class="flex items-center justify-between px-4 py-3 border-b border-white/5">
          <div class="flex items-center gap-3">
            <h3 class="text-base font-semibold text-white">{{ activeResult ? activeResult.extensionLabel : '' }} Results</h3>
            <span v-if="activeResult && activeResult.staticAudit" class="text-xs px-1.5 py-0.5 rounded" :class="scoreClass(activeResult.staticAudit.score)">
              Score: {{ activeResult.staticAudit.score }}/100
            </span>
            <span v-if="activeResult && activeResult.verification && activeResult.verification.confidence != null" class="text-xs px-1.5 py-0.5 rounded" :class="activeResult.verification.isCorrect ? 'bg-green-400/10 text-green-400' : 'bg-yellow-400/10 text-yellow-400'">
              {{ activeResult.verification.isCorrect ? 'Correct' : 'Issues Found' }} ({{ activeResult.verification.confidence }}%)
            </span>
          </div>
          <button class="text-gray-400 hover:text-white" @click="showModal = false">&times;</button>
        </div>

        <!-- Scrollable body -->
        <div class="flex-1 overflow-y-auto p-4 space-y-4">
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
      showModal: false,
      applying: false,
      applyMsg: null,
      showRaw: false,
      showInput: false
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
    }
  },
  mounted() {
    this.loadPlugins()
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
    async runExtensionAction(ext) {
      this.runningAction = ext.key
      this.activeResult = null
      this.applyMsg = null
      this.showRaw = false
      this.showInput = false
      this.showModal = true

      try {
        const data = { actionName: ext.action }
        if (this.context.libraryItemId) data.libraryItemId = this.context.libraryItemId
        if (this.context.libraryId) data.libraryId = this.context.libraryId

        const resp = await this.$axios.$post(`/api/plugins/${ext.pluginId}/action`, data)
        const result = resp.result || {}

        this.activeResult = {
          extensionLabel: ext.label,
          staticAudit: result.data?.staticAudit || null,
          verification: result.data?.verification || null,
          llmRawResponse: result.data?.llmRawResponse || null,
          raw: result,
          error: null,
          libraryItemId: result.data?.libraryItemId || this.context.libraryItemId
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
