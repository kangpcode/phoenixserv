<template>
  <div class="main reset-pass">
    <div class="plant-title flex items-center gap-1 mb-2">
      <span>{{ I18nT('setup.webserverPorts') }}</span>
      <el-popover placement="top" width="auto">
        <template #reference>
          <yb-icon :svg="import('@/svg/question.svg?raw')" width="12" height="12"></yb-icon>
        </template>
        <template #default>
          <span>{{ I18nT('setup.webserverPortsTips') }}</span>
        </template>
      </el-popover>
    </div>

    <div class="grid grid-cols-2 gap-4 max-w-3xl">
      <div v-for="server in servers" :key="server.key" class="border rounded p-3">
        <div class="font-medium mb-2">{{ server.label }}</div>
        <div class="flex items-center gap-2 mb-2">
          <label class="w-16 text-sm">HTTP</label>
          <el-input-number v-model="ports[server.http]" :min="1" :max="65535" size="small" />
        </div>
        <div class="flex items-center gap-2">
          <label class="w-16 text-sm">HTTPS</label>
          <el-input-number v-model="ports[server.https]" :min="1" :max="65535" size="small" />
        </div>
      </div>
    </div>

    <div class="mt-4 flex items-center gap-2">
      <el-button type="primary" :loading="saving" @click="save">
        Save
      </el-button>
      <el-button @click="resetDefaults">
        Reset to defaults
      </el-button>
    </div>
  </div>
</template>

<script lang="ts" setup>
  import { computed, reactive, ref } from 'vue'
  import { AppStore } from '@/store/app'
  import { I18nT } from '@lang/index'
  import { MessageError, MessageSuccess } from '@/util/Element'
  import { DEFAULT_WEBSERVER_PORTS, resolveWebserverPorts } from '@shared/webserverPorts'

  const store = AppStore()

  const servers = [
    { key: 'nginx', label: 'Nginx', http: 'nginx', https: 'nginx_ssl' },
    { key: 'apache', label: 'Apache', http: 'apache', https: 'apache_ssl' },
    { key: 'caddy', label: 'Caddy', http: 'caddy', https: 'caddy_ssl' },
    { key: 'frankenphp', label: 'FrankenPHP', http: 'frankenphp', https: 'frankenphp_ssl' }
  ]

  const ports = reactive<Record<string, number>>({ ...DEFAULT_WEBSERVER_PORTS })

  const syncFromStore = () => {
    const resolved = resolveWebserverPorts(store.config.setup?.webserverPorts)
    Object.assign(ports, resolved)
  }

  syncFromStore()

  const saving = ref(false)

  const hasDuplicates = computed(() => {
    const values = servers.flatMap((s) => [ports[s.http], ports[s.https]])
    return new Set(values).size !== values.length
  })

  const save = async () => {
    if (hasDuplicates.value) {
      MessageError('Duplicate port values are not allowed')
      return
    }
    saving.value = true
    try {
      store.config.setup.webserverPorts = { ...ports }
      await store.saveConfig()
      MessageSuccess(I18nT('base.success'))
    } catch (e) {
      MessageError(e instanceof Error ? e.message : 'Failed to save settings')
    } finally {
      saving.value = false
    }
  }

  const resetDefaults = () => {
    Object.assign(ports, DEFAULT_WEBSERVER_PORTS)
  }
</script>
