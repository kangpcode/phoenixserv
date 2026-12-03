import { app, dialog } from 'electron'
import is from 'electron-is'
import logger from './Logger'
import { appDebugLog } from '@shared/utils'

const defaults = {
  showDialog: !is.dev()
}
export default class ExceptionHandler {
  options: any
  constructor(options?: any) {
    this.options = {
      ...defaults,
      ...options
    }

    this.setup()
  }

  setup() {
    process.on('uncaughtException', (err) => {
      const { message, stack } = err
      logger.error(`[PhoeniXServ] Uncaught exception: ${message}`)
      logger.error(stack)
      appDebugLog('[PhoeniXServ-UncaughtException]', `${message}\n${stack}`).catch()
      if (this.options.showDialog && app.isReady()) {
        dialog.showErrorBox('Error: ', message)
      }
    })
    // Node/Electron terminate the main process on an unhandled rejection by
    // default, which makes the whole window vanish on one stray promise.
    // Log it and keep the app alive; the failure still surfaces in the logs.
    process.on('unhandledRejection', (reason) => {
      const message = reason instanceof Error ? reason.message : String(reason)
      const stack = reason instanceof Error ? reason.stack : undefined
      logger.error(`[PhoeniXServ] Unhandled rejection: ${message}`)
      if (stack) logger.error(stack)
      appDebugLog(
        '[PhoeniXServ-UnhandledRejection]',
        stack ? `${message}\n${stack}` : message
      ).catch()
    })
  }
}
