<template>
  <div class="plant-title">{{ $t('base.autoUpdate') }}</div>
  <div class="main reset-pass flex items-center gap-3">
    <el-switch :model-value="false" disabled></el-switch>
    <span class="text-xs opacity-60">
      Disabled in the PhoeniXServ fork — updates are published on the PhoeniXServ GitHub repo.
    </span>
  </div>
</template>

<script lang="ts" setup></script>
