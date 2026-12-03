import { EventEmitter } from 'events'
import { app, dialog, Menu, session } from 'electron'
import ExceptionHandler from './core/ExceptionHandler'
import logger from './core/Logger'
import Application from './Application'
import type { CallbackFn } from '@shared/app.d'
import { appDebugLog, isLinux, isWindows } from '@shared/utils'
import { AppStartFlagChech } from './app'

/** 退出清理的最长等待时间；超时记录未知状态后继续退出。 */
const QUIT_STOP_TIMEOUT_MS = 45_000

export default class Launcher extends EventEmitter {
  exceptionHandler?: ExceptionHandler
  private isQuitting = false
  // isQuitting 表示已经开始异步清理；只有 quitReady 才允许 Electron 真正退出。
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
        // 初始化完成后，首次启动会打开主窗口。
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
    if (isWindows()) {
      // 启用高 DPI 支持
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
    const extensionPath = process.env.FLYENV_DEBUG_EXTENSION_PATH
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
      // 多次点击退出或第二次 app.quit 不能越过正在等待的 UAC/hosts 清理。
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
   * 退出必须最终完成：清理步骤卡住时只记录未知状态，不能把进程永久留在
   * 已隐藏窗口的后台。正常清理通常远低于该上限。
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
