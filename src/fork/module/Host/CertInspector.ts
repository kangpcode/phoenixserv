import { existsSync, readFileSync } from 'fs'
import { delimiter, join } from 'path'
import { X509Certificate } from 'crypto'
import { isWindows } from '@shared/utils'
import { copyFile, zipUnpack } from '../../Fn'

export type SSLCertificateProvider =
  'letsencrypt' | 'mkcert' | 'phoenixserv-ca' | 'custom' | 'unknown'

export interface InspectedCertificate {
  path: string
  exists: boolean
  provider: SSLCertificateProvider
  subject: string
  issuer: string
  validFrom: string
  validTo: string
  daysRemaining: number
  expired: boolean
  serialNumber: string
  fingerprint256: string
  subjectAltName: string
  sans: string[]
  isSelfSigned: boolean
  isLetsEncrypt: boolean
  isMkcert: boolean
  isStaging: boolean
  error?: string
}

const LETSENCRYPT_ISSUER_RE =
  /Let's Encrypt|ISRG Root|\b(R3|R10|R11|R12|R13|R14|E5|E6|E7|E8|E9)\b|\(STAGING\)|Artificial Apricot|Counterfeit Cashew|Pretend Pear|Wannabe Watermelon|Bogus Broccoli/i

const LETSENCRYPT_STAGING_RE =
  /\(STAGING\)|Artificial Apricot|Counterfeit Cashew|Pretend Pear|Wannabe Watermelon|Bogus Broccoli/i

export const detectProviderFromIssuer = (issuer: string, subject = ''): SSLCertificateProvider => {
  if (!issuer) return 'unknown'
  if (LETSENCRYPT_ISSUER_RE.test(issuer)) return 'letsencrypt'
  if (/mkcert/i.test(issuer)) return 'mkcert'
  if (/PhoeniXServ-Root-CA|PhpWebStudy-Root-CA/i.test(issuer)) return 'phoenixserv-ca'
  if (subject && issuer === subject) return 'custom'
  return 'custom'
}

export const parseSanDomains = (subjectAltName: string): string[] => {
  if (!subjectAltName) return []
  return subjectAltName
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith('DNS:'))
    .map((entry) => entry.slice(4).trim().toLowerCase())
    .filter(Boolean)
}

export const extractLeafCertificatePem = (pemBundle: string): string => {
  const match = pemBundle.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)
  return match ? match[0] : pemBundle
}

export const inspectCertificatePem = (pem: string, certPath = ''): InspectedCertificate => {
  try {
    const leafPem = extractLeafCertificatePem(pem)
    const cert = new X509Certificate(leafPem)
    const validToMs = Date.parse(cert.validTo)
    const nowMs = Date.now()
    const daysRemaining = Number.isFinite(validToMs)
      ? Math.floor((validToMs - nowMs) / (1000 * 60 * 60 * 24))
      : 0
    const expired = Number.isFinite(validToMs) ? validToMs <= nowMs : false
    const provider = detectProviderFromIssuer(cert.issuer, cert.subject)
    const isStaging = LETSENCRYPT_STAGING_RE.test(cert.issuer)
    let isSelfSigned = cert.issuer === cert.subject
    if (!isSelfSigned) {
      try {
        isSelfSigned = cert.checkIssued(cert) && cert.verify(cert.publicKey)
      } catch {
        isSelfSigned = false
      }
    }
    const sanRaw = cert.subjectAltName ?? ''
    return {
      path: certPath,
      exists: true,
      provider,
      subject: cert.subject,
      issuer: cert.issuer,
      validFrom: cert.validFrom,
      validTo: cert.validTo,
      daysRemaining,
      expired,
      serialNumber: cert.serialNumber,
      fingerprint256: cert.fingerprint256,
      subjectAltName: sanRaw,
      sans: parseSanDomains(sanRaw),
      isSelfSigned,
      isLetsEncrypt: provider === 'letsencrypt',
      isMkcert: provider === 'mkcert',
      isStaging
    }
  } catch (err: any) {
    return {
      path: certPath,
      exists: Boolean(pem),
      provider: 'unknown',
      subject: '',
      issuer: '',
      validFrom: '',
      validTo: '',
      daysRemaining: 0,
      expired: true,
      serialNumber: '',
      fingerprint256: '',
      subjectAltName: '',
      sans: [],
      isSelfSigned: false,
      isLetsEncrypt: false,
      isMkcert: false,
      isStaging: false,
      error: err?.message ?? String(err)
    }
  }
}

export const inspectCertificateFile = (certPath: string): InspectedCertificate => {
  if (!certPath || !existsSync(certPath)) {
    return {
      path: certPath,
      exists: false,
      provider: 'unknown',
      subject: '',
      issuer: '',
      validFrom: '',
      validTo: '',
      daysRemaining: 0,
      expired: true,
      serialNumber: '',
      fingerprint256: '',
      subjectAltName: '',
      sans: [],
      isSelfSigned: false,
      isLetsEncrypt: false,
      isMkcert: false,
      isStaging: false
    }
  }
  const pem = readFileSync(certPath, 'utf-8')
  return inspectCertificatePem(pem, certPath)
}

export const resolveOpenSslBin = async (): Promise<{ bin: string; config?: string }> => {
  if (isWindows()) {
    const openssl = join(global.Server.AppDir!, 'openssl/bin/openssl.exe')
    if (!existsSync(openssl) && global.Server.Static && global.Server.AppDir) {
      await zipUnpack(join(global.Server.Static, 'zip/openssl.7z'), global.Server.AppDir)
    }
    const opensslCnf = join(global.Server.AppDir!, 'openssl/openssl.cnf')
    if (!existsSync(opensslCnf) && global.Server.Static) {
      await copyFile(join(global.Server.Static, 'tmpl/openssl.cnf'), opensslCnf)
    }
    return { bin: openssl, config: existsSync(opensslCnf) ? opensslCnf : undefined }
  }
  const candidates = ['/usr/bin/openssl', '/usr/local/bin/openssl', '/opt/homebrew/bin/openssl']
  const fromPath = (process.env.PATH ?? '')
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, 'openssl'))
  const bin = [...candidates, ...fromPath].find((file) => existsSync(file)) ?? 'openssl'
  return { bin }
}
