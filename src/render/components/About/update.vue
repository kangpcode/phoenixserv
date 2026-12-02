<template>
  <el-dialog
    v-model="show"
    :title="I18nT('update.checkForUpdates')"
    width="620px"
    :destroy-on-close="true"
    class="host-edit new-project"
    @closed="onDialogClosed"
  >
    <template #default>
      <el-tabs v-model="activeMode" class="mb-2">
        <el-tab-pane label="Aplikasi Desktop" name="app">
          <div class="flex flex-col gap-3 text-sm">
            <template v-if="appVersion.check > 0">
              <div class="font-medium text-base">
                {{ I18nT('update.update-available-message') }}
              </div>
              <div class="flex flex-wrap items-center gap-2 text-xs opacity-85">
                <el-tag type="info" size="small">Terpasang: v{{ appVersion.app || '-' }}</el-tag>
                <span>→</span>
                <el-tag type="success" size="small">Terbaru: v{{ appVersion.online }}</el-tag>
                <el-tag v-if="appVersion.source" size="small" effect="plain">
                  {{ sourceLabel(appVersion.source) }}
                </el-tag>
              </div>
              <div
                v-if="appVersion.notes"
                class="p-3 rounded-lg bg-black/20 border border-white/10 text-xs leading-relaxed whitespace-pre-wrap max-h-40 overflow-y-auto"
              >
                {{ appVersion.notes }}
              </div>
              <div v-if="downloading || progress > 0" class="flex flex-col gap-1.5">
                <el-progress
                  :percentage="progress"
                  :status="progress === 100 ? 'success' : undefined"
                />
                <span v-if="downloadedFile" class="text-xs opacity-75 break-all">
                  File tersimpan: {{ downloadedFile }}
                </span>
                <div
                  v-if="linuxInstallHint"
                  class="flex items-center justify-between gap-2 p-2 rounded bg-black/20 border border-white/10 text-xs"
                >
                  <code class="break-all select-all">{{ linuxInstallHint }}</code>
                  <el-button size="small" @click="copyText(linuxInstallHint)">Salin</el-button>
                </div>
              </div>
              <el-alert v-if="downloadError" type="error" :closable="false" :title="downloadError" />
            </template>

            <template v-else-if="appVersion.error">
              <el-alert
                type="warning"
                :closable="false"
                title="Gagal memeriksa pembaruan aplikasi"
                :description="appVersion.error"
              />
              <div class="text-xs opacity-75">
                Versi terpasang saat ini: <strong>v{{ appVersion.app || '-' }}</strong>
              </div>
            </template>

            <template v-else>
              <el-result
                icon="success"
                :title="I18nT('update.update-not-available-message')"
                :sub-title="`PhoeniXServ v${appVersion.app || appVersion.online} sudah versi terbaru.`"
              />
            </template>
          </div>
        </el-tab-pane>

        <el-tab-pane label="Cloud Panel (phxserv-cloud)" name="cloud">
          <div class="flex flex-col gap-3 text-sm">
            <div class="flex items-center gap-2">
              <el-input
                v-model="cloudDirInput"
                size="small"
                placeholder="/opt/phxserv-cloud"
                clearable
              >
                <template #prepend>Direktori Cloud</template>
              </el-input>
              <el-button size="small" :loading="checkingCloud" @click="recheckCloud">
                Cek Ulang
              </el-button>
            </div>

            <div class="flex flex-wrap items-center gap-2 text-xs opacity-85">
              <el-tag :type="cloudVersion.installed ? 'success' : 'info'" size="small">
                {{
                  cloudVersion.installed
                    ? `Terpasang lokal: v${cloudVersion.current}`
                    : `Referensi lokal: v${cloudVersion.current} (VPS/Remote)`
                }}
              </el-tag>
              <span>→</span>
              <el-tag :type="cloudVersion.check > 0 ? 'warning' : 'success'" size="small">
                Terbaru: v{{ cloudVersion.online || cloudVersion.current }}
              </el-tag>
              <el-tag v-if="cloudVersion.source" size="small" effect="plain">
                {{ sourceLabel(cloudVersion.source) }}
              </el-tag>
            </div>

            <el-alert
              v-if="cloudVersion.error"
              type="warning"
              :closable="false"
              title="Gagal memeriksa pembaruan Cloud Panel"
              :description="cloudVersion.error"
            />
            <el-alert
              v-else-if="cloudVersion.check > 0"
              type="success"
              :closable="false"
              :title="`Update Cloud Panel tersedia: v${cloudVersion.online}`"
              :description="
                cloudVersion.installed
                  ? `Siap diperbarui langsung di ${cloudVersion.dir}.`
                  : 'Salin perintah one-shot di bawah untuk memperbarui server Cloud Panel Anda.'
              "
            />
            <el-alert
              v-else
              type="info"
              :closable="false"
              :title="`Cloud Panel v${cloudVersion.current} sudah versi terbaru`"
            />

            <div
              v-if="cloudVersion.notes"
              class="p-3 rounded-lg bg-black/20 border border-white/10 text-xs leading-relaxed whitespace-pre-wrap max-h-32 overflow-y-auto"
            >
              {{ cloudVersion.notes }}
            </div>

            <div class="flex flex-col gap-1.5 text-xs">
              <span class="opacity-75">Perintah One-Shot Update Cloud Panel:</span>
              <div
                class="flex items-center justify-between gap-2 p-2 rounded bg-black/20 border border-white/10"
              >
                <code class="break-all select-all">{{ cloudVersion.updateCmd }}</code>
                <el-button size="small" @click="copyText(cloudVersion.updateCmd)">Salin</el-button>
              </div>
              <span class="opacity-75 mt-1">Perintah Install Baru Cloud Panel:</span>
              <div
                class="flex items-center justify-between gap-2 p-2 rounded bg-black/20 border border-white/10"
              >
                <code class="break-all select-all">{{ cloudVersion.installCmd }}</code>
                <el-button size="small" @click="copyText(cloudVersion.installCmd)">Salin</el-button>
              </div>
            </div>

            <div
              v-if="cloudLogs"
              class="p-2 rounded bg-black/30 border border-white/10 text-xs font-mono whitespace-pre-wrap max-h-32 overflow-y-auto"
            >
              {{ cloudLogs }}
            </div>
            <el-alert v-if="cloudUpdateError" type="error" :closable="false" :title="cloudUpdateError" />
          </div>
        </el-tab-pane>
      </el-tabs>
    </template>

    <template #footer>
      <div class="dialog-footer flex flex-wrap justify-end gap-2">
        <template v-if="activeMode === 'app'">
          <el-button :loading="checkingApp" @click="recheckApp">Cek Ulang</el-button>
          <template v-if="appVersion.check > 0">
            <el-button :disabled="downloading" @click="skipVersion">Lewati Versi Ini</el-button>
            <el-button @click="openChangelog">{{ I18nT('update.view-update-log') }}</el-button>
            <el-button @click="openExternalDownload">Unduh di Browser</el-button>
            <el-button v-if="downloadedFile" type="success" @click="openDownloadedFolder">
              Buka Folder
            </el-button>
            <el-button
              type="primary"
              :loading="downloading"
              :disabled="downloading"
              @click="downloadAndInstall"
            >
              {{ I18nT('update.download-new-version') }}
            </el-button>
          </template>
          <template v-else>
            <el-button v-if="appVersion.error" @click="openExternalDownload">
              Buka GitHub Releases
            </el-button>
            <el-button type="primary" @click="show = false">{{ I18nT('base.confirm') }}</el-button>
          </template>
        </template>

        <template v-else>
          <el-button @click="openCloudChangelog">Changelog Cloud</el-button>
          <el-button
            v-if="cloudVersion.installed"
            type="primary"
            :loading="updatingCloud"
            :disabled="updatingCloud"
            @click="runCloudUpdate"
          >
            Update Cloud Panel Sekarang
          </el-button>
          <el-button type="primary" plain @click="show = false">
            {{ I18nT('base.confirm') }}
          </el-button>
        </template>
      </div>
    </template>
  </el-dialog>
</template>
<script lang="ts" setup>
  import { computed, ref } from 'vue'
  import { AsyncComponentSetup } from '@/util/AsyncComponent'
  import { I18nT } from '@lang/index'
  import { AppStore } from '@/store/app'
  import { clipboard, shell } from '@/util/NodeFn'
  import { MessageSuccess } from '@/util/Element'
  import {
    CLOUD_CHANGELOG_URL,
    PHOENIXSERV_CHANGELOG_URL,
    PHOENIXSERV_RELEASES_PAGE
  } from '@shared/AppUpdate'

  const { show, onClosed, onSubmit, closedFn } = AsyncComponentSetup()

  const appStore = AppStore()
  const activeMode = computed({
    get: () => appStore.updateDialogMode,
    set: (val: 'app' | 'cloud') => {
      appStore.updateDialogMode = val
    }
  })

  const appVersion = computed(() => appStore.appVersion)
  const checkingApp = computed(() => appStore.checkingUpdate)
  const downloading = computed(() => appStore.downloadingUpdate)
  const progress = computed(() => appStore.updateDownloadProgress)
  const downloadedFile = computed(() => appStore.updateDownloadedFile)
  const downloadError = computed(() => appStore.updateDownloadError)

  const cloudVersion = computed(() => appStore.cloudVersion)
  const checkingCloud = computed(() => appStore.checkingCloudUpdate)
  const updatingCloud = computed(() => appStore.updatingCloudPanel)
  const cloudLogs = computed(() => appStore.cloudUpdateLogs)
  const cloudUpdateError = computed(() => appStore.cloudUpdateError)
  const cloudDirInput = ref(appStore.cloudVersion.dir || '/opt/phxserv-cloud')

  const linuxInstallHint = computed(() => {
    const file = downloadedFile.value
    if (!file || !window.Server?.isLinux) return ''
    if (/\.deb$/i.test(file)) return `sudo apt install -y "${file}"`
    if (/\.rpm$/i.test(file)) return `sudo dnf install -y "${file}"`
    if (/\.appimage$/i.test(file)) return `chmod +x "${file}" && "${file}"`
    return ''
  })

  const sourceLabel = (source?: string) => {
    if (source === 'portal') return 'Portal Internal'
    if (source === 'github') return 'GitHub Releases'
    if (source === 'feed') return 'Changelog Feed'
    return 'Offline'
  }

  const copyText = (text: string) => {
    if (!text) return
    clipboard.writeText(text)
    MessageSuccess(I18nT('base.copySuccess') || 'Disalin')
  }

  const onDialogClosed = () => {
    appStore.updatePopupOpen = false
    closedFn()
  }

  const recheckApp = () => {
    appStore.checkUpdate(false)
  }

  const recheckCloud = () => {
    appStore.checkCloudUpdate(false, cloudDirInput.value)
  }

  const runCloudUpdate = () => {
    appStore.runCloudPanelUpdate(cloudDirInput.value)
  }

  const skipVersion = () => {
    appStore.skipUpdateVersion()
    show.value = false
  }

  const openChangelog = () => {
    shell.openExternal(
      appVersion.value.changelogUrl || appVersion.value.releaseUrl || PHOENIXSERV_CHANGELOG_URL
    )
  }

  const openCloudChangelog = () => {
    shell.openExternal(cloudVersion.value.changelogUrl || CLOUD_CHANGELOG_URL)
  }

  const openExternalDownload = () => {
    shell.openExternal(
      appVersion.value.url || appVersion.value.releaseUrl || PHOENIXSERV_RELEASES_PAGE
    )
  }

  const openDownloadedFolder = () => {
    if (downloadedFile.value) {
      shell.showItemInFolder(downloadedFile.value)
    }
  }

  const downloadAndInstall = () => {
    appStore.downloadAndInstallUpdate()
  }

  defineExpose({
    show,
    onSubmit,
    onClosed
  })
</script>
