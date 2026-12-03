import { reactive } from 'vue'
import IPC from '@/util/IPC'
import { ElMessage } from 'element-plus'
import { I18nT } from '@lang/index'
import { PhoeniXServHelperSetup } from '@/components/PhoenixServHelper/setup'

export const PhoeniXServHelperFix = reactive({
  fixing: false,
  doFix() {
    if (this.fixing || PhoeniXServHelperSetup.show || PhoeniXServHelperSetup.loading) {
      return
    }
    this.fixing = true
    if (window.Server.isLinux) {
      // Explicit maintenance also permits approving a new CA on a healthy helper.
      PhoeniXServHelperSetup.open().finally(() => {
        this.fixing = false
      })
      return
    }
    IPC.send('APP:PhoeniXServ-Helper-Check').then((key: string, res: any) => {
      IPC.off(key)
      if (res?.code === 0) {
        ElMessage.success(I18nT('setup.phoenixservHelperFixSuccess'))
      } else if (res?.reason === 'helper_binary_missing') {
        ElMessage.error(I18nT('menu.helperInstallFailTips'))
      } else {
        if (!PhoeniXServHelperSetup.show) {
          PhoeniXServHelperSetup.open()
        }
      }
      this.fixing = false
    })
  }
})
