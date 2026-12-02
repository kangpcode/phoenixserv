<template>
  <div class="creator-panel">
    <el-card class="creator-card">
      <div class="creator-head">
        <div class="creator-avatar">
          <img :src="logo" alt="PhoeniXServ" />
        </div>
        <div class="creator-meta">
          <div class="creator-name">kangpcode</div>
          <div class="creator-role">Creator &amp; maintainer of PhoeniXServ</div>
          <div class="creator-tagline">Powerfull asal Indonesia.</div>
        </div>
      </div>
      <el-descriptions :column="1" border class="mt-4">
        <el-descriptions-item label="Project">PhoeniXServ {{ version }}</el-descriptions-item>
        <el-descriptions-item label="Origin">Indonesia</el-descriptions-item>
        <el-descriptions-item label="Repository">
          <a href="javascript:" @click.prevent="open('https://github.com/kangpcode/phoenixserv')">
            github.com/kangpcode/phoenixserv
          </a>
        </el-descriptions-item>
        <el-descriptions-item label="Profile">
          <a href="javascript:" @click.prevent="open('https://github.com/kangpcode')">
            github.com/kangpcode
          </a>
        </el-descriptions-item>
        <el-descriptions-item label="Upstream">FlyEnv by Pengfei Xu (BSD 3-Clause)</el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card class="creator-card">
      <template #header>
        <span>About this build</span>
      </template>
      <p class="creator-text">
        PhoeniXServ is an independent, rebranded build of FlyEnv: native local development
        for Windows, macOS and Linux, with a Liquid Glass interface.
      </p>
      <p class="creator-text">
        Branding, icons, translations, packaging and the Liquid Glass theme are maintained
        by kangpcode. The upstream BSD 3-Clause license and copyright notice are preserved
        in the LICENSE and NOTICE files shipped with the application.
      </p>
      <p class="creator-text">
        License activation remains served by the upstream FlyEnv license service;
        PhoeniXServ does not issue its own license codes.
      </p>
    </el-card>
  </div>
</template>

<script lang="ts" setup>
  import { onMounted, ref } from 'vue'
  import { app, shell } from '@/util/NodeFn'
  import logo from '../../../../../build/icons/256x256.png'

  const version = ref('')
  const open = (url: string) => shell.openExternal(url)

  onMounted(() => {
    app.getVersion().then((v: string) => {
      version.value = v
    })
  })
</script>

<style lang="scss" scoped>
  .creator-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding-bottom: 20px;
  }

  .creator-card {
    border-radius: 14px;
  }

  .creator-head {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .creator-avatar {
    width: 76px;
    height: 76px;
    border-radius: 20px;
    overflow: hidden;
    flex: 0 0 auto;
    box-shadow: 0 8px 24px rgb(0 0 0 / 25%);

    img {
      width: 100%;
      height: 100%;
      display: block;
    }
  }

  .creator-name {
    font-size: 22px;
    font-weight: 600;
    line-height: 1.2;
  }

  .creator-role {
    margin-top: 2px;
    opacity: 0.75;
    font-size: 13px;
  }

  .creator-tagline {
    margin-top: 6px;
    font-size: 13px;
    font-weight: 500;
    color: var(--el-color-primary);
  }

  .creator-text {
    margin: 0 0 10px;
    font-size: 13px;
    line-height: 1.7;
    opacity: 0.85;
  }

  .creator-text:last-child {
    margin-bottom: 0;
  }
</style>
