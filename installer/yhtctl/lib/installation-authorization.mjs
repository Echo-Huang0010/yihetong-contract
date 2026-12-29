import { existsSync } from 'node:fs'
import { readJson, YhtError } from './common.mjs'
import path from 'node:path'
import { activationFileDescriptors, activationTrustBundleFingerprint, assertCommercialAuthorization,
  communityAuthorizationStatus, evaluateCommercialAuthorization, loadOfficialTrustBundle, loadTrustBundle, OFFICIAL_TRUST_BUNDLE_RELATIVE } from './license.mjs'

// Installation readiness and permission to create signed contracts are separate.
// This module never issues a License, creates an issuer or relaxes backend checks.
export function installationAuthorizationContext({ profile, profileFingerprint, version, installerManifestFingerprint,
  activationDir = null, installedActivationDir = null }) {
  if (profile.installProfile === 'community') return {
    authorization: communityAuthorizationStatus(), files: {}, environment: { YHT_LICENSE_ENFORCEMENT: 'community' },
  }
  const current = activationDir || (installedActivationDir && existsSync(path.join(installedActivationDir, 'license.json')) ? installedActivationDir : null)
  const environment = { YHT_LICENSE_ENFORCEMENT: 'required', YHT_LICENSE_PROFILE_FINGERPRINT: profileFingerprint,
    YHT_LICENSE_EXPECTED_VERSION: version, YHT_LICENSE_INSTALLER_MANIFEST_FINGERPRINT: installerManifestFingerprint }
  if (!current) return {
    authorization: { state: 'pending_activation', reason: 'business_authorization_not_supplied', installationAllowed: true,
      signingEntitled: false, platformBinding: { status: 'not_verified' } }, files: {}, environment,
  }
  const input = { profile, profileFingerprint, version, installerManifestFingerprint, activationDir: current, purpose: 'install' }
  // A deliberately supplied activation must remain valid. Maintenance without
  // a supplied activation preserves installed credentials even after expiry.
  let authorization
  if (activationDir) authorization = assertCommercialAuthorization(input)
  else {
    try { authorization = evaluateCommercialAuthorization({ ...input, purpose: 'runtime' }) }
    catch { authorization = { state: 'restricted', reason: 'installed_authorization_unavailable', signingEntitled: false } }
  }
  return { authorization, files: activationFileDescriptors(current),
    environment: { ...environment, YHT_LICENSE_TRUST_BUNDLE_FINGERPRINT: activationTrustBundleFingerprint(current) } }
}

// The existing deferred-service channel supplies public trust explicitly. A
// packaged official anchor always wins; this never replaces an embedded root.
export function activationTrustContext({ packageRoot, suppliedTrustBundlePath = null }) {
  if (existsSync(path.join(packageRoot, OFFICIAL_TRUST_BUNDLE_RELATIVE))) return loadOfficialTrustBundle(packageRoot)
  const metadata = readJson(path.join(packageRoot, 'VERSION.json'))
  if (metadata.edition !== 'commercial' || metadata.packageKind !== 'generic-installer'
      || metadata.trustProvisioning !== 'service_activation_required' || metadata.officialTrustBundleFingerprint) {
    return loadOfficialTrustBundle(packageRoot)
  }
  if (!suppliedTrustBundlePath) throw new YhtError('Deferred commercial activation requires the existing official public trust bundle from the controlled service via --trust-bundle', {
    code: 'OFFICIAL_TRUST_ROOT_MISSING', exitCode: 4,
  })
  const target = path.resolve(suppliedTrustBundlePath)
  return { path: target, bundle: loadTrustBundle(target) }
}
