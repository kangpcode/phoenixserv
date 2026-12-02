<template>
  <div class="plant-title">{{ $t('base.autoUpdate') }}</div>
  <div class="main reset-pass flex flex-wrap items-center gap-3">
    <el-switch v-model="autoCheck" @change="onToggle"></el-switch>
    <el-button size="small" :loading="checking" @click="checkNow">
      {{ I18nT('update.checkForUpdates') }}
    </el-button>
    <span class="text-xs opacity-70">
      Periksa pembaruan otomatis saat aplikasi dibuka melalui Portal PhoeniXServ &amp; GitHub
      Releases.
    </span>
  </div>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'
  import { AppStore } from '@/store/app'
  import { I18nT } from '@lang/index'

  const appStore = AppStore()
  const checking = computed(() => appStore.checkingUpdate)
  const autoCheck = computed({
    get: () => Boolean(appStore.config.setup?.autoCheck),
    set: (val: boolean) => {
      appStore.config.setup.autoCheck = val
    }
  })

  const onToggle = () => {
    appStore.saveConfig()
  }

  const checkNow = () => {
    appStore.checkUpdate(false)
  }
</script>
