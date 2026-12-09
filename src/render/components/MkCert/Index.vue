<template>
  <div class="soft-index-panel main-right-panel">
    <el-radio-group v-model="tab" class="mt-3">
      <template v-for="(item, _index) in tabs" :key="_index">
        <el-radio-button :label="item" :value="_index"></el-radio-button>
      </template>
    </el-radio-group>
    <div class="main-block">
      <Certs v-if="tab === 0" />
      <Setup v-else-if="tab === 1" @to-version-tab="tab = 2" />
      <Manager
        v-else-if="tab === 2"
        type-flag="mkcert"
        title="mkcert"
        :has-static="true"
        :show-port-lib="false"
        :show-brew-lib="true"
        url="https://github.com/FiloSottile/mkcert/releases"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
  import { onMounted, ref } from 'vue'
  import Certs from './Certs.vue'
  import Setup from './Setup.vue'
  import MkCertStore from './MkCertStore'
  import { I18nT } from '@lang/index'
  import Manager from '@/components/VersionManager/index.vue'

  const tab = ref(0)
  const tabs = [
    I18nT('mkcert.certificates'),
    I18nT('mkcert.setupTab'),
    I18nT('base.versionManager')
  ]

  onMounted(() => {
    void MkCertStore.load()
    MkCertStore.fetchCARoot()
  })
</script>
