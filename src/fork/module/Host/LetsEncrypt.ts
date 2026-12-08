import http from 'http'
import { isIP } from 'net'
import { createHash, createPrivateKey, generateKeyPairSync, sign, type KeyObject } from 'crypto'
import { existsSync } from 'fs'
import { join, dirname } from 'path'
import type { AppHost } from '@shared/app'
import { chmod, hostAlias, mkdirp, readFile, remove, writeFile } from '../../Fn'
import { inspectCertificateFile, inspectCertificatePem } from './CertInspector'

export const LETSENCRYPT_PROD_DIRECTORY = 'https://acme-v02.api.letsencrypt.org/directory'
export const LETSENCRYPT_STAGING_DIRECTORY =
  'https://acme-staging-v02.api.letsencrypt.org/directory'

const LOCAL_ONLY_TLDS = new Set([
  'test',
  'localhost',
  'local',
  'internal',
  'lan',
  'home',
  'arpa',
  'example',
  'invalid',
  'localdomain'
])

export interface AcmeDomainCheckResult {
  valid: boolean
  domains: string[]
  invalidDomains: string[]
  reason?: string
}

export const isPublicAcmeDomain = (rawDomain: string): boolean => {
  const domain = rawDomain.trim().toLowerCase().replace(/\.$/, '')
  if (!domain) return false
  if (domain.includes('*')) return false
  if (domain === 'localhost' || isIP(domain) !== 0) return false
  const labels = domain.split('.').filter(Boolean)
  if (labels.length < 2) return false
  const tld = labels[labels.length - 1]
  if (LOCAL_ONLY_TLDS.has(tld)) return false
  return labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
}

export const validateAcmeDomains = (rawDomains: string[]): AcmeDomainCheckResult => {
  const unique = Array.from(new Set(rawDomains.map((d) => d.trim().toLowerCase()).filter(Boolean)))
  if (unique.length === 0) {
    return {
      valid: false,
      domains: [],
      invalidDomains: [],
      reason: "No domain name specified for Let's Encrypt certificate issuance."
    }
  }
  const invalidDomains = unique.filter((d) => !isPublicAcmeDomain(d))
  if (invalidDomains.length > 0) {
    return {
      valid: false,
      domains: unique,
      invalidDomains,
      reason:
        `Let's Encrypt HTTP-01 requires publicly resolvable DNS domains with port 80 reachable from the internet. ` +
        `Non-public or wildcard domain(s) cannot use Let's Encrypt: ${invalidDomains.join(', ')}. ` +
        `Switch SSL Provider to "mkcert" for local development domains (.test, .localhost, .local).`
    }
  }
  return {
    valid: true,
    domains: unique,
    invalidDomains: []
  }
}

export const base64UrlEncode = (input: Buffer | string): string => {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf-8') : input
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export interface EcPublicJwk {
  crv: string
  kty: string
  x: string
  y: string
}

export const computeJwkThumbprint = (jwk: EcPublicJwk): string => {
  // RFC 7638 canonical JSON key order: crv, kty, x, y
  const canonical = JSON.stringify({
    crv: jwk.crv,
    kty: jwk.kty,
    x: jwk.x,
    y: jwk.y
  })
  const digest = createHash('sha256').update(canonical).digest()
  return base64UrlEncode(digest)
}

export const buildKeyAuthorization = (token: string, jwk: EcPublicJwk): string => {
  return `${token}.${computeJwkThumbprint(jwk)}`
}

// --- Minimal DER / ASN.1 PKCS#10 CSR encoder (zero external binary dependency) ---

const encodeDerLength = (len: number): Buffer => {
  if (len < 0x80) return Buffer.from([len])
  const bytes: number[] = []
  let rem = len
  while (rem > 0) {
    bytes.unshift(rem & 0xff)
    rem >>= 8
  }
  return Buffer.from([0x80 | bytes.length, ...bytes])
}

const encodeDerTag = (tag: number, content: Buffer): Buffer => {
  return Buffer.concat([Buffer.from([tag]), encodeDerLength(content.length), content])
}

const encodeDerSequence = (...parts: Buffer[]): Buffer => encodeDerTag(0x30, Buffer.concat(parts))
const encodeDerSet = (...parts: Buffer[]): Buffer => encodeDerTag(0x31, Buffer.concat(parts))

const encodeDerOid = (oid: string): Buffer => {
  const arcs = oid.split('.').map(Number)
  const out: number[] = [arcs[0] * 40 + arcs[1]]
  for (let i = 2; i < arcs.length; i++) {
    let val = arcs[i]
    const enc: number[] = []
    enc.unshift(val & 0x7f)
    val >>= 7
    while (val > 0) {
      enc.unshift(0x80 | (val & 0x7f))
      val >>= 7
    }
    out.push(...enc)
  }
  return encodeDerTag(0x06, Buffer.from(out))
}

const encodeDerBitString = (bytes: Buffer): Buffer =>
  encodeDerTag(0x03, Buffer.concat([Buffer.from([0x00]), bytes]))

export const createPkcs10CsrDer = (
  domains: string[],
  privateKey: KeyObject,
  publicKey: KeyObject
): Buffer => {
  if (domains.length === 0) {
    throw new Error('At least one DNS domain is required to build an ACME CSR')
  }
  const commonName = domains[0]
  const cnAttr = encodeDerSequence(
    encodeDerOid('2.5.4.3'),
    encodeDerTag(0x0c, Buffer.from(commonName, 'utf-8'))
  )
  const subject = encodeDerSequence(encodeDerSet(cnAttr))
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer

  // SubjectAltName extension (2.5.29.17) with dNSName [2] IA5String entries
  const sanEntries = domains.map((d) => encodeDerTag(0x82, Buffer.from(d, 'ascii')))
  const sanValue = encodeDerTag(0x04, encodeDerSequence(...sanEntries))
  const sanExtension = encodeDerSequence(encodeDerOid('2.5.29.17'), sanValue)
  const extensionRequest = encodeDerSequence(
    encodeDerOid('1.2.840.113549.1.9.14'),
    encodeDerSet(encodeDerSequence(sanExtension))
  )
  const attributes = encodeDerTag(0xa0, extensionRequest)

  const version = encodeDerTag(0x02, Buffer.from([0x00]))
  const certRequestInfo = encodeDerSequence(version, subject, spkiDer, attributes)

  // sha256WithRSAEncryption (1.2.840.113549.1.1.11) + NULL
  const sigAlg = encodeDerSequence(encodeDerOid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00]))
  const signature = sign('sha256', certRequestInfo, privateKey)
  return encodeDerSequence(certRequestInfo, sigAlg, encodeDerBitString(signature))
}

interface StoredAcmeAccount {
  directoryUrl: string
  email: string
  kid: string
  privateKeyPem: string
  publicJwk: EcPublicJwk
}

interface AcmeDirectory {
  newNonce: string
  newAccount: string
  newOrder: string
}

const fetchJson = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, init)
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = text
  }
  return { res, text, json }
}

class AcmeHttpClient {
  private directory: AcmeDirectory | null = null
  private replayNonce: string | null = null

  constructor(
    private readonly directoryUrl: string,
    private readonly privateKey: KeyObject,
    private readonly publicJwk: EcPublicJwk,
    private kid: string | null = null
  ) {}

  getAccountKid(): string | null {
    return this.kid
  }

  async initDirectory(): Promise<AcmeDirectory> {
    if (this.directory) return this.directory
    const { res, json } = await fetchJson(this.directoryUrl)
    if (!res.ok || !json?.newNonce || !json?.newAccount || !json?.newOrder) {
      throw new Error(
        `Failed to fetch Let's Encrypt ACME directory (${res.status}): ${JSON.stringify(json)}`
      )
    }
    this.directory = json as AcmeDirectory
    return this.directory
  }

  async freshNonce(): Promise<string> {
    if (this.replayNonce) {
      const nonce = this.replayNonce
      this.replayNonce = null
      return nonce
    }
    const dir = await this.initDirectory()
    const res = await fetch(dir.newNonce, { method: 'HEAD' })
    const nonce = res.headers.get('replay-nonce')
    if (!nonce) {
      throw new Error(`ACME server did not return Replay-Nonce from ${dir.newNonce}`)
    }
    return nonce
  }

  private signJws(url: string, payload: unknown, nonce: string, useJwk: boolean): string {
    const protectedHeader: Record<string, unknown> = {
      alg: 'ES256',
      nonce,
      url
    }
    if (useJwk) {
      protectedHeader.jwk = this.publicJwk
    } else if (this.kid) {
      protectedHeader.kid = this.kid
    } else {
      throw new Error('ACME account KID is required after account registration')
    }

    const protectedB64 = base64UrlEncode(JSON.stringify(protectedHeader))
    const payloadB64 = payload === null ? '' : base64UrlEncode(JSON.stringify(payload))
    const signingInput = `${protectedB64}.${payloadB64}`
    const sig = sign('sha256', Buffer.from(signingInput, 'utf-8'), {
      key: this.privateKey,
      dsaEncoding: 'ieee-p1363'
    })
    return JSON.stringify({
      protected: protectedB64,
      payload: payloadB64,
      signature: base64UrlEncode(sig)
    })
  }

  async post(url: string, payload: unknown, useJwk = false, attempt = 0) {
    const nonce = await this.freshNonce()
    const body = this.signJws(url, payload, nonce, useJwk)
    const { res, text, json } = await fetchJson(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/jose+json',
        'User-Agent': 'PhoeniXServ/2.5.0 ACMEv2'
      },
      body
    })
    const nextNonce = res.headers.get('replay-nonce')
    if (nextNonce) this.replayNonce = nextNonce

    if (res.status === 400 && attempt < 2 && json?.type === 'urn:ietf:params:acme:error:badNonce') {
      this.replayNonce = nextNonce
      return this.post(url, payload, useJwk, attempt + 1)
    }
    if (!res.ok) {
      const detail = json?.detail || text || `HTTP ${res.status}`
      throw new Error(`Let's Encrypt ACME request failed (${url}): ${detail}`)
    }
    const location = res.headers.get('location')
    if (useJwk && location) {
      this.kid = location
    }
    return { res, text, json, location }
  }
}

const loadOrCreateAccount = async (
  caBaseDir: string,
  directoryUrl: string,
  email: string,
  staging: boolean
): Promise<{
  accountFile: string
  client: AcmeHttpClient
  privateKey: KeyObject
  publicJwk: EcPublicJwk
}> => {
  await mkdirp(caBaseDir)
  const accountFile = join(caBaseDir, staging ? 'account-staging.json' : 'account-prod.json')
  if (existsSync(accountFile)) {
    try {
      const parsed = JSON.parse(await readFile(accountFile, 'utf-8')) as StoredAcmeAccount
      if (parsed.privateKeyPem && parsed.publicJwk && parsed.directoryUrl === directoryUrl) {
        const privateKey = createPrivateKey(parsed.privateKeyPem)
        const client = new AcmeHttpClient(directoryUrl, privateKey, parsed.publicJwk, parsed.kid)
        return { accountFile, client, privateKey, publicJwk: parsed.publicJwk }
      }
    } catch {
      // Fall through to re-create account file
    }
  }

  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const exportedJwk = publicKey.export({ format: 'jwk' }) as Record<string, string>
  const publicJwk: EcPublicJwk = {
    crv: exportedJwk.crv,
    kty: exportedJwk.kty,
    x: exportedJwk.x,
    y: exportedJwk.y
  }
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const client = new AcmeHttpClient(directoryUrl, privateKey, publicJwk, null)
  const dir = await client.initDirectory()
  const accountPayload: Record<string, unknown> = {
    termsOfServiceAgreed: true
  }
  if (email.trim()) {
    accountPayload.contact = [`mailto:${email.trim()}`]
  }
  const reg = await client.post(dir.newAccount, accountPayload, true)
  const kid = client.getAccountKid() || reg.location || ''
  const toSave: StoredAcmeAccount = {
    directoryUrl,
    email: email.trim(),
    kid,
    privateKeyPem,
    publicJwk
  }
  await writeFile(accountFile, JSON.stringify(toSave, null, 2))
  await chmod(accountFile, '0600').catch(() => {})
  return { accountFile, client, privateKey, publicJwk }
}

const startEphemeralHttp01Responder = async (
  tokens: Map<string, string>
): Promise<http.Server | null> => {
  const server = http.createServer((req, res) => {
    const prefix = '/.well-known/acme-challenge/'
    const urlPath = (req.url ?? '').split('?')[0]
    if (urlPath.startsWith(prefix)) {
      const token = urlPath.slice(prefix.length)
      const keyAuth = tokens.get(token)
      if (keyAuth) {
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        res.end(keyAuth)
        return
      }
    }
    res.writeHead(404)
    res.end('Not Found')
  })

  return await new Promise<http.Server | null>((resolve) => {
    const onError = () => {
      // Port 80 is already owned by Nginx/Apache/Caddy/FrankenPHP — webroot files handle ACME
      resolve(null)
    }
    server.once('error', onError)
    server.listen(80, '0.0.0.0', () => {
      server.removeListener('error', onError)
      resolve(server)
    })
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface LetsEncryptIssueResult {
  crt: string
  key: string
  reused: boolean
  staging: boolean
}

export const issueLetsEncryptCert = async (
  host: AppHost,
  options?: { directoryUrl?: string }
): Promise<LetsEncryptIssueResult> => {
  const domains = hostAlias(host)
  const domainCheck = validateAcmeDomains(domains)
  if (!domainCheck.valid) {
    throw new Error(domainCheck.reason)
  }

  const baseDir = global.Server.BaseDir!
  const staging = Boolean(host.acmeStaging)
  const directoryUrl =
    options?.directoryUrl || (staging ? LETSENCRYPT_STAGING_DIRECTORY : LETSENCRYPT_PROD_DIRECTORY)
  const acmeRootDir = join(baseDir, 'CA', 'letsencrypt')
  const hostCertDir = join(acmeRootDir, `${host.id}`)
  const certFile = join(hostCertDir, 'fullchain.pem')
  const keyFile = join(hostCertDir, 'privkey.pem')

  // Reuse an already valid non-expired Let's Encrypt certificate covering all domains (> 30 days left)
  if (existsSync(certFile) && existsSync(keyFile)) {
    const existing = inspectCertificateFile(certFile)
    const coversAll = domainCheck.domains.every((d) => existing.sans.includes(d))
    if (
      existing.exists &&
      !existing.expired &&
      existing.daysRemaining > 30 &&
      existing.isLetsEncrypt &&
      !existing.isSelfSigned &&
      existing.isStaging === staging &&
      coversAll
    ) {
      return { crt: certFile, key: keyFile, reused: true, staging }
    }
  }

  const { client, publicJwk } = await loadOrCreateAccount(
    acmeRootDir,
    directoryUrl,
    host.acmeEmail ?? '',
    staging
  )
  const dir = await client.initDirectory()

  const orderRes = await client.post(dir.newOrder, {
    identifiers: domainCheck.domains.map((value) => ({ type: 'dns', value }))
  })
  const orderUrl = orderRes.location
  const orderData = orderRes.json as {
    status: string
    authorizations: string[]
    finalize: string
    certificate?: string
  }
  if (!orderUrl || !orderData?.finalize || !Array.isArray(orderData.authorizations)) {
    throw new Error('ACME server returned an incomplete certificate order response')
  }

  const webrootChallengeDir = host.root ? join(host.root, '.well-known', 'acme-challenge') : null
  const writtenChallengeFiles: string[] = []
  const tokenMap = new Map<string, string>()
  let ephemeralServer: http.Server | null = null

  try {
    if (webrootChallengeDir) {
      await mkdirp(webrootChallengeDir)
    }

    const challengeUrls: string[] = []
    for (const authzUrl of orderData.authorizations) {
      const authzRes = await client.post(authzUrl, null)
      const authz = authzRes.json as {
        status: string
        identifier?: { value: string }
        challenges?: Array<{ type: string; url: string; token: string; status: string }>
      }
      if (authz.status === 'valid') continue
      const http01 = authz.challenges?.find((c) => c.type === 'http-01')
      if (!http01) {
        throw new Error(
          `ACME authorization for ${authz.identifier?.value ?? 'domain'} does not offer http-01`
        )
      }
      const keyAuth = buildKeyAuthorization(http01.token, publicJwk)
      tokenMap.set(http01.token, keyAuth)
      if (webrootChallengeDir) {
        const challengeFile = join(webrootChallengeDir, http01.token)
        await writeFile(challengeFile, keyAuth)
        writtenChallengeFiles.push(challengeFile)
      }
      challengeUrls.push(http01.url)
    }

    if (tokenMap.size > 0) {
      ephemeralServer = await startEphemeralHttp01Responder(tokenMap)
    }

    for (const chUrl of challengeUrls) {
      await client.post(chUrl, {})
    }

    // Poll order until ready / valid / invalid (max 60s)
    let latestOrder = orderData
    for (let i = 0; i < 30; i++) {
      const check = await client.post(orderUrl, null)
      latestOrder = check.json
      if (latestOrder.status === 'ready' || latestOrder.status === 'valid') break
      if (latestOrder.status === 'invalid') {
        throw new Error(
          `Let's Encrypt HTTP-01 challenge failed for ${domainCheck.domains.join(', ')}. ` +
            `Ensure public DNS points to this server and port 80 reaches ${host.root ?? 'this host'}.`
        )
      }
      await sleep(2000)
    }

    if (latestOrder.status !== 'ready' && latestOrder.status !== 'valid') {
      throw new Error(`Let's Encrypt order timed out in state "${latestOrder.status}"`)
    }

    // Generate RSA 2048 leaf key + PKCS#10 CSR
    const leafKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const leafPrivateKeyPem = leafKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    const csrDer = createPkcs10CsrDer(domainCheck.domains, leafKeys.privateKey, leafKeys.publicKey)

    if (latestOrder.status === 'ready') {
      const fin = await client.post(latestOrder.finalize, {
        csr: base64UrlEncode(csrDer)
      })
      latestOrder = fin.json
    }

    for (let i = 0; i < 30; i++) {
      if (latestOrder.status === 'valid' && latestOrder.certificate) break
      if (latestOrder.status === 'invalid') {
        throw new Error(
          `Let's Encrypt certificate finalization failed for ${domainCheck.domains.join(', ')}`
        )
      }
      await sleep(2000)
      const poll = await client.post(orderUrl, null)
      latestOrder = poll.json
    }

    if (latestOrder.status !== 'valid' || !latestOrder.certificate) {
      throw new Error("Let's Encrypt did not issue a valid certificate URL in time")
    }

    const certDownload = await client.post(latestOrder.certificate, null)
    const fullchainPem = (certDownload.text || '').trim()
    if (!fullchainPem.includes('BEGIN CERTIFICATE')) {
      throw new Error("Downloaded Let's Encrypt certificate payload is not valid PEM")
    }

    // Verify certificate is NOT self-signed / PhoeniXServ Root CA
    const inspected = inspectCertificatePem(fullchainPem, certFile)
    if (inspected.isSelfSigned || !inspected.isLetsEncrypt) {
      throw new Error(
        `Issued certificate failed Let's Encrypt verification (issuer: "${inspected.issuer}")`
      )
    }

    await mkdirp(dirname(certFile))
    await writeFile(certFile, `${fullchainPem}\n`)
    await writeFile(keyFile, leafPrivateKeyPem)
    await chmod(keyFile, '0600').catch(() => {})

    return { crt: certFile, key: keyFile, reused: false, staging }
  } finally {
    if (ephemeralServer) {
      await new Promise<void>((res) => ephemeralServer!.close(() => res()))
    }
    for (const file of writtenChallengeFiles) {
      await remove(file).catch(() => {})
    }
  }
}
