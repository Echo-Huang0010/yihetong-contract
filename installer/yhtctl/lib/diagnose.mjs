import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import {
  atomicWrite,
  canonicalJson,
  defaultAuthorityMapPath,
  defaultSchemaPath,
  readJson,
  sha256,
  YhtError,
} from './common.mjs'
import { driftPlan, materializeAuthority } from './authority.mjs'
import { formatDiagnoseHuman, formatCliToken, redactDisplayText } from './human-format.mjs'
import { verifyPackage } from './package.mjs'
import { validateProfileDocuments } from './profile.mjs'
import { doctorChecks } from './system.mjs'
import { runDeploymentCheck, safeDoctorChecks } from './upgrade.mjs'

export { formatDiagnoseHuman }

const MAX_REMOTE_TIMEOUT_MS = 5000
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
const AUTH_ERROR_CODES = new Set([401, 403, 1000, 1001, 1002, 1010, 1051, 4001])
const JAR_SHA256_PATTERN = /^[0-9a-f]{64}$/i
const PACKAGE_SERVER_JAR_RELATIVE = 'payload/server/esign.jar'

const SAFE_METADATA_KEYS = new Set([
  'secretRefs',
  'secretsPath',
  'secretValuesIncluded',
  'diagnosticsTokenEnv',
  'pfTokenEnv',
  'credentialSource',
  'credentialsConfigured',
  'publicKeyId',
  'publicKeyRef',
  'privateKeyFile',
  'verificationMode',
  'sensitive',
  'sensitiveDbCompatibilityMode',
  'legacySensitiveDbRowsDetected',
  'dbOverrideShadowsEnvKeys',
  'presentEnvKeys',
  'unsetEnvKeys',
  'missingRefs',
  'invalidRefs',
  'missingFiles',
  'certificateChecks',
  'key',
  'id',
  'field',
  'path',
  'secretCount',
  'schemaVersion',
])

const SENSITIVE_KEY_NAME_PATTERN = /(?:password|passphrase|secret|token|private.?key|api.?key|access.?key|api.?v3.?key|mch.?key|app.?secret|client.?secret|authorization|cookie|credential|cipher.?text|plaintext)/i

function isSafeReferenceOrPlaceholder(text) {
  return /^(?:secret:\/\/|file:\/\/certificates\/|<redacted>|<redacted-private-key>|<secret:[^>\s]+>|\$\{[^}]+\})$/i.test(text.trim())
}

function scrubString(text, extraSecrets = []) {
  let cleaned = redactDisplayText(text)
    .replace(/\b(Bearer\s+)(?!<redacted>)[A-Za-z0-9._~+/=-]{4,}/ig, '$1<redacted>')
    .replace(/\b(Basic\s+)(?!<redacted>)[A-Za-z0-9+/=]{4,}/ig, '$1<redacted>')
    .replace(/(https?:\/\/)([^:@/\s]+):([^@/\s]+)@/ig, '$1<redacted>:<redacted>@')
    .replace(/([?&]password=)(?!<redacted>)[^&\s"']+/ig, '$1<redacted>')

  for (const secret of extraSecrets) {
    if (!secret) continue
    if (cleaned === secret) {
      cleaned = '<redacted>'
    } else if (secret.length >= 6 && cleaned.includes(secret)) {
      cleaned = cleaned.split(secret).join('<redacted>')
    }
  }
  return cleaned
}

/**
 * Recursively scrub sensitive keys, inline credential patterns, private key blocks,
 * and active bearer/pf token strings from any diagnostics object.
 */
export function scrubDiagnosticsValue(value, extraSecrets = [], keyName = '', parentSensitive = false) {
  if (typeof value === 'string') {
    if (parentSensitive && (keyName === 'value' || keyName === 'configValue' || keyName === 'config_value')) {
      return value.trim() && value !== '<redacted>' ? '<redacted>' : value
    }
    if (keyName && !SAFE_METADATA_KEYS.has(keyName) && SENSITIVE_KEY_NAME_PATTERN.test(keyName)) {
      if (value.trim() && !isSafeReferenceOrPlaceholder(value)) {
        return '<redacted>'
      }
    }
    return scrubString(value, extraSecrets)
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubDiagnosticsValue(item, extraSecrets, '', false))
  }
  if (value && typeof value === 'object') {
    const isSensitiveObj = Boolean(value.sensitive)
    const output = {}
    for (const [k, v] of Object.entries(value)) {
      output[k] = scrubDiagnosticsValue(v, extraSecrets, k, isSensitiveObj)
    }
    return output
  }
  return value
}

function readDeploySnapshotRows(filePath) {
  if (!filePath) return []
  const resolved = path.resolve(String(filePath))
  if (!existsSync(resolved)) {
    throw new YhtError(`Deploy DB snapshot not found: ${resolved}`, {
      code: 'FILE_NOT_READABLE',
      details: [{ path: resolved }],
    })
  }
  const document = readJson(resolved)
  if (Array.isArray(document)) return document
  if (Array.isArray(document.rows)) return document.rows
  throw new YhtError('Deploy DB snapshot must be an array or contain rows[]', {
    code: 'DEPLOY_DB_SNAPSHOT_INVALID',
  })
}

function placeholderSecrets(refs) {
  return Object.fromEntries(Object.keys(refs?.refs || {}).map((id) => [id, `<secret:${id}>`]))
}

/**
 * Validate remote diagnostics endpoint URL: allow https:// or loopback http:// (127.0.0.1, localhost, [::1]).
 */
export function validateDiagnoseEndpoint(rawEndpoint) {
  let parsed
  try {
    parsed = new URL(String(rawEndpoint || '').trim())
  } catch {
    throw new YhtError('Invalid diagnostics endpoint URL; expected https://... or loopback http://...', {
      code: 'DIAGNOSE_ENDPOINT_INSECURE',
    })
  }
  if (parsed.username || parsed.password) {
    throw new YhtError('Diagnostics endpoint URL must not embed credentials', {
      code: 'DIAGNOSE_ENDPOINT_INSECURE',
    })
  }
  if (parsed.protocol === 'https:') {
    return parsed
  }
  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return parsed
  }
  throw new YhtError(
    `Insecure diagnostics endpoint rejected (${parsed.protocol}//${parsed.host}); use https:// or loopback http:// (127.0.0.1, localhost, [::1])`,
    {
      code: 'DIAGNOSE_ENDPOINT_INSECURE',
      details: [{ origin: parsed.origin }],
    },
  )
}

function isAuthRemotePayload(payload) {
  if (!payload || typeof payload !== 'object') return false
  if (AUTH_ERROR_CODES.has(Number(payload.code))) return true
  if (/unauth|forbidden|need_login|need_auth|token_expire|session_key_expire/i.test(String(payload.code || ''))) return true
  return false
}

async function fetchRemoteDiagnostics({
  parsedEndpoint,
  bearerToken,
  pfToken,
  fetchImpl,
  timeoutMs,
  extraSecrets,
}) {
  const origin = parsedEndpoint.origin
  const targetUrl = `${origin}/pf/v1/ops/diagnostics`
  const effectiveTimeoutMs = Math.min(MAX_REMOTE_TIMEOUT_MS, Math.max(50, Number(timeoutMs) || MAX_REMOTE_TIMEOUT_MS))
  const headers = {
    accept: 'application/json',
  }
  if (bearerToken) {
    headers.authorization = `Bearer ${bearerToken}`
  }
  if (pfToken) {
    headers['pf-access-token'] = pfToken
  }

  const controller = new AbortController()
  let timer = null
  let response
  try {
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const timeoutErr = new Error(`Diagnostics probe timed out after ${effectiveTimeoutMs}ms`)
        timeoutErr.name = 'TimeoutError'
        controller.abort(timeoutErr)
        reject(timeoutErr)
      }, effectiveTimeoutMs)
      if (typeof timer.unref === 'function') timer.unref()
    })
    response = await Promise.race([
      fetchImpl(targetUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
        redirect: 'manual',
      }),
      timeoutPromise,
    ])
  } catch (error) {
    const reason = error?.name === 'AbortError' || error?.name === 'TimeoutError'
      ? `timeout after ${effectiveTimeoutMs}ms`
      : scrubString(error?.message || 'network_error', extraSecrets)
    throw new YhtError(`Remote diagnostics endpoint is unreachable (${origin})`, {
      code: 'DIAGNOSE_REMOTE_UNREACHABLE',
      details: [{ origin, targetUrl, reason }],
    })
  } finally {
    if (timer) clearTimeout(timer)
  }

  if (!response) {
    throw new YhtError(`Remote diagnostics endpoint returned no response (${origin})`, {
      code: 'DIAGNOSE_REMOTE_UNREACHABLE',
      details: [{ origin, targetUrl }],
    })
  }

  if (response.status === 401 || response.status === 403) {
    throw new YhtError(`Remote diagnostics authentication rejected (HTTP ${response.status})`, {
      code: 'DIAGNOSE_REMOTE_UNAUTHORIZED',
      details: [{ origin, httpStatus: response.status }],
    })
  }

  let rawBody = ''
  try {
    rawBody = typeof response.text === 'function'
      ? await response.text()
      : JSON.stringify(await response.json())
  } catch (error) {
    throw new YhtError(`Failed to read remote diagnostics response (${origin})`, {
      code: 'DIAGNOSE_REMOTE_UNREACHABLE',
      details: [{ origin, httpStatus: response.status, reason: scrubString(error?.message || 'read_error', extraSecrets) }],
    })
  }

  let parsedBody = null
  if (rawBody) {
    try {
      parsedBody = JSON.parse(rawBody)
    } catch {
      parsedBody = null
    }
  }

  if (!response.ok) {
    if (isAuthRemotePayload(parsedBody)) {
      throw new YhtError('Remote diagnostics authentication rejected', {
        code: 'DIAGNOSE_REMOTE_UNAUTHORIZED',
        details: [{ origin, httpStatus: response.status, remoteCode: parsedBody.code }],
      })
    }
    throw new YhtError(`Remote diagnostics endpoint returned HTTP ${response.status}`, {
      code: 'DIAGNOSE_REMOTE_UNREACHABLE',
      details: [{ origin, httpStatus: response.status }],
    })
  }

  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    throw new YhtError('Remote diagnostics endpoint did not return a valid JSON object', {
      code: 'DIAGNOSE_REMOTE_UNREACHABLE',
      details: [{ origin, httpStatus: response.status }],
    })
  }

  if (Object.hasOwn(parsedBody, 'code') && parsedBody.code !== 0 && parsedBody.code !== null && parsedBody.code !== undefined) {
    if (isAuthRemotePayload(parsedBody)) {
      throw new YhtError('Remote diagnostics authentication rejected by application envelope', {
        code: 'DIAGNOSE_REMOTE_UNAUTHORIZED',
        details: [{
          origin,
          remoteCode: parsedBody.code,
          message: scrubString(parsedBody.message || parsedBody.msg || '', extraSecrets),
        }],
      })
    }
    throw new YhtError(`Remote diagnostics endpoint returned error code ${parsedBody.code}`, {
      code: 'DIAGNOSE_REMOTE_UNREACHABLE',
      details: [{
        origin,
        remoteCode: parsedBody.code,
        message: scrubString(parsedBody.message || parsedBody.msg || '', extraSecrets),
      }],
    })
  }

  let data = parsedBody
  if (Object.hasOwn(parsedBody, 'code') && parsedBody.code === 0) {
    if (!parsedBody.data || typeof parsedBody.data !== 'object' || Array.isArray(parsedBody.data)) {
      throw new YhtError('Remote diagnostics envelope code=0 missing data object', {
        code: 'DIAGNOSE_REMOTE_UNREACHABLE',
        details: [{ origin }],
      })
    }
    data = parsedBody.data
  }

  return {
    endpoint: origin,
    targetUrl,
    ...data,
  }
}

function assertNoRawDiagnosticsTokens({ rawDiagnosticsToken, rawPfToken } = {}) {
  if (
    (rawDiagnosticsToken !== undefined && rawDiagnosticsToken !== null)
    || (rawPfToken !== undefined && rawPfToken !== null)
  ) {
    throw new YhtError(
      'Raw CLI token flags (--diagnostics-token, --pf-token) are forbidden; specify env var names via --diagnostics-token-env or --pf-token-env',
      { code: 'DIAGNOSE_TOKEN_CLI_FORBIDDEN' },
    )
  }
}

function resolveRemoteTokenConfig({
  diagnosticsTokenEnv,
  pfTokenEnv,
  rawDiagnosticsToken,
  rawPfToken,
  env = process.env,
} = {}) {
  assertNoRawDiagnosticsTokens({ rawDiagnosticsToken, rawPfToken })
  const normalizedDiagEnv = diagnosticsTokenEnv === undefined
    ? 'YHT_OPS_DIAGNOSTICS_TOKEN'
    : String(diagnosticsTokenEnv || '').trim()
  const normalizedPfEnv = pfTokenEnv ? String(pfTokenEnv).trim() : ''
  const bearerToken = normalizedDiagEnv && typeof env?.[normalizedDiagEnv] === 'string'
    ? env[normalizedDiagEnv].trim()
    : ''
  const pfToken = normalizedPfEnv && typeof env?.[normalizedPfEnv] === 'string'
    ? env[normalizedPfEnv].trim()
    : ''
  if (!bearerToken && !pfToken) {
    throw new YhtError(
      `Remote diagnostics requires a non-empty token environment variable (${normalizedDiagEnv || 'YHT_OPS_DIAGNOSTICS_TOKEN'}${normalizedPfEnv ? ` or ${normalizedPfEnv}` : ''})`,
      {
        code: 'DIAGNOSE_TOKEN_REQUIRED',
        details: [{
          diagnosticsTokenEnv: normalizedDiagEnv || null,
          ...(normalizedPfEnv ? { pfTokenEnv: normalizedPfEnv } : {}),
        }],
      },
    )
  }
  return {
    diagnosticsTokenEnv: normalizedDiagEnv,
    pfTokenEnv: normalizedPfEnv,
    bearerToken,
    pfToken,
    extraSecrets: [bearerToken, pfToken].filter(Boolean),
  }
}

/**
 * Probe `/pf/v1/ops/diagnostics` over https:// or loopback http:// using env-var-only
 * Bearer or `pf-access-token` authentication and return the scrubbed diagnostics payload.
 */
export async function probeRemoteDiagnostics({
  endpoint,
  diagnosticsTokenEnv,
  pfTokenEnv,
  rawDiagnosticsToken,
  rawPfToken,
  timeoutMs = MAX_REMOTE_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) {
  assertNoRawDiagnosticsTokens({ rawDiagnosticsToken, rawPfToken })
  const parsedEndpoint = validateDiagnoseEndpoint(endpoint)
  const {
    bearerToken,
    pfToken,
    extraSecrets,
  } = resolveRemoteTokenConfig({
    diagnosticsTokenEnv,
    pfTokenEnv,
    rawDiagnosticsToken,
    rawPfToken,
    env,
  })
  const rawRemote = await fetchRemoteDiagnostics({
    parsedEndpoint,
    bearerToken,
    pfToken,
    fetchImpl: fetchImpl || globalThis.fetch,
    timeoutMs,
    extraSecrets,
  })
  return scrubDiagnosticsValue(rawRemote, extraSecrets)
}

/**
 * Non-blocking read-only probe for the headless AI gateway health endpoint (`GET <endpoint>/ai-gw/v1/health`).
 * Returns `ok`, `degraded`, `not_enabled` (404/405/501), or `unreachable` without throwing on transport errors.
 */
export async function probeAiGatewayHealth({
  endpoint,
  timeoutMs = MAX_REMOTE_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
} = {}) {
  const parsedEndpoint = validateDiagnoseEndpoint(endpoint)
  const origin = parsedEndpoint.origin
  const targetUrl = `${origin}/ai-gw/v1/health`
  const effectiveTimeoutMs = Math.min(MAX_REMOTE_TIMEOUT_MS, Math.max(50, Number(timeoutMs) || MAX_REMOTE_TIMEOUT_MS))
  const fetcher = fetchImpl || globalThis.fetch

  const controller = new AbortController()
  let timer = null
  let response
  try {
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const timeoutErr = new Error(`AI gateway health probe timed out after ${effectiveTimeoutMs}ms`)
        timeoutErr.name = 'TimeoutError'
        controller.abort(timeoutErr)
        reject(timeoutErr)
      }, effectiveTimeoutMs)
      if (typeof timer.unref === 'function') timer.unref()
    })
    response = await Promise.race([
      fetcher(targetUrl, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal,
        redirect: 'manual',
      }),
      timeoutPromise,
    ])
  } catch (error) {
    const reason = error?.name === 'AbortError' || error?.name === 'TimeoutError'
      ? `timeout after ${effectiveTimeoutMs}ms`
      : scrubString(error?.message || 'network_error')
    return scrubDiagnosticsValue({
      status: 'unreachable',
      ok: false,
      endpoint: origin,
      targetUrl,
      httpStatus: null,
      reason,
    })
  } finally {
    if (timer) clearTimeout(timer)
  }

  if (!response) {
    return scrubDiagnosticsValue({
      status: 'unreachable',
      ok: false,
      endpoint: origin,
      targetUrl,
      httpStatus: null,
      reason: 'no_response',
    })
  }

  if (response.status === 404 || response.status === 405 || response.status === 501) {
    return scrubDiagnosticsValue({
      status: 'not_enabled',
      ok: false,
      endpoint: origin,
      targetUrl,
      httpStatus: response.status,
    })
  }

  if (!response.ok) {
    return scrubDiagnosticsValue({
      status: 'unreachable',
      ok: false,
      endpoint: origin,
      targetUrl,
      httpStatus: response.status,
      reason: `http_${response.status}`,
    })
  }

  let rawBody = ''
  try {
    rawBody = typeof response.text === 'function'
      ? await response.text()
      : JSON.stringify(await response.json())
  } catch (error) {
    return scrubDiagnosticsValue({
      status: 'unreachable',
      ok: false,
      endpoint: origin,
      targetUrl,
      httpStatus: response.status,
      reason: scrubString(error?.message || 'read_error'),
    })
  }

  let parsedBody = null
  if (rawBody) {
    try {
      parsedBody = JSON.parse(rawBody)
    } catch {
      parsedBody = null
    }
  }

  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    return scrubDiagnosticsValue({
      status: 'unreachable',
      ok: false,
      endpoint: origin,
      targetUrl,
      httpStatus: response.status,
      reason: 'invalid_json',
    })
  }

  const data = Object.hasOwn(parsedBody, 'code') && parsedBody.code === 0 && parsedBody.data && typeof parsedBody.data === 'object'
    ? parsedBody.data
    : parsedBody

  const normalizedStatus = String(data.status || '').toLowerCase()
  if (normalizedStatus === 'ok' || normalizedStatus === 'healthy' || data.ok === true) {
    return scrubDiagnosticsValue({
      status: 'ok',
      ok: true,
      endpoint: origin,
      targetUrl,
      httpStatus: response.status,
      service: data.service ?? 'yihetong-mcp-gateway',
      mcpPath: data.mcpPath ?? null,
      authModes: Array.isArray(data.authModes) ? data.authModes : [],
      protocol: data.protocol ?? null,
    })
  }

  if (normalizedStatus === 'degraded' || normalizedStatus === 'warn') {
    return scrubDiagnosticsValue({
      status: 'degraded',
      ok: false,
      endpoint: origin,
      targetUrl,
      httpStatus: response.status,
      service: data.service ?? null,
      mcpPath: data.mcpPath ?? null,
      authModes: Array.isArray(data.authModes) ? data.authModes : [],
      protocol: data.protocol ?? null,
    })
  }

  return scrubDiagnosticsValue({
    status: 'not_enabled',
    ok: false,
    endpoint: origin,
    targetUrl,
    httpStatus: response.status,
    reason: 'unexpected_health_payload',
  })
}

function resolveExpectedJarSha256(packageRoot) {
  if (!packageRoot) return null
  const resolvedRoot = path.resolve(String(packageRoot))
  const manifestPath = path.join(resolvedRoot, 'MANIFEST.json')
  if (existsSync(manifestPath)) {
    const manifest = readJson(manifestPath)
    const files = Array.isArray(manifest?.files) ? manifest.files : []
    const entry = files.find((item) => String(item?.path || '').replaceAll('\\', '/') === PACKAGE_SERVER_JAR_RELATIVE)
    const manifestHash = typeof entry?.sha256 === 'string' ? entry.sha256.trim() : ''
    if (JAR_SHA256_PATTERN.test(manifestHash)) {
      return manifestHash.toLowerCase()
    }
  }
  const jarPath = path.join(resolvedRoot, 'payload', 'server', 'esign.jar')
  if (existsSync(jarPath) && statSync(jarPath).isFile()) {
    return sha256(readFileSync(jarPath)).toLowerCase()
  }
  return null
}

/**
 * Evaluate live config, SMS cache, payment mode, and JAR artifact drift from a sanitized
 * `/pf/v1/ops/diagnostics` payload and optional target package root.
 */
export function evaluateLiveDrift({ remoteDiagnostics, packageRoot } = {}) {
  const remote = remoteDiagnostics && typeof remoteDiagnostics === 'object'
    ? scrubDiagnosticsValue(remoteDiagnostics)
    : null
  const expectedJarSha256 = resolveExpectedJarSha256(packageRoot)
  const rawLiveJar = typeof remote?.runtime?.jarSha256 === 'string'
    ? remote.runtime.jarSha256.trim()
    : ''
  const liveJarSha256 = JAR_SHA256_PATTERN.test(rawLiveJar) ? rawLiveJar.toLowerCase() : null

  const findings = []
  if (remote) {
    const ca = remote.configAuthority && typeof remote.configAuthority === 'object'
      ? remote.configAuthority
      : {}

    const pendingApplyCount = Number(ca.pendingApplyCount || 0)
    if (pendingApplyCount > 0) {
      findings.push({
        code: 'RUNTIME_PENDING_APPLY',
        severity: 'warning',
        key: 'configAuthority.pendingApplyCount',
        message: `${pendingApplyCount} config change(s) pending runtime apply`,
        suggestion: 'Apply pending config changes in admin deploy-config or restart the backend service so runtime state converges.',
      })
    }

    const shadowedKeys = Array.isArray(ca.dbOverrideShadowsEnvKeys)
      ? ca.dbOverrideShadowsEnvKeys
      : []
    for (const rawKey of shadowedKeys) {
      const key = scrubString(String(rawKey || '').trim())
      if (!key) continue
      findings.push({
        code: 'LIVE_DB_OVERRIDE_SHADOWS_ENV',
        severity: 'warning',
        key,
        message: `Live database config key "${key}" shadows env/profile default`,
        suggestion: 'Confirm whether the admin deploy-config override is intentional; sync customer-profile.yaml or revert in admin UI.',
      })
    }

    const legacySensitiveKeys = Array.isArray(ca.legacySensitiveDbRowsDetected)
      ? ca.legacySensitiveDbRowsDetected
      : []
    for (const rawKey of legacySensitiveKeys) {
      const key = scrubString(String(rawKey || '').trim())
      if (!key) continue
      findings.push({
        code: 'LIVE_LEGACY_SENSITIVE_DB_ROW',
        severity: 'error',
        key,
        message: `Legacy sensitive config key "${key}" remains in live system_deploy_config (value redacted)`,
        suggestion: 'Migrate the secret to protected runtime env/secrets bundle and delete the legacy sensitive row from system_deploy_config.',
      })
    }

    const sms = remote.smsTemplates && typeof remote.smsTemplates === 'object'
      ? remote.smsTemplates
      : null
    if (sms && (sms.dbRedisInSync === false || sms.redisCachePresent === false)) {
      findings.push({
        code: 'SMS_CACHE_OUT_OF_SYNC',
        severity: 'warning',
        key: 'smsTemplates',
        message: `Live SMS template cache out of sync (redisCachePresent=${Boolean(sms.redisCachePresent)}, dbRedisInSync=${Boolean(sms.dbRedisInSync)})`,
        suggestion: 'Run "yhtctl sms sync --yes" or refresh SMS templates cache in admin deploy-config.',
      })
    }

    const wxPay = remote.dependencies?.wxPay && typeof remote.dependencies.wxPay === 'object'
      ? remote.dependencies.wxPay
      : null
    if (wxPay?.enabled === true && wxPay?.modeConsistent === false) {
      findings.push({
        code: 'WXPAY_MODE_INCONSISTENT',
        severity: 'error',
        key: 'dependencies.wxPay',
        message: `Live WeChat Pay verification mode is inconsistent (verificationMode=${scrubString(String(wxPay.verificationMode || 'unknown'))})`,
        suggestion: 'Reconcile WeChat Pay platform-cert vs wechat-public-key settings and certificate files, then re-apply.',
      })
    }

    if (packageRoot && expectedJarSha256 && liveJarSha256 && expectedJarSha256 !== liveJarSha256) {
      findings.push({
        code: 'ARTIFACT_JAR_DRIFT',
        severity: 'error',
        key: 'runtime.jarSha256',
        message: `Live esign.jar SHA-256 (${liveJarSha256.slice(0, 12)}) differs from package MANIFEST.json (${expectedJarSha256.slice(0, 12)})`,
        suggestion: 'Verify deployed payload/server/esign.jar against target package MANIFEST.json and deploy the matching artifact via controlled upgrade.',
      })
    }
  }

  const hasErrors = findings.some((item) => item.severity === 'error')
  return {
    status: hasErrors ? 'blocked' : (findings.length > 0 ? 'warning' : 'clean'),
    expectedJarSha256,
    liveJarSha256,
    findings,
  }
}

function collectLocalFindings(local, hasDeploymentCheck) {
  const findings = []
  if (hasDeploymentCheck) {
    for (const item of local.blockingErrors || []) {
      findings.push({
        id: `local:${item.category || 'check'}:${item.id || item.code || item.path || findings.length}`,
        source: 'local',
        severity: 'fail',
        code: item.code || 'LOCAL_BLOCKING_ERROR',
        title: `本地检查阻断（${item.category || 'local'}）`,
        message: item.message || `检查项 ${item.id || item.path || item.code || 'unknown'} 未通过`,
        ...(item.path ? { path: item.path } : {}),
        ...(item.id ? { key: item.id } : {}),
        owner: '运维与交付负责人',
        nextAction: '请根据 yhtctl check --human 输出修复阻断项后复检。',
      })
    }
    for (const item of local.pendingItems || []) {
      findings.push({
        id: `local:pending:${item.id || item.code || findings.length}`,
        source: 'local',
        severity: 'warn',
        code: item.code || 'LOCAL_PENDING_ACTION',
        title: `待处理事项（${item.category || 'pending'}）`,
        message: item.action || item.message || `存在待完成事项：${item.id || item.code || 'pending'}`,
        ...(item.owner ? { owner: item.owner } : { owner: '客户或运维负责人' }),
        nextAction: item.verification || '请完成对应待办事项并更新 profile 状态。',
      })
    }
    if (local.secretRefs?.unsetEnvKeys?.length > 0) {
      findings.push({
        id: 'local:secrets:unset-env',
        source: 'local',
        severity: 'warn',
        code: 'UNSET_SECRET_ENV_KEYS',
        title: '受保护密钥环境变量尚未在当前终端导出',
        message: `检测到 ${local.secretRefs.unsetEnvKeys.length} 个环境变量型密钥未在当前环境设置：${local.secretRefs.unsetEnvKeys.map((k) => k.key).join('、')}`,
        owner: '运维负责人',
        nextAction: '正式安装或升级前请在目标服务器运行环境导出对应环境变量或准备加密密钥包。',
      })
    }
    return findings
  }

  for (const check of local.checks || []) {
    if (check.ok) continue
    findings.push({
      id: `local:doctor:${check.id}`,
      source: 'local',
      severity: 'fail',
      code: 'HOST_CHECK_FAILED',
      title: `宿主机检查未通过（${check.id}）`,
      message: `实际=${check.actual}，要求=${check.expected}`,
      key: check.id,
      owner: '服务器运维负责人',
      nextAction: '请在目标 Linux 服务器安装缺失系统组件或切换至 root/sudo 后重跑。',
    })
  }
  return findings
}

function collectDriftFindings(drift) {
  if (!drift || !Array.isArray(drift.findings)) return []
  const findings = []
  for (const item of drift.findings) {
    if (item.code === 'PROFILE_FALLBACK_TO_ENV') continue
    const severity = item.severity === 'error' ? 'fail' : (item.severity === 'warning' ? 'warn' : 'info')
    findings.push({
      id: `drift:${item.code}:${item.key || findings.length}`,
      source: 'drift',
      severity,
      code: item.code,
      title: item.code === 'SENSITIVE_DB_OVERRIDE_BLOCKED'
        ? '数据库存在被拦截的敏感配置覆盖'
        : (item.code === 'DEPLOY_DB_OVERRIDES_PROFILE'
          ? '数据库配置覆盖了本地 profile'
          : '检测到部署配置漂移'),
      message: `键名 ${item.key || '<unknown>'} 触发 ${item.code}${item.sensitive ? '（敏感字段，值已隐藏）' : ''}`,
      key: item.key,
      owner: '运维与数据库负责人',
      nextAction: '请运行 yhtctl drift --human 查看逐项处置建议。',
    })
  }
  return findings
}

function isBadDependency(dep) {
  if (!dep || typeof dep !== 'object') return false
  const status = String(dep.status || '').toLowerCase()
  return dep.ok === false
    || dep.reachable === false
    || dep.healthy === false
    || ['fail', 'down', 'error'].includes(status)
}

function isWarnDependency(dep) {
  if (!dep || typeof dep !== 'object') return false
  const status = String(dep.status || '').toLowerCase()
  return ['warn', 'degraded', 'unavailable'].includes(status)
}

function collectRemoteFindings(remote) {
  if (!remote || typeof remote !== 'object') return []
  const findings = []

  const deps = remote.dependencies && typeof remote.dependencies === 'object' ? remote.dependencies : {}
  for (const depName of ['mysql', 'redisUser', 'redisDefault']) {
    const dep = deps[depName]
    if (!dep) continue
    if (isBadDependency(dep)) {
      findings.push({
        id: `remote:dep:${depName}`,
        source: 'remote',
        severity: 'fail',
        code: `REMOTE_${depName.toUpperCase()}_UNHEALTHY`,
        title: `线上依赖不可用（${depName}）`,
        message: `后端探测 ${depName} 状态异常（status=${dep.status ?? 'fail'}，ok=${dep.ok ?? false}）`,
        key: depName,
        owner: '运维与数据库负责人',
        nextAction: `请检查目标服务器上 ${depName} 实例状态、连接地址及受保护运行环境变量。`,
      })
    } else if (isWarnDependency(dep)) {
      findings.push({
        id: `remote:dep:${depName}`,
        source: 'remote',
        severity: 'warn',
        code: `REMOTE_${depName.toUpperCase()}_DEGRADED`,
        title: `线上依赖处于告警状态（${depName}）`,
        message: `后端探测 ${depName} 状态为 ${dep.status}`,
        key: depName,
        owner: '运维负责人',
        nextAction: `请核实 ${depName} 连接延迟与配置状态。`,
      })
    }
  }

  if (deps.oss) {
    if (deps.oss.bucketsDistinct === false || deps.oss.domainsDistinct === false || isBadDependency(deps.oss)) {
      findings.push({
        id: 'remote:dep:oss',
        source: 'remote',
        severity: 'fail',
        code: 'REMOTE_OSS_MISCONFIGURED',
        title: '线上 OSS 公私隔离或配置检查失败',
        message: `OSS 检查异常（bucketsDistinct=${deps.oss.bucketsDistinct}，domainsDistinct=${deps.oss.domainsDistinct}，status=${deps.oss.status ?? '-'}）`,
        key: 'oss',
        owner: '运维负责人',
        nextAction: '请确保私有合同桶/域名与公开素材桶/域名严格隔离。',
      })
    } else if (isWarnDependency(deps.oss)) {
      findings.push({
        id: 'remote:dep:oss',
        source: 'remote',
        severity: 'warn',
        code: 'REMOTE_OSS_WARN',
        title: '线上 OSS 状态提示关注',
        message: `OSS 状态为 ${deps.oss.status}`,
        key: 'oss',
        owner: '运维负责人',
        nextAction: '请登录管理后台核对 OSS 配置与凭据来源。',
      })
    }
  }

  if (deps.wxPay && deps.wxPay.enabled === true) {
    if (deps.wxPay.modeConsistent === false || deps.wxPay.certFilesReadable === false || isBadDependency(deps.wxPay)) {
      findings.push({
        id: 'remote:dep:wxPay',
        source: 'remote',
        severity: 'fail',
        code: 'REMOTE_WXPAY_MISCONFIGURED',
        title: '线上微信支付配置或证书文件检查失败',
        message: `wxPay 校验异常（modeConsistent=${deps.wxPay.modeConsistent}，certFilesReadable=${deps.wxPay.certFilesReadable}）`,
        key: 'wxPay',
        owner: '运维与支付配置负责人',
        nextAction: '请核对微信支付验签模式（平台证书/微信支付公钥）及证书路径可读性。',
      })
    } else if (isWarnDependency(deps.wxPay)) {
      findings.push({
        id: 'remote:dep:wxPay',
        source: 'remote',
        severity: 'warn',
        code: 'REMOTE_WXPAY_WARN',
        title: '线上微信支付配置需复核',
        message: `wxPay 状态为 ${deps.wxPay.status}`,
        key: 'wxPay',
        owner: '运维负责人',
        nextAction: '请登录管理后台核对微信支付配置。',
      })
    }
  }

  const ca = remote.configAuthority
  if (ca && typeof ca === 'object') {
    const legacyRows = Array.isArray(ca.legacySensitiveDbRowsDetected) ? ca.legacySensitiveDbRowsDetected : []
    if (legacyRows.length > 0) {
      const blocked = ca.sensitiveDbCompatibilityMode === false
      findings.push({
        id: 'remote:configAuthority:legacySensitiveDbRows',
        source: 'remote',
        severity: blocked ? 'fail' : 'warn',
        code: blocked ? 'REMOTE_LEGACY_SENSITIVE_DB_ROWS' : 'REMOTE_LEGACY_SENSITIVE_DB_COMPATIBILITY',
        title: blocked ? '线上数据库存在遗留敏感配置行' : '线上数据库存在兼容模式放行的敏感配置行',
        message: `检测到 ${legacyRows.length} 个敏感键名留在 system_deploy_config（值已脱敏）：${legacyRows.join('、')}`,
        owner: '运维与数据库负责人',
        nextAction: '请将敏感密钥迁移至受保护环境变量后清理数据库敏感行。',
      })
    }
    if (Number(ca.pendingApplyCount || 0) > 0) {
      findings.push({
        id: 'remote:configAuthority:pendingApply',
        source: 'remote',
        severity: 'warn',
        code: 'REMOTE_PENDING_RUNTIME_APPLY',
        title: '线上存在尚未生效的部署配置变更',
        message: `pendingApplyCount=${ca.pendingApplyCount}，部分配置修改尚待受控应用或重启生效。`,
        owner: '运维负责人',
        nextAction: '请在管理后台部署配置页执行受控生效或按提示完成服务重启。',
      })
    }
    if (Array.isArray(ca.dbOverrideShadowsEnvKeys) && ca.dbOverrideShadowsEnvKeys.length > 0) {
      findings.push({
        id: 'remote:configAuthority:dbShadowsEnv',
        source: 'remote',
        severity: 'info',
        code: 'REMOTE_DB_OVERRIDE_SHADOWS_ENV',
        title: '线上数据库部署配置正在覆盖环境变量默认值',
        message: `涉及键名：${ca.dbOverrideShadowsEnvKeys.join('、')}`,
        owner: '运维与管理员',
        nextAction: '如期望以本地 profile/env 为准，请在管理后台部署配置页核对并同步。',
      })
    }
  }

  const auth = remote.authorization
  if (auth && typeof auth === 'object') {
    const authState = String(auth.state || auth.status || '').toLowerCase()
    if (['restricted', 'fail', 'blocked'].includes(authState)) {
      findings.push({
        id: 'remote:authorization:restricted',
        source: 'remote',
        severity: 'fail',
        code: 'REMOTE_AUTHORIZATION_RESTRICTED',
        title: '线上商业授权处于受限状态',
        message: `当前运行授权状态为 ${auth.state || auth.status}（原因=${auth.reason || 'unknown'}）`,
        owner: '运维与商务授权负责人',
        nextAction: '请运行 yhtctl license status / yhtctl license refresh 核验授权与离线租约。',
      })
    } else if (['grace', 'bootstrap', 'pending', 'warn'].includes(authState)) {
      findings.push({
        id: 'remote:authorization:warn',
        source: 'remote',
        severity: 'warn',
        code: 'REMOTE_AUTHORIZATION_ATTENTION',
        title: '线上商业授权需要关注',
        message: `当前运行授权状态为 ${auth.state || auth.status}`,
        owner: '运维负责人',
        nextAction: '请确认正式 License 与在线租约续期状态正常。',
      })
    }
  }

  const sms = remote.smsTemplates
  if (sms && typeof sms === 'object') {
    if (sms.redisCachePresent === false || sms.dbRedisInSync === false) {
      findings.push({
        id: 'remote:smsTemplates:cacheSync',
        source: 'remote',
        severity: 'warn',
        code: 'REMOTE_SMS_CACHE_OUT_OF_SYNC',
        title: '线上短信模板 Redis 缓存未加载或与数据库不同步',
        message: `redisCachePresent=${Boolean(sms.redisCachePresent)}，dbRedisInSync=${Boolean(sms.dbRedisInSync)}`,
        owner: '系统管理员',
        nextAction: '请在管理后台「部署配置 -> 短信服务」点击「立即刷新缓存」同步 Redis 模板缓存。',
      })
    }
  }

  const topRemoteStatus = String(remote.status || '').toLowerCase()
  if (['fail', 'error', 'blocked'].includes(topRemoteStatus) && !findings.some((f) => f.severity === 'fail')) {
    findings.push({
      id: 'remote:status',
      source: 'remote',
      severity: 'fail',
      code: 'REMOTE_STATUS_FAIL',
      title: '远程诊断报告状态为失败',
      message: `远程 /pf/v1/ops/diagnostics 返回 status=${remote.status}`,
      owner: '运维负责人',
      nextAction: '请查看 remote 字段明细并排查线上服务日志。',
    })
  } else if (['warn', 'degraded'].includes(topRemoteStatus) && !findings.some((f) => f.severity === 'warn' || f.severity === 'fail')) {
    findings.push({
      id: 'remote:status',
      source: 'remote',
      severity: 'warn',
      code: 'REMOTE_STATUS_WARN',
      title: '远程诊断报告状态为告警',
      message: `远程 /pf/v1/ops/diagnostics 返回 status=${remote.status}`,
      owner: '运维负责人',
      nextAction: '请查看 remote 字段明细确认告警来源。',
    })
  }

  return findings
}

function buildNextActions({
  status,
  profilePath,
  secretsPath,
  packageRoot,
  deployDbSnapshotPath,
  endpoint,
  diagnosticsTokenEnv,
  pfTokenEnv,
  findings,
}) {
  const actions = []
  const profilePart = profilePath && secretsPath
    ? ` --profile ${formatCliToken(profilePath)} --secrets ${formatCliToken(secretsPath)}`
    : ''
  const pkgPart = packageRoot ? ` --package-root ${formatCliToken(packageRoot)}` : ''
  const snapPart = deployDbSnapshotPath ? ` --deploy-db-snapshot ${formatCliToken(deployDbSnapshotPath)}` : ''
  let endpointPart = ''
  if (endpoint) {
    endpointPart = ` --endpoint ${formatCliToken(endpoint)}`
    if (diagnosticsTokenEnv && diagnosticsTokenEnv !== 'YHT_OPS_DIAGNOSTICS_TOKEN') {
      endpointPart += ` --diagnostics-token-env ${formatCliToken(diagnosticsTokenEnv)}`
    }
    if (pfTokenEnv) {
      endpointPart += ` --pf-token-env ${formatCliToken(pfTokenEnv)}`
    }
  }

  if (status === 'fail') {
    actions.push({
      label: '修复以上 [阻断] 项后重新执行综合诊断',
      command: `yhtctl diagnose${profilePart}${snapPart}${pkgPart}${endpointPart} --human`,
    })
  } else if (profilePath && secretsPath) {
    actions.push({
      label: '执行交付前综合总检确认就绪状态',
      command: `yhtctl check${profilePart}${pkgPart} --human`,
    })
  } else {
    actions.push({
      label: '补充客户配置文件与线上只读诊断地址进行全量诊断',
      command: 'yhtctl diagnose --profile <customer-profile.yaml> --secrets <secrets.refs.yaml> --endpoint https://<api-domain> --human',
    })
  }

  if (findings.some((f) => f.code === 'REMOTE_SMS_CACHE_OUT_OF_SYNC')) {
    actions.push({
      label: '短信模板缓存不同步时，可在管理后台「部署配置 -> 短信服务」点击「立即刷新缓存」或调用 POST /pf/v1/sms-templates/refresh',
    })
  }
  if (findings.some((f) => f.source === 'drift' && f.severity === 'fail')) {
    actions.push({
      label: '查看数据库配置漂移详细定位与清理建议',
      command: `yhtctl drift${profilePart}${snapPart} --human`,
    })
  }

  return actions
}

/**
 * Run unified local + drift + optional live remote read-only diagnostics (`yhtctl diagnose`).
 */
export async function runDiagnostics(options = {}) {
  const rawDiagnosticsToken = options['diagnostics-token'] !== undefined
    ? options['diagnostics-token']
    : options.diagnosticsToken
  const rawPfToken = options['pf-token'] !== undefined
    ? options['pf-token']
    : options.pfToken
  assertNoRawDiagnosticsTokens({ rawDiagnosticsToken, rawPfToken })

  for (const [optName, optVal] of [
    ['profile', options.profilePath ?? options.profile],
    ['secrets', options.secretsPath ?? options.secrets],
    ['deploy-db-snapshot', options.deployDbSnapshotPath ?? options.deployDbSnapshot ?? options['deploy-db-snapshot']],
    ['package-root', options.packageRoot ?? options['package-root']],
    ['endpoint', options.endpoint],
    ['diagnostics-token-env', options.diagnosticsTokenEnv ?? options['diagnostics-token-env']],
    ['pf-token-env', options.pfTokenEnv ?? options['pf-token-env']],
    ['out', options.outPath ?? options.out],
  ]) {
    if (optVal === true) {
      throw new YhtError(`Missing required value for option: --${optName}`, { code: 'OPTION_REQUIRED' })
    }
  }

  const profilePath = options.profilePath ?? options.profile ?? null
  const secretsPath = options.secretsPath ?? options.secrets ?? null
  const deployDbSnapshotPath = options.deployDbSnapshotPath ?? options.deployDbSnapshot ?? options['deploy-db-snapshot'] ?? null
  const packageRoot = options.packageRoot ?? options['package-root'] ?? null
  const schemaPath = options.schemaPath ?? options.schema ?? defaultSchemaPath
  const authorityMapPath = options.authorityMapPath ?? options['authority-map'] ?? defaultAuthorityMapPath
  const endpoint = options.endpoint ?? null
  const rawDiagEnv = options.diagnosticsTokenEnv ?? options['diagnostics-token-env']
  const diagnosticsTokenEnv = rawDiagEnv === undefined ? 'YHT_OPS_DIAGNOSTICS_TOKEN' : String(rawDiagEnv || '').trim()
  const rawPfEnv = options.pfTokenEnv ?? options['pf-token-env']
  const pfTokenEnv = rawPfEnv ? String(rawPfEnv).trim() : ''
  const outPath = options.outPath ?? options.out ?? null
  const skipHost = Boolean(options.skipHost ?? options['skip-host'])
  const strictHost = Boolean(options.strictHost ?? options['strict-host'])
  const doctorImpl = options.doctorImpl || doctorChecks
  const verifyPackageImpl = options.verifyPackageImpl || verifyPackage
  const fetchImpl = options.fetchImpl || globalThis.fetch
  const env = options.env || process.env
  const timeoutMs = options.timeoutMs ?? 5000

  const hasProfile = Boolean(profilePath)
  const hasSecrets = Boolean(secretsPath)
  if (hasProfile !== hasSecrets) {
    throw new YhtError(`Missing required option: --${hasProfile ? 'secrets' : 'profile'}`, {
      code: 'OPTION_REQUIRED',
    })
  }
  if ((deployDbSnapshotPath || Array.isArray(options.deployRows)) && !hasProfile) {
    throw new YhtError('Using --deploy-db-snapshot requires --profile and --secrets', {
      code: 'OPTION_REQUIRED',
    })
  }

  let remote = null
  if (endpoint !== undefined && endpoint !== null) {
    remote = await probeRemoteDiagnostics({
      endpoint,
      diagnosticsTokenEnv: rawDiagEnv,
      pfTokenEnv: rawPfEnv,
      rawDiagnosticsToken,
      rawPfToken,
      timeoutMs,
      fetchImpl,
      env,
    })
  }

  const extraSecrets = remote
    ? [
        diagnosticsTokenEnv && typeof env?.[diagnosticsTokenEnv] === 'string' ? env[diagnosticsTokenEnv].trim() : '',
        pfTokenEnv && typeof env?.[pfTokenEnv] === 'string' ? env[pfTokenEnv].trim() : '',
      ].filter(Boolean)
    : []

  let local
  let drift = null
  let profileAiGatewayEnabled = false
  const useDeploymentCheck = (hasProfile && hasSecrets) || Boolean(packageRoot)

  if (hasProfile && hasSecrets) {
    const resolvedProfile = path.resolve(String(profilePath))
    const resolvedSecrets = path.resolve(String(secretsPath))
    local = runDeploymentCheck({
      profilePath: resolvedProfile,
      secretsPath: resolvedSecrets,
      packageRoot: packageRoot ? path.resolve(String(packageRoot)) : null,
      schemaPath,
      skipHost,
      strictHost,
      doctorImpl,
      verifyPackageImpl,
    })

    const deployRows = Array.isArray(options.deployRows)
      ? options.deployRows
      : readDeploySnapshotRows(deployDbSnapshotPath)

    const validation = validateProfileDocuments({
      profilePath: resolvedProfile,
      secretsPath: resolvedSecrets,
      schemaPath,
    })
    profileAiGatewayEnabled = validation.profile?.capabilities?.aiGateway?.enabled === true
    if (validation.valid) {
      try {
        const authority = materializeAuthority({
          profile: validation.profile,
          secrets: placeholderSecrets(validation.refs),
          mapPath: authorityMapPath,
          profileRoot: path.dirname(validation.profilePath),
        })
        const driftResult = driftPlan({
          deployRows,
          authority,
          compatibilityMode: Boolean(validation.profile.security?.sensitiveDbCompatibilityMode),
        })
        drift = {
          ...driftResult,
          snapshotProvided: Boolean(deployDbSnapshotPath || Array.isArray(options.deployRows)),
        }
      } catch (error) {
        drift = {
          status: 'blocked',
          compatibilityMode: Boolean(validation.profile.security?.sensitiveDbCompatibilityMode),
          rowsChecked: deployRows.length,
          snapshotProvided: Boolean(deployDbSnapshotPath || Array.isArray(options.deployRows)),
          findings: [{
            key: '<authority>',
            severity: 'error',
            code: error?.code || 'DRIFT_EVALUATION_FAILED',
            sensitive: false,
            message: scrubString(error?.message || 'Unable to compute drift plan', extraSecrets),
          }],
        }
      }
    } else {
      drift = {
        status: 'skipped',
        reason: 'PROFILE_INVALID',
        compatibilityMode: Boolean(validation.profile?.security?.sensitiveDbCompatibilityMode),
        rowsChecked: deployRows.length,
        snapshotProvided: Boolean(deployDbSnapshotPath || Array.isArray(options.deployRows)),
        findings: [],
      }
    }
  } else if (packageRoot) {
    local = runDeploymentCheck({
      packageRoot: path.resolve(String(packageRoot)),
      schemaPath,
      skipHost,
      strictHost,
      doctorImpl,
      verifyPackageImpl,
    })
  } else {
    local = safeDoctorChecks(undefined, doctorImpl)
  }

  let aiGateway = null
  const explicitAiGatewayEndpoint = options.aiGatewayEndpoint ?? options['ai-gateway-endpoint'] ?? null
  const shouldProbeAiGateway = Boolean(
    explicitAiGatewayEndpoint
    || ((endpoint !== undefined && endpoint !== null)
      && (Boolean(options.probeAiGateway ?? options['probe-ai-gateway']) || profileAiGatewayEnabled)),
  )
  if (shouldProbeAiGateway) {
    const targetAiEndpoint = explicitAiGatewayEndpoint || endpoint
    try {
      aiGateway = await probeAiGatewayHealth({
        endpoint: targetAiEndpoint,
        timeoutMs,
        fetchImpl,
      })
    } catch (error) {
      aiGateway = scrubDiagnosticsValue({
        status: 'unreachable',
        ok: false,
        endpoint: scrubString(String(targetAiEndpoint || ''), extraSecrets),
        httpStatus: null,
        reason: scrubString(error?.code || error?.message || 'probe_failed', extraSecrets),
      }, extraSecrets)
    }
  }

  const findings = [
    ...collectLocalFindings(local, useDeploymentCheck),
    ...collectDriftFindings(drift),
    ...collectRemoteFindings(remote),
  ]

  const hasFail = findings.some((item) => item.severity === 'fail')
    || local.status === 'fail'
    || drift?.status === 'blocked'
  const hasWarn = !hasFail && findings.some((item) => item.severity === 'warn')
  const status = hasFail ? 'fail' : (hasWarn ? 'warn' : 'pass')

  const nextActions = buildNextActions({
    status,
    profilePath,
    secretsPath,
    packageRoot,
    deployDbSnapshotPath,
    endpoint: remote ? remote.endpoint : null,
    diagnosticsTokenEnv,
    pfTokenEnv,
    findings,
  })

  const rawBundle = {
    schemaVersion: 'yht-diagnostics-bundle/v1',
    generatedAt: new Date().toISOString(),
    status,
    summary: {
      status,
      totalFindings: findings.length,
      failCount: findings.filter((item) => item.severity === 'fail').length,
      warnCount: findings.filter((item) => item.severity === 'warn').length,
      infoCount: findings.filter((item) => item.severity === 'info').length,
      localMode: hasProfile ? 'deployment-check' : (packageRoot ? 'package-and-doctor' : 'doctor'),
      localStatus: local.status,
      driftStatus: drift ? drift.status : 'skipped',
      remoteChecked: Boolean(remote),
      remoteEndpoint: remote ? remote.endpoint : null,
      ...(aiGateway ? { aiGatewayStatus: aiGateway.status } : {}),
    },
    local,
    drift,
    remote,
    ...(aiGateway ? { aiGateway } : {}),
    findings,
    nextActions,
  }

  const bundle = scrubDiagnosticsValue(rawBundle, extraSecrets)

  if (outPath) {
    atomicWrite(path.resolve(String(outPath)), canonicalJson(bundle), 0o640)
  }

  return bundle
}
