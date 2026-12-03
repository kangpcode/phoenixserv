import { EventEmitter } from 'events'
import { app, dialog, Menu, session } from 'electron'
import ExceptionHandler from './core/ExceptionHandler'
import logger from './core/Logger'
import Application from './Application'
import type { CallbackFn } from '@shared/app.d'
import { appDebugLog, isLinux, isWindows } from '@shared/utils'
import { AppStartFlagChech } from './app'

/** Longest wait for exit cleanup; after a timeout the unknown state is logged and exit continues. */
const QUIT_STOP_TIMEOUT_MS = 45_000

export default class Launcher extends EventEmitter {
  exceptionHandler?: ExceptionHandler
  private isQuitting = false
  // isQuitting means async cleanup already started; Electron may really exit only once quitReady is set.
  private quitReady = false

  constructor() {
    super()
    this.makeSingleInstance(() => {
      this.init()
    })
  }

  makeSingleInstance(callback: CallbackFn) {
    const gotSingleLock = app.requestSingleInstanceLock()
    if (!gotSingleLock) {
      app.quit()
    } else {
      app.on('second-instance', (event, argv, workingDirectory) => {
        logger.warn('second-instance====>', argv, workingDirectory)
        // After initialization, the first launch opens the main window.
        global.application?.showPage('index')
      })
      callback()
    }
  }

  init() {
    this.exceptionHandler = new ExceptionHandler()
    if (AppStartFlagChech()) {
      app.commandLine.appendSwitch('disable-gpu-sandbox')
      app.commandLine.appendSwitch('--no-sandbox')
    }
    if (isLinux()) {
      // Linux/Electron blank-window + "Persistent cache error" fix: force software
      // compositing/rasterization so the renderer paints reliably on Mesa/VM/odd GPUs.
      app.commandLine.appendSwitch('disable-gpu-compositing')
      app.commandLine.appendSwitch('disable-gpu')
      app.disableHardwareAcceleration()
    }
    if (isWindows()) {
      // Enable high DPI support
      app.commandLine.appendSwitch('high-dpi-support', '1')
    }
    this.handleAppEvents()
  }

  handleAppEvents() {
    this.handleDiagnosticEvents()
    this.handelAppReady()
    this.handleAppWillQuit()
  }

  handleDiagnosticEvents() {
    app.on('child-process-gone', async (_event, details) => {
      const gpuInfo = app.isReady()
        ? await app.getGPUInfo('basic').catch((error) => ({ error: `${error}` }))
        : undefined
      const payload = {
        details,
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        node: process.versions.node,
        platform: process.platform,
        platformVersion: process.getSystemVersion?.(),
        appVersion: app.isReady() ? app.getVersion() : global.Server?.APPVersion,
        activeForkActions: global.Server?.DebugForkActions ?? [],
        gpuFeatureStatus: app.isReady() ? app.getGPUFeatureStatus() : undefined,
        gpuInfo
      }
      const message = JSON.stringify(payload)
      logger.error(`[PhoeniXServ][ChildProcessGone] ${message}`)
      appDebugLog('[PhoeniXServ-ChildProcessGone]', message).catch()
    })
  }

  handelAppReady() {
    app.on('ready', async () => {
      try {
        console.log('app on ready !!!!!!')
        await this.loadDebugExtension()
        const application = new Application()
        await application.init()
        global.application = application
        application.start('index')
        application.on('ready', () => {})
        if (isWindows() || isLinux()) {
          Menu.setApplicationMenu(null)
        }
      } catch (error) {
        logger.error('[PhoeniXServ] Startup failed:', error)
        dialog.showErrorBox('PhoeniXServ', error instanceof Error ? error.message : String(error))
        app.quit()
      }
    })

    app.on('activate', () => {
      console.log('app on activate !!!!!!')
      if (global.application) {
        logger.info('[PhoeniXServ] activate')
        global.application.showPage('index')
      }
    })
  }

  private async loadDebugExtension() {
    const extensionPath = process.env.PHOENIXSERV_DEBUG_EXTENSION_PATH
    if (!extensionPath) return
    try {
      const extension = await session.defaultSession.extensions.loadExtension(extensionPath, {
        allowFileAccess: true
      })
      console.log(`[PhoeniXServ] loaded debug extension: ${extension.name} ${extension.version}`)
    } catch (error) {
      logger.error(`[PhoeniXServ] failed to load debug extension: ${extensionPath}`, error)
    }
  }

  handleAppWillQuit() {
    app.on('before-quit', async (event) => {
      if (this.quitReady) return
      // Repeated exit clicks or a second app.quit must not bypass a pending UAC/hosts cleanup.
      event.preventDefault()
      if (this.isQuitting) return
      this.isQuitting = true
      logger.info('[PhoeniXServ] before-quit')
      try {
        if (global.application) {
          await this.waitForStop(global.application)
        } else {
          logger.info('[PhoeniXServ] global.application is null !!!')
        }
      } catch (e) {
        logger.error('[PhoeniXServ] before-quit stop error:', e)
      }
      this.quitReady = true
      app.quit()
    })
  }

  /**
   * Exit must finally complete: a stuck cleanup step only records the unknown state and never leaves the process
   * in the background with a hidden window. Normal cleanup stays well below this bound.
   */
  private async waitForStop(application: Application) {
    const timeoutMs = QUIT_STOP_TIMEOUT_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const result = await Promise.race([
        application.stop().then(() => 'stopped' as const),
        new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), timeoutMs)
        })
      ])
      if (result === 'timeout') {
        logger.warn(
          `[PhoeniXServ] shutdown cleanup exceeded ${timeoutMs}ms; quitting with pending cleanup`
        )
      }
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
}
