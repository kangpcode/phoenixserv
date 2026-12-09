import assert from 'node:assert/strict'
import http from 'node:http'
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  buildKeyAuthorization,
  computeJwkThumbprint,
  createPkcs10CsrDer,
  issueLetsEncryptCert,
  validateAcmeDomains
} from '../src/fork/module/Host/LetsEncrypt'
import {
  inspectCertificateFile
} from '../src/fork/module/Host/CertInspector'
import { defaultSSLProviderForHost } from '../src/shared/siteRuntime'
import { makeAutoSSL } from '../src/fork/module/Host/SSL'
import mkcertModule, { buildMkCertArgs } from '../src/fork/module/MkCert'
import { generateSslCertificateArtifacts, inspectCloudCertificate } from '../phxserv-cloud/src/core/executor'

const repoRoot = join(import.meta.dirname, '..')

const run = async () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'phxserv-ssl-test-'))
  try {
    // 1. Domain validation guard: never allow local TLDs or wildcards through HTTP-01 Let's Encrypt
    const badDomains = validateAcmeDomains(['app.test', 'localhost', 'site.local', '*.example.com', '127.0.0.1'])
    assert.equal(badDomains.valid, false)
    assert.equal(badDomains.invalidDomains.length, 5)
    assert.ok(badDomains.reason?.includes('mkcert'))

    const goodDomains = validateAcmeDomains(['Example.COM', 'www.example.com'])
    assert.equal(goodDomains.valid, true)
    assert.deepEqual(goodDomains.domains, ['example.com', 'www.example.com'])

    // 2. RFC 7638 JWK thumbprint & Key Authorization
    const ec = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const jwk = ec.publicKey.export({ format: 'jwk' }) as any
    const expectedThumbprint = createHash('sha256')
      .update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }))
      .digest('base64url')
    assert.equal(computeJwkThumbprint(jwk), expectedThumbprint)
    assert.equal(buildKeyAuthorization('tok123', jwk), `tok123.${expectedThumbprint}`)

    // 3. Pure-DER PKCS#10 CSR verified by OpenSSL CLI
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const csrDer = createPkcs10CsrDer(['app.example.com', 'www.app.example.com'], rsa.privateKey, rsa.publicKey)
    const csrPath = join(tempDir, 'test.csr.der')
    writeFileSync(csrPath, csrDer)
    const opensslOut = execFileSync('openssl', ['req', '-inform', 'DER', '-in', csrPath, '-noout', '-verify', '-text'], {
      encoding: 'utf8'
    })
    assert.ok(opensslOut.includes('CN=app.example.com') || opensslOut.includes('CN = app.example.com'))
    assert.ok(opensslOut.includes('DNS:app.example.com'))
    assert.ok(opensslOut.includes('DNS:www.app.example.com'))

    // 4. X.509 Certificate Inspector differentiates PhoeniXServ Root CA vs mkcert vs Let's Encrypt
    const caDir = join(tempDir, 'ca')
    mkdirSync(caDir, { recursive: true })
    const generateSignedLeaf = (caCn: string, leafDomain: string, prefix: string) => {
      const caKey = join(caDir, `${prefix}-ca.key`)
      const caCrt = join(caDir, `${prefix}-ca.crt`)
      const leafKey = join(caDir, `${prefix}-leaf.key`)
      const leafCsr = join(caDir, `${prefix}-leaf.csr`)
      const leafCrt = join(caDir, `${prefix}-leaf.crt`)
      const extFile = join(caDir, `${prefix}.ext`)
      execFileSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', caKey, '-out', caCrt, '-days', '365',
        '-subj', `/CN=${caCn}`
      ], { stdio: 'ignore' })
      writeFileSync(
        extFile,
        `basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:${leafDomain}\n`
      )
      execFileSync('openssl', [
        'req', '-new', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', leafKey, '-out', leafCsr,
        '-subj', `/CN=${leafDomain}`
      ], { stdio: 'ignore' })
      execFileSync('openssl', [
        'x509', '-req', '-in', leafCsr, '-CA', caCrt, '-CAkey', caKey,
        '-CAcreateserial', '-out', leafCrt, '-days', '90', '-extfile', extFile
      ], { stdio: 'ignore' })
      return { caCrt, leafCrt, leafKey }
    }

    const phoenixLeaf = generateSignedLeaf('PhoeniXServ-Root-CA', 'local.test', 'phx')
    const phxInspected = inspectCertificateFile(phoenixLeaf.leafCrt)
    assert.equal(phxInspected.provider, 'phoenixserv-ca')
    assert.equal(phxInspected.isLetsEncrypt, false)
    assert.equal(phxInspected.isMkcert, false)
    const phxRootSelf = inspectCertificateFile(phoenixLeaf.caCrt)
    assert.equal(phxRootSelf.isSelfSigned, true)

    const mkcertLeaf = generateSignedLeaf('mkcert devuser@localhost', 'local.test', 'mk')
    const mkInspected = inspectCertificateFile(mkcertLeaf.leafCrt)
    assert.equal(mkInspected.provider, 'mkcert')
    assert.equal(mkInspected.isMkcert, true)
    assert.equal(mkInspected.isLetsEncrypt, false)
    assert.equal(mkInspected.isSelfSigned, false)

    const leStagingLeaf = generateSignedLeaf('(STAGING) Artificial Apricot R3', 'staging.example.com', 'lestage')
    const stageInspected = inspectCertificateFile(leStagingLeaf.leafCrt)
    assert.equal(stageInspected.provider, 'letsencrypt')
    assert.equal(stageInspected.isLetsEncrypt, true)
    assert.equal(stageInspected.isStaging, true)

    // 5. buildMkCertArgs deduplication & safety
    const args = buildMkCertArgs(['app.test', 'www.app.test', 'app.test'], '/tmp/cert.pem', '/tmp/key.pem')
    assert.deepEqual(args, ['-cert-file', '/tmp/cert.pem', '-key-file', '/tmp/key.pem', 'app.test', 'www.app.test'])

    // 6a. Smart provider defaults: local domains select mkcert, public domains select letsencrypt
    assert.equal(defaultSSLProviderForHost({ name: 'kelana.digitechuniversity.local', alias: '' }), 'mkcert')
    assert.equal(defaultSSLProviderForHost({ name: 'site1.test', alias: '' }), 'mkcert')
    assert.equal(defaultSSLProviderForHost({ name: 'localhost', alias: '' }), 'mkcert')
    assert.equal(defaultSSLProviderForHost({ name: 'api.example.com', alias: '' }), 'letsencrypt')

    // 6b. Direct issueLetsEncryptCert & public wildcard MUST reject explicitly without fallback
    ;(globalThis as any).Server = { BaseDir: tempDir, AppDir: tempDir, Static: tempDir }
    const hostRoot = join(tempDir, 'www', 'site1')
    mkdirSync(hostRoot, { recursive: true })
    await assert.rejects(
      () =>
        issueLetsEncryptCert({
          id: 9001,
          name: 'site1.test',
          alias: '',
          useSSL: true,
          autoSSL: true,
          ssl: { cert: '', key: '' },
          root: hostRoot
        } as any),
      /mkcert/i
    )
    await assert.rejects(
      () =>
        makeAutoSSL({
          id: 9002,
          name: '*.example.com',
          alias: '',
          useSSL: true,
          autoSSL: true,
          sslProvider: 'letsencrypt',
          ssl: { cert: '', key: '' },
          root: hostRoot
        } as any),
      /wildcard/i
    )

    // 6c. makeAutoSSL on kelana.digitechuniversity.local seamlessly routes to mkcert (even if sslProvider was 'letsencrypt')
    const fakeMkcertDir = join(tempDir, 'mkcert', 'v1.4.4')
    const fakeCaroot = join(tempDir, 'mkcert-caroot')
    mkdirSync(fakeMkcertDir, { recursive: true })
    mkdirSync(fakeCaroot, { recursive: true })
    const mkCaKey = join(caDir, 'mk-sim-ca.key')
    const mkCaCrt = join(fakeCaroot, 'rootCA.pem')
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', mkCaKey, '-out', mkCaCrt, '-days', '365',
      '-subj', '/CN=mkcert devuser@localhost/O=mkcert development CA'
    ], { stdio: 'ignore' })
    const fakeMkcertBin = join(fakeMkcertDir, 'mkcert')
    writeFileSync(
      fakeMkcertBin,
      `#!/usr/bin/env bash
set -e
if [ "$1" = "-CAROOT" ]; then echo "${fakeCaroot}"; exit 0; fi
if [ "$1" = "-install" ]; then exit 0; fi
CERT_FILE=""
KEY_FILE=""
DOMAIN=""
while [ $# -gt 0 ]; do
  case "$1" in
    -cert-file) CERT_FILE="$2"; shift 2 ;;
    -key-file) KEY_FILE="$2"; shift 2 ;;
    *) DOMAIN="$1"; shift ;;
  esac
done
EXT=$(mktemp)
cat > "$EXT" <<EOF
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:$DOMAIN
EOF
CSR=$(mktemp)
openssl req -new -newkey rsa:2048 -nodes -keyout "$KEY_FILE" -out "$CSR" -subj "/CN=$DOMAIN" >/dev/null 2>&1
openssl x509 -req -in "$CSR" -CA "${mkCaCrt}" -CAkey "${mkCaKey}" -CAcreateserial -out "$CERT_FILE" -days 90 -extfile "$EXT" >/dev/null 2>&1
rm -f "$EXT" "$CSR"
`
    )
    chmodSync(fakeMkcertBin, 0o755)
    const localSiteHost: any = {
      id: 9003,
      name: 'kelana.digitechuniversity.local',
      alias: '',
      useSSL: true,
      autoSSL: true,
      sslProvider: 'letsencrypt',
      ssl: { cert: '', key: '' },
      root: hostRoot
    }
    const localSslRes = await makeAutoSSL(localSiteHost)
    assert.ok(localSslRes && localSslRes.crt && localSslRes.key)
    assert.equal(localSiteHost.sslProvider, 'mkcert')
    const localInspected = inspectCertificateFile(localSslRes.crt)
    assert.equal(localInspected.provider, 'mkcert')
    assert.equal(localInspected.isMkcert, true)
    assert.equal(localInspected.isSelfSigned, false)
    assert.equal(existsSync(join(tempDir, 'CA', 'PhoeniXServ-Root-CA.crt')), false)
    assert.equal(existsSync(join(tempDir, 'CA', '9003', 'CA-9003.crt')), false)

    // 6d. MkCert UI issueLetsEncrypt() button on local domain also routes cleanly to mkcert without throwing
    const mkLeRes: any = await mkcertModule.issueLetsEncrypt({
      host: {
        id: 9004,
        name: 'kelana.digitechuniversity.local',
        alias: '',
        useSSL: true,
        autoSSL: true,
        sslProvider: 'letsencrypt',
        ssl: { cert: '', key: '' },
        root: hostRoot
      } as any
    })
    assert.equal(mkLeRes.effectiveProvider, 'mkcert')
    assert.equal(mkLeRes.routedToMkcert, true)
    assert.equal(mkLeRes.inspected?.isMkcert, true)
    assert.ok(existsSync(mkLeRes.cert))
    assert.ok(existsSync(mkLeRes.key))

    // 7. Full ACMEv2 RFC-8555 integration test against mock Let's Encrypt server
    const leCaKey = join(caDir, 'le-prod-ca.key')
    const leCaCrt = join(caDir, 'le-prod-ca.crt')
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', leCaKey, '-out', leCaCrt, '-days', '365',
      '-subj', "/CN=Let's Encrypt R10/O=Let's Encrypt/C=US"
    ], { stdio: 'ignore' })
    const leCaPem = readFileSync(leCaCrt, 'utf8')

    let nonceCounter = 1
    let accountPublicKeyPem = ''
    let issuedFullchain = ''
    let orderState: 'pending' | 'ready' | 'valid' = 'pending'
    const token = 'acme-http01-token-xyz'
    const publicHostRoot = join(tempDir, 'www', 'pubsite')
    mkdirSync(publicHostRoot, { recursive: true })

    const acmeServer = http.createServer(async (req, res) => {
      const base = `http://127.0.0.1:${(acmeServer.address() as any).port}`
      const nextNonce = () => `nonce-${nonceCounter++}`
      const sendJson = (status: number, body: unknown, extraHeaders: Record<string, string> = {}) => {
        res.writeHead(status, {
          'Content-Type': 'application/json',
          'Replay-Nonce': nextNonce(),
          ...extraHeaders
        })
        res.end(JSON.stringify(body))
      }

      if (req.url === '/directory') {
        return sendJson(200, {
          newNonce: `${base}/new-nonce`,
          newAccount: `${base}/new-account`,
          newOrder: `${base}/new-order`
        })
      }
      if (req.url === '/new-nonce') {
        res.writeHead(200, { 'Replay-Nonce': nextNonce() })
        res.end()
        return
      }

      const chunks: Buffer[] = []
      for await (const ch of req) chunks.push(ch as Buffer)
      const bodyStr = Buffer.concat(chunks).toString('utf8')
      const jws = JSON.parse(bodyStr)
      const header = JSON.parse(Buffer.from(jws.protected, 'base64url').toString('utf8'))
      const payloadStr = jws.payload ? Buffer.from(jws.payload, 'base64url').toString('utf8') : ''
      const payload = payloadStr ? JSON.parse(payloadStr) : null

      if (header.jwk) {
        const pubKey = createPublicKey({ key: header.jwk, format: 'jwk' })
        accountPublicKeyPem = pubKey.export({ type: 'spki', format: 'pem' }) as string
      }
      // Verify ES256 JWS signature
      const sigOk = verify(
        'sha256',
        Buffer.from(`${jws.protected}.${jws.payload}`, 'utf8'),
        { key: createPublicKey(accountPublicKeyPem), dsaEncoding: 'ieee-p1363' },
        Buffer.from(jws.signature, 'base64url')
      )
      assert.equal(sigOk, true, `JWS signature must verify for ${req.url}`)

      if (req.url === '/new-account') {
        return sendJson(201, { status: 'valid', contact: payload.contact }, { Location: `${base}/acct/1` })
      }
      if (req.url === '/new-order') {
        return sendJson(
          201,
          {
            status: 'pending',
            identifiers: payload.identifiers,
            authorizations: [`${base}/authz/1`],
            finalize: `${base}/order/1/finalize`
          },
          { Location: `${base}/order/1` }
        )
      }
      if (req.url === '/authz/1') {
        return sendJson(200, {
          status: orderState === 'pending' ? 'pending' : 'valid',
          identifier: { type: 'dns', value: 'app.phoenixserv.testdomain.org' },
          challenges: [{ type: 'http-01', url: `${base}/chall/1`, token, status: 'pending' }]
        })
      }
      if (req.url === '/chall/1') {
        // Verify ACME http-01 challenge file was written into host webroot!
        const challengePath = join(publicHostRoot, '.well-known', 'acme-challenge', token)
        assert.equal(existsSync(challengePath), true, 'HTTP-01 token file must exist in webroot')
        const writtenKeyAuth = readFileSync(challengePath, 'utf8')
        assert.ok(writtenKeyAuth.startsWith(`${token}.`))
        orderState = 'ready'
        return sendJson(200, { type: 'http-01', url: `${base}/chall/1`, token, status: 'valid' })
      }
      if (req.url === '/order/1') {
        return sendJson(200, {
          status: orderState,
          authorizations: [`${base}/authz/1`],
          finalize: `${base}/order/1/finalize`,
          certificate: orderState === 'valid' ? `${base}/cert/1` : undefined
        })
      }
      if (req.url === '/order/1/finalize') {
        const submittedCsr = Buffer.from(payload.csr, 'base64url')
        const csrFile = join(caDir, 'submitted.csr.der')
        const signedLeaf = join(caDir, 'issued.leaf.crt')
        const ext = join(caDir, 'issued.ext')
        writeFileSync(csrFile, submittedCsr)
        writeFileSync(
          ext,
          'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:app.phoenixserv.testdomain.org\n'
        )
        execFileSync('openssl', [
          'x509', '-req', '-inform', 'DER', '-in', csrFile,
          '-CA', leCaCrt, '-CAkey', leCaKey, '-CAcreateserial',
          '-out', signedLeaf, '-days', '90', '-extfile', ext
        ], { stdio: 'ignore' })
        issuedFullchain = `${readFileSync(signedLeaf, 'utf8')}\n${leCaPem}`
        orderState = 'valid'
        return sendJson(200, {
          status: 'valid',
          authorizations: [`${base}/authz/1`],
          finalize: `${base}/order/1/finalize`,
          certificate: `${base}/cert/1`
        })
      }
      if (req.url === '/cert/1') {
        res.writeHead(200, {
          'Content-Type': 'application/pem-certificate-chain',
          'Replay-Nonce': nextNonce()
        })
        res.end(issuedFullchain)
        return
      }
      sendJson(404, { detail: 'unknown' })
    })

    await new Promise<void>((res) => acmeServer.listen(0, '127.0.0.1', () => res()))
    const acmeUrl = `http://127.0.0.1:${(acmeServer.address() as any).port}/directory`
    try {
      const mockHost = {
        id: 7777,
        name: 'app.phoenixserv.testdomain.org',
        alias: '',
        useSSL: true,
        autoSSL: true,
        sslProvider: 'letsencrypt',
        acmeEmail: 'admin@phoenixserv.testdomain.org',
        ssl: { cert: '', key: '' },
        root: publicHostRoot
      } as any

      const issued = await issueLetsEncryptCert(mockHost, { directoryUrl: acmeUrl })
      assert.equal(issued.reused, false)
      assert.ok(existsSync(issued.crt))
      assert.ok(existsSync(issued.key))
      const verified = inspectCertificateFile(issued.crt)
      assert.equal(verified.provider, 'letsencrypt')
      assert.equal(verified.isLetsEncrypt, true)
      assert.equal(verified.isSelfSigned, false)
      assert.ok(verified.sans.includes('app.phoenixserv.testdomain.org'))
      // Ephemeral challenge file must be cleaned up after issuance
      assert.equal(existsSync(join(publicHostRoot, '.well-known', 'acme-challenge', token)), false)

      // Calling again should reuse existing valid cert (>30d left)
      const reused = await issueLetsEncryptCert(mockHost, { directoryUrl: acmeUrl })
      assert.equal(reused.reused, true)
    } finally {
      await new Promise<void>((res) => acmeServer.close(() => res()))
    }

    // 8. Check UI Host/Edit.vue, MkCertStore & MkCert/Index.vue default to letsencrypt & phxserv-cloud inspector
    const hostEditSrc = readFileSync(join(repoRoot, 'src/render/components/Host/Edit.vue'), 'utf8')
    assert.ok(hostEditSrc.includes("MkCertStore.defaultSSLProvider || 'letsencrypt'"))
    const mkcertStoreSrc = readFileSync(join(repoRoot, 'src/render/components/MkCert/MkCertStore.ts'), 'utf8')
    assert.ok(mkcertStoreSrc.includes("defaultSSLProvider: HostSSLProvider = 'letsencrypt'"))
    const mkcertIndexSrc = readFileSync(join(repoRoot, 'src/render/components/MkCert/Index.vue'), 'utf8')
    assert.ok(mkcertIndexSrc.includes('Certs v-if="tab === 0"'))
    const cloudWs = join(tempDir, 'cloud-ws')
    const cloudCert = generateSslCertificateArtifacts(cloudWs, 'cloud.example.org', 'letsencrypt')
    assert.ok(existsSync(cloudCert.certPath))
    const cloudInspected = inspectCloudCertificate(cloudCert.certPath)
    assert.ok(cloudInspected?.issuer.includes('OU=letsencrypt'))

    console.log('ssl-letsencrypt-mkcert-test: all assertions passed')
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
