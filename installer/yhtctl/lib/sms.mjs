import path from 'node:path'
import { defaultSchemaPath, YhtError } from './common.mjs'
import { formatCliToken, redactDisplayText } from './human-format.mjs'
import { assertProfileDocuments } from './profile.mjs'

const MIN_REMOTE_TIMEOUT_MS = 100
const MAX_REMOTE_TIMEOUT_MS = 5000
const DEFAULT_REMOTE_TIMEOUT_MS = 4000
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
const AUTH_ERROR_CODES = new Set([401, 403, 1000, 1001, 1002, 1010, 1051, 4001])

const TEMPLATE_CODE_PATTERN = /^[A-Za-z0-9_-]{3,128}$/
const PLACEHOLDER_PATTERN = /(?:change[_-]?me|your[_-]?[a-z0-9]|<[^>]+>|\$\{[^}]+\})/i
const EXACT_PLACEHOLDER_PATTERN = /^(?:changeme|null|undefined|placeholder|todo|none)$/i
const SENSITIVE_KEY_NAME_PATTERN = /(?:password|passphrase|secret|token|private.?key|api.?key|access.?key|api.?v3.?key|mch.?key|app.?secret|client.?secret|authorization|cookie|credential|cipher.?text|plaintext)/i

const SAFE_METADATA_KEYS = new Set([
  'pfTokenEnv',
  'profilePath',
  'secretsPath',
  'secretRefs',
  'accessKeyIdRef',
  'accessKeySecretRef',
  'effectiveSource',
  'templateCode',
  'dbApiTemplateCode',
  'redisApiTemplateCode',
  'captchaOverrideCode',
  'declaredCode',
  'effectiveCode',
  'fromCode',
  'toCode',
  'currentDbCode',
  'currentRedisCode',
  'targetCode',
])

const BUSINESS_TEMPLATE_DEFS = [
  { field: 'contractSigning', bizCode: 'contract_signing', label: '合同签署通知', profileKey: 'capabilities.sms.businessTemplates.contractSigning' },
  { field: 'completeSigning', bizCode: 'complete_signing', label: '签署完成通知', profileKey: 'capabilities.sms.businessTemplates.completeSigning' },
  { field: 'urgeSigning', bizCode: 'urge_signing', label: '催签通知', profileKey: 'capabilities.sms.businessTemplates.urgeSigning' },
]

const ALL_TEMPLATE_DEFS = [
  { field: 'templateCode', bizCode: 'captcha', label: '登录验证码', profileKey: 'capabilities.sms.templateCode', isBusiness: false },
  ...BUSINESS_TEMPLATE_DEFS.map((item) => ({ ...item, isBusiness: true })),
]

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
    } else if (secret.length >= 4 && cleaned.includes(secret)) {
      cleaned = cleaned.split(secret).join('<redacted>')
    }
  }
  return cleaned
}

function scrubSmsValue(value, extraSecrets = [], keyName = '') {
  if (typeof value === 'string') {
    if (keyName && !SAFE_METADATA_KEYS.has(keyName) && SENSITIVE_KEY_NAME_PATTERN.test(keyName)) {
      if (value.trim() && !isSafeReferenceOrPlaceholder(value)) {
        return '<redacted>'
      }
    }
    return scrubString(value, extraSecrets)
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubSmsValue(item, extraSecrets, ''))
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = scrubSmsValue(v, extraSecrets, k)
    }
    return out
  }
  return value
}

/**
 * Validate SMS API endpoint URL: allow https:// or loopback http:// (127.0.0.1, localhost, [::1]).
 */
export function validateSmsEndpoint(rawEndpoint) {
  let parsed
  try {
    parsed = new URL(String(rawEndpoint || '').trim())
  } catch {
    throw new YhtError('Invalid SMS endpoint URL; expected https://... or loopback http://...', {
      code: 'SMS_ENDPOINT_INSECURE',
    })
  }
  if (parsed.username || parsed.password) {
    throw new YhtError('SMS endpoint URL must not embed credentials', {
      code: 'SMS_ENDPOINT_INSECURE',
    })
  }
  if (parsed.protocol === 'https:') {
    return parsed
  }
  if (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return parsed
  }
  throw new YhtError(
    `Insecure SMS endpoint rejected (${parsed.protocol}//${parsed.host}); use https:// or loopback http:// (127.0.0.1, localhost, [::1])`,
    {
      code: 'SMS_ENDPOINT_INSECURE',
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

function resolveEndpointAndToken({ endpoint, pfTokenEnv, rawPfToken, env }) {
  if (rawPfToken !== undefined && rawPfToken !== null && String(rawPfToken).trim() !== '') {
    throw new YhtError(
      'Raw CLI token flag (--pf-token) is forbidden; specify an environment variable name via --pf-token-env',
      { code: 'SMS_TOKEN_CLI_FORBIDDEN' },
    )
  }

  const pfTokenEnvName = pfTokenEnv && pfTokenEnv !== true && String(pfTokenEnv).trim()
    ? String(pfTokenEnv).trim()
    : 'YHT_PF_ACCESS_TOKEN'

  if (endpoint === undefined || endpoint === null) {
    return { parsedEndpoint: null, pfTokenEnvName, pfToken: '' }
  }
  if (endpoint === true) {
    throw new YhtError('Missing required value for option: --endpoint', { code: 'OPTION_REQUIRED' })
  }

  const parsedEndpoint = validateSmsEndpoint(endpoint)
  const envObj = env || process.env
  const rawToken = envObj[pfTokenEnvName]
  const pfToken = typeof rawToken === 'string' ? rawToken.trim() : ''
  if (!pfToken) {
    throw new YhtError(
      `Remote SMS endpoint requires a non-empty pf-access-token in environment variable ${pfTokenEnvName}`,
      {
        code: 'SMS_TOKEN_REQUIRED',
        details: [{ pfTokenEnv: pfTokenEnvName }],
      },
    )
  }

  return { parsedEndpoint, pfTokenEnvName, pfToken }
}

function isPlaceholderOrInvalidCode(value) {
  if (typeof value !== 'string') return { valid: false, reason: '模板编码必须为字符串' }
  const trimmed = value.trim()
  if (!trimmed) return { valid: false, reason: '模板编码不能为空' }
  if (PLACEHOLDER_PATTERN.test(trimmed) || EXACT_PLACEHOLDER_PATTERN.test(trimmed)) {
    return { valid: false, reason: '模板编码不能为占位示例值（如 change_me / null / undefined）' }
  }
  if (!TEMPLATE_CODE_PATTERN.test(trimmed)) {
    return { valid: false, reason: '模板编码格式不正确，需匹配 ^[A-Za-z0-9_-]{3,128}$' }
  }
  return { valid: true, value: trimmed }
}

async function requestSmsApi({
  parsedEndpoint,
  method = 'GET',
  pathname = '/pf/v1/sms-templates',
  body,
  pfToken,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_REMOTE_TIMEOUT_MS,
  extraSecrets = [],
}) {
  const origin = parsedEndpoint.origin
  const targetUrl = `${origin}${pathname}`
  const effectiveTimeoutMs = Math.min(
    Math.max(Number(timeoutMs) || DEFAULT_REMOTE_TIMEOUT_MS, MIN_REMOTE_TIMEOUT_MS),
    MAX_REMOTE_TIMEOUT_MS,
  )
  const headers = {
    accept: 'application/json',
    'pf-access-token': pfToken,
  }
  const init = {
    method,
    headers,
    redirect: 'manual',
  }
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }

  const controller = new AbortController()
  init.signal = controller.signal
  let timer = null
  let response
  try {
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`SMS endpoint request timed out after ${effectiveTimeoutMs}ms`)
        err.name = 'TimeoutError'
        controller.abort(err)
        reject(err)
      }, effectiveTimeoutMs)
      if (typeof timer.unref === 'function') timer.unref()
    })
    response = await Promise.race([fetchImpl(targetUrl, init), timeoutPromise])
  } catch (error) {
    const reason = error?.name === 'AbortError' || error?.name === 'TimeoutError'
      ? `timeout after ${effectiveTimeoutMs}ms`
      : scrubString(error?.message || 'network_error', extraSecrets)
    throw new YhtError(`Remote SMS endpoint is unreachable (${origin})`, {
      code: 'SMS_REMOTE_UNREACHABLE',
      details: [{ origin, targetUrl, reason }],
    })
  } finally {
    if (timer) clearTimeout(timer)
  }

  if (!response) {
    throw new YhtError(`Remote SMS endpoint returned no response (${origin})`, {
      code: 'SMS_REMOTE_UNREACHABLE',
      details: [{ origin, targetUrl }],
    })
  }

  if (response.status === 401 || response.status === 403) {
    throw new YhtError(`Remote SMS endpoint authentication rejected (HTTP ${response.status})`, {
      code: 'SMS_REMOTE_UNAUTHORIZED',
      details: [{ origin, httpStatus: response.status }],
    })
  }

  let rawBody = ''
  try {
    rawBody = typeof response.text === 'function'
      ? await response.text()
      : JSON.stringify(await response.json())
  } catch (error) {
    throw new YhtError(`Failed to read remote SMS endpoint response (${origin})`, {
      code: 'SMS_REMOTE_UNREACHABLE',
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
      throw new YhtError('Remote SMS endpoint authentication rejected', {
        code: 'SMS_REMOTE_UNAUTHORIZED',
        details: [{ origin, httpStatus: response.status, remoteCode: parsedBody.code }],
      })
    }
    throw new YhtError(`Remote SMS endpoint returned HTTP ${response.status}`, {
      code: 'SMS_REMOTE_UNREACHABLE',
      details: [{ origin, httpStatus: response.status }],
    })
  }

  if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) {
    throw new YhtError('Remote SMS endpoint did not return a valid JSON object', {
      code: 'SMS_REMOTE_UNREACHABLE',
      details: [{ origin, httpStatus: response.status }],
    })
  }

  if (Object.hasOwn(parsedBody, 'code') && parsedBody.code !== 0 && parsedBody.code !== null && parsedBody.code !== undefined) {
    if (isAuthRemotePayload(parsedBody)) {
      throw new YhtError('Remote SMS endpoint authentication rejected by application envelope', {
        code: 'SMS_REMOTE_UNAUTHORIZED',
        details: [{
          origin,
          remoteCode: parsedBody.code,
          message: scrubString(parsedBody.message || parsedBody.msg || '', extraSecrets),
        }],
      })
    }
    throw new YhtError(`Remote SMS endpoint returned error code ${parsedBody.code}`, {
      code: 'SMS_REMOTE_UNREACHABLE',
      details: [{
        origin,
        remoteCode: parsedBody.code,
        message: scrubString(parsedBody.message || parsedBody.msg || '', extraSecrets),
      }],
    })
  }

  if (parsedBody.flag === false && !Object.hasOwn(parsedBody, 'code')) {
    throw new YhtError('Remote SMS endpoint returned flag=false', {
      code: 'SMS_REMOTE_UNREACHABLE',
      details: [{ origin, message: scrubString(parsedBody.message || parsedBody.msg || '', extraSecrets) }],
    })
  }

  let data = parsedBody
  if (Object.hasOwn(parsedBody, 'code') && parsedBody.code === 0) {
    if (!parsedBody.data || typeof parsedBody.data !== 'object' || Array.isArray(parsedBody.data)) {
      throw new YhtError('Remote SMS envelope code=0 missing data object', {
        code: 'SMS_REMOTE_UNREACHABLE',
        details: [{ origin }],
      })
    }
    data = parsedBody.data
  }

  return data
}

function hasTemplatePayloadShape(raw) {
  return Boolean(raw && typeof raw === 'object' && Array.isArray(raw.templates))
}

function normalizeRemoteState(origin, raw) {
  const templates = Array.isArray(raw?.templates)
    ? raw.templates.map((item) => ({
      bizCode: String(item?.bizCode || '').trim(),
      templateName: String(item?.templateName || '').trim(),
      dbApiTemplateCode: String(item?.dbApiTemplateCode || '').trim(),
      redisApiTemplateCode: String(item?.redisApiTemplateCode || '').trim(),
      templateContent: String(item?.templateContent || '').trim(),
      effectiveSource: String(item?.effectiveSource || '').trim(),
      inSync: Boolean(item?.inSync),
      configured: Boolean(item?.configured),
      placeholderHint: String(item?.placeholderHint || '').trim(),
      updateTime: item?.updateTime ?? null,
    }))
    : []

  const redisCachePresent = Boolean(raw?.redisCachePresent)
  const dbRedisInSync = raw?.dbRedisInSync !== undefined
    ? Boolean(raw.dbRedisInSync)
    : (redisCachePresent && templates.length > 0 && templates.every((item) => item.inSync))

  return {
    endpoint: origin,
    messagePlan: raw?.messagePlan ?? null,
    captchaOverrideConfigured: Boolean(raw?.captchaOverrideConfigured),
    captchaOverrideCode: String(raw?.captchaOverrideCode || '').trim(),
    redisCachePresent,
    dbRedisInSync,
    templates,
  }
}

function extractDeclaredSms(profileResult) {
  if (!profileResult) {
    return {
      provided: false,
      enabled: null,
      provider: null,
      signName: null,
      endpoint: null,
      captcha: null,
      businessTemplates: {
        contractSigning: null,
        completeSigning: null,
        urgeSigning: null,
      },
      byBizCode: {},
      validationErrors: [],
    }
  }

  const sms = profileResult.profile?.capabilities?.sms || {}
  const enabled = Boolean(sms.enabled)
  const biz = sms.businessTemplates && typeof sms.businessTemplates === 'object' ? sms.businessTemplates : {}
  const validationErrors = []

  const captchaRaw = enabled && sms.templateCode !== undefined && sms.templateCode !== null
    ? String(sms.templateCode).trim()
    : null
  if (enabled) {
    const check = isPlaceholderOrInvalidCode(captchaRaw ?? '')
    if (!check.valid) {
      validationErrors.push({
        bizCode: 'captcha',
        profileKey: 'capabilities.sms.templateCode',
        message: `登录验证码模板编码（capabilities.sms.templateCode）无效：${check.reason}`,
      })
    }
  }

  const businessTemplates = {}
  const byBizCode = {
    captcha: captchaRaw,
  }
  for (const def of BUSINESS_TEMPLATE_DEFS) {
    const raw = enabled && biz[def.field] !== undefined && biz[def.field] !== null
      ? String(biz[def.field]).trim()
      : null
    businessTemplates[def.field] = raw
    byBizCode[def.bizCode] = raw
    if (enabled && raw !== null) {
      const check = isPlaceholderOrInvalidCode(raw)
      if (!check.valid) {
        validationErrors.push({
          bizCode: def.bizCode,
          profileKey: def.profileKey,
          message: `${def.label}模板编码（${def.profileKey}）无效：${check.reason}`,
        })
      }
    }
  }

  return {
    provided: true,
    enabled,
    provider: enabled ? (sms.provider || 'aliyun-sms') : null,
    signName: enabled ? (sms.signName || '') : null,
    endpoint: enabled ? (sms.endpoint || '') : null,
    captcha: captchaRaw,
    businessTemplates,
    byBizCode,
    validationErrors,
  }
}

function reconcileTemplates({ declared, remote }) {
  const findings = []
  const remoteMap = new Map((remote?.templates || []).map((item) => [item.bizCode, item]))

  for (const err of declared.validationErrors) {
    findings.push({
      code: 'SMS_TEMPLATE_INVALID',
      severity: 'fail',
      bizCode: err.bizCode,
      key: err.profileKey,
      message: err.message,
      nextAction: '请在 customer-profile.yaml 中填写阿里云已审核通过的真实模板编码（如 SMS_123456789，勿填占位符或模板名称）。',
    })
  }

  if (remote && (!remote.redisCachePresent || !remote.dbRedisInSync)) {
    findings.push({
      code: 'SMS_CACHE_OUT_OF_SYNC',
      severity: 'warn',
      key: 'SYSTEM_SMS_CONFIG',
      message: `线上短信模板 Redis 缓存未就绪或与数据库不同步（redisCachePresent=${remote.redisCachePresent}，dbRedisInSync=${remote.dbRedisInSync}）`,
      nextAction: '可执行 yhtctl sms sync --yes 或在管理后台「部署配置 → 短信通知」点击「立即刷新缓存」。',
    })
  }

  const invalidKeys = new Set(declared.validationErrors.map((err) => err.bizCode))
  const templateRows = []

  for (const def of ALL_TEMPLATE_DEFS) {
    const declaredCode = declared.provided ? (declared.byBizCode[def.bizCode] ?? null) : null
    const remoteRow = remoteMap.get(def.bizCode) || null
    const dbCode = remoteRow ? remoteRow.dbApiTemplateCode : null
    const redisCode = remoteRow ? remoteRow.redisApiTemplateCode : null

    let effectiveCode = dbCode || null
    let effectiveSource = remoteRow?.effectiveSource || null
    if (def.bizCode === 'captcha' && remote) {
      if (remote.captchaOverrideConfigured && remote.captchaOverrideCode) {
        effectiveCode = remote.captchaOverrideCode
        effectiveSource = effectiveSource || 'deploy_config'
      } else if (dbCode) {
        effectiveCode = dbCode
        effectiveSource = effectiveSource || 'system_sms_template'
      } else {
        effectiveCode = null
      }
    }

    let rowStatus = 'pass'
    let rowMessage = '已校验'
    let matchesDeclared = null

    if (invalidKeys.has(def.bizCode)) {
      rowStatus = 'fail'
      rowMessage = '本地 profile 声明的模板编码无效或为占位符'
    } else if (declared.provided && declared.enabled === false) {
      rowStatus = 'pass'
      rowMessage = '本地 profile 未启用短信服务（capabilities.sms.enabled=false）'
    } else if (!def.isBusiness) {
      // captcha
      if (remote) {
        if (declaredCode) {
          if (effectiveCode) {
            matchesDeclared = effectiveCode === declaredCode
            if (!matchesDeclared) {
              rowStatus = 'fail'
              rowMessage = `验证码模板编码不一致（profile=${declaredCode}，线上=${effectiveCode}）`
              findings.push({
                code: 'SMS_TEMPLATE_MISMATCH',
                severity: 'fail',
                bizCode: 'captcha',
                key: def.profileKey,
                message: rowMessage,
                nextAction: '验证码模板由部署配置（aliyun.sms.captcha-template-code / runtime.env）控制，请在管理后台「部署配置 → 短信通知」或重新渲染配置后应用。',
              })
            } else {
              rowMessage = `线上已生效且与 profile 一致（来源：${effectiveSource || 'deploy_config'}）`
            }
          } else {
            matchesDeclared = false
            rowStatus = 'warn'
            rowMessage = `线上尚未配置验证码模板编码（profile 声明为 ${declaredCode}）`
            findings.push({
              code: 'SMS_CAPTCHA_REMOTE_UNCONFIGURED',
              severity: 'warn',
              bizCode: 'captcha',
              key: def.profileKey,
              message: rowMessage,
              nextAction: '请在管理后台「部署配置 → 短信通知」保存验证码模板 Code 或注入 ALIYUN_SMS_CAPTCHA_TEMPLATE_CODE。',
            })
          }
        } else if (!remote.captchaOverrideConfigured && !remoteRow?.configured) {
          rowStatus = 'warn'
          rowMessage = '线上未配置验证码模板编码'
          findings.push({
            code: 'SMS_REMOTE_TEMPLATE_UNCONFIGURED',
            severity: 'warn',
            bizCode: 'captcha',
            key: 'captcha',
            message: '线上尚未配置登录验证码模板编码（captcha）',
            nextAction: '请在管理后台「部署配置 → 短信通知」填写验证码模板编码。',
          })
        } else {
          rowMessage = `线上已配置（${effectiveCode || 'deploy_config'}）`
        }
      } else {
        rowMessage = declaredCode ? `本地 profile 已声明（${declaredCode}）` : '未启用'
      }
    } else {
      // business template
      if (remote) {
        if (declaredCode) {
          const dbMatch = dbCode === declaredCode
          const redisMatch = redisCode === declaredCode && remoteRow?.inSync !== false
          matchesDeclared = dbMatch && redisMatch
          if (!dbMatch) {
            rowStatus = 'fail'
            rowMessage = `数据库编码不一致（profile=${declaredCode}，数据库=${dbCode || '未配置'}）`
            findings.push({
              code: 'SMS_TEMPLATE_MISMATCH',
              severity: 'fail',
              bizCode: def.bizCode,
              key: def.profileKey,
              message: `${def.label}（${def.bizCode}）${rowMessage}`,
              nextAction: `请执行 yhtctl sms sync --dry-run 预览后加上 --yes 同步 ${def.bizCode} 并热刷新 Redis 缓存。`,
            })
          } else if (!redisMatch) {
            rowStatus = 'fail'
            rowMessage = `Redis 缓存编码未同步（profile=${declaredCode}，Redis=${redisCode || '未缓存'}）`
            findings.push({
              code: 'SMS_TEMPLATE_MISMATCH',
              severity: 'fail',
              bizCode: def.bizCode,
              key: def.profileKey,
              message: `${def.label}（${def.bizCode}）${rowMessage}`,
              nextAction: '请执行 yhtctl sms sync --yes 或 POST /pf/v1/sms-templates/refresh 立即热刷新 Redis 缓存。',
            })
          } else {
            rowMessage = '数据库与 Redis 均与 profile 一致'
          }
        } else if (!remoteRow) {
          rowStatus = 'warn'
          rowMessage = '线上未返回该业务模板状态'
          findings.push({
            code: 'SMS_REMOTE_TEMPLATE_MISSING',
            severity: 'warn',
            bizCode: def.bizCode,
            key: def.bizCode,
            message: `远程接口未返回业务模板 ${def.bizCode}`,
          })
        } else if (!remoteRow.configured || !dbCode) {
          rowStatus = 'warn'
          rowMessage = '线上尚未配置模板编码'
          findings.push({
            code: 'SMS_REMOTE_TEMPLATE_UNCONFIGURED',
            severity: 'warn',
            bizCode: def.bizCode,
            key: def.bizCode,
            message: `${def.label}（${def.bizCode}）在线上尚未配置模板编码`,
            nextAction: '请在 customer-profile.yaml 的 capabilities.sms.businessTemplates 补全编码后执行 yhtctl sms sync，或在管理后台「部署配置 → 短信通知」维护。',
          })
        } else if (!remoteRow.inSync) {
          rowStatus = 'warn'
          rowMessage = `数据库（${dbCode}）与 Redis（${redisCode || '未缓存'}）不同步`
        } else {
          rowMessage = `线上已配置且 DB 与 Redis 同步（${dbCode}）`
        }
      } else {
        if (declaredCode) {
          rowMessage = `本地 profile 已声明（${declaredCode}）`
        } else {
          rowStatus = 'warn'
          rowMessage = '本地 profile 未声明（可由管理后台在线维护，或补全 businessTemplates 后执行 sync）'
          findings.push({
            code: 'SMS_BUSINESS_TEMPLATE_UNDECLARED',
            severity: 'warn',
            bizCode: def.bizCode,
            key: def.profileKey,
            message: `本地 profile 未声明 ${def.label}模板编码（${def.profileKey}）`,
            nextAction: '如希望通过 CLI 自动对账同步，请在 capabilities.sms.businessTemplates 中声明该编码，或传入 --endpoint 联机核查线上已有配置。',
          })
        }
      }
    }

    templateRows.push({
      bizCode: def.bizCode,
      profileKey: def.profileKey,
      label: def.label,
      declaredCode,
      dbApiTemplateCode: dbCode,
      redisApiTemplateCode: redisCode,
      effectiveCode,
      effectiveSource,
      configured: remoteRow ? remoteRow.configured : null,
      inSync: remoteRow ? remoteRow.inSync : null,
      matchesDeclared,
      status: rowStatus,
      message: rowMessage,
    })
  }

  return { templateRows, findings }
}

function buildCliContextArgs({ profilePath, secretsPath, endpointOrigin, pfTokenEnvName }) {
  const parts = []
  if (profilePath && secretsPath) {
    parts.push(`--profile ${formatCliToken(profilePath)} --secrets ${formatCliToken(secretsPath)}`)
  }
  if (endpointOrigin) {
    parts.push(`--endpoint ${formatCliToken(endpointOrigin)}`)
    if (pfTokenEnvName && pfTokenEnvName !== 'YHT_PF_ACCESS_TOKEN') {
      parts.push(`--pf-token-env ${formatCliToken(pfTokenEnvName)}`)
    }
  }
  return parts.join(' ')
}

function buildVerifyNextCommands({ status, profilePath, secretsPath, endpointOrigin, pfTokenEnvName, findings }) {
  const commands = []
  const ctx = buildCliContextArgs({ profilePath, secretsPath, endpointOrigin, pfTokenEnvName })
  const hasMismatchOrCacheIssue = findings.some((item) => ['SMS_TEMPLATE_MISMATCH', 'SMS_CACHE_OUT_OF_SYNC'].includes(item.code))

  if (endpointOrigin && profilePath && secretsPath && hasMismatchOrCacheIssue) {
    commands.push({
      label: '预览业务短信模板同步与 Redis 热刷新计划（只读不落库）',
      command: `yhtctl sms sync ${ctx} --dry-run --human`,
    })
  } else if (!endpointOrigin && profilePath && secretsPath) {
    commands.push({
      label: '传入线上后端地址联机核对数据库与 Redis 短信模板状态',
      command: `yhtctl sms verify ${ctx} --endpoint https://<api-domain> --human`,
    })
  } else if (status === 'pass' && endpointOrigin) {
    commands.push({
      label: '短信模板状态正常，可执行综合运维诊断',
      command: `yhtctl diagnose ${ctx} --human`,
    })
  }
  return commands
}

/**
 * Verify declared SMS templates (offline profile and/or live GET /pf/v1/sms-templates reconciliation).
 */
export async function verifySmsTemplates(options = {}) {
  const profilePath = options.profilePath ?? options.profile ?? null
  const secretsPath = options.secretsPath ?? options.secrets ?? null
  const schemaPath = options.schemaPath ?? options.schema ?? defaultSchemaPath
  const endpoint = options.endpoint
  const pfTokenEnv = options.pfTokenEnv ?? options['pf-token-env']
  const rawPfToken = options.rawPfToken ?? options['pf-token'] ?? options.pfToken
  const timeoutMs = options.timeoutMs ?? DEFAULT_REMOTE_TIMEOUT_MS
  const fetchImpl = options.fetchImpl || globalThis.fetch
  const env = options.env || process.env

  const { parsedEndpoint, pfTokenEnvName, pfToken } = resolveEndpointAndToken({
    endpoint,
    pfTokenEnv,
    rawPfToken,
    env,
  })
  const extraSecrets = pfToken ? [pfToken] : []

  const hasProfile = Boolean(profilePath)
  const hasSecrets = Boolean(secretsPath)
  if (hasProfile !== hasSecrets) {
    throw new YhtError(`Missing required option: --${hasProfile ? 'secrets' : 'profile'}`, {
      code: 'OPTION_REQUIRED',
    })
  }
  if (!hasProfile && !parsedEndpoint) {
    throw new YhtError('SMS verification requires --profile and --secrets, or --endpoint', {
      code: 'OPTION_REQUIRED',
    })
  }

  let profileResult = null
  if (hasProfile && hasSecrets) {
    profileResult = assertProfileDocuments({
      profilePath: path.resolve(String(profilePath)),
      secretsPath: path.resolve(String(secretsPath)),
      schemaPath,
    })
  }

  const declared = extractDeclaredSms(profileResult)

  let remote = null
  if (parsedEndpoint) {
    const rawRemote = await requestSmsApi({
      parsedEndpoint,
      method: 'GET',
      pathname: '/pf/v1/sms-templates',
      pfToken,
      fetchImpl,
      timeoutMs,
      extraSecrets,
    })
    remote = normalizeRemoteState(parsedEndpoint.origin, rawRemote)
  }

  const { templateRows, findings } = reconcileTemplates({ declared, remote })
  const hasFail = findings.some((item) => item.severity === 'fail')
  const hasWarn = !hasFail && findings.some((item) => item.severity === 'warn')
  const status = hasFail ? 'fail' : (hasWarn ? 'warn' : 'pass')

  const actions = findings
    .filter((item) => item.nextAction)
    .map((item) => ({
      code: item.code,
      bizCode: item.bizCode || item.key || null,
      description: item.nextAction,
    }))

  const nextCommands = buildVerifyNextCommands({
    status,
    profilePath: profileResult?.profilePath || null,
    secretsPath: profileResult?.secretsPath || null,
    endpointOrigin: parsedEndpoint?.origin || null,
    pfTokenEnvName,
    findings,
  })

  const receipt = {
    apiVersion: 'yht.io/v1',
    kind: 'SmsTemplateReceipt',
    mode: 'verify',
    dryRun: false,
    executed: false,
    status,
    checkedAt: new Date().toISOString(),
    profile: {
      provided: Boolean(profileResult),
      profilePath: profileResult?.profilePath || null,
      secretsPath: profileResult?.secretsPath || null,
      customerCode: profileResult?.profile?.metadata?.customerCode || null,
      environment: profileResult?.profile?.metadata?.environment || null,
    },
    declared: {
      enabled: declared.enabled,
      provider: declared.provider,
      signName: declared.signName,
      endpoint: declared.endpoint,
      captcha: declared.captcha,
      businessTemplates: declared.businessTemplates,
    },
    remote,
    templates: templateRows,
    findings,
    plannedActions: [],
    executedActions: [],
    actions,
    nextCommands,
  }

  return scrubSmsValue(receipt, extraSecrets)
}

function computePlannedSyncActions(declared, remote) {
  const remoteMap = new Map((remote.templates || []).map((item) => [item.bizCode, item]))
  const plannedActions = []

  if (declared.enabled) {
    for (const def of BUSINESS_TEMPLATE_DEFS) {
      const targetCode = declared.businessTemplates[def.field]
      if (!targetCode) continue
      const row = remoteMap.get(def.bizCode) || null
      const currentDbCode = row?.dbApiTemplateCode || ''
      if (currentDbCode !== targetCode) {
        plannedActions.push({
          type: 'update',
          method: 'PUT',
          path: `/pf/v1/sms-templates/${def.bizCode}`,
          bizCode: def.bizCode,
          label: def.label,
          fromCode: currentDbCode,
          toCode: targetCode,
          body: { apiTemplateCode: targetCode },
          reason: currentDbCode
            ? `数据库编码 ${currentDbCode} 与 profile 声明的 ${targetCode} 不一致`
            : `数据库尚未配置 ${def.bizCode}，将写入 ${targetCode}`,
        })
      }
    }
  }

  const anyRowOutOfSync = (remote.templates || []).some((item) => !item.inSync)
  const anyRedisMismatch = declared.enabled && BUSINESS_TEMPLATE_DEFS.some((def) => {
    const targetCode = declared.businessTemplates[def.field]
    if (!targetCode) return false
    const row = remoteMap.get(def.bizCode)
    return !row || row.redisApiTemplateCode !== targetCode
  })

  if (!remote.redisCachePresent || !remote.dbRedisInSync || anyRowOutOfSync || anyRedisMismatch) {
    plannedActions.push({
      type: 'refresh',
      method: 'POST',
      path: '/pf/v1/sms-templates/refresh',
      reason: '立即刷新 Redis 短信模板缓存（SYSTEM_SMS_CONFIG），无需重启后端服务',
    })
  }

  return plannedActions
}

function needsPostPutRefresh(declared, remote) {
  if (!remote || !remote.redisCachePresent || !remote.dbRedisInSync) return true
  if ((remote.templates || []).some((item) => !item.inSync)) return true
  if (declared.enabled) {
    const remoteMap = new Map((remote.templates || []).map((item) => [item.bizCode, item]))
    for (const def of BUSINESS_TEMPLATE_DEFS) {
      const targetCode = declared.businessTemplates[def.field]
      if (!targetCode) continue
      const row = remoteMap.get(def.bizCode)
      if (!row || row.dbApiTemplateCode !== targetCode || row.redisApiTemplateCode !== targetCode) {
        return true
      }
    }
  }
  return false
}

/**
 * Sync declared business SMS templates (`contract_signing`, `complete_signing`, `urge_signing`)
 * and refresh Redis cache on the live backend via /pf/v1/sms-templates.
 */
export async function syncSmsTemplates(options = {}) {
  const profilePath = options.profilePath ?? options.profile ?? null
  const secretsPath = options.secretsPath ?? options.secrets ?? null
  const schemaPath = options.schemaPath ?? options.schema ?? defaultSchemaPath
  const endpoint = options.endpoint
  const pfTokenEnv = options.pfTokenEnv ?? options['pf-token-env']
  const rawPfToken = options.rawPfToken ?? options['pf-token'] ?? options.pfToken
  const dryRun = Boolean(options.dryRun ?? options['dry-run'])
  const yes = Boolean(options.yes)
  const timeoutMs = options.timeoutMs ?? DEFAULT_REMOTE_TIMEOUT_MS
  const fetchImpl = options.fetchImpl || globalThis.fetch
  const env = options.env || process.env

  const { parsedEndpoint, pfTokenEnvName, pfToken } = resolveEndpointAndToken({
    endpoint,
    pfTokenEnv,
    rawPfToken,
    env,
  })
  if (!parsedEndpoint) {
    throw new YhtError('Missing required option: --endpoint', { code: 'OPTION_REQUIRED' })
  }
  if (!profilePath) {
    throw new YhtError('Missing required option: --profile', { code: 'OPTION_REQUIRED' })
  }
  if (!secretsPath) {
    throw new YhtError('Missing required option: --secrets', { code: 'OPTION_REQUIRED' })
  }
  const extraSecrets = pfToken ? [pfToken] : []

  const profileResult = assertProfileDocuments({
    profilePath: path.resolve(String(profilePath)),
    secretsPath: path.resolve(String(secretsPath)),
    schemaPath,
  })
  const declared = extractDeclaredSms(profileResult)
  if (declared.validationErrors.length > 0) {
    throw new YhtError(declared.validationErrors[0].message, {
      code: 'SMS_TEMPLATE_INVALID',
      details: declared.validationErrors,
    })
  }

  if (!dryRun && !yes) {
    throw new YhtError('SMS sync requires --yes confirmation after --dry-run preview', {
      code: 'SMS_SYNC_CONFIRMATION_REQUIRED',
    })
  }

  const initialRaw = await requestSmsApi({
    parsedEndpoint,
    method: 'GET',
    pathname: '/pf/v1/sms-templates',
    pfToken,
    fetchImpl,
    timeoutMs,
    extraSecrets,
  })
  const initialRemote = normalizeRemoteState(parsedEndpoint.origin, initialRaw)
  const plannedActions = computePlannedSyncActions(declared, initialRemote)
  const ctx = buildCliContextArgs({
    profilePath: profileResult.profilePath,
    secretsPath: profileResult.secretsPath,
    endpointOrigin: parsedEndpoint.origin,
    pfTokenEnvName,
  })

  if (dryRun) {
    const { templateRows, findings } = reconcileTemplates({ declared, remote: initialRemote })
    const status = plannedActions.length > 0 ? 'warn' : (findings.some((f) => f.severity === 'fail') ? 'fail' : 'pass')
    const nextCommands = plannedActions.length > 0
      ? [{
        label: '确认以上待执行变更无误后，加上 --yes 执行在线同步与 Redis 热刷新',
        command: `yhtctl sms sync ${ctx} --yes --human`,
      }]
      : [{
        label: '线上模板与缓存已一致，可执行核验确认',
        command: `yhtctl sms verify ${ctx} --human`,
      }]

    return scrubSmsValue({
      apiVersion: 'yht.io/v1',
      kind: 'SmsTemplateReceipt',
      mode: 'sync',
      dryRun: true,
      executed: false,
      status,
      checkedAt: new Date().toISOString(),
      profile: {
        provided: true,
        profilePath: profileResult.profilePath,
        secretsPath: profileResult.secretsPath,
        customerCode: profileResult.profile.metadata.customerCode,
        environment: profileResult.profile.metadata.environment,
      },
      declared: {
        enabled: declared.enabled,
        provider: declared.provider,
        signName: declared.signName,
        endpoint: declared.endpoint,
        captcha: declared.captcha,
        businessTemplates: declared.businessTemplates,
      },
      remote: initialRemote,
      templates: templateRows,
      findings,
      plannedActions,
      executedActions: [],
      actions: plannedActions,
      nextCommands,
    }, extraSecrets)
  }

  const executedActions = []
  let latestRemote = initialRemote

  for (const action of plannedActions.filter((item) => item.type === 'update')) {
    const putRaw = await requestSmsApi({
      parsedEndpoint,
      method: 'PUT',
      pathname: action.path,
      body: action.body,
      pfToken,
      fetchImpl,
      timeoutMs,
      extraSecrets,
    })
    executedActions.push({ ...action, status: 'executed' })
    latestRemote = hasTemplatePayloadShape(putRaw)
      ? normalizeRemoteState(parsedEndpoint.origin, putRaw)
      : null
  }

  if (!latestRemote) {
    const checkRaw = await requestSmsApi({
      parsedEndpoint,
      method: 'GET',
      pathname: '/pf/v1/sms-templates',
      pfToken,
      fetchImpl,
      timeoutMs,
      extraSecrets,
    })
    latestRemote = normalizeRemoteState(parsedEndpoint.origin, checkRaw)
  }

  if (needsPostPutRefresh(declared, latestRemote)) {
    const refreshAction = {
      type: 'refresh',
      method: 'POST',
      path: '/pf/v1/sms-templates/refresh',
      reason: '立即刷新 Redis 短信模板缓存（SYSTEM_SMS_CONFIG），无需重启后端服务',
    }
    await requestSmsApi({
      parsedEndpoint,
      method: 'POST',
      pathname: refreshAction.path,
      pfToken,
      fetchImpl,
      timeoutMs,
      extraSecrets,
    })
    executedActions.push({ ...refreshAction, status: 'executed' })
  }

  let finalRemote = latestRemote
  if (executedActions.length > 0) {
    const finalRaw = await requestSmsApi({
      parsedEndpoint,
      method: 'GET',
      pathname: '/pf/v1/sms-templates',
      pfToken,
      fetchImpl,
      timeoutMs,
      extraSecrets,
    })
    finalRemote = normalizeRemoteState(parsedEndpoint.origin, finalRaw)
  }

  const { templateRows, findings } = reconcileTemplates({ declared, remote: finalRemote })
  const businessMismatch = templateRows.some(
    (row) => row.bizCode !== 'captcha' && row.declaredCode && row.matchesDeclared !== true,
  )
  const cacheUnsynced = !finalRemote.redisCachePresent || !finalRemote.dbRedisInSync
  const hasFail = businessMismatch || cacheUnsynced || findings.some((item) => item.severity === 'fail')
  const status = hasFail ? 'fail' : 'pass'

  const nextCommands = [
    {
      label: '执行线上短信模板与缓存最终核验',
      command: `yhtctl sms verify ${ctx} --human`,
    },
    {
      label: '执行综合运维诊断确认全链路状态',
      command: `yhtctl diagnose ${ctx} --human`,
    },
  ]

  return scrubSmsValue({
    apiVersion: 'yht.io/v1',
    kind: 'SmsTemplateReceipt',
    mode: 'sync',
    dryRun: false,
    executed: true,
    status,
    checkedAt: new Date().toISOString(),
    profile: {
      provided: true,
      profilePath: profileResult.profilePath,
      secretsPath: profileResult.secretsPath,
      customerCode: profileResult.profile.metadata.customerCode,
      environment: profileResult.profile.metadata.environment,
    },
    declared: {
      enabled: declared.enabled,
      provider: declared.provider,
      signName: declared.signName,
      endpoint: declared.endpoint,
      captcha: declared.captcha,
      businessTemplates: declared.businessTemplates,
    },
    remote: finalRemote,
    templates: templateRows,
    findings,
    plannedActions,
    executedActions,
    actions: executedActions,
    nextCommands,
  }, extraSecrets)
}

function statusTag(status) {
  if (status === 'fail') return '[阻断]'
  if (status === 'warn') return '[待处理]'
  return '[通过]'
}

function statusWord(status) {
  if (status === 'fail') return '阻断'
  if (status === 'warn') return '待处理'
  return '通过'
}

/**
 * Format an SmsTemplateReceipt as a concise, redacted Chinese report.
 */
export function formatSmsHuman(receipt) {
  const modeLabel = receipt?.mode === 'sync'
    ? (receipt?.dryRun ? '预演同步（--dry-run，未写入）' : '在线同步并热刷新（--yes）')
    : (receipt?.remote ? '联机核验' : '离线配置核验')
  const status = receipt?.status || 'pass'

  const lines = [
    `=== 一合通短信模板核验与同步报告（yhtctl sms ${redactDisplayText(receipt?.mode || 'verify')}） [${statusWord(status)}] ===`,
    `执行模式：${modeLabel}　客户：${redactDisplayText(receipt?.profile?.customerCode || '未传 profile')}　环境：${redactDisplayText(receipt?.profile?.environment || '-')}`,
  ]

  if (receipt?.remote) {
    lines.push(
      `远程接口：${redactDisplayText(receipt.remote.endpoint || '-')}　Redis缓存：${receipt.remote.redisCachePresent ? '已加载' : '未加载'}　DB与Redis一致：${receipt.remote.dbRedisInSync ? '是' : '否'}`,
    )
  } else {
    lines.push('远程接口：未传入 --endpoint（仅执行本地离线配置核验）')
  }

  lines.push('', '一、4 个短信模板状态明细')
  const templates = Array.isArray(receipt?.templates) ? receipt.templates : []
  for (const row of templates) {
    const parts = [
      `声明=${row.declaredCode || '未声明'}`,
      `数据库=${row.dbApiTemplateCode ?? '未探测'}`,
      `Redis=${row.redisApiTemplateCode ?? '未探测'}`,
    ]
    if (row.effectiveSource) parts.push(`生效来源=${row.effectiveSource}`)
    if (row.inSync !== null && row.inSync !== undefined) parts.push(`缓存同步=${row.inSync ? '是' : '否'}`)
    lines.push(
      `  ${statusTag(row.status)} ${redactDisplayText(row.label || row.bizCode)}（${redactDisplayText(row.bizCode)}）：${redactDisplayText(parts.join(' | '))}`,
    )
    if (row.message) {
      lines.push(`    说明：${redactDisplayText(row.message)}`)
    }
  }

  lines.push('', '二、诊断发现与同步动作')
  const findings = Array.isArray(receipt?.findings) ? receipt.findings : []
  if (findings.length === 0) {
    lines.push('  [通过] 未发现模板编码异常或缓存不同步问题。')
  } else {
    for (const item of findings) {
      lines.push(`  ${statusTag(item.severity)} [${redactDisplayText(item.code || 'SMS')}] ${redactDisplayText(item.message || '')}`)
      if (item.nextAction) {
        lines.push(`    建议：${redactDisplayText(item.nextAction)}`)
      }
    }
  }

  const planned = Array.isArray(receipt?.plannedActions) ? receipt.plannedActions : []
  const executed = Array.isArray(receipt?.executedActions) ? receipt.executedActions : []
  if (receipt?.mode === 'sync') {
    if (receipt.dryRun) {
      if (planned.length === 0) {
        lines.push('  [通过] 线上数据库与 Redis 缓存已与本地 profile 完全一致，无需执行任何修改。')
      } else {
        lines.push(`  [待处理] 预演共计划 ${planned.length} 步在线操作（当前未执行任何写入）：`)
        for (const act of planned) {
          lines.push(`    - ${redactDisplayText(act.method)} ${redactDisplayText(act.path)}${act.toCode ? ` -> ${redactDisplayText(act.toCode)}` : ''}（${redactDisplayText(act.reason || '')}）`)
        }
      }
    } else if (executed.length === 0) {
      lines.push('  [通过] 线上数据库与 Redis 缓存已处于目标一致状态，本次未触发额外写入。')
    } else {
      lines.push(`  [通过] 已执行 ${executed.length} 步在线同步与缓存热刷新（无需重启后端服务）：`)
      for (const act of executed) {
        lines.push(`    - ${redactDisplayText(act.method)} ${redactDisplayText(act.path)}${act.toCode ? ` -> ${redactDisplayText(act.toCode)}` : ''}`)
      }
    }
  }

  lines.push('', '三、下一步直接复制执行的命令')
  const nextCommands = Array.isArray(receipt?.nextCommands) ? receipt.nextCommands : []
  if (nextCommands.length === 0) {
    lines.push('  暂无需要追加执行的命令。')
  } else {
    for (const cmd of nextCommands) {
      if (typeof cmd === 'string') {
        lines.push(`  ${redactDisplayText(cmd)}`)
      } else if (cmd && cmd.command) {
        lines.push(`  # ${redactDisplayText(cmd.label || '执行命令')}`)
        lines.push(`  ${redactDisplayText(cmd.command)}`)
      }
    }
  }
  lines.push('')

  return lines.join('\n')
}
