#!/usr/bin/env node

import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  LEASE_ENVELOPE_SCHEMA,
  LICENSE_ENVELOPE_SCHEMA,
  createSignedEnvelope,
  generateInstanceIdentity,
  trustBundleForPublicKey,
} from '../lib/license.mjs'
import { atomicWrite, canonicalJson, ensureDir, parseArgs, sha256Object, YhtError } from '../lib/common.mjs'

const { options } = parseArgs(process.argv.slice(2))
if (!options.out || options.out === true) throw new YhtError('Use --out DIR', { code: 'OPTION_REQUIRED' })
const outputDir = path.resolve(String(options.out))
ensureDir(outputDir)
const temporary = mkdtempSync(path.join(os.tmpdir(), 'yht-public-license-fixture-'))
try {
  const identity = generateInstanceIdentity({
    activationDir: temporary,
    instanceId: '00000000-0000-4000-8000-000000000042',
    now: new Date('2026-01-01T00:00:00.000Z'),
  })
  const issuer = generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { format: 'pem', type: 'spki' },
    privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
  })
  const keyId = 'test-issuer-public-fixture'
  const trustBundle = trustBundleForPublicKey({ keyId, publicKeyPem: issuer.publicKey })
  const licensePayload = {
    schemaVersion: 'yht-license-payload/v1',
    licenseId: '00000000-0000-4000-8000-000000000043',
    product: 'yihetong',
    edition: 'use',
    status: 'active',
    customerCodeHash: 'c'.repeat(64),
    profileFingerprint: 'a'.repeat(64),
    instanceId: identity.identity.instanceId,
    instanceKeyFingerprint: identity.identity.publicKeyFingerprint,
    instancePublicKeyPem: identity.identity.publicKeyPem,
    allowedVersions: ['2.0.0-test'],
    installerManifestFingerprint: 'b'.repeat(64),
    entitlements: ['backup', 'export', 'install', 'runtime'],
    leaseRequired: true,
    controlPlaneUrl: 'https://license.example.invalid',
    notBefore: '2026-01-01T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    graceUntil: '2027-01-02T00:00:00.000Z',
    bootstrapUntil: '2026-01-01T00:15:00.000Z',
    issuedAt: '2026-01-01T00:00:00.000Z',
  }
  const license = createSignedEnvelope({ schemaVersion: LICENSE_ENVELOPE_SCHEMA, keyId, payload: licensePayload, privateKeyPem: issuer.privateKey })
  const lease = createSignedEnvelope({
    schemaVersion: LEASE_ENVELOPE_SCHEMA,
    keyId,
    privateKeyPem: issuer.privateKey,
    payload: {
      schemaVersion: 'yht-lease-payload/v1',
      leaseId: '00000000-0000-4000-8000-000000000044',
      licenseId: licensePayload.licenseId,
      licenseEnvelopeFingerprint: sha256Object(license),
      instanceId: identity.identity.instanceId,
      instanceKeyFingerprint: identity.identity.publicKeyFingerprint,
      challengeFingerprint: 'd'.repeat(64),
      status: 'active',
      notBefore: '2026-01-01T00:00:00.000Z',
      expiresAt: '2026-12-31T23:59:59.000Z',
      issuedAt: '2026-01-01T00:00:00.000Z',
    },
  })
  const context = {
    schemaVersion: 'yht-license-test-context/v1',
    now: '2026-08-25T00:00:00.000Z',
    product: 'yihetong',
    edition: 'use',
    instanceId: identity.identity.instanceId,
    profileFingerprint: 'a'.repeat(64),
    expectedVersion: '2.0.0-test',
    installerManifestFingerprint: 'b'.repeat(64),
    trustBundleFingerprint: sha256Object(trustBundle),
    licenseFingerprint: sha256Object(license),
  }
  atomicWrite(path.join(outputDir, 'instance.json'), canonicalJson(identity.identity), 0o640)
  atomicWrite(path.join(outputDir, 'trust-bundle.json'), canonicalJson(trustBundle), 0o640)
  atomicWrite(path.join(outputDir, 'license.json'), canonicalJson(license), 0o640)
  atomicWrite(path.join(outputDir, 'lease.json'), canonicalJson(lease), 0o640)
  atomicWrite(path.join(outputDir, 'context.json'), canonicalJson(context), 0o640)
  process.stdout.write(canonicalJson({ status: 'pass', outputDir, files: ['context.json', 'instance.json', 'lease.json', 'license.json', 'trust-bundle.json'] }))
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
