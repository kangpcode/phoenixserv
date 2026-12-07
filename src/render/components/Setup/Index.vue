<template>
  <div class="soft-index-panel main-right-panel">
    <div class="mt-3 shrink-0 max-[960px]:pl-5">
      <div
        role="tablist"
        class="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--pxs-glass-border)] bg-[var(--pxs-glass-inner)] p-1 backdrop-blur-md shadow-[var(--pxs-glass-highlight)]"
      >
        <button
          v-for="item in tabs"
          :key="item.value"
          type="button"
          role="tab"
          :aria-selected="store.tab === item.value"
          class="cursor-pointer h-7 rounded-lg border-0 bg-transparent px-3 py-1 text-xs font-medium transition-all active:scale-[0.98]"
          :class="
            store.tab === item.value
              ? '!bg-[var(--el-color-primary)] !text-white shadow-[0_2px_10px_rgba(64,158,255,0.35)]'
              : 'text-[var(--el-text-color-primary)] opacity-70 hover:bg-[var(--el-color-primary-light-9)] hover:opacity-100'
          "
          @click="store.tab = item.value"
          >{{ item.label }}</button
        >
      </div>
    </div>
    <div class="main-block" :class="{ 'main-block-scroll': scrollableTab }">
      <Common v-if="store.tab === 'base'"></Common>
      <ModuleVM v-else-if="store.tab === 'module'" />
      <Plugins v-else-if="store.tab === 'plugins'" />
      <UIConfig v-else-if="store.tab === 'editor'"></UIConfig>
      <WebserverPorts v-else-if="store.tab === 'webserverPorts'" />
      <Licenses v-else-if="store.tab === 'licenses'" />
      <Creator v-else-if="store.tab === 'creator'" />
      <About v-else-if="store.tab === 'about'" />
    </div>
  </div>
</template>

<script lang="ts" setup>
  import { computed } from 'vue'
  import Common from './Common.vue'
  import UIConfig from './UIConfig/index.vue'
  import { I18nT } from '@lang/index'
  import { SetupStore } from '@/components/Setup/store'
  import Licenses from './Licenses/index.vue'
  import Creator from './Creator/index.vue'
  import About from './About/index.vue'
  import ModuleVM from './Module/index.vue'
  import Plugins from './Plugins/index.vue'
  import WebserverPorts from './WebserverPorts/index.vue'

  const store = SetupStore()

  // These pages are plain document layouts rather than fixed-height service
  // panels, so the block itself has to scroll instead of clipping them.
  const scrollableTab = computed(() => store.tab === 'about' || store.tab === 'creator')

  const tabs = computed(() => {
    return [
      {
        value: 'base',
        label: I18nT('base.setupBase')
      },
      {
        value: 'module',
        label: I18nT('setup.moduleTitle')
      },
      {
        value: 'editor',
        label: 'UI'
      },
      {
        value: 'licenses',
        label: I18nT('setup.Licenses')
      },
      {
        value: 'creator',
        label: I18nT('base.creator')
      },
      {
        value: 'about',
        label: I18nT('base.about')
      },
      {
        value: 'plugins',
        label: I18nT('setup.pluginsTitle')
      },
      {
        value: 'webserverPorts',
        label: I18nT('setup.webserverPorts')
      }
    ]
  })
</script>

<style lang="scss" scoped>
  .main-block.main-block-scroll {
    overflow-x: hidden !important;
    overflow-y: auto !important;
    scrollbar-gutter: stable;
  }
</style>
