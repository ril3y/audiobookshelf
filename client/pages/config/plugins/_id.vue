<template>
  <div>
    <app-settings-content :header-text="plugin ? plugin.name : 'Plugin'">
      <template #header-items>
        <div class="flex-grow" />
        <ui-btn v-if="plugin" :color="plugin.isEnabled ? 'bg-red-600/80' : 'bg-success/80'" small @click="toggleEnabled">
          {{ plugin.isEnabled ? 'Disable' : 'Enable' }}
        </ui-btn>
      </template>

      <div v-if="loading" class="flex justify-center py-8">
        <ui-loading-indicator />
      </div>

      <div v-else-if="!plugin" class="p-4 text-gray-400">
        <p>Plugin not found.</p>
      </div>

      <div v-else class="p-4">
        <!-- Plugin Info -->
        <div class="mb-6">
          <div class="flex items-center gap-3 mb-2">
            <h3 class="text-lg font-semibold">{{ plugin.name }}</h3>
            <span class="text-xs text-gray-400">v{{ plugin.version }}</span>
            <span v-if="plugin.isLoaded" class="text-xs text-green-400 bg-green-400/10 px-2 py-0.5 rounded">Active</span>
            <span v-else-if="plugin.isEnabled" class="text-xs text-yellow-400 bg-yellow-400/10 px-2 py-0.5 rounded">Enabled (restart required)</span>
            <span v-else class="text-xs text-gray-500 bg-gray-500/10 px-2 py-0.5 rounded">Disabled</span>
          </div>
          <p v-if="plugin.manifest && plugin.manifest.description" class="text-sm text-gray-400">{{ plugin.manifest.description }}</p>
          <p v-if="plugin.manifest && plugin.manifest.author" class="text-xs text-gray-500 mt-1">By {{ plugin.manifest.author }}</p>
        </div>

        <!-- Event Subscriptions -->
        <div v-if="plugin.manifest && plugin.manifest.events" class="mb-6">
          <h4 class="text-sm font-semibold text-gray-300 mb-2">Event Subscriptions</h4>
          <div class="flex flex-wrap gap-1">
            <span v-for="event in allEvents" :key="event" class="text-xs bg-primary/50 text-gray-300 px-2 py-0.5 rounded">{{ event }}</span>
          </div>
        </div>

        <!-- Scheduled Tasks -->
        <div v-if="plugin.manifest && plugin.manifest.scheduledTasks && plugin.manifest.scheduledTasks.length" class="mb-6">
          <h4 class="text-sm font-semibold text-gray-300 mb-2">Scheduled Tasks</h4>
          <div v-for="task in plugin.manifest.scheduledTasks" :key="task.name" class="text-sm text-gray-400">
            <span class="font-mono">{{ task.name }}</span> - <span class="text-gray-500">{{ task.cronExpression }}</span>
          </div>
        </div>

        <!-- Plugin Config -->
        <div v-if="plugin.config && Object.keys(plugin.config).length" class="mb-6">
          <h4 class="text-sm font-semibold text-gray-300 mb-2">Configuration</h4>
          <div class="space-y-3">
            <div v-for="(value, key) in plugin.config" :key="key" class="flex items-center gap-3">
              <label class="text-sm text-gray-400 w-48">{{ configLabel(key) }}</label>
              <input v-if="typeof value === 'boolean'" type="checkbox" v-model="editConfig[key]" class="rounded" />
              <input v-else-if="typeof value === 'number'" type="number" v-model.number="editConfig[key]" class="bg-primary/50 border border-white/10 rounded px-2 py-1 text-sm w-48" />
              <select v-else-if="configSchema[key] && configSchema[key].type === 'select' && configSchema[key].options === 'models:speech-to-text'" v-model="editConfig[key]" class="bg-primary/50 border border-white/10 rounded px-2 py-1 text-sm w-56">
                <option v-if="!downloadedModels.length" value="" disabled>No models downloaded</option>
                <option v-for="m in downloadedModels" :key="m.id" :value="m.id">{{ m.name }}</option>
              </select>
              <input v-else type="text" v-model="editConfig[key]" class="bg-primary/50 border border-white/10 rounded px-2 py-1 text-sm w-full max-w-md" />
            </div>
            <div class="flex items-center gap-2">
              <ui-btn color="bg-primary" small @click="saveConfig" :loading="savingConfig">Save Configuration</ui-btn>
              <ui-btn v-if="hasOllamaConfig" color="bg-primary" small @click="testOllama" :loading="testingOllama">Test Ollama Connection</ui-btn>
              <span v-if="ollamaTestResult" class="text-xs" :class="ollamaTestResult.ok ? 'text-green-400' : 'text-red-400'">{{ ollamaTestResult.message }}</span>
            </div>
            <div v-if="hasSttConfig" class="flex items-center gap-2">
              <ui-btn color="bg-primary" small @click="testSttModel" :loading="testingStt">Verify STT Model</ui-btn>
              <span v-if="sttTestResult" class="text-xs" :class="sttTestResult.ok ? 'text-green-400' : 'text-red-400'">{{ sttTestResult.message }}</span>
            </div>
          </div>
        </div>

        <!-- Models -->
        <div v-if="models.length" class="mb-6">
          <h4 class="text-sm font-semibold text-gray-300 mb-2">Models</h4>
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-gray-500 text-xs border-b border-white/5">
                <th class="pb-1">Model</th>
                <th class="pb-1">Size</th>
                <th class="pb-1">Status</th>
                <th class="pb-1"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="model in models" :key="model.id" class="border-b border-white/5">
                <td class="py-2 text-gray-300">
                  {{ model.name }}
                  <span v-if="model.recommended" class="text-xs text-green-400 ml-1">(recommended)</span>
                </td>
                <td class="py-2 text-gray-500">{{ model.size }}</td>
                <td class="py-2">
                  <span v-if="model.downloaded" class="text-green-400 text-xs">Downloaded</span>
                  <span v-else class="text-gray-500 text-xs">Not downloaded</span>
                </td>
                <td class="py-2 text-right">
                  <ui-btn v-if="!model.downloaded" color="bg-primary" small @click="downloadModel(model)" :loading="downloadingModel === model.id">
                    Download
                  </ui-btn>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Plugin Actions -->
        <div v-if="plugin.manifest && visibleActions.length" class="mb-6">
          <h4 class="text-sm font-semibold text-gray-300 mb-2">Actions</h4>
          <div class="space-y-3">
            <div v-for="action in visibleActions" :key="action.name" class="flex items-end gap-2 flex-wrap">
              <template v-if="action.params && action.params.length">
                <div v-for="param in action.params" :key="param.name" class="flex flex-col">
                  <label class="text-xs text-gray-500 mb-0.5">{{ param.label || param.name }}</label>
                  <select v-if="param.type === 'libraryId'" v-model="actionParams[action.name + '.' + param.name]" class="bg-primary/50 border border-white/10 rounded px-2 py-1 text-sm w-56">
                    <option value="" disabled>Select a library</option>
                    <option v-for="lib in libraries" :key="lib.id" :value="lib.id">{{ lib.name }}</option>
                  </select>
                  <div v-else-if="param.type === 'libraryItemId'" class="relative">
                    <input type="text" v-model="itemSearchQuery[action.name + '.' + param.name]" @input="searchItems(action.name + '.' + param.name)" @focus="onItemSearchFocus(action.name + '.' + param.name)" @blur="onItemSearchBlur(action.name + '.' + param.name)" placeholder="Type to search books..." class="bg-primary/50 border border-white/10 rounded px-2 py-1 text-sm w-56" />
                    <div v-if="actionParams[action.name + '.' + param.name]" class="text-xs text-green-400 mt-0.5 flex items-center gap-1">
                      {{ selectedItemNames[action.name + '.' + param.name] }}
                      <button class="text-gray-500 hover:text-gray-300" @click.prevent="clearItemSelection(action.name + '.' + param.name)">&times;</button>
                    </div>
                    <div v-if="itemSearchResults[action.name + '.' + param.name] && itemSearchResults[action.name + '.' + param.name].length" class="absolute z-50 w-72 bg-bg border border-white/10 rounded shadow-lg mt-1 max-h-48 overflow-y-auto">
                      <div v-for="item in itemSearchResults[action.name + '.' + param.name]" :key="item.id" @mousedown.prevent="selectItem(action.name + '.' + param.name, item)" class="px-2 py-1.5 hover:bg-white/5 cursor-pointer text-sm">
                        <div class="text-gray-200 truncate">{{ item.title }}</div>
                        <div class="text-xs text-gray-500 truncate">{{ item.author }}</div>
                      </div>
                    </div>
                  </div>
                  <input v-else type="text" v-model="actionParams[action.name + '.' + param.name]" :placeholder="param.label || param.name" class="bg-primary/50 border border-white/10 rounded px-2 py-1 text-sm w-56" />
                </div>
              </template>
              <ui-btn color="bg-primary" small @click="executeAction(action)" :loading="executingAction === action.name">
                {{ action.label || action.name }}
              </ui-btn>
            </div>
          </div>
          <div v-if="actionResult" class="mt-4 p-3 bg-primary/30 border border-white/5 rounded text-sm">
            <h5 class="text-gray-300 font-semibold mb-1">Result</h5>
            <pre class="text-gray-400 text-xs whitespace-pre-wrap max-h-64 overflow-y-auto">{{ actionResultFormatted }}</pre>
          </div>
        </div>
      </div>
    </app-settings-content>
  </div>
</template>

<script>
export default {
  asyncData({ store, redirect }) {
    if (!store.getters['user/getIsAdminOrUp']) {
      redirect('/')
    }
  },
  data() {
    return {
      loading: true,
      plugin: null,
      editConfig: {},
      savingConfig: false,
      executingAction: null,
      actionParams: {},
      actionResult: null,
      libraries: [],
      testingOllama: false,
      ollamaTestResult: null,
      itemSearchQuery: {},
      itemSearchResults: {},
      selectedItemNames: {},
      itemSearchTimeout: null,
      models: [],
      downloadingModel: null,
      testingStt: false,
      sttTestResult: null
    }
  },
  computed: {
    allEvents() {
      if (!this.plugin?.manifest?.events) return []
      return [...(this.plugin.manifest.events.subscribe || []), ...(this.plugin.manifest.events.preHooks || [])]
    },
    actionResultFormatted() {
      if (!this.actionResult) return ''
      return typeof this.actionResult === 'string' ? this.actionResult : JSON.stringify(this.actionResult, null, 2)
    },
    hasOllamaConfig() {
      return this.plugin?.config && ('ollamaUrl' in this.plugin.config)
    },
    hasSttConfig() {
      return this.plugin?.config && ('enableSpeechToText' in this.plugin.config)
    },
    configSchema() {
      return this.plugin?.manifest?.configSchema || {}
    },
    downloadedModels() {
      return this.models.filter((m) => m.downloaded)
    },
    visibleActions() {
      if (!this.plugin?.manifest?.actions) return []
      const hidden = ['getModelStatus', 'downloadModel', 'verifySttModel']
      return this.plugin.manifest.actions.filter((a) => !hidden.includes(a.name))
    }
  },
  mounted() {
    this.loadPlugin().then(() => this.loadModels())
    this.loadLibraries()
  },
  methods: {
    async loadPlugin() {
      this.loading = true
      try {
        this.plugin = await this.$axios.$get(`/api/plugins/${this.$route.params.id}`)
        this.editConfig = { ...(this.plugin.config || {}) }
      } catch (error) {
        console.error('Failed to load plugin', error)
        this.$toast.error('Failed to load plugin')
      }
      this.loading = false
    },
    async loadLibraries() {
      try {
        const data = await this.$axios.$get('/api/libraries')
        this.libraries = data.libraries || []
      } catch (error) {
        console.error('Failed to load libraries', error)
      }
    },
    async toggleEnabled() {
      try {
        this.plugin = await this.$axios.$patch(`/api/plugins/${this.plugin.id}/enable`, {
          isEnabled: !this.plugin.isEnabled
        })
        this.$toast.success(this.plugin.isEnabled ? 'Plugin enabled' : 'Plugin disabled')
      } catch (error) {
        console.error('Failed to toggle plugin', error)
        this.$toast.error('Failed to toggle plugin')
      }
    },
    async saveConfig() {
      this.savingConfig = true
      try {
        this.plugin = await this.$axios.$patch(`/api/plugins/${this.plugin.id}/config`, this.editConfig)
        this.$toast.success('Configuration saved')
      } catch (error) {
        console.error('Failed to save config', error)
        this.$toast.error('Failed to save configuration')
      }
      this.savingConfig = false
    },
    async executeAction(action) {
      this.executingAction = action.name
      this.actionResult = null
      try {
        const data = { actionName: action.name }
        if (action.params) {
          for (const param of action.params) {
            const val = this.actionParams[action.name + '.' + param.name]
            if (param.required && !val) {
              this.$toast.error(`"${param.label || param.name}" is required`)
              this.executingAction = null
              return
            }
            if (val) data[param.name] = val
          }
        }
        const result = await this.$axios.$post(`/api/plugins/${this.plugin.id}/action`, data)
        this.actionResult = result.result
        this.$toast.success(result.result?.message || `Action "${action.name}" completed`)
      } catch (error) {
        console.error('Failed to execute action', error)
        this.actionResult = error.response?.data || { error: 'Action failed' }
        this.$toast.error(error.response?.data?.error || 'Action failed')
      }
      this.executingAction = null
    },
    async testOllama() {
      this.testingOllama = true
      this.ollamaTestResult = null
      try {
        const result = await this.$axios.$post(`/api/plugins/${this.plugin.id}/action`, { actionName: 'testOllamaConnection' })
        this.ollamaTestResult = result.result
      } catch (error) {
        this.ollamaTestResult = { ok: false, message: error.response?.data?.error || 'Connection failed' }
      }
      this.testingOllama = false
    },
    async testSttModel() {
      this.testingStt = true
      this.sttTestResult = null
      try {
        const result = await this.$axios.$post(`/api/plugins/${this.plugin.id}/action`, { actionName: 'verifySttModel' })
        this.sttTestResult = result.result
      } catch (error) {
        this.sttTestResult = { ok: false, message: error.response?.data?.error || 'Verification failed' }
      }
      this.testingStt = false
    },
    searchItems(paramKey) {
      clearTimeout(this.itemSearchTimeout)
      const query = this.itemSearchQuery[paramKey]
      if (!query || query.length < 2) {
        this.$set(this.itemSearchResults, paramKey, [])
        return
      }
      this.itemSearchTimeout = setTimeout(async () => {
        const results = []
        for (const lib of this.libraries) {
          try {
            const data = await this.$axios.$get(`/api/libraries/${lib.id}/search?q=${encodeURIComponent(query)}&limit=5`)
            if (data.book) {
              for (const item of data.book) {
                results.push({
                  id: item.libraryItem.id,
                  title: item.libraryItem.media?.metadata?.title || 'No Title',
                  author: item.libraryItem.media?.metadata?.authorName || 'Unknown'
                })
              }
            }
          } catch (e) {
            // skip failed library searches
          }
        }
        this.$set(this.itemSearchResults, paramKey, results)
      }, 300)
    },
    selectItem(paramKey, item) {
      this.$set(this.actionParams, paramKey, item.id)
      this.$set(this.selectedItemNames, paramKey, `${item.title} - ${item.author}`)
      this.$set(this.itemSearchResults, paramKey, [])
      this.$set(this.itemSearchQuery, paramKey, item.title)
    },
    clearItemSelection(paramKey) {
      this.$set(this.actionParams, paramKey, '')
      this.$set(this.selectedItemNames, paramKey, '')
      this.$set(this.itemSearchQuery, paramKey, '')
    },
    onItemSearchFocus(paramKey) {
      const query = this.itemSearchQuery[paramKey]
      if (query && query.length >= 2) {
        this.searchItems(paramKey)
      }
    },
    onItemSearchBlur(paramKey) {
      setTimeout(() => {
        this.$set(this.itemSearchResults, paramKey, [])
      }, 200)
    },
    async loadModels() {
      if (!this.plugin) return
      try {
        const result = await this.$axios.$post(`/api/plugins/${this.plugin.id}/action`, { actionName: 'getModelStatus' })
        this.models = result.result?.data || []
      } catch (error) {
        console.error('Failed to load models', error)
      }
    },
    async downloadModel(model) {
      this.downloadingModel = model.id
      try {
        await this.$axios.$post(`/api/plugins/${this.plugin.id}/action`, { actionName: 'downloadModel', modelId: model.id })
        this.$toast.success(`Model "${model.name}" downloaded`)
        await this.loadModels()
      } catch (error) {
        console.error('Failed to download model', error)
        this.$toast.error(error.response?.data?.error || 'Download failed')
      }
      this.downloadingModel = null
    },
    configLabel(key) {
      return this.configSchema[key]?.label || this.formatConfigKey(key)
    },
    formatConfigKey(key) {
      return key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase())
    }
  }
}
</script>
