import { app } from 'electron'
import { resolve, join } from 'node:path'
import { existsSync } from 'node:fs'
import { isMacOS, isWindows } from '@shared/utils'
import is from 'electron-is'

/**
 * Get the macOS run path
 */
const getMacOSRunPath = (): string => {
  const userData = app.getPath('userData')
  const oldPath = resolve(userData, '../../PhpWebStudy')
  const newPath = resolve(userData, '../../PhoeniXServ')

  if (existsSync(oldPath) && oldPath.includes('PhpWebStudy')) {
    return oldPath
  }
  return newPath
}

/**
 * Get the Windows portable path
 */
const getWindowsPortablePath = (): string => {
  const baseDir = process.env.PORTABLE_EXECUTABLE_DIR!
  const oldPath = join(baseDir, 'PhpWebStudy-Data')
  const newPath = join(baseDir, 'PhoeniXServ-Data')

  return existsSync(oldPath) ? oldPath : newPath
}

/**
 * Get the Windows installed path
 */
const getWindowsInstalledPath = (): string => {
  const exePath = app.getPath('exe')
  const oldPath = resolve(exePath, '../../PhpWebStudy-Data').split('\\').join('/')
  const oldPath1 = resolve(oldPath, '../../PhpWebStudy-Data').split('\\').join('/')
  const newPath = resolve(exePath, '../../PhoeniXServ-Data').split('\\').join('/')

  if (existsSync(oldPath) && oldPath.includes('PhpWebStudy-Data')) {
    return oldPath
  }
  if (existsSync(oldPath1) && oldPath1.includes('PhpWebStudy-Data')) {
    return oldPath1
  }
  return newPath
}

/**
 * Get the Windows run path
 */
const getWindowsRunPath = (): string => {
  if (is.dev()) {
    return resolve(__static, '../../../data')
  }

  if (process.env?.PORTABLE_EXECUTABLE_DIR) {
    return getWindowsPortablePath()
  }

  return getWindowsInstalledPath()
}

/**
 * Determine the run path
 */
export const DetermineRunPath = (): string => {
  if (process.env.PHOENIXSERV_DATA_ROOT) {
    return resolve(process.env.PHOENIXSERV_DATA_ROOT)
  }
  let runpath = ''

  if (isMacOS()) {
    runpath = getMacOSRunPath()
  } else if (isWindows()) {
    runpath = getWindowsRunPath()
  } else {
    runpath = resolve(app.getPath('userData'), '../PhoeniXServ')
  }

  return runpath
}
