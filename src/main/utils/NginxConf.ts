import { join } from 'node:path'
import { mkdirp, readFile, writeFile } from '@shared/fs-extra'
import { existsSync } from 'node:fs'

/**
 * Extract and configure Nginx
 */
const extractNginxConfig = async () => {
  const { default: compressing } = await import('compressing')
  await compressing.zip.uncompress(join(__static, 'zip/nginx-common.zip'), global.Server.NginxDir!)
  await configureNginxFile()
}

/**
 * Write the Nginx config file
 */
const configureNginxFile = async () => {
  const ngconf = join(global.Server.NginxDir!, 'common/conf/nginx.conf')
  const content = await readFile(ngconf, 'utf-8')
  const newContent = content
    .replace(/#PREFIX#/g, global.Server.NginxDir!)
    .replace('#VHostPath#', join(global.Server.BaseDir!, 'vhost/nginx'))

  await writeFile(ngconf, newContent)
  await writeFile(join(global.Server.NginxDir!, 'common/conf/nginx.conf.default'), newContent)
}

/**
 * Set the Nginx configuration
 */
export const SetupNginxConfig = () => {
  const httpdconf = join(global.Server.ApacheDir!, 'common/conf/')
  mkdirp(httpdconf).then().catch()

  const ngconf = join(global.Server.NginxDir!, 'common/conf/nginx.conf')
  if (!existsSync(ngconf)) {
    void extractNginxConfig().catch(() => {})
  }
}
