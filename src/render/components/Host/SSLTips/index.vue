<template>
  <el-popover placement="top" :title="I18nT('base.attention')" width="480px" trigger="hover">
    <template #reference>
      <yb-icon
        :svg="import('@/svg/question.svg?raw')"
        width="12"
        height="12"
        style="margin-left: 5px"
      ></yb-icon>
    </template>
    <template #default>
      <div>
        <div class="mb-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
          {{ I18nT('host.sslLetsEncryptHint') }}
        </div>
        <pre class="break-words whitespace-pre-wrap" v-html="I18nT('host.sslTips')"></pre>
        <pre
          class="mt-2 break-words whitespace-pre-wrap"
          v-html="I18nT('host.sslTipsBrowser')"
        ></pre>
        <div class="mt-4">
          <el-button size="small" @click.stop="copyCommand">{{
            I18nT('host.copyCommand')
          }}</el-button>
          <el-button size="small" @click.stop="showFile">{{ I18nT('host.showFile') }}</el-button>
        </div>
      </div>
    </template>
  </el-popover>
</template>
<script lang="ts" setup>
  import { I18nT } from '@lang/index'
  import { MessageSuccess } from '@/util/Element'
  import { join } from '@/util/path-browserify'
  import { shell, clipboard } from '@/util/NodeFn'

  // Chrome/Chromium/Edge on Linux and Firefox on Linux/macOS ignore the system
  // store and read an NSS database, so the manual command has to import the CA
  // there as well. PhoeniXServ ships certutil; a system one still wins.
  // Each entry is a shell word: quote literal paths, leave profile globs bare.
  const nssImporter = (databases: string[]) => {
    return [
      `for DB in ${databases.join(' ')}; do`,
      `  [ -f "$DB/cert9.db" ] || continue`,
      `  "$CERTUTIL" -d "sql:$DB" -D -n PhoeniXServ-Root-CA 2>/dev/null`,
      `  "$CERTUTIL" -d "sql:$DB" -A -t "C,," -n PhoeniXServ-Root-CA -i "$CERT"`,
      `done`
    ].join('\n')
  }

  const copyCommand = () => {
    const CARoot = join(window.Server.BaseDir!, 'CA')
    const CARootFile = join(window.Server.BaseDir!, 'CA/PhoeniXServ-Root-CA.crt')
    const certutilFallback = join(
      window.Server.BaseDir!,
      'bin',
      window.Server.isArmArch ? 'certutil-arm64' : 'certutil-x64'
    )
    let command = ''
    if (window.Server.isMacOS) {
      const brewCertutil = window.Server.isArmArch
        ? '/opt/homebrew/bin/certutil'
        : '/usr/local/bin/certutil'
      command = `cd "${CARoot}" && sudo -S security add-trusted-cert -d -r trustRoot -k "/Library/Keychains/System.keychain" "PhoeniXServ-Root-CA.crt"`
      command += `\nCERT="${CARootFile}"`
      command += `\nCERTUTIL="$(command -v certutil 2>/dev/null || echo "${brewCertutil}")"`
      command += `\n${nssImporter(['"$HOME/Library/Application Support/Firefox/Profiles"/*'])}`
    } else if (window.Server.isWindows) {
      command = `certutil -addstore root "${CARootFile}"`
    } else {
      const caFileName = 'PhoeniXServ-Root-CA'
      command = `sudo sh -c 'if [ -d /usr/local/share/ca-certificates ]; then cp "'${CARootFile}'" "/usr/local/share/ca-certificates/'${caFileName}'" && update-ca-certificates; elif [ -d /etc/pki/ca-trust/source/anchors ]; then cp "'${CARootFile}'" "/etc/pki/ca-trust/source/anchors/'${caFileName}'" && update-ca-trust extract; else echo "Unsupported Linux distribution" && exit 1; fi'`
      command += `\nCERT="${CARootFile}"`
      command += `\nCERTUTIL="$(command -v certutil 2>/dev/null || echo "${certutilFallback}")"`
      command += `\nDB="$HOME/.pki/nssdb"; if [ -d "$HOME/.local/share/pki/nssdb" ]; then DB="$HOME/.local/share/pki/nssdb"; fi; mkdir -p "$DB"; [ -f "$DB/cert9.db" ] || "$CERTUTIL" -d "sql:$DB" -N --empty-password 2>/dev/null`
      command += `\n${nssImporter([
        '"$DB"',
        '$HOME/.mozilla/firefox/*',
        '$HOME/snap/firefox/common/.mozilla/firefox/*',
        '$HOME/.var/app/org.mozilla.firefox/.mozilla/firefox/*'
      ])}`
      command += `\necho "Restart Chrome and Firefox"`
    }
    clipboard.writeText(command)
    MessageSuccess(I18nT('base.copySuccess'))
  }
  const showFile = () => {
    const CARoot = join(window.Server.BaseDir!, 'CA/PhoeniXServ-Root-CA.crt')
    shell.showItemInFolder(CARoot)
  }
</script>
