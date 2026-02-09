<template>
  <div>
    <app-settings-content header-text="Plugins">
      <template #header-items>
        <div class="flex-grow" />
      </template>

      <div v-if="!pluginsEnabled" class="p-4 text-gray-400">
        <p>Plugins are not enabled on this server. Set the <code class="bg-primary/50 px-1 rounded">ALLOW_PLUGINS=1</code> environment variable to enable plugins.</p>
      </div>

      <div v-else-if="loading" class="flex justify-center py-8">
        <ui-loading-indicator />
      </div>

      <div v-else-if="!plugins.length" class="p-4 text-gray-400">
        <p>No plugins installed. Place plugin folders in <code class="bg-primary/50 px-1 rounded">/metadata/plugins/</code> and restart the server.</p>
      </div>

      <div v-else class="py-2">
        <div v-for="plugin in plugins" :key="plugin.id" class="flex items-center px-4 py-3 border-b border-white/5 hover:bg-primary/20 cursor-pointer" @click="openPlugin(plugin)">
          <div class="flex-grow">
            <div class="flex items-center">
              <p class="text-base font-semibold">{{ plugin.name }}</p>
              <span class="text-xs text-gray-400 ml-2">v{{ plugin.version }}</span>
            </div>
            <p v-if="plugin.manifest && plugin.manifest.description" class="text-sm text-gray-400 mt-0.5">{{ plugin.manifest.description }}</p>
          </div>
          <div class="flex items-center gap-3">
            <span v-if="plugin.isLoaded" class="text-xs text-green-400 bg-green-400/10 px-2 py-0.5 rounded">Active</span>
            <span v-else-if="plugin.isEnabled" class="text-xs text-yellow-400 bg-yellow-400/10 px-2 py-0.5 rounded">Enabled</span>
            <span v-else class="text-xs text-gray-500 bg-gray-500/10 px-2 py-0.5 rounded">Disabled</span>
            <span class="material-symbols text-gray-400">chevron_right</span>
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
      plugins: []
    }
  },
  computed: {
    pluginsEnabled() {
      return this.$store.state.pluginsEnabled
    }
  },
  mounted() {
    if (this.pluginsEnabled) {
      this.loadPlugins()
    } else {
      this.loading = false
    }
  },
  methods: {
    async loadPlugins() {
      this.loading = true
      try {
        const response = await this.$axios.$get('/api/plugins')
        this.plugins = response.plugins || []
      } catch (error) {
        console.error('Failed to load plugins', error)
        this.$toast.error('Failed to load plugins')
      }
      this.loading = false
    },
    openPlugin(plugin) {
      this.$router.push(`/config/plugins/${plugin.id}`)
    }
  }
}
</script>
