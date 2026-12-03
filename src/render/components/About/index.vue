<template>
  <el-card class="about-card">
    <div class="about-hero">
      <div class="about-icon" @click.stop="onIconClick">
        <img :src="logo" alt="PhoeniXServ" />
      </div>
      <div class="about-heading">
        <div class="about-title">
          PhoeniXServ
          <span class="about-version">v{{ version }}</span>
        </div>
        <div class="about-tagline">Powerful, native, built in Indonesia by kangpcode</div>
        <div class="about-sub">Native local development environment · Windows · macOS · Linux</div>
      </div>
    </div>

    <div class="about-actions">
      <el-button
        type="primary"
        size="small"
        @click.stop="openUrl('https://github.com/kangpcode/phoenixserv')"
      >
        Repository
      </el-button>
      <el-button size="small" @click.stop="toCreator">Creator</el-button>
      <el-button
        size="small"
        type="primary"
        plain
        :loading="checkingUpdate"
        @click.stop="checkUpdate"
      >
        Cek Update Aplikasi
      </el-button>
      <el-button
        size="small"
        type="warning"
        plain
        :loading="checkingCloudUpdate"
        @click.stop="checkCloudUpdate"
      >
        Cek Update Cloud Panel
      </el-button>
    </div>

    <el-descriptions :column="1" border class="about-info">
      <el-descriptions-item label="Maintainer">
        Dhafa Nazula Permadi · kangpcode · Indonesia
      </el-descriptions-item>
      <el-descriptions-item label="License">
        BSD 3-Clause — modifications © 2026 kangpcode
      </el-descriptions-item>
      <el-descriptions-item label="License &amp; Docs">
        Native · https://kangpcode.github.io/phoenixserv/docs/license/
      </el-descriptions-item>
      <el-descriptions-item label="Portal &amp; Activation">
        Centralized via PhoeniXServ Portal (https://portal-phxserv.vercel.app).
      </el-descriptions-item>
    </el-descriptions>

    <div class="about-links">
      <div>{{ $t('feedback.about.thanks') }}</div>
      <div>{{ $t('feedback.about.starSponsor') }}</div>
      <div>
        {{ $t('feedback.about.github') }}
        <a href="javascript:" @click.prevent="openUrl('https://github.com/kangpcode/phoenixserv')">
          https://github.com/kangpcode/phoenixserv
        </a>
      </div>
      <div>
        License &amp; activation docs:
        <a
          href="javascript:"
          @click.prevent="openUrl('https://kangpcode.github.io/phoenixserv/docs/license/')"
        >
          https://kangpcode.github.io/phoenixserv/docs/license/
        </a>
      </div>
    </div>

    <div class="about-feedback">
      <span>{{ $t('feedback.anythingToSay') }}</span>
      <el-button type="primary" size="small" @click.stop="toFeedback">
        {{ $t('feedback.sendMessage') }}
      </el-button>
    </div>
  </el-card>
</template>

<script setup lang="ts">
  import { computed, getCurrentInstance, ref, onMounted } from 'vue'
  import Router from '@/router'
  import { AppStore } from '@/store/app'
  import { AsyncComponentShow } from '@/util/AsyncComponent'
  import { app, shell } from '@/util/NodeFn'
  import IPC from '@/util/IPC'
  import { SetupStore } from '@/components/Setup/store'
  import logo from '../../../../build/icons/256x256.png'

  const version = ref(window.Server?.APPVersion || '')
  const appStore = AppStore()
  const setupStore = SetupStore()

  const openUrl = (url: string) => shell.openExternal(url)

  const closeDialog = () => {
    // The page is also mounted inside a Base.Dialog; that dialog publishes a
    // callback on the root instance so embedded pages can close themselves.
    const proxy: any = getCurrentInstance()?.proxy
    proxy?.callback?.(undefined)
  }

  const toCreator = () => {
    setupStore.tab = 'creator'
    appStore.currentPage = '/setup'
    Router.push('/setup').catch(() => {})
    closeDialog()
  }

  const checkingUpdate = computed(() => appStore.checkingUpdate)
  const checkingCloudUpdate = computed(() => appStore.checkingCloudUpdate)
  const checkUpdate = () => {
    appStore.checkUpdate(false)
  }
  const checkCloudUpdate = () => {
    appStore.checkCloudUpdate(false)
  }

  const toFeedback = () => {
    import('@/components/Feedback/index.vue').then((res) => {
      AsyncComponentShow(res.default).then()
    })
  }

  let times = 0
  let timer: any
  const onIconClick = () => {
    clearTimeout(timer)
    times += 1
    if (times === 5) {
      times = 0
      IPC.send('application:open-dev-window').then((key) => {
        IPC.off(key)
      })
    }
    timer = setTimeout(() => {
      times = 0
    }, 800)
  }

  onMounted(() => {
    app
      .getVersion()
      .then((v: string) => {
        if (v) version.value = v
      })
      .catch(() => {})
  })
</script>

<style lang="scss" scoped>
  .about-card {
    border-radius: 14px;
    user-select: text;

    :deep(.el-card__body) {
      padding: 18px 20px;
    }
  }

  .about-hero {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 20px;
    padding: 4px 4px 16px;
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .about-heading {
    min-width: 0;
    flex: 1 1 260px;
  }

  .about-icon {
    width: 84px;
    height: 84px;
    flex: 0 0 auto;
    cursor: pointer;
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 10px 28px rgb(0 0 0 / 28%);

    img {
      display: block;
      width: 100%;
      height: 100%;
    }
  }

  .about-title {
    display: flex;
    align-items: baseline;
    gap: 10px;
    font-size: 26px;
    font-weight: 600;
    line-height: 1.2;
  }

  .about-version {
    font-size: 12px;
    font-weight: 500;
    padding: 2px 8px;
    border-radius: 999px;
    color: var(--el-color-primary);
    background: var(--el-color-primary-light-9);
  }

  .about-tagline {
    margin-top: 6px;
    font-size: 14px;
    font-weight: 500;
    color: var(--el-color-primary);
  }

  .about-sub {
    margin-top: 4px;
    font-size: 12px;
    opacity: 0.65;
  }

  .about-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 16px 4px;
  }

  .about-info {
    margin: 0 0 16px;

    :deep(.el-descriptions__content) {
      word-break: break-word;
      user-select: text;
    }
  }

  .about-links {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 4px 16px;
    font-size: 13px;
    line-height: 1.6;

    a {
      color: var(--el-color-primary);
      text-decoration: none;
      word-break: break-all;

      &:hover {
        text-decoration: underline;
      }
    }
  }

  @media (max-width: 640px) {
    .about-icon {
      width: 64px;
      height: 64px;
      border-radius: 16px;
    }

    .about-title {
      font-size: 22px;
    }
  }

  .about-feedback {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--el-border-color-lighter);
  }
</style>
