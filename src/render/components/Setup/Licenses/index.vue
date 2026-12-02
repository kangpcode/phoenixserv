<template>
  <div class="h-full overflow-hidden">
    <el-scrollbar>
      <div class="p-3 flex flex-col gap-4">
        <el-card>
          <template #header>
            <div class="w-full flex items-center justify-between">
              <span>PhoeniXServ License — BSD 3-Clause</span>
              <div class="flex items-center gap-1">
                <el-button link @click="openDoc('LICENSE')">LICENSE</el-button>
                <el-button link @click="openDoc('NOTICE')">NOTICE</el-button>
              </div>
            </div>
          </template>
          <div class="text-xs leading-6">
            <div>
              PhoeniXServ modifications and branding — Copyright © 2026
              <strong>kangpcode</strong>.
            </div>
            <div>
              Original FlyEnv — Copyright © 2023 徐鹏飞 (Pengfei Xu). Distributed under the BSD
              3-Clause License; the upstream notice and disclaimer are retained in full.
            </div>
            <div class="mt-2 opacity-70">
              This program is free software: you may use, modify and redistribute it as long as the
              copyright notice, the list of conditions and the disclaimer are kept. "FlyEnv" and
              "PhoeniXServ" are the names of their respective projects and are not covered by the
              source license.
            </div>
          </div>
        </el-card>
        <el-alert
          type="info"
          :closable="false"
          title="PhoeniXServ terhubung ke Internal API &amp; Portal Website sendiri"
          description="Katalog versi software (Caddy, Apache, PHP, dll), prompt AI, telemetri, dan aktivasi perangkat dikelola terpusat melalui server website internal PhoeniXServ menggunakan API Key."
        />
        <el-card>
          <template #header>
            <div class="w-full flex items-center justify-between">
              <span>Internal API &amp; Website Dashboard</span>
              <el-button link type="primary" @click="openDashboard">Buka Dashboard Login</el-button>
            </div>
          </template>
          <el-form label-width="140px" label-position="left" @submit.prevent>
            <el-form-item label="Portal API URL">
              <el-input
                v-model.trim="apiUrl"
                placeholder="https://portal-phxserv.vercel.app (fallback: https://api-phxserv.pcode.my.id)"
                clearable
              />
            </el-form-item>
            <el-form-item label="Internal API Key">
              <el-input
                v-model.trim="apiKey"
                type="password"
                show-password
                placeholder="phx_..."
                clearable
              />
            </el-form-item>
            <el-form-item>
              <div class="flex items-center gap-2">
                <el-button type="primary" @click="saveApiConfig">Simpan</el-button>
                <el-button :loading="testingApi" @click="testApiConfig">Test Koneksi</el-button>
              </div>
            </el-form-item>
          </el-form>
        </el-card>
        <el-card>
          <template #header>
            <span>{{ I18nT('licenses.currentLicenseState') }}</span>
          </template>
          <template #default>
            <el-descriptions :column="1" :direction="'vertical'">
              <el-descriptions-item :label="I18nT('licenses.activeState')">
                <template v-if="store.isActive">
                  <el-result icon="success" :title="I18nT('licenses.licenseActivated')">
                  </el-result>
                </template>
                <template v-else>
                  <el-result icon="warning" :title="I18nT('licenses.licenseNoActivated')">
                  </el-result>
                </template>
              </el-descriptions-item>
              <el-descriptions-item label-align="left" :align="'center'" label="UUID">
                {{ store.uuid }}
              </el-descriptions-item>
              <el-descriptions-item v-if="!store.isActive" label="Pasang Kode Lisensi">
                <div class="w-full flex items-center gap-2">
                  <el-input
                    v-model.trim="licenseCodeInput"
                    placeholder="Tempel kode lisensi (PHX-LIC-... atau RSA key)"
                    clearable
                  />
                  <el-button
                    type="primary"
                    :loading="store.fetching"
                    :disabled="store.fetching || !licenseCodeInput.trim()"
                    @click.stop="doActivateCode"
                  >
                    Pasang Lisensi
                  </el-button>
                </div>
              </el-descriptions-item>
            </el-descriptions>
          </template>
        </el-card>
        <el-card>
          <template #header>
            <div class="w-full flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span>{{ I18nT('licenses.myLicense') }}</span>
                <span v-if="store.githubUser?.login">{{ store.githubUser?.login }}</span>
              </div>
              <div class="flex items-center gap-1">
                <template v-if="store.githubUser?.uuid">
                  <el-button
                    class="button"
                    :disabled="!!store.githubAuthing"
                    link
                    @click="store.githubLicenseFetch()"
                  >
                    <yb-icon
                      :svg="import('@/svg/icon_refresh.svg?raw')"
                      class="w-[20px] h-[20px]"
                      :class="{ 'fa-spin': store.githubAuthing }"
                    ></yb-icon>
                  </el-button>
                  <el-button link @click.stop="store.githubAuthLogout()">
                    <yb-icon
                      :svg="import('@/svg/logout.svg?raw')"
                      class="w-[20px] h-[20px]"
                    ></yb-icon>
                  </el-button>
                </template>
                <template v-else>
                  <div
                    v-if="!store.githubAuthing"
                    class="flex h-full aspect-square items-center justify-center"
                  >
                    <yb-icon
                      class="hover:text-blue-400 cursor-pointer"
                      :svg="import('@/svg/github.svg?raw')"
                      width="20"
                      height="20"
                      @click.stop="store.githubAuthStart()"
                    />
                  </div>
                  <el-button v-else size="small" @click.stop="store.githubAuthCancel()">{{
                    I18nT('base.cancel')
                  }}</el-button>
                </template>
              </div>
            </div>
          </template>
          <template #default>
            <el-empty
              v-if="!store.githubUser?.uuid"
              v-loading="store.githubAuthing"
              :description="I18nT('licenses.loginTips')"
            >
              <template #image>
                <yb-icon
                  class="text-blue-400 cursor-pointer hover:text-blue-400"
                  :svg="import('@/svg/github.svg?raw')"
                  @click.stop="store.githubAuthStart()"
                />
              </template>
              <template v-if="store.githubAuthing" #description>
                <span>{{ I18nT('licenses.logingTips') }}</span>
              </template>
            </el-empty>
            <el-table v-else :data="store.githubLicense" show-overflow-tooltip>
              <el-table-column type="index"></el-table-column>
              <el-table-column
                :label="I18nT('licenses.licenseNo')"
                prop="license"
              ></el-table-column>
              <el-table-column
                :label="I18nT('licenses.licenseBindUUID')"
                prop="uuid"
              ></el-table-column>
              <el-table-column :label="I18nT('common.label.action')" width="100px">
                <template #default="scope">
                  <el-dropdown>
                    <template #default>
                      <yb-icon :svg="import('@/svg/more1.svg?raw')" width="22" height="22" />
                    </template>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item
                          :disabled="!!store.githubAuthing || !scope.row.uuid"
                          @click.stop="store.githubAuthDelBind(scope.row.uuid, scope.row.license)"
                          >{{ I18nT('licenses.delBind') }}</el-dropdown-item
                        >
                        <el-dropdown-item
                          :disabled="
                            !!store.githubAuthing ||
                            !!scope.row.uuid ||
                            store.githubLicense?.some((s) => s.uuid === store.uuid)
                          "
                          @click.stop="store.githubAuthAddBind(store.uuid, scope.row.license)"
                          >{{ I18nT('licenses.bindCurrentUUID') }}</el-dropdown-item
                        >
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </template>
              </el-table-column>
            </el-table>
          </template>
        </el-card>
        <el-card v-if="!store.isActive">
          <template #header>
            <span>{{ I18nT('common.label.licenseDescription') }}</span>
          </template>
          <template #default>
            <div class="flex flex-col gap-2 items-start">
              <div class="text-xl">{{ I18nT('common.label.licenseDescription') }}</div>
              <p>{{ I18nT('licenses.description') }}</p>
              <p>{{ I18nT('licenses.restrictions.title') }} </p>
              <p>1. {{ I18nT('licenses.restrictions.items.0') }}</p>
              <p>2. {{ I18nT('licenses.restrictions.items.1') }}</p>
              <p>3. {{ I18nT('licenses.restrictions.items.2') }}</p>
              <p>4. {{ I18nT('licenses.restrictions.items.3') }}</p>
              <p>5. {{ I18nT('licenses.restrictions.items.4') }}</p>
              <p>{{ I18nT('licenses.licenseInfo') }}</p>
              <div class="text-xl">{{ I18nT('licenses.howToObtain.title') }}</div>
              <p>{{ I18nT('licenses.howToObtain.description') }}</p>
              <p>1. {{ I18nT('licenses.howToObtain.methods.0.title') }} </p>
              <p>
                {{ I18nT('licenses.howToObtain.methods.0.description') }}
                <el-button
                  type="primary"
                  link
                  @click.stop="toUrl('https://kangpcode.github.io/phoenixserv/docs/license/')"
                  >https://kangpcode.github.io/phoenixserv/docs/license/</el-button
                >
              </p>
              <p>2. {{ I18nT('licenses.howToObtain.methods.1.title') }} </p>
              <p>
                {{ I18nT('licenses.howToObtain.methods.1.description') }}
                <el-button
                  type="primary"
                  link
                  @click.stop="toUrl('https://github.com/kangpcode/phoenixserv')"
                  >https://github.com/kangpcode/phoenixserv</el-button
                ></p
              >
              <p> 3. {{ I18nT('licenses.howToObtain.methods.2.title') }} </p>
              <p>
                {{ I18nT('licenses.howToObtain.methods.2.description') }}
                <el-button
                  type="primary"
                  link
                  @click.stop="toUrl('https://kangpcode.github.io/phoenixserv/docs/license/')"
                  >https://kangpcode.github.io/phoenixserv/docs/license/</el-button
                >
              </p>
              <p>{{ I18nT('licenses.submitInfo') }}</p>
              <el-form-item class="w-full mt-5 mb-1" label-position="top" label="UUID">
                <el-input v-model="store.uuid" readonly></el-input>
              </el-form-item>
              <el-form-item
                class="w-full mb-0"
                label-position="top"
                :label="I18nT('licenses.messageLabel')"
              >
                <el-input
                  v-model="store.message"
                  class="mt-4"
                  type="textarea"
                  resize="none"
                  :rows="6"
                  :placeholder="I18nT('licenses.messagePlaceholder')"
                ></el-input>
              </el-form-item>
              <div class="mt-4">
                <el-button
                  :loading="store.fetching"
                  :disabled="store.fetching || !store.message.trim()"
                  type="primary"
                  @click.stop="doRequest"
                  >{{ I18nT('licenses.requestButton') }}</el-button
                >
                <el-button
                  :loading="store.fetching"
                  :disabled="store.fetching"
                  @click.stop="doRefresh"
                  >{{ I18nT('licenses.refreshButton') }}</el-button
                >
              </div>
            </div>
          </template>
        </el-card>
      </div>
    </el-scrollbar>
  </div>
</template>
<script lang="ts" setup>
  import { computed, ref } from 'vue'
  import { SetupStore } from '@/components/Setup/store'
  import { AppStore } from '@/store/app'
  import { I18nT } from '@lang/index'
  import { shell } from '@/util/NodeFn'
  import IPC from '@/util/IPC'
  import { MessageError, MessageSuccess } from '@/util/Element'
  import { resolveInternalApiUrl } from '@shared/InternalApi'

  const store = computed(() => SetupStore())
  const appStore = AppStore()

  const apiUrl = ref(appStore.config.setup.apiUrl ?? '')
  const apiKey = ref(appStore.config.setup.apiKey ?? '')
  const licenseCodeInput = ref('')
  const testingApi = ref(false)

  const syncApiConfigIfChanged = async () => {
    const nextUrl = apiUrl.value.trim()
    const nextKey = apiKey.value.trim()
    if (
      (appStore.config.setup.apiUrl ?? '') !== nextUrl ||
      (appStore.config.setup.apiKey ?? '') !== nextKey
    ) {
      appStore.config.setup.apiUrl = nextUrl
      appStore.config.setup.apiKey = nextKey
      await appStore.saveConfig()
    }
    return { nextUrl, nextKey }
  }

  const saveApiConfig = async () => {
    appStore.config.setup.apiUrl = apiUrl.value.trim()
    appStore.config.setup.apiKey = apiKey.value.trim()
    await appStore.saveConfig()
    MessageSuccess(I18nT('base.success'))
  }

  const testApiConfig = () => {
    if (testingApi.value) return
    testingApi.value = true
    IPC.send('app-fork:app', 'testApiConnection', apiUrl.value.trim(), apiKey.value.trim()).then(
      (key: string, res?: any) => {
        IPC.off(key)
        testingApi.value = false
        if (res?.code === 0) {
          const info = res?.data ?? {}
          MessageSuccess(
            `Terhubung ke ${info.siteName || 'PhoeniXServ Portal'} (${info.modules ?? 0} module, ${info.versions ?? 0} versi)`
          )
        } else {
          MessageError(res?.msg || I18nT('base.fail'))
        }
      }
    )
  }

  const openDashboard = () => {
    const base = resolveInternalApiUrl(apiUrl.value.trim())
    shell.openExternal(`${base}/login`)
  }

  const toUrl = (url: string) => {
    shell.openExternal(url)
  }
  const openDoc = (doc: 'LICENSE' | 'NOTICE') => {
    shell.openExternal(`https://github.com/kangpcode/phoenixserv/blob/phoenixserv/${doc}`)
  }
  const doRequest = async () => {
    const { nextUrl, nextKey } = await syncApiConfigIfChanged()
    store.value.postRequest(nextUrl, nextKey)
  }
  const doRefresh = async () => {
    const { nextUrl, nextKey } = await syncApiConfigIfChanged()
    store.value.refreshState(nextUrl, nextKey)
  }
  const doActivateCode = async () => {
    const { nextUrl, nextKey } = await syncApiConfigIfChanged()
    store.value.activateLicenseCode(licenseCodeInput.value, nextUrl, nextKey)
  }
</script>
