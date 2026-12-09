<template>
  <div class="h-full overflow-hidden">
    <el-scrollbar>
      <div class="p-4 flex flex-col gap-4 license-page">
        <!-- Status & Quick Activation -->
        <el-card class="license-hero-card">
          <template #header>
            <div class="w-full flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="font-semibold">{{ I18nT('licenses.currentLicenseState') }}</span>
                <el-tag :type="store.isActive ? 'success' : 'warning'" size="small" effect="dark">
                  {{
                    store.isActive
                      ? `Aktif · ${(store.plan || 'pro').toUpperCase()}`
                      : 'Community (Belum Aktivasi)'
                  }}
                </el-tag>
              </div>
              <div class="flex items-center gap-2">
                <el-button size="small" :loading="store.fetching" @click.stop="doRefresh">
                  {{ I18nT('licenses.refreshButton') }}
                </el-button>
                <el-button size="small" link type="primary" @click="openDashboard">
                  Portal Login
                </el-button>
              </div>
            </div>
          </template>

          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl glass-sub">
              <div class="flex flex-col gap-1">
                <span class="text-xs opacity-70">{{ I18nT('licenses.activeState') }}</span>
                <span class="text-base font-semibold">
                  {{
                    store.isActive
                      ? I18nT('licenses.licenseActivated')
                      : I18nT('licenses.licenseNoActivated')
                  }}
                </span>
              </div>
              <div class="flex flex-col items-end gap-1 max-w-full">
                <span class="text-xs opacity-70">Device UUID</span>
                <div class="flex items-center gap-2">
                  <code class="text-xs px-2 py-1 rounded bg-black/15 dark:bg-white/10 select-all">
                    {{ store.uuid || 'Memuat...' }}
                  </code>
                  <el-button size="small" @click="copyText(store.uuid)">Salin</el-button>
                </div>
              </div>
            </div>

            <div class="flex flex-col gap-2">
              <span class="text-xs font-medium opacity-80">
                Pasang / Aktivasi Kode Lisensi (PHX-LIC-... atau RSA Key)
              </span>
              <div class="flex flex-wrap sm:flex-nowrap items-center gap-2">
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
            </div>
          </div>
        </el-card>

        <!-- Plans & Manual Payment from Portal -->
        <el-card>
          <template #header>
            <div class="w-full flex flex-wrap items-center justify-between gap-2">
              <span>Paket Lisensi &amp; Pembayaran Manual</span>
              <el-button size="small" :loading="loadingPayment" @click="loadPaymentInfo">
                Muat Ulang Paket
              </el-button>
            </div>
          </template>

          <div class="flex flex-col gap-4">
            <el-alert
              type="info"
              :closable="false"
              title="Lisensi Native PhoeniXServ"
              :description="
                paymentInfo.note ||
                'Pilih paket di bawah. Untuk paket berbayar, lakukan transfer manual ke salah satu tujuan di bawah lalu kirim bukti pembayaran untuk diverifikasi admin Portal.'
              "
            />

            <div
              v-if="Array.isArray(paymentInfo.plans) && paymentInfo.plans.length"
              class="grid grid-cols-1 md:grid-cols-3 gap-3"
            >
              <div
                v-for="plan in paymentInfo.plans"
                :key="plan.id"
                class="p-3 rounded-xl glass-sub flex flex-col justify-between gap-2"
              >
                <div>
                  <div class="flex items-center justify-between gap-2 mb-2">
                    <strong class="text-sm">{{ plan.name }}</strong>
                    <el-tag :type="plan.free ? 'success' : 'warning'" size="small">
                      {{ plan.priceLabel }}
                    </el-tag>
                  </div>
                  <ul class="text-xs opacity-80 flex flex-col gap-1 pl-4 list-disc">
                    <li v-for="(feat, idx) in plan.features" :key="idx">{{ feat }}</li>
                  </ul>
                </div>
                <el-button
                  v-if="!plan.free"
                  size="small"
                  type="primary"
                  plain
                  @click="paymentForm.plan = plan.tier"
                >
                  Pilih {{ plan.name }}
                </el-button>
              </div>
            </div>

            <div
              v-if="Array.isArray(paymentInfo.accounts) && paymentInfo.accounts.length"
              class="flex flex-col gap-2"
            >
              <span class="text-xs font-medium opacity-80">Tujuan Pembayaran Manual:</span>
              <div class="grid grid-cols-1 md:grid-cols-3 gap-2">
                <div
                  v-for="acc in paymentInfo.accounts"
                  :key="acc.id"
                  class="p-3 rounded-xl glass-sub flex flex-col gap-1 text-xs"
                >
                  <div class="flex items-center justify-between gap-2">
                    <strong>{{ acc.label }}</strong>
                    <el-tag size="small" effect="plain">{{ acc.method.toUpperCase() }}</el-tag>
                  </div>
                  <div class="opacity-80">{{ acc.accountName }}</div>
                  <div class="flex items-center justify-between gap-2 mt-1">
                    <code class="select-all">{{ acc.accountNumber }}</code>
                    <el-button
                      size="small"
                      link
                      type="primary"
                      @click="copyText(acc.accountNumber)"
                    >
                      Salin
                    </el-button>
                  </div>
                  <div v-if="acc.note" class="opacity-70 mt-1">{{ acc.note }}</div>
                </div>
              </div>
            </div>

            <el-collapse>
              <el-collapse-item title="Kirim Bukti Pembayaran Manual ke Portal Admin" name="pay">
                <el-form label-width="140px" label-position="left" @submit.prevent>
                  <el-form-item label="Paket">
                    <el-select v-model="paymentForm.plan" class="w-full">
                      <el-option label="Pro" value="pro" />
                      <el-option label="Enterprise" value="enterprise" />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="Rekening / Metode">
                    <el-select
                      v-model="paymentForm.account_id"
                      placeholder="Pilih rekening/e-wallet/QRIS"
                      clearable
                      class="w-full"
                    >
                      <el-option
                        v-for="acc in paymentInfo.accounts"
                        :key="acc.id"
                        :label="`${acc.label} (${acc.accountNumber})`"
                        :value="acc.id"
                      />
                    </el-select>
                  </el-form-item>
                  <el-form-item label="Nominal Transfer">
                    <el-input v-model.trim="paymentForm.amount" placeholder="Contoh: Rp 150.000" />
                  </el-form-item>
                  <el-form-item label="Nama Pengirim">
                    <el-input
                      v-model.trim="paymentForm.sender_name"
                      placeholder="Nama rekening/pengirim"
                    />
                  </el-form-item>
                  <el-form-item label="Tautan Bukti (opsional)">
                    <el-input
                      v-model.trim="paymentForm.proof_url"
                      placeholder="https://... (tautan screenshot bukti transfer)"
                    />
                  </el-form-item>
                  <el-form-item label="Catatan">
                    <el-input
                      v-model.trim="paymentForm.note"
                      type="textarea"
                      :rows="2"
                      placeholder="Email kontak atau referensi transfer"
                    />
                  </el-form-item>
                  <el-form-item>
                    <el-button
                      type="primary"
                      :loading="submittingPayment"
                      :disabled="
                        submittingPayment || (!paymentForm.amount && !paymentForm.sender_name)
                      "
                      @click="submitPayment"
                    >
                      Kirim Bukti Pembayaran
                    </el-button>
                  </el-form-item>
                </el-form>
              </el-collapse-item>
            </el-collapse>
          </div>
        </el-card>

        <!-- Manual UUID Request -->
        <el-card v-if="!store.isActive">
          <template #header>
            <span>{{ I18nT('common.label.licenseDescription') }}</span>
          </template>
          <template #default>
            <div class="flex flex-col gap-2 items-start text-sm">
              <p>{{ I18nT('licenses.description') }}</p>
              <p class="font-medium">{{ I18nT('licenses.restrictions.title') }}</p>
              <p>1. {{ I18nT('licenses.restrictions.items.0') }}</p>
              <p>2. {{ I18nT('licenses.restrictions.items.1') }}</p>
              <p>3. {{ I18nT('licenses.restrictions.items.2') }}</p>
              <p>4. {{ I18nT('licenses.restrictions.items.3') }}</p>
              <p>5. {{ I18nT('licenses.restrictions.items.4') }}</p>
              <p class="opacity-80">{{ I18nT('licenses.licenseInfo') }}</p>

              <div class="text-lg font-semibold mt-2">{{
                I18nT('licenses.howToObtain.title')
              }}</div>
              <p>{{ I18nT('licenses.howToObtain.description') }}</p>
              <p class="font-medium">1. {{ I18nT('licenses.howToObtain.methods.0.title') }}</p>
              <p>
                {{ I18nT('licenses.howToObtain.methods.0.description') }}
                <el-button
                  type="primary"
                  link
                  @click.stop="toUrl('https://kangpcode.github.io/phoenixserv/docs/license/')"
                  >https://kangpcode.github.io/phoenixserv/docs/license/</el-button
                >
              </p>
              <p class="font-medium">2. {{ I18nT('licenses.howToObtain.methods.1.title') }}</p>
              <p>
                {{ I18nT('licenses.howToObtain.methods.1.description') }}
                <el-button
                  type="primary"
                  link
                  @click.stop="toUrl('https://github.com/kangpcode/phoenixserv')"
                  >https://github.com/kangpcode/phoenixserv</el-button
                >
              </p>
              <p class="font-medium">3. {{ I18nT('licenses.howToObtain.methods.2.title') }}</p>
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
              <el-form-item class="w-full mt-3 mb-1" label-position="top" label="UUID">
                <el-input v-model="store.uuid" readonly></el-input>
              </el-form-item>
              <el-form-item
                class="w-full mb-0"
                label-position="top"
                :label="I18nT('licenses.messageLabel')"
              >
                <el-input
                  v-model="store.message"
                  class="mt-2"
                  type="textarea"
                  resize="none"
                  :rows="5"
                  :placeholder="I18nT('licenses.messagePlaceholder')"
                ></el-input>
              </el-form-item>
              <div class="mt-4 flex flex-wrap gap-2">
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

        <!-- Internal API & Portal Configuration -->
        <el-card>
          <template #header>
            <div class="w-full flex items-center justify-between">
              <span>Internal API &amp; Portal PhoeniXServ</span>
              <el-button link type="primary" @click="openDashboard">Buka Dashboard Login</el-button>
            </div>
          </template>
          <el-form label-width="145px" label-position="left" @submit.prevent>
            <el-form-item label="Portal API URL">
              <el-input
                v-model.trim="apiUrl"
                placeholder="https://your-portal.example.com"
                clearable
              />
            </el-form-item>
            <el-form-item label="Internal API Key">
              <el-input
                v-model.trim="apiKey"
                type="password"
                show-password
                placeholder="Opsional untuk lisensi; phx_... untuk katalog privat"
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

        <!-- Linked Account Licenses -->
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

        <!-- BSD 3-Clause Open Source Notice -->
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
              PhoeniXServ — Copyright © 2026
              <strong>Dhafa Nazula Permadi (kangpcode)</strong>. Distributed under the BSD 3-Clause
              License; full copyright notice and attribution are shipped in
              <code>resources/LICENSE</code> and <code>resources/NOTICE</code>.
            </div>
            <div class="mt-2 opacity-75">
              This program is free software: you may use, modify and redistribute it as long as the
              copyright notice, the list of conditions and the disclaimer are retained.
            </div>
          </div>
        </el-card>
      </div>
    </el-scrollbar>
  </div>
</template>
<script lang="ts" setup>
  import { computed, onMounted, reactive, ref } from 'vue'
  import { SetupStore } from '@/components/Setup/store'
  import { AppStore } from '@/store/app'
  import { I18nT } from '@lang/index'
  import { clipboard, shell } from '@/util/NodeFn'
  import IPC from '@/util/IPC'
  import { MessageError, MessageSuccess } from '@/util/Element'
  import { resolveInternalApiUrl } from '@shared/InternalApi'
  import type { PaymentInfoPayload } from '@shared/AppUpdate'

  const store = computed(() => SetupStore())
  const appStore = AppStore()

  const apiUrl = ref(appStore.config.setup.apiUrl ?? '')
  const apiKey = ref(appStore.config.setup.apiKey ?? '')
  const licenseCodeInput = ref('')
  const testingApi = ref(false)
  const loadingPayment = ref(false)
  const submittingPayment = ref(false)

  const paymentInfo = reactive<PaymentInfoPayload>({
    manual: true,
    note: '',
    accounts: [],
    plans: []
  })

  const paymentForm = reactive({
    plan: 'pro',
    account_id: '',
    amount: '',
    sender_name: '',
    proof_url: '',
    note: ''
  })

  const copyText = (value?: string) => {
    if (!value) return
    clipboard.writeText(value)
    MessageSuccess(I18nT('base.copySuccess') || 'Disalin')
  }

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

  const loadPaymentInfo = async () => {
    if (loadingPayment.value) return
    loadingPayment.value = true
    const { nextUrl, nextKey } = await syncApiConfigIfChanged()
    IPC.send('app-fork:app', 'fetchPaymentInfo', nextUrl, nextKey).then(
      (key: string, res?: any) => {
        IPC.off(key)
        loadingPayment.value = false
        if (res?.code === 0 && res?.data) {
          paymentInfo.manual = res.data.manual !== false
          paymentInfo.note = res.data.note || ''
          paymentInfo.accounts = Array.isArray(res.data.accounts) ? res.data.accounts : []
          paymentInfo.plans = Array.isArray(res.data.plans) ? res.data.plans : []
        }
      }
    )
  }

  const submitPayment = async () => {
    if (submittingPayment.value) return
    submittingPayment.value = true
    const { nextUrl, nextKey } = await syncApiConfigIfChanged()
    const selectedAcc = paymentInfo.accounts.find((a) => a.id === paymentForm.account_id)
    IPC.send(
      'app-fork:app',
      'submitPaymentRequest',
      {
        plan: paymentForm.plan,
        method: selectedAcc?.method || 'bank',
        account_id: paymentForm.account_id || undefined,
        amount: paymentForm.amount,
        sender_name: paymentForm.sender_name,
        proof_url: paymentForm.proof_url,
        note: paymentForm.note
      },
      nextUrl,
      nextKey
    ).then((key: string, res?: any) => {
      IPC.off(key)
      submittingPayment.value = false
      if (res?.code === 0) {
        MessageSuccess('Bukti pembayaran terkirim ke Portal admin untuk diverifikasi.')
        paymentForm.amount = ''
        paymentForm.sender_name = ''
        paymentForm.proof_url = ''
        paymentForm.note = ''
      } else {
        MessageError(res?.msg || I18nT('base.fail'))
      }
    })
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

  onMounted(() => {
    loadPaymentInfo().catch(() => {})
  })
</script>
<style lang="scss" scoped>
  .glass-sub {
    background: var(--pxs-glass-inner, rgba(255, 255, 255, 0.06));
    border: 1px solid var(--pxs-glass-border-outline, rgba(120, 170, 255, 0.16));
  }
</style>
