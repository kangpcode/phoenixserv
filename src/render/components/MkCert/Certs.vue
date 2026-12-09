<template>
  <el-card class="app-base-el-card">
    <template #header>
      <div class="w-full justify-between items-center flex overflow-hidden gap-4 h-[30px]">
        <div class="flex-shrink-0 items-center flex gap-2">
          <span>mkcert</span>
          <el-select v-model="bin" size="small" class="w-52">
            <template v-for="(item, _index) in versions" :key="_index">
              <el-option :label="item.bin" :value="item.bin"></el-option>
            </template>
          </el-select>
        </div>
        <div class="flex-1 items-center flex gap-2 justify-end overflow-hidden">
          <span class="font-bold truncate flex-shrink-0">{{ I18nT('mkcert.carootLabel') }}:</span>
          <span
            v-if="MkCertStore.caroot"
            class="truncate hover:text-yellow-500 cursor-pointer"
            @click.stop="shell.openPath(MkCertStore.caroot)"
            >{{ MkCertStore.caroot }}</span
          >
          <el-tag
            size="small"
            :type="MkCertStore.caInstalled ? 'success' : 'warning'"
            effect="light"
          >
            {{
              MkCertStore.caInstalled ? I18nT('mkcert.caInstalled') : I18nT('mkcert.caNotInstalled')
            }}
          </el-tag>
          <el-button
            :loading="MkCertStore.installing"
            type="primary"
            size="small"
            @click="doInstallCA"
          >
            {{ I18nT('mkcert.installCA') }}
          </el-button>
        </div>
      </div>
    </template>
    <template #default>
      <template v-if="MkCertStore.installing">
        <div class="w-full h-full overflow-hidden p-5">
          <div ref="xtermDom" class="w-full h-full overflow-hidden"></div>
        </div>
      </template>
      <template v-else>
        <el-scrollbar>
          <!-- No SSL hosts -->
          <el-empty v-if="sslHosts.length === 0" :description="I18nT('mkcert.noSSLHosts')" />

          <!-- SSL hosts list -->
          <template v-else>
            <div
              v-for="host in sslHosts"
              :key="host.id"
              class="mb-4 border rounded-lg p-4 dark:border-gray-600"
            >
              <div class="flex items-center justify-between mb-3 gap-2 flex-wrap">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="font-semibold text-base truncate">{{ host.name }}</span>
                  <el-tag size="small" :type="certProviderTagType(host)">
                    {{ certProviderLabel(host) }}
                  </el-tag>
                  <el-tag
                    v-if="inspectedFor(host)?.exists && inspectedFor(host)?.expired"
                    size="small"
                    type="danger"
                  >
                    Expired
                  </el-tag>
                </div>
                <div class="flex items-center gap-2 flex-shrink-0">
                  <el-button
                    type="success"
                    size="small"
                    :loading="MkCertStore.issuingHostId === host.id"
                    @click="doIssueLetsEncrypt(host)"
                  >
                    {{ I18nT('mkcert.issueLetsEncrypt') }}
                  </el-button>
                  <el-button
                    type="primary"
                    size="small"
                    :loading="MkCertStore.issuingHostId === host.id"
                    @click="doGenerate(host)"
                  >
                    {{ I18nT('mkcert.generateMkcert') }}
                  </el-button>
                </div>
              </div>

              <!-- Cert/Key paths & X.509 Issuer details -->
              <div class="text-xs text-gray-500 space-y-1">
                <div class="flex items-center">
                  <div class="font-bold w-[56px]">cert: </div>
                  <span
                    class="font-mono truncate cursor-pointer hover:text-yellow-500"
                    @click.stop="shell.showItemInFolder(host.ssl?.cert || certDefault(host))"
                    >{{ host.ssl?.cert || certDefault(host) }}</span
                  >
                </div>
                <div class="flex items-center">
                  <div class="font-bold w-[56px]">key: </div>
                  <span
                    class="font-mono truncate cursor-pointer hover:text-yellow-500"
                    @click.stop="shell.showItemInFolder(host.ssl?.key || keyDefault(host))"
                    >{{ host.ssl?.key || keyDefault(host) }}</span
                  >
                </div>
                <div
                  v-if="inspectedFor(host)?.exists"
                  class="flex items-center gap-4 pt-1 flex-wrap"
                >
                  <span>
                    <strong class="font-bold">{{ I18nT('mkcert.issuer') }}:</strong>
                    {{ inspectedFor(host)?.issuer }}
                  </span>
                  <span>
                    <strong class="font-bold">{{ I18nT('mkcert.expiresAt') }}:</strong>
                    {{ inspectedFor(host)?.validTo }} ({{ inspectedFor(host)?.daysRemaining }}d)
                  </span>
                </div>
              </div>
            </div>
          </template>
        </el-scrollbar>
      </template>
    </template>
    <template v-if="MkCertStore.installing" #footer>
      <template v-if="MkCertStore.installEnd">
        <el-button type="primary" @click.stop="MkCertStore.taskConfirm()">{{
          I18nT('base.confirm')
        }}</el-button>
      </template>
      <template v-else>
        <el-button @click.stop="MkCertStore.taskCancel()">{{ I18nT('base.cancel') }}</el-button>
      </template>
    </template>
  </el-card>
</template>

<script lang="ts" setup>
  import { computed, ref, watch } from 'vue'
  import { AppStore } from '@/store/app'
  import type { AppHost } from '@/store/app'
  import MkCertStore from '@/components/MkCert/MkCertStore'
  import { I18nT } from '@lang/index'
  import type { SoftInstalled } from '@shared/app'
  import { BrewStore } from '@/store/brew'
  import { ServiceActionStore } from '@/components/ServiceManager/EXT/store'
  import { shell } from '@/util/NodeFn'
  import { hostDefaultSSLCert } from '@/util/Host'
  import { defaultSSLProviderForHost } from '@shared/siteRuntime'

  ServiceActionStore.fetchPath()

  const bin = ref('')

  const xtermDom = ref<HTMLElement>()

  const appStore = AppStore()
  const brewStore = BrewStore()

  const versions = computed(() => {
    return brewStore.module('mkcert').installed
  })

  const currentVersion = computed(() => {
    if (!versions.value.length) {
      return null
    }
    let find: any
    if (ServiceActionStore.appPath.length) {
      find = versions.value.find((v) => ServiceActionStore.isInAppEnv(v))
      if (find) {
        return find
      }
    }
    if (ServiceActionStore.allPath.length) {
      find = versions.value.find((v) => ServiceActionStore.isInEnv(v))
      if (find) {
        return find
      }
    }
    return versions.value[0]
  })

  watch(
    currentVersion,
    (v: SoftInstalled | null) => {
      if (v) {
        MkCertStore.fetchCARoot(v)
        bin.value = v.bin
      } else {
        MkCertStore.fetchCARoot()
      }
    },
    {
      immediate: true
    }
  )

  const sslHosts = computed(() => {
    return appStore.hosts as AppHost[]
  })

  watch(
    () => sslHosts.value.map((h) => `${h.id}:${h.ssl?.cert ?? ''}`).join('|'),
    () => {
      MkCertStore.inspectHosts(sslHosts.value)
    },
    { immediate: true }
  )

  const inspectedFor = (host: AppHost) => MkCertStore.inspectedCerts[String(host.id)]

  const certProviderLabel = (host: AppHost) => {
    const info = inspectedFor(host)
    if (info?.exists) {
      if (info.provider === 'letsencrypt') {
        return info.isStaging ? "Let's Encrypt (Staging)" : "Let's Encrypt"
      }
      if (info.provider === 'mkcert') return 'mkcert CA'
      if (info.provider === 'phoenixserv-ca') return 'PhoeniXServ CA (Self-Signed)'
      return 'Custom Cert'
    }
    const targetProvider = host.sslProvider ?? defaultSSLProviderForHost(host)
    if (targetProvider === 'mkcert') return 'mkcert (Pending)'
    if (targetProvider === 'phoenixserv-ca') return 'PhoeniXServ CA (Pending)'
    return "Let's Encrypt (Default)"
  }

  const certProviderTagType = (host: AppHost) => {
    const info = inspectedFor(host)
    if (!info?.exists) return 'info'
    if (info.provider === 'letsencrypt') return 'success'
    if (info.provider === 'mkcert') return 'primary'
    if (info.provider === 'phoenixserv-ca') return 'warning'
    return 'info'
  }

  const doInstallCA = async () => {
    await MkCertStore.installCA(currentVersion.value?.bin || bin.value)
  }

  const certDefault = (host: AppHost) => hostDefaultSSLCert(host).cert

  const keyDefault = (host: AppHost) => hostDefaultSSLCert(host).key

  const doGenerate = (host: AppHost) => {
    MkCertStore.issueMkCertHost(host, currentVersion.value?.bin || bin.value)
  }

  const doIssueLetsEncrypt = (host: AppHost) => {
    MkCertStore.issueLetsEncryptHost(host)
  }
</script>
