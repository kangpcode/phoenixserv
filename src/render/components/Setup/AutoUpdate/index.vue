<template>
  <div class="plant-title">{{ $t('base.autoUpdate') }}</div>
  <div class="main reset-pass flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <el-switch v-model="autoCheck" @change="onToggle"></el-switch>
      <el-button size="small" type="primary" plain :loading="checking" @click="checkNow">
        Cek Update Aplikasi
      </el-button>
      <el-button
        size="small"
        type="warning"
        plain
        :loading="checkingCloud"
        @click="checkCloudNow"
      >
        Cek Update Cloud Panel
      </el-button>
    </div>
    <span class="text-xs opacity-70">
      Periksa pembaruan aplikasi desktop &amp; Cloud Panel melalui Portal PhoeniXServ dan GitHub
      Releases.
    </span>
  </div>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'
  import { AppStore } from '@/store/app'

  const appStore = AppStore()
  const checking = computed(() => appStore.checkingUpdate)
  const checkingCloud = computed(() => appStore.checkingCloudUpdate)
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

  const checkCloudNow = () => {
    appStore.checkCloudUpdate(false)
  }
</script>
