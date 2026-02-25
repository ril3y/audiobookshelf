<template>
  <div class="w-full h-full overflow-y-auto overflow-x-hidden p-4">
    <div v-if="!pluginActions.length" class="text-gray-400 text-sm">
      <p>No plugin actions available for this item.</p>
    </div>

    <div v-for="pa in pluginActions" :key="pa.plugin.name + '.' + pa.action.name" class="mb-4">
      <div class="flex items-center gap-2 mb-2">
        <ui-btn color="bg-primary" small @click="runAction(pa)" :loading="runningAction === pa.key">
          {{ pa.action.label || pa.action.name }}
        </ui-btn>
        <span class="text-xs text-gray-500">{{ pa.plugin.name }}</span>
      </div>

      <!-- Verification result with apply button -->
      <div v-if="results[pa.key] && results[pa.key].data && results[pa.key].data.suggestedMetadata" class="p-3 bg-primary/30 border border-white/5 rounded text-sm space-y-3">
        <div class="flex items-center gap-2">
          <span v-if="results[pa.key].data.isCorrect" class="text-green-400 font-semibold">Metadata Correct</span>
          <span v-else class="text-yellow-400 font-semibold">Issues Found</span>
          <span class="text-xs text-gray-500">(Confidence: {{ results[pa.key].data.confidence }}%)</span>
        </div>

        <p v-if="results[pa.key].data.explanation" class="text-xs text-gray-400">{{ results[pa.key].data.explanation }}</p>

        <div v-if="results[pa.key].data.issues && results[pa.key].data.issues.length" class="text-xs text-yellow-400/80">
          <div v-for="(issue, idx) in results[pa.key].data.issues" :key="idx">- {{ issue }}</div>
        </div>

        <!-- Side-by-side comparison -->
        <div v-if="!results[pa.key].data.isCorrect" class="border border-white/10 rounded overflow-hidden">
          <table class="w-full text-xs">
            <thead>
              <tr class="bg-white/5">
                <th class="text-left p-1.5 text-gray-400 w-24">Field</th>
                <th class="text-left p-1.5 text-gray-400">Current</th>
                <th class="text-left p-1.5 text-gray-400">Suggested</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="field in comparisonFields(pa.key)" :key="field.key" :class="field.changed ? 'bg-yellow-400/5' : ''">
                <td class="p-1.5 text-gray-500 font-semibold">{{ field.label }}</td>
                <td class="p-1.5 text-gray-400">{{ field.current }}</td>
                <td class="p-1.5" :class="field.changed ? 'text-green-400' : 'text-gray-400'">{{ field.suggested }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <ui-btn v-if="!results[pa.key].data.isCorrect" color="bg-success/80" small @click="applyMetadata(pa.key)" :loading="applying === pa.key">
          Apply Suggested Metadata
        </ui-btn>
        <span v-if="applyResult[pa.key]" class="text-xs" :class="applyResult[pa.key].ok ? 'text-green-400' : 'text-red-400'">{{ applyResult[pa.key].message }}</span>
      </div>

      <!-- Generic result display -->
      <div v-else-if="results[pa.key]" class="p-3 bg-primary/30 border border-white/5 rounded text-sm">
        <div v-if="results[pa.key].error" class="text-red-400 text-xs">{{ results[pa.key].error }}</div>
        <pre v-else class="text-gray-400 text-xs whitespace-pre-wrap max-h-48 overflow-y-auto">{{ formatResult(results[pa.key]) }}</pre>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  props: {
    libraryItem: {
      type: Object,
      default: () => ({})
    }
  },
  data() {
    return {
      plugins: [],
      runningAction: null,
      results: {},
      applying: null,
      applyResult: {}
    }
  },
  computed: {
    pluginActions() {
      const actions = []
      for (const plugin of this.plugins) {
        if (!plugin.isLoaded || !plugin.manifest?.actions) continue
        for (const action of plugin.manifest.actions) {
          if (action.context === 'item') {
            actions.push({
              plugin,
              action,
              key: plugin.name + '.' + action.name
            })
          }
        }
      }
      return actions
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
        console.error('Failed to load plugins', error)
      }
    },
    async runAction(pa) {
      this.runningAction = pa.key
      this.$set(this.results, pa.key, null)
      this.$set(this.applyResult, pa.key, null)
      try {
        const data = { actionName: pa.action.name }
        if (pa.action.params) {
          for (const param of pa.action.params) {
            if (param.type === 'libraryItemId') {
              data[param.name] = this.libraryItem.id
            }
          }
        }
        const resp = await this.$axios.$post(`/api/plugins/${pa.plugin.id}/action`, data)
        this.$set(this.results, pa.key, resp.result)
        if (resp.result?.message) this.$toast.success(resp.result.message)
      } catch (error) {
        console.error('Plugin action failed', error)
        this.$set(this.results, pa.key, { error: error.response?.data?.error || 'Action failed' })
        this.$toast.error(error.response?.data?.error || 'Action failed')
      }
      this.runningAction = null
    },
    comparisonFields(key) {
      const result = this.results[key]
      if (!result?.data) return []
      const current = result.data.currentMetadata || {}
      const suggested = result.data.suggestedMetadata || {}
      const fields = []

      const add = (label, fieldKey, formatter) => {
        const cur = formatter ? formatter(current[fieldKey]) : (current[fieldKey] || '')
        const sug = formatter ? formatter(suggested[fieldKey]) : (suggested[fieldKey] || '')
        const curStr = Array.isArray(cur) ? cur.join(', ') : String(cur)
        const sugStr = Array.isArray(sug) ? sug.join(', ') : String(sug)
        fields.push({ key: fieldKey, label, current: curStr, suggested: sugStr, changed: curStr !== sugStr })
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
    async applyMetadata(key) {
      const result = this.results[key]
      if (!result?.data?.suggestedMetadata) return

      this.applying = key
      this.$set(this.applyResult, key, null)

      try {
        const suggested = result.data.suggestedMetadata
        const payload = {}

        if (suggested.title) payload.title = suggested.title
        if (suggested.subtitle) payload.subtitle = suggested.subtitle
        if (suggested.publishedYear) payload.publishedYear = suggested.publishedYear
        if (suggested.publisher) payload.publisher = suggested.publisher
        if (suggested.language) payload.language = suggested.language
        if (suggested.narrators && suggested.narrators.length) payload.narrators = suggested.narrators
        if (suggested.authors && suggested.authors.length) payload.authors = suggested.authors.map((name) => ({ name }))
        if (suggested.series && suggested.series.length) payload.series = suggested.series.map((s) => ({ name: s.name, sequence: s.sequence || '' }))

        await this.$axios.$patch(`/api/items/${this.libraryItem.id}/media`, payload)
        this.$set(this.applyResult, key, { ok: true, message: 'Metadata updated successfully' })
        this.$toast.success('Metadata updated')
      } catch (error) {
        console.error('Failed to apply metadata', error)
        this.$set(this.applyResult, key, { ok: false, message: error.response?.data?.error || 'Failed to apply' })
        this.$toast.error('Failed to apply metadata')
      }
      this.applying = null
    },
    formatResult(result) {
      if (!result) return ''
      return typeof result === 'string' ? result : JSON.stringify(result, null, 2)
    }
  }
}
</script>
