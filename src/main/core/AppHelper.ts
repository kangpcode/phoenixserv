import { join, resolve as PathResolve, dirname } from 'node:path'
import is from 'electron-is'
import { appDebugLog, isLinux, isMacOS, isWindows } from '@shared/utils'
import {
  AppHelperCheck,
  HelperVersion,
  getWindowsHelperBinaryPath,
  windowsHelperBinaryExists,
  recoverWindowsHelper
} from '@shared/AppHelperCheck'
import {
  AppHelperError,
  type AppHelperErrorCode,
  isAppHelperError,
  isAppHelperUnavailableError
} from '@shared/WindowsHelperState'
import {
  getWindowsHelperIdentity,
  buildWindowsHelperInstallScript,
  readWindowsHelperDiagnostics,
  windowsHelperInstalledPath
} from '@shared/WindowsHelperIdentity'
import { runWindowsHelperInstaller } from './WindowsHelperInstaller'
import { SudoCancelledError, WindowsSudoError } from '@shared/SudoError'
import { userInfo } from 'node:os'
import { existsSync, readFile } from '@shared/fs-extra'
import type { CallbackFn } from '@shared/app'
import { statSync, realpathSync } from 'node:fs'

type AppHelperMessage = {
  state:
    'needInstall' | 'installing' | 'installed' | 'installFaild' | 'checkSuccess' | 'fallbackToUac'
  reason?: string
  stderr?: string
  // checkSuccess is used both for health checks and for a real completed install; only the latter shows the success notice.
  installationPerformed?: boolean
}

type AppHelperCallback = (message: AppHelperMessage) => void

type SudoExec = typeof import('@shared/Sudo').exec

type HelperHealthWaitOptions = {
  deadlineMs?: number
  initialDelayMs?: number
  maxDelayMs?: number
  now?: () => number
  sleep?: (milliseconds: number) => Promise<void>
}

export const waitForHelperHealth = async <T>(
  check: () => Promise<T>,
  options: HelperHealthWaitOptions = {}
): Promise<T> => {
  const deadlineMs = options.deadlineMs ?? 30_000
  const maxDelayMs = options.maxDelayMs ?? 2_000
  const now = options.now ?? Date.now
  const sleep =
    options.sleep ??
    ((milliseconds) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)))
  let delayMs = options.initialDelayMs ?? 250
  const startedAt = now()
  let lastError: unknown

  while (true) {
    try {
      return await check()
    } catch (error) {
      if (!isAppHelperError(error)) {
        throw error
      }
      if (error.code !== 'helper_pipe_unreachable' && error.code !== 'helper_unreachable') {
        throw error
      }
      lastError = error
    }
    const remainingMs = deadlineMs - (now() - startedAt)
    if (remainingMs <= 0) {
      if (isAppHelperError(lastError)) {
        throw new AppHelperError(
          'helper_start_timeout',
          `Timed out waiting for PhoeniXServ helper health: ${lastError.message}`,
          lastError.stderr
        )
      }
      throw lastError
    }
    const nextDelay = Math.min(delayMs, remainingMs)
    await sleep(nextDelay)
    delayMs = Math.min(delayMs * 2, maxDelayMs)
  }
}

const installerErrorCodes = new Set<AppHelperErrorCode>([
  'helper_binary_missing',
  'helper_signature_invalid',
  'helper_version_mismatch',
  'helper_acl_invalid',
  'helper_task_invalid',
  'helper_task_start_failed',
  'helper_execution_failed'
])

const toAppHelperInstallError = (error: unknown): AppHelperError => {
  if (isAppHelperError(error)) {
    return error
  }
  const message = error instanceof Error ? error.message : `${error}`
  if (error instanceof SudoCancelledError) {
    return new AppHelperError(error.code, message, error.stderr)
  }
  if (error instanceof WindowsSudoError) {
    return new AppHelperError(error.code, error.message, error.stderr)
  }
  const rawStderr = (error as { stderr?: unknown } | null)?.stderr
  const stderr = typeof rawStderr === 'string' ? rawStderr : undefined
  // The existing macOS Sudo applet includes stderr in Error.message.
  const diagnostic = stderr ?? message
  const marker = diagnostic.match(/PHOENIXSERV_HELPER_INSTALL_ERROR:([a-z_]+):(.*)/i)
  if (marker && installerErrorCodes.has(marker[1] as AppHelperErrorCode)) {
    return new AppHelperError(
      marker[1] as AppHelperErrorCode,
      marker[2].trim(),
      stderr ?? diagnostic.slice(marker.index)
    )
  }
  return new AppHelperError('helper_execution_failed', message, stderr)
}

const lazySudo: SudoExec = async (...args) => {
  const { exec } = await import('@shared/Sudo')
  try {
    return await exec(...args)
  } catch (error) {
    // The macOS applet embeds the command and stderr in its error message.
    const prefix = `Command failed: ${args[0]}\n`
    if (isMacOS() && error instanceof Error && error.message.startsWith(prefix)) {
      Object.assign(error, { stderr: error.message.slice(prefix.length) })
    }
    throw error
  }
}

const quoteLinuxShell = (value: string) => `'${value.replace(/'/g, "'\\''")}'`

function checkLinuxInstallSource(file: string, appRoot: string) {
  if (!file.startsWith(`${appRoot}/`)) throw new Error('Invalid PhoeniXServ installer resource path')
  if (!statSync(file).isFile()) throw new Error(`Invalid PhoeniXServ installer resource: ${file}`)
}

const linuxInstallCommand = (
  script: string,
  bin: string,
  role: string,
  dataPath: string,
  appRoot: string
) => {
  const args = [script, bin, role, dataPath, appRoot]
  return { command: `/bin/bash ${args.map(quoteLinuxShell).join(' ')}` }
}

// Verify the source application in place, then stage only the three installer
// resources. Byte copies avoid importing Finder flags, ACLs and quarantine.
export const macOSHelperBootstrap = `set -eu
umask 077
mode="$1"
source="$2"
role="$6"
data="$7"
# Resolve the fixed staging location; system parent permissions are user-managed.
for parent in / /private /private/var /private/var/root; do
  [ -d "$parent" ] && [ ! -L "$parent" ] || { echo 'PHOENIXSERV_HELPER_INSTALL_ERROR:helper_acl_invalid:Invalid staging parent' >&2; exit 1; }
done
stage=$(/usr/bin/mktemp -d /private/var/root/phoenixserv-helper-install.XXXXXXXX)
trap '/bin/rm -rf "$stage"' EXIT HUP INT TERM
# This newly created staging directory is private to the elevated operation.
# Remove inherited ACLs before creating the files that will run as root.
/bin/chmod -N "$stage"
if [ "$mode" = production ]; then
  resources="$source/Contents/Resources"
  for path in "$source" "$source/Contents" "$resources" "$resources/helper" "$resources/plist" "$resources/helper/phoenixserv-helper-init.sh" "$resources/helper/phoenixserv-helper" "$resources/plist/com.phoenixserv.helper.plist"; do
    [ ! -L "$path" ] || { echo 'PHOENIXSERV_HELPER_INSTALL_ERROR:helper_signature_invalid:Symlink in installer resource path' >&2; exit 1; }
  done
  /usr/bin/codesign --verify --deep --strict --all-architectures -R '=identifier "phpstudy.xpfme.com" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "956BZQ2F2P"' "$source" || { echo 'PHOENIXSERV_HELPER_INSTALL_ERROR:helper_signature_invalid:PhoeniXServ application signature or resources are invalid. Use an officially signed build.' >&2; exit 1; }
  [ "$(/usr/libexec/PlistBuddy -c 'Print :PhoeniXServHelperProtocolVersion' "$source/Contents/Info.plist")" = ${HelperVersion} ] || { echo 'PHOENIXSERV_HELPER_INSTALL_ERROR:helper_version_mismatch:Unsupported signed helper installation protocol' >&2; exit 1; }
  binary_source="$resources/helper/phoenixserv-helper"
  installer_source="$resources/helper/phoenixserv-helper-init.sh"
  plist_source="$resources/plist/com.phoenixserv.helper.plist"
elif [ "$mode" = development ]; then
  echo 'Explicit administrator development installation: unsigned helper and installer.' >&2
  binary_source="$3"
  installer_source="$4"
  plist_source="$5"
else
  echo 'Invalid installer mode' >&2
  exit 1
fi
binary="$stage/phoenixserv-helper"
installer="$stage/phoenixserv-helper-init.sh"
plist="$stage/com.phoenixserv.helper.plist"
for file in "$binary_source" "$installer_source" "$plist_source"; do
  [ -f "$file" ] && [ ! -L "$file" ] || { echo 'Invalid installer resource' >&2; exit 1; }
done
/bin/cat "$binary_source" > "$binary"
/bin/cat "$installer_source" > "$installer"
/bin/cat "$plist_source" > "$plist"
/bin/chmod 0700 "$stage" "$binary"
/usr/bin/xattr -dr com.apple.quarantine "$binary" "$installer" "$plist"
if [ "$mode" = production ]; then
  /usr/bin/codesign --verify --strict --all-architectures -R '=identifier "phoenixserv-helper" and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = "956BZQ2F2P"' "$binary" || { echo 'PHOENIXSERV_HELPER_INSTALL_ERROR:helper_signature_invalid:PhoeniXServ helper signature is invalid. Use an officially signed build.' >&2; exit 1; }
fi
/bin/sh "$installer" "$binary" "$plist" "$role" "$data"
`

type MacOSHelperInstallOptions = {
  mode: 'production' | 'development'
  source: string
  binary: string
  installer: string
  plist: string
  role: string
  dataRoot: string
}

export function buildMacOSHelperInstallCommand(options: MacOSHelperInstallOptions): string {
  const args = [
    options.mode,
    options.source,
    options.binary,
    options.installer,
    options.plist,
    options.role,
    options.dataRoot
  ]
  return `/usr/bin/sudo /usr/bin/env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin /bin/sh -c ${quoteLinuxShell(macOSHelperBootstrap)} phoenixserv-helper-bootstrap ${args.map(quoteLinuxShell).join(' ')}`
}

type AppHelperDeps = {
  appHelperCheck: typeof AppHelperCheck
  sudo: SudoExec
  installWindows: typeof runWindowsHelperInstaller
  recoverWindowsHelper: typeof recoverWindowsHelper
  windowsDiagnostics: (getIdentity?: typeof getWindowsHelperIdentity) => Promise<string>
}

const defaultAppHelperDeps: AppHelperDeps = {
  appHelperCheck: AppHelperCheck,
  sudo: lazySudo,
  installWindows: runWindowsHelperInstaller,
  recoverWindowsHelper,
  windowsDiagnostics: async (getIdentity = getWindowsHelperIdentity) =>
    readWindowsHelperDiagnostics(await getIdentity(), HelperVersion)
}

export class AppHelper {
  state: 'normal' | 'installing' | 'installed' = 'normal'

  private installation?: Promise<boolean>
  private preparation?: Promise<boolean>
  private terminalInstallation = false

  private _onMessage?: AppHelperCallback

  private _onSuduExecSuccess?: CallbackFn

  constructor(private readonly deps: AppHelperDeps = defaultAppHelperDeps) {}

  onStatusMessage(fn: AppHelperCallback) {
    this._onMessage = fn
  }

  onSuduExecSuccess(fn: CallbackFn) {
    this._onSuduExecSuccess = fn
  }

  private emitStatus(
    state: AppHelperMessage['state'],
    reason?: string,
    installationPerformed?: boolean,
    stderr?: string
  ) {
    // Status notifications are a UI side effect. A destroyed window or failed IPC must not turn an already healthy Helper
    // into an install failure, nor overwrite the real install error or break the installation finally.
    try {
      this._onMessage?.({
        state,
        reason,
        ...(stderr ? { stderr } : {}),
        // Other states keep their fields; this flag is execution-result information, not a persistent install state cache.
        ...(installationPerformed === undefined ? {} : { installationPerformed })
      })
    } catch (error) {
      void appDebugLog('[AppHelper][status-notify]', String(error)).catch(() => {})
    }
  }

  async command(getIdentity = getWindowsHelperIdentity): Promise<{
    command: string
    icns: string
    windowsScript?: string
  }> {
    if (isWindows()) {
      const bin = getWindowsHelperBinaryPath()
      const backupBin = is.production() ? join(dirname(bin), 'phoenixserv-helper-backup.exe') : bin
      if (!bin || (!windowsHelperBinaryExists() && !existsSync(backupBin))) {
        throw new AppHelperError('helper_binary_missing', `Windows helper binary missing: ${bin}`)
      }
      const tmpl = await readFile(
        join(global.Server.Static!, 'sh/phoenixserv-auto-start-now.ps1'),
        'utf-8'
      )
      const windowsIdentity = await getIdentity()
      const windowsScript = buildWindowsHelperInstallScript(tmpl, {
        identity: windowsIdentity,
        executable: windowsHelperInstalledPath(windowsIdentity),
        sourceExecutable: bin,
        backupExecutable: backupBin,
        dataPath: dirname(global.Server.AppDir!),
        helperVersion: HelperVersion
      })
      return { command: '', icns: '', windowsScript }
    }
    if (isLinux()) {
      const account = userInfo()
      const appRoot = PathResolve(global.Server.Static!, '../../../../')
      const helperFile = global.Server.isArmArch
        ? 'phoenixserv-helper-linux-arm64'
        : 'phoenixserv-helper-linux-amd64-v1'
      const binary = is.production()
        ? join(appRoot, 'helper/phoenixserv-helper')
        : PathResolve(global.Server.Static!, '../../../src/helper-go/dist', helperFile)
      const script = is.production()
        ? join(appRoot, 'helper/phoenixserv-helper-init.sh')
        : join(global.Server.Static!, 'sh/phoenixserv-helper-init.sh')
      if (is.production()) {
        checkLinuxInstallSource(binary, appRoot)
        checkLinuxInstallSource(script, appRoot)
      }
      return {
        ...linuxInstallCommand(
          script,
          binary,
          `${account.uid}:${account.gid}`,
          dirname(global.Server.AppDir!),
          appRoot
        ),
        icns: join(appRoot, 'Icon@256x256.icns')
      }
    }
    if (isMacOS()) {
      const account = userInfo()
      const production = is.production()
      const appRoot = PathResolve(global.Server.Static!, '../../../../')
      const helperFile = global.Server.isArmArch
        ? 'phoenixserv-helper-darwin-arm64'
        : 'phoenixserv-helper-darwin-amd64'
      return {
        command: buildMacOSHelperInstallCommand({
          mode: production ? 'production' : 'development',
          source: production ? dirname(dirname(appRoot)) : '',
          binary: production
            ? ''
            : PathResolve(global.Server.Static!, '../../../src/helper-go/dist', helperFile),
          installer: production ? '' : join(global.Server.Static!, 'sh/phoenixserv-helper-init.sh'),
          plist: production
            ? ''
            : PathResolve(global.Server.Static!, '../../../build/plist/com.phoenixserv.helper.plist'),
          role: `${account.uid}:${account.gid}`,
          dataRoot: realpathSync(dirname(global.Server.AppDir!))
        }),
        icns: production
          ? join(appRoot, 'icon.icns')
          : PathResolve(global.Server.Static!, '../../../build/Icon.icns')
      }
    }
    throw new Error('Unsupported helper installer platform')
  }

  needInstall(reason?: string) {
    if (this.state === 'normal') {
      this.emitStatus('needInstall', reason)
    }
  }

  fallbackToUac(reason?: string) {
    this.emitStatus('fallbackToUac', reason)
  }

  initHelper() {
    return this.startInstallation(() => this.install())
  }

  /** A business request may only check/recover an existing instance; installation must come from the install IPC confirmed by the renderer. */
  ensureReady(): Promise<boolean> {
    if (this.installation) return this.installation
    if (this.preparation) return this.preparation
    this.preparation = this.checkOrRecover()
      .then(() => true)
      .catch((error) => {
        const reason = toAppHelperInstallError(error)
        if (isAppHelperUnavailableError(reason)) this.needInstall(reason.code)
        // The current business request did not complete, so keep the failure; a notice must never implicitly approve an install or replay the action.
        throw reason
      })
      .finally(() => {
        this.preparation = undefined
      })
    return this.preparation
  }

  /** The main process retains ownership through actual terminal exit and health. */
  installInTerminal(
    execute: (options: Awaited<ReturnType<AppHelper['command']>>) => Promise<void>
  ) {
    return this.startInstallation(async () => {
      try {
        const options = await this.command()
        await execute(options)
        return await this.verifyHelperReady()
      } catch (error) {
        void appDebugLog(
          '[AppHelper][terminal-install][error]',
          error instanceof Error ? (error.stack ?? error.message) : String(error)
        ).catch(() => {})
        throw error
      }
    }, true)
  }

  private startInstallation(run: () => Promise<boolean>, terminal = false): Promise<boolean> {
    if (this.installation) {
      if (!terminal && !this.terminalInstallation) return this.installation
      return Promise.reject(new Error('PhoeniXServ helper installation is already in progress'))
    }
    this.state = 'installing'
    this.terminalInstallation = terminal
    this.installation = run().finally(() => {
      this.state = 'normal'
      this.terminalInstallation = false
      this.installation = undefined
    })
    return this.installation
  }

  /** Verify a terminal installation without starting another authorization request. */
  async verifyHelperReady(): Promise<boolean> {
    await waitForHelperHealth(() => this.deps.appHelperCheck())
    await this.afterHelperReady()
    return true
  }

  private async afterHelperReady() {
    try {
      await this._onSuduExecSuccess?.()
    } catch (callbackError) {
      appDebugLog('[AppHelper][post-ready]', String(callbackError)).catch(() => {})
    }
  }

  private async checkOrRecover(getIdentity?: typeof getWindowsHelperIdentity): Promise<void> {
    try {
      await this.deps.appHelperCheck(getIdentity)
    } catch (error) {
      const reason = toAppHelperInstallError(error)
      appDebugLog('[AppHelper][repair]', `${reason.code}: ${reason.message}`).catch(() => {})
      if (reason.code === 'helper_pipe_unreachable' || reason.code === 'helper_unreachable') {
        try {
          if (await this.deps.recoverWindowsHelper(getIdentity)) {
            await waitForHelperHealth(() => this.deps.appHelperCheck(getIdentity), {
              deadlineMs: 10_000
            })
            return
          }
        } catch (recoveryError) {
          appDebugLog('[AppHelper][recover]', String(recoveryError)).catch(() => {})
        }
      }
      throw reason
    }
  }

  private async install(): Promise<boolean> {
    let windowsInstallation = false
    // Only this install shares the identity query; the original user token is captured before UAC, with no cross-request/SID cache.
    let identity: ReturnType<typeof getWindowsHelperIdentity> | undefined
    const getIdentity = () =>
      (identity ??= getWindowsHelperIdentity().catch((error) => {
        identity = undefined
        throw error
      }))
    // Every initHelper runs a health check. Record it only when a real install ran this time; a recovered task or
    // an already healthy return are both false; later health verification failures still go through catch, never a success terminal.
    let installationPerformed = false
    try {
      let healthy = false
      try {
        await this.checkOrRecover(getIdentity)
        healthy = true
      } catch {
        // Only an explicit install entry may continue to an elevated install after a failed check/recovery.
      }
      if (!healthy) {
        this.emitStatus('needInstall')
        this.emitStatus('installing')
        const { command, icns, windowsScript } = await this.command(getIdentity)
        windowsInstallation = !!windowsScript
        const { stdout, stderr } = windowsScript
          ? await this.deps.installWindows(windowsScript)
          : await this.deps.sudo(command, { name: 'PhoeniXServ', ...(icns ? { icns } : {}) })
        appDebugLog('[AppHelper][install]', `${stdout}\n${stderr}`).catch(() => {})
        installationPerformed = true
        this.state = 'installed'
        await waitForHelperHealth(() => this.deps.appHelperCheck(getIdentity))
      }
      await this.afterHelperReady()
      this.emitStatus('checkSuccess', undefined, installationPerformed)
      return true
    } catch (error) {
      const appError = toAppHelperInstallError(error)
      if (windowsInstallation && appError.code !== 'elevation_uac_cancelled') {
        try {
          const diagnostics = await this.deps.windowsDiagnostics(getIdentity)
          appError.stderr = [appError.message, diagnostics, appError.stderr]
            .filter(Boolean)
            .join('\n')
        } catch {
          /* Keep the original installation error. */
        }
      }
      appDebugLog(
        '[AppHelper][install][error]',
        [
          `${appError.code}: ${appError.message}`,
          appError.stderr,
          error instanceof Error ? error.stack : String(error)
        ]
          .filter(Boolean)
          .join('\n')
      ).catch(() => {})
      this.emitStatus('installFaild', appError.code, undefined, appError.stderr ?? appError.message)
      throw appError
    }
  }
}

export const createAppHelper = (deps: Partial<AppHelperDeps> = {}) => {
  return new AppHelper({
    ...defaultAppHelperDeps,
    ...deps
  })
}

export default createAppHelper()
