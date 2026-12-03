import localForage from 'localforage'

export const StorageGet = (key: string) => {
  let saved: any = localStorage.getItem(key)
  if (saved) {
    try {
      saved = JSON.parse(saved)
    } catch {
      return undefined
    }
    const time = Math.round(new Date().getTime() / 1000)
    if (time < saved.expire) {
      return saved.data
    }
  }
  return undefined
}

export const StorageSet = (key: string, obj: any, second: number) => {
  if (!obj) {
    return
  }
  localStorage.setItem(
    key,
    JSON.stringify({
      expire: Math.round(new Date().getTime() / 1000) + second,
      data: obj
    })
  )
}

export type StorageAsyncItem<T> = {
  expire?: number
  data: T
}

export const StorageGetAsync = async <T>(key: string): Promise<T> => {
  const saved = await localForage.getItem<StorageAsyncItem<T>>(key)
  if (saved?.expire) {
    const time = Math.round(new Date().getTime() / 1000)
    if (time < saved.expire) {
      return saved.data
    }
    // Expired cache is a normal miss: resolve empty instead of rejecting.
    return undefined as unknown as T
  }
  if (saved?.data) {
    return saved.data
  }
  return undefined as unknown as T
}

export const StorageSetAsync = async (key: string, obj: any, second?: number) => {
  if (!obj) return
  await localForage.setItem(key, {
    expire: second ? Math.round(new Date().getTime() / 1000) + second : undefined,
    data: obj
  })
}

export const StorageRemoveAsync = async (key: string) => {
  await localForage.removeItem(key)
}
