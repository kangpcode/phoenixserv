<template>
  <div class="creator-panel">
    <el-card class="creator-card">
      <div class="creator-head">
        <div class="creator-avatar">
          <img :src="logo" alt="PhoeniXServ" />
        </div>
        <div class="creator-meta">
          <div class="creator-name">Dhafa Nazula Permadi</div>
          <div class="creator-handle">@kangpcode</div>
          <div class="creator-role">Creator &amp; maintainer of PhoeniXServ</div>
          <div class="creator-tagline">Powerful, native, built in Indonesia.</div>
        </div>
      </div>
      <el-descriptions :column="1" border class="mt-4">
        <el-descriptions-item label="Maintainer">Dhafa Nazula Permadi</el-descriptions-item>
        <el-descriptions-item label="Username">kangpcode</el-descriptions-item>
        <el-descriptions-item label="Project">PhoeniXServ {{ version }}</el-descriptions-item>
        <el-descriptions-item label="Origin">Indonesia</el-descriptions-item>
        <el-descriptions-item label="GitHub">
          <a href="javascript:" @click.prevent="open('https://github.com/kangpcode')">
            github.com/kangpcode
          </a>
        </el-descriptions-item>
        <el-descriptions-item label="Repository">
          <a href="javascript:" @click.prevent="open('https://github.com/kangpcode/phoenixserv')">
            github.com/kangpcode/phoenixserv
          </a>
        </el-descriptions-item>
        <el-descriptions-item label="Portal">
          <a href="javascript:" @click.prevent="open('https://portal-phxserv.vercel.app')">
            portal-phxserv.vercel.app
          </a>
        </el-descriptions-item>
        <el-descriptions-item label="License">
          BSD 3-Clause (Native PhoeniXServ Portal &amp; Licensing)
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card class="creator-card">
      <template #header>
        <span>Contributors</span>
      </template>
      <p class="creator-text">
        Contributors are read from the public GitHub repository so this list always matches the
        project history instead of a hand-written copy.
      </p>
      <div v-if="contributors.length" class="creator-contributors">
        <a
          v-for="item in contributors"
          :key="item.login"
          class="creator-contributor"
          href="javascript:"
          :title="`${item.login} · ${item.contributions} commits`"
          @click.prevent="open(item.html_url)"
        >
          <img :src="item.avatar_url" :alt="item.login" loading="lazy" />
          <span class="creator-contributor-name">{{ item.login }}</span>
        </a>
      </div>
      <p v-else class="creator-text creator-contributors-empty">
        {{ contributorsState }}
      </p>
      <div class="creator-actions">
        <el-button
          size="small"
          plain
          :loading="contributorsLoading"
          @click="loadContributors"
        >
          {{ I18nT('common.action.refresh') }}
        </el-button>
        <el-button
          size="small"
          plain
          @click="open('https://github.com/kangpcode/phoenixserv/graphs/contributors')"
        >
          Open contributor graph
        </el-button>
      </div>
    </el-card>

    <el-card class="creator-card">
      <template #header>
        <span>About this build</span>
      </template>
      <p class="creator-text">
        PhoeniXServ is a native, full-stack local development environment for Windows, macOS and
        Linux, crafted with a Liquid Glass interface and maintained by kangpcode in Indonesia.
      </p>
      <p class="creator-text">
        Branding, icons, packaging, Liquid Glass styling, runtime catalogs, auto-update engine, and
        the centralized Portal &amp; Cloud ecosystem are independently maintained for PhoeniXServ.
        The BSD 3-Clause license and copyright notices are shipped in the LICENSE and NOTICE files
        inside the application resources.
      </p>
      <p class="creator-text">
        Device licensing, plans (Community, Pro, Enterprise), and software catalogs are served
        natively by the PhoeniXServ Portal (
        <a href="javascript:" @click.prevent="open('https://portal-phxserv.vercel.app')">
          portal-phxserv.vercel.app
        </a>
        ), with documentation at
        <a
          href="javascript:"
          @click.prevent="open('https://kangpcode.github.io/phoenixserv/docs/license/')"
        >
          kangpcode.github.io/phoenixserv/docs/license/
        </a>
        .
      </p>
    </el-card>
  </div>
</template>

<script lang="ts" setup>
  import { onMounted, ref } from 'vue'
  import { I18nT } from '@lang/index'
  import { app, shell } from '@/util/NodeFn'
  import logo from '../../../../../build/icons/256x256.png'

  const version = ref(window.Server?.APPVersion || '')
  const open = (url: string) => shell.openExternal(url)

  type Contributor = {
    login: string
    avatar_url: string
    html_url: string
    contributions: number
  }

  // Contributors mirror the public GitHub history; no hand-written list that can
  // drift away from the repository. A failed request only reports its own state.
  const CONTRIBUTORS_API =
    'https://api.github.com/repos/kangpcode/phoenixserv/contributors?per_page=100'
  const contributors = ref<Contributor[]>([])
  const contributorsState = ref('Loading contributors from GitHub…')
  const contributorsLoading = ref(false)

  const loadContributors = async () => {
    contributorsLoading.value = true
    try {
      const res = await fetch(CONTRIBUTORS_API, {
        headers: { Accept: 'application/vnd.github+json' }
      })
      if (!res.ok) throw new Error(`GitHub responded ${res.status}`)
      const data = (await res.json()) as Contributor[]
      if (!Array.isArray(data)) throw new Error('Unexpected GitHub response')
      contributors.value = data
        .filter((item) => !!item?.login)
        .map((item) => ({
          login: item.login,
          avatar_url: `https://avatars.githubusercontent.com/${item.login}?s=96`,
          html_url: `https://github.com/${item.login}`,
          contributions: Number(item.contributions) || 0
        }))
      contributorsState.value = contributors.value.length
        ? ''
        : 'This repository has no published contributor yet.'
    } catch (error) {
      contributors.value = []
      contributorsState.value = `Contributors could not be loaded right now (${
        error instanceof Error ? error.message : String(error)
      }).`
    } finally {
      contributorsLoading.value = false
    }
  }

  onMounted(() => {
    void loadContributors()
    app
      .getVersion()
      .then((v: string) => {
        if (v) version.value = v
      })
      .catch(() => {})
  })
</script>

<style lang="scss" scoped>
  .creator-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 100%;
    padding-right: 4px;
    padding-bottom: 20px;
    user-select: text;
  }

  .creator-card {
    border-radius: 14px;
  }

  .creator-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 20px;
  }

  .creator-meta {
    min-width: 0;
    flex: 1 1 240px;
  }

  .creator-meta :deep(a),
  .creator-text a {
    color: var(--el-color-primary);
    text-decoration: none;
    word-break: break-all;

    &:hover {
      text-decoration: underline;
    }
  }

  .creator-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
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

  .creator-handle {
    margin-top: 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--el-color-primary);
  }

  .creator-role {
    margin-top: 2px;
    opacity: 0.75;
    font-size: 13px;
  }

  .creator-contributors {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }

  .creator-contributor {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px 4px 4px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 999px;
    color: inherit;
    text-decoration: none;
    transition:
      border-color 0.18s ease,
      background-color 0.18s ease;

    &:hover {
      border-color: var(--el-color-primary);
      background: var(--el-color-primary-light-9);
    }

    img {
      width: 24px;
      height: 24px;
      border-radius: 999px;
      display: block;
    }
  }

  .creator-contributor-name {
    font-size: 12px;
    font-weight: 500;
  }

  .creator-contributors-empty {
    opacity: 0.7;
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
    user-select: text;
  }

  :deep(.el-descriptions__content) {
    word-break: break-word;
    user-select: text;
  }

  @media (max-width: 640px) {
    .creator-avatar {
      width: 60px;
      height: 60px;
      border-radius: 16px;
    }

    .creator-name {
      font-size: 19px;
    }
  }

  .creator-text:last-child {
    margin-bottom: 0;
  }
</style>
