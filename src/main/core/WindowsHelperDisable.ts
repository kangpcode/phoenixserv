/** main owns the lifecycle of Helper management operations; the shared layer only provides identity contracts and authenticated transport. */
import {
  getWindowsHelperIdentity,
  windowsHelperArguments,
  type WindowsHelperIdentity
} from '@shared/WindowsHelperIdentity'
import { isWindowsProcessElevated, withWindowsElevationLease } from '@shared/WindowsPrivilege'
import { buildWindowsHelperProcessStopScript } from '@shared/WindowsHelperProcess'
import { runWindowsAction } from '@shared/WindowsElevation'
import { access } from 'node:fs/promises'

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`
// Disabling spans pages and involves SYSTEM processes; repeated commands share one maintenance operation and its final result.
let pending: Promise<boolean> | undefined

/**
 * Only stop the exact task and instance program derived from the original user SID. SYSTEM principal, action, arguments and
 * logon-triggered SID must all match before the task is changed; any suspicious definition is rejected explicitly.
 * Disabling the task prevents it from starting at the next logon, then waits for the process to exit; installed files stay for a later repair.
 */
export const buildWindowsHelperDisableScript = (identity: WindowsHelperIdentity): string => `
$ErrorActionPreference = 'Stop'
$scheduler = New-Object -ComObject 'Schedule.Service'
$scheduler.Connect()
$task = $null
try { $task = $scheduler.GetFolder(${quote(identity.taskFolder)}).GetTask(${quote(identity.taskName)}) }
catch { if (($_.Exception.HResult -band 65535) -ne 2 -and ($_.Exception.HResult -band 65535) -ne 3) { throw } }
if ($null -ne $task) {
  # Approving UAC across accounts does not change the target SID; never stop other users by program name or an old fixed task name.
  $definition = $task.Definition
  $principal = [string]$definition.Principal.UserId
  if ($principal -notmatch '^S-1-') { $principal = (New-Object Security.Principal.NTAccount($principal)).Translate([Security.Principal.SecurityIdentifier]).Value }
  if ($principal -ne 'S-1-5-18' -or $definition.Principal.LogonType -ne 5 -or $definition.Principal.RunLevel -ne 1 -or $definition.Actions.Count -ne 1 -or $definition.Triggers.Count -ne 1 -or
      [IO.Path]::GetFullPath($definition.Actions.Item(1).Path) -ine ${quote(identity.executable)} -or
      $definition.Actions.Item(1).Arguments -cne ${quote(windowsHelperArguments(identity))}) {
    throw 'Refusing to stop an unverified PhoeniXServ Helper task'
  }
  $triggerSid = [string]$definition.Triggers.Item(1).UserId
  if ($triggerSid -notmatch '^S-1-') { $triggerSid = (New-Object Security.Principal.NTAccount($triggerSid)).Translate([Security.Principal.SecurityIdentifier]).Value }
  if ($triggerSid -cne ${quote(identity.sid)}) { throw 'Refusing to stop another user Helper task' }
  $task.Enabled = $false
  # Disable auto-restart first, then stop. If the task change succeeds but the process fails to exit, report failure rather than a fake disable.
  $task.Stop(0)
}
${buildWindowsHelperProcessStopScript({
  instanceId: identity.instanceId,
  sid: identity.sid,
  executablePaths: [identity.executable]
})}
if ($null -ne $task) {
  $deadline = [DateTime]::UtcNow.AddSeconds(10)
  while ($task.State -in @(2, 4) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 100 }
  if ($task.State -in @(2, 4) -or $task.Enabled) { throw 'PhoeniXServ Helper did not stop' }
}
$global:PhoeniXServActionResult = $true
`

/** An elevated process maintains the task directly; a normal process requests one coordinated UAC only for this maintenance command. */
export const disableWindowsHelper = (): Promise<boolean> => {
  pending ??= (async () => {
    const identity = await getWindowsHelperIdentity()
    try {
      // If installation was interrupted or config lost, the task/process may still exist. Skip disabling only when the whole instance directory
      // is absent; a missing instance.json does not prove Helper was never installed.
      await access(identity.instanceRoot)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true
      // Failing to enumerate the instance directory with the original token does not prove absence; the later authorized maintenance script verifies and handles it.
      if (!['EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
    const script = buildWindowsHelperDisableScript(identity)
    return (await isWindowsProcessElevated())
      ? await runWindowsAction<boolean>(script, false)
      : await withWindowsElevationLease(() => runWindowsAction<boolean>(script, true))
  })().finally(() => {
    pending = undefined
  })
  return pending
}
