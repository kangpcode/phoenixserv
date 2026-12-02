import { Base } from '../Base'
import { ForkPromise } from '@shared/ForkPromise'
import type { SoftInstalled } from '@shared/app'
import axios from 'axios'
import http from 'http'
import https from 'https'
import { buildInternalApiHeaders, buildInternalApiUrl } from '@shared/InternalApi'

class Ai extends Base {
  constructor() {
    super()
    this.type = 'ai'
  }

  allLang() {
    return new ForkPromise(async (resolve) => {
      let list: any = []
      try {
        const res = await axios({
          url: buildInternalApiUrl('/api/ai/lang_list_all'),
          method: 'post',
          headers: buildInternalApiHeaders(),
          timeout: 30000,
          withCredentials: false,
          httpAgent: new http.Agent({ keepAlive: false }),
          httpsAgent: new https.Agent({ keepAlive: false }),
          proxy: this.getAxiosProxy()
        })
        list = res?.data?.data?.[0] ?? []
      } catch (e) {
        console.log('allPrompt: err', e)
      }
      resolve(list)
    })
  }

  allPrompt() {
    return new ForkPromise(async (resolve) => {
      let list: any = []
      try {
        const res = await axios({
          url: buildInternalApiUrl('/api/ai/prompt_list_all'),
          method: 'post',
          headers: buildInternalApiHeaders(),
          timeout: 30000,
          withCredentials: false,
          httpAgent: new http.Agent({ keepAlive: false }),
          httpsAgent: new https.Agent({ keepAlive: false }),
          proxy: this.getAxiosProxy()
        })
        list = res?.data?.data?.[0] ?? []
      } catch (e) {
        console.log('allPrompt: err', e)
      }
      resolve(list)
    })
  }

  getConfigFiles(_version?: SoftInstalled): Array<{ name: string; path: string }> {
    return []
  }

  getLogFiles(_version?: SoftInstalled): Array<{ name: string; path: string }> {
    return []
  }
}
export default new Ai()
