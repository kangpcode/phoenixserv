<template>
  <el-dialog
    v-model="show"
    :title="I18nT('update.checkForUpdates')"
    width="560px"
    :destroy-on-close="true"
    class="host-edit new-project"
    @closed="onDialogClosed"
  >
    <template #default>
      <div class="flex flex-col gap-3 text-sm">
        <template v-if="appVersion.check > 0">
          <div class="font-medium text-base">
            {{ I18nT('update.update-available-message') }}
          </div>
          <div class="flex items-center gap-2 text-xs opacity-80">
            <el-tag type="info" size="small">Terpasang: v{{ appVersion.app || '-' }}</el-tag>
            <span>→</span>
            <el-tag type="success" size="small">Terbaru: v{{ appVersion.online }}</el-tag>
            <el-tag v-if="appVersion.source" size="small" effect="plain">
              {{ appVersion.source === 'portal' ? 'Portal Internal' : 'GitHub Releases' }}
            </el-tag>
          </div>
          <div
            v-if="appVersion.notes"
            class="p-3 rounded-lg bg-black/20 border border-white/10 text-xs leading-relaxed whitespace-pre-wrap max-h-40 overflow-y-auto"
          >
            {{ appVersion.notes }}
          </div>
          <div v-if="downloading || progress > 0" class="flex flex-col gap-1">
            <el-progress
              :percentage="progress"
              :status="progress === 100 ? 'success' : undefined"
            />
            <span v-if="downloadedFile" class="text-xs opacity-75 break-all">
              File tersimpan: {{ downloadedFile }}
            </span>
          </div>
          <el-alert v-if="downloadError" type="error" :closable="false" :title="downloadError" />
        </template>

        <template v-else-if="appVersion.error">
          <el-alert
            type="warning"
            :closable="false"
            title="Gagal memeriksa pembaruan"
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
    </template>
    <template #footer>
      <div class="dialog-footer flex flex-wrap justify-end gap-2">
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
          <el-button v-if="appVersion.error" @click="openChangelog">Buka GitHub Releases</el-button>
          <el-button type="primary" @click="show = false">{{ I18nT('base.confirm') }}</el-button>
        </template>
      </div>
    </template>
  </el-dialog>
</template>
<script lang="ts" setup>
  import { computed } from 'vue'
  import { AsyncComponentSetup } from '@/util/AsyncComponent'
  import { I18nT } from '@lang/index'
  import { AppStore } from '@/store/app'
  import { shell } from '@/util/NodeFn'
  import { PHOENIXSERV_CHANGELOG_URL, PHOENIXSERV_RELEASES_PAGE } from '@shared/AppUpdate'

  const { show, onClosed, onSubmit, closedFn } = AsyncComponentSetup()

  const appStore = AppStore()
  const appVersion = computed(() => appStore.appVersion)
  const downloading = computed(() => appStore.downloadingUpdate)
  const progress = computed(() => appStore.updateDownloadProgress)
  const downloadedFile = computed(() => appStore.updateDownloadedFile)
  const downloadError = computed(() => appStore.updateDownloadError)

  const onDialogClosed = () => {
    appStore.updatePopupOpen = false
    closedFn()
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
