import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { app, nativeImage } from 'electron'

export function resolveStaticAssetPath(...filenames: string[]): string {
  const candidates: string[] = []
  const staticRoots: string[] = []

  if (global.__static) {
    staticRoots.push(global.__static)
  }
  if (global.Server?.Static) {
    staticRoots.push(global.Server.Static)
  }
  if (process.resourcesPath) {
    staticRoots.push(join(process.resourcesPath, 'helper'))
    staticRoots.push(join(process.resourcesPath, 'app.asar', 'dist', 'electron', 'static'))
    staticRoots.push(join(process.resourcesPath, 'app', 'dist', 'electron', 'static'))
  }
  const appPath = app.getAppPath()
  staticRoots.push(resolve(appPath, 'dist', 'electron', 'static'))
  staticRoots.push(resolve(appPath, 'static'))
  staticRoots.push(resolve(appPath, 'build', 'icons'))
  staticRoots.push(resolve(process.cwd(), 'static'))
  staticRoots.push(resolve(process.cwd(), 'build', 'icons'))

  for (const name of filenames) {
    for (const root of staticRoots) {
      candidates.push(join(root, name))
    }
  }

  for (const p of candidates) {
    try {
      if (existsSync(p)) {
        return p
      }
    } catch {}
  }
  return ''
}

export function loadStaticNativeImage(...filenames: string[]): Electron.NativeImage {
  for (const name of filenames) {
    const resolved = resolveStaticAssetPath(name)
    if (!resolved) continue
    try {
      const img = nativeImage.createFromPath(resolved)
      if (!img.isEmpty()) {
        return img
      }
    } catch {}
  }
  return nativeImage.createEmpty()
}
