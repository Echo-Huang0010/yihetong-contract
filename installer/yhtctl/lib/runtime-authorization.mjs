// A read-only projection of the same backend gate used by signing. No credentials
// are sent and this status observation never creates or relaxes an authorization.
function validContractQuota(quota) {
  return quota && Number.isSafeInteger(quota.grantedAmount) && Number.isSafeInteger(quota.availableAmount)
    && quota.availableAmount >= 0 && quota.availableAmount <= quota.grantedAmount
    && Number.isFinite(Date.parse(quota.expiresAt))
}

export async function readRuntimeAuthorization({ profile, rootPrefix = '/', skipRuntime = false,
  fetchImpl = globalThis.fetch, now, clock = Date.now }) {
  if (skipRuntime || rootPrefix !== '/' || profile.installProfile === 'community') return null
  const port = Number(profile.deployment?.ports?.api)
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  try {
    const response = await fetchImpl(`http://127.0.0.1:${port}/api/v2/system/license/status`, {
      redirect: 'error', signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' },
    })
    if (response.status !== 200 || !response.headers.get('content-type')?.startsWith('application/json')) return null
    const text = await response.text()
    if (Buffer.byteLength(text) > 65536) return null
    const authorization = JSON.parse(text).authorization
    if (!authorization || typeof authorization.reason !== 'string') return null
    // Evaluate freshness when the complete response arrives, not before network I/O.
    now ??= clock()
    if (!Number.isFinite(now)) return null
    const permanent = authorization.authorizationType === 'permanent'
      && (authorization.authorizationSource === 'legacy_openplatform' || validContractQuota(authorization.contractQuota))
      && authorization.expiresAt === null
      && Number.isFinite(Date.parse(authorization.checkedAt))
      && Math.abs(now - Date.parse(authorization.checkedAt)) <= 300_000
      && Number.isFinite(Date.parse(authorization.cacheUntil))
      && Date.parse(authorization.cacheUntil) > now
      && Date.parse(authorization.cacheUntil) > Date.parse(authorization.checkedAt)
      && Date.parse(authorization.cacheUntil) <= Date.parse(authorization.checkedAt) + 30_000
      && Date.parse(authorization.cacheUntil) <= now + 30_000
    const term = (authorization.authorizationType === undefined || authorization.authorizationType === 'term')
      && Number.isFinite(Date.parse(authorization.expiresAt)) && Date.parse(authorization.expiresAt) > now
    const onlineActive = (!authorization.contractQuota || validContractQuota(authorization.contractQuota))
      && authorization.state === 'active'
      && authorization.reason === 'openplatform_online_authorized'
      && authorization.licenseModel === 'openplatform_online'
      && (authorization.signingCreationAllowed === true || (permanent && authorization.signingCreationAllowed === false && validContractQuota(authorization.contractQuota)))
      && (permanent || term)
    const onlineRestricted = authorization.state === 'restricted'
      && authorization.reason.startsWith('openplatform_') && authorization.signingCreationAllowed === false
    // Signed-license, legacy and community behavior keeps its existing evaluator.
    if (!onlineActive && !onlineRestricted) return null
    const safe = Object.fromEntries(['state', 'reason', 'licenseId', 'edition', 'expiresAt',
      'graceUntil', 'leaseState', 'licenseModel', 'authorizationType', 'authorizationSource', 'checkedAt', 'cacheUntil', 'signingCreationAllowed', 'commercialPlatformUrl']
      .filter(key => ['string', 'boolean'].includes(typeof authorization[key]) || authorization[key] === null)
      .map(key => [key, authorization[key]]))
    if (authorization.contractQuota && typeof authorization.contractQuota === 'object') {
      safe.contractQuota = Object.fromEntries(['grantedAmount', 'reservedAmount', 'committedAmount', 'availableAmount', 'expiredAmount', 'expiresAt', 'expired']
        .filter(key => ['number', 'string', 'boolean'].includes(typeof authorization.contractQuota[key]))
        .map(key => [key, authorization.contractQuota[key]]))
    }
    return { ...safe, source: 'installed_backend', signingEntitled: onlineActive && authorization.signingCreationAllowed === true }
  } catch { return null }
}
