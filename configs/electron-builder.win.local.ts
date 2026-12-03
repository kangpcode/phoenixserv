import type { Configuration } from 'electron-builder'
import productionConfig from './electron-builder.win'

const config: Configuration = {
  ...productionConfig,
  directories: {
    ...productionConfig.directories,
    output: 'release'
  },
  artifactName: 'PhoeniXServ-Local-Setup-${version}.${ext}',
  win: {
    ...productionConfig.win,
    signExecutable: false,
    target: {
      target: 'nsis',
      arch: ['x64']
    }
  },
  portable: {
    ...productionConfig.portable,
    artifactName: 'PhoeniXServ-Local-Portable-${version}.${ext}'
  }
}

export default config
