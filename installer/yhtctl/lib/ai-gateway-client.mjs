import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import path from 'node:path'
import { sha256, YhtError } from './common.mjs'

export const CONTRACT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const CONTRACT_MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024
export const CONTRACT_ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg', '.bmp',
])
export const CONTRACT_QUOTA_INSUFFICIENT_MESSAGE = '当前可用合同数量不足，请补充额度后重试。'

const KNOWN_REMOTE_CODES = new Set([
  'COMMERCIAL_AUTHORIZATION_REQUIRED',
  'CONTRACT_QUOTA_INSUFFICIENT',
  'SIGNING_PROVIDER_UNAVAILABLE',
  'AI_PRINCIPAL_UNBOUND',
  'AI_ADMIN_PRINCIPAL_UNBOUND',
])

const SUBJECT_PATTERN = /^(personal|company:[1-9]\d*)$/
const PROVIDER_PATTERN = /^[a-z0-9_-]{2,32}$/

export function maskPhone(value) {
  const text = String(value || '').trim()
  if (!text) return null
  if (text.length < 7) return '<masked>'
  return `${text.slice(0, 3)}****${text.slice(-4)}`
}

export function nonEmpty(value, label, code = 'INPUT_REQUIRED') {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw new YhtError(`${label} is required`, { code })
  }
  return String(value).trim()
}

export function positiveInteger(value, label) {
  const text = value === null || value === undefined ? '' : String(value).trim()
  if (!/^[1-9]\d*$/.test(text)) {
    throw new YhtError(`${label} must be a positive integer`, { code: 'INPUT_INVALID' })
  }
  return text
}

export function normalizeSubject(raw, { required = false } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    if (required) throw new YhtError('Subject is required', { code: 'SUBJECT_REQUIRED' })
    return null
  }
  const value = String(raw).trim()
  if (!SUBJECT_PATTERN.test(value)) {
    throw new YhtError('Subject must be personal or company:<positive-id>', { code: 'SUBJECT_INVALID' })
  }
  return value
}

export function subjectParts(subjectKey) {
  const key = normalizeSubject(subjectKey, { required: true })
  if (key === 'personal') return { key, identityType: 0, companyId: null }
  return { key, identityType: 1, companyId: key.slice('company:'.length) }
}

function ipv4Bytes(value) {
  if (isIP(value) !== 4) return null
  return value.split('.').map(Number)
}

function ipv6Bytes(value) {
  let host = String(value || '').replace(/^\[|\]$/g, '').split('%')[0].toLowerCase()
  if (isIP(host) !== 6) return null
  const dotted = /(^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(host)
  if (dotted) {
    const bytes = ipv4Bytes(dotted[2])
    if (!bytes) return null
    host = `${host.slice(0, dotted.index + dotted[1].length)}${((bytes[0] << 8) | bytes[1]).toString(16)}:${((bytes[2] << 8) | bytes[3]).toString(16)}`
  }
  const halves = host.split('::')
  if (halves.length > 2) return null
  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - left.length - right.length
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null
  const groups = [...left, ...Array(missing).fill('0'), ...right]
  if (groups.length !== 8 || groups.some((item) => !/^[0-9a-f]{1,4}$/.test(item))) return null
  return groups.flatMap((item) => {
    const num = Number.parseInt(item, 16)
    return [num >> 8, num & 0xff]
  })
}

function isPublicIpv4(bytes) {
  if (!bytes) return false
  const [a, b, c] = bytes
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  if (a === 169 && b === 254) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && b === 168) return false
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false
  if (a === 192 && b === 88 && c === 99) return false
  if (a === 198 && (b === 18 || b === 19)) return false
  if (a === 198 && b === 51 && c === 100) return false
  if (a === 203 && b === 0 && c === 113) return false
  return true
}

export function isPublicAddress(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false
  const ipv4 = ipv4Bytes(host)
  if (ipv4) return isPublicIpv4(ipv4)
  const ipv6 = ipv6Bytes(host)
  if (!ipv6) return isIP(host) === 0
  const mapped = ipv6.slice(0, 10).every((byte) => byte === 0) && ipv6[10] === 0xff && ipv6[11] === 0xff
  if (mapped) return isPublicIpv4(ipv6.slice(12))
  const globalUnicast = (ipv6[0] & 0xe0) === 0x20
  const documentation = ipv6[0] === 0x20 && ipv6[1] === 0x01 && ipv6[2] === 0x0d && ipv6[3] === 0xb8
  return globalUnicast && !documentation
}

export function isLoopbackTarget(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  const ipv4 = ipv4Bytes(host)
  if (ipv4) return ipv4[0] === 127
  const ipv6 = ipv6Bytes(host)
  return Boolean(ipv6 && ipv6.slice(0, 15).every((byte) => byte === 0) && ipv6[15] === 1)
}

export function normalizeBaseUrl(value, label = 'API base URL') {
  if (!value) throw new YhtError(`${label} is required`, { code: 'TARGET_REQUIRED' })
  let parsed
  try {
    parsed = new URL(String(value))
  } catch (error) {
    throw new YhtError(`${label} is invalid`, { code: 'TARGET_INVALID', details: [error.message] })
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new YhtError(`${label} must be an HTTP(S) URL without credentials, query or fragment`, { code: 'TARGET_INVALID' })
  }
  if (parsed.protocol === 'http:' && !isLoopbackTarget(parsed.hostname)) {
    throw new YhtError(`${label} requires HTTPS; plain HTTP is allowed only for loopback`, { code: 'TARGET_INSECURE' })
  }
  let pathname = parsed.pathname.replace(/\/+$/, '')
  if (pathname.endsWith('/api')) pathname = pathname.slice(0, -4)
  parsed.pathname = pathname || '/'
  return parsed.toString().replace(/\/$/, '')
}

export function parseHostAllowlist(value, label = 'host allowlist') {
  const values = Array.isArray(value) ? value : String(value || '').split(',')
  const hosts = new Set()
  for (const item of values) {
    const host = String(item || '').trim().toLowerCase()
    if (!host) continue
    if (!/^[a-z0-9.-]+$/.test(host) || host.startsWith('.') || host.endsWith('.') || host.includes('..')) {
      throw new YhtError(`${label} contains an invalid hostname`, { code: 'HOST_ALLOWLIST_INVALID' })
    }
    hosts.add(host)
  }
  return hosts
}

export function safeLaunchUrl(value, targetOrigin, allowedHosts) {
  let launchUrl
  try {
    launchUrl = value instanceof URL ? value : new URL(String(value))
  } catch (error) {
    throw new YhtError('The external entry URL is invalid', { code: 'EXTERNAL_ENTRY_INVALID', details: [error.message] })
  }
  if (!['http:', 'https:'].includes(launchUrl.protocol) || launchUrl.username || launchUrl.password) {
    throw new YhtError('The external entry URL is unsafe', { code: 'EXTERNAL_ENTRY_INVALID' })
  }
  if (launchUrl.origin !== targetOrigin) {
    if (launchUrl.protocol !== 'https:' || !allowedHosts.has(launchUrl.hostname.toLowerCase())) {
      throw new YhtError('The external entry host is not allowed', {
        code: 'EXTERNAL_ENTRY_HOST_NOT_ALLOWED',
        details: [{ host: launchUrl.hostname }],
      })
    }
  }
  return launchUrl
}

function optionalConfiguredLaunchUrl(value, targetOrigin, allowedHosts) {
  if (value === undefined || value === null || String(value).trim() === '') return null
  try {
    return safeLaunchUrl(new URL(String(value).trim(), `${targetOrigin}/`), targetOrigin, allowedHosts)
  } catch {
    return null
  }
}

export function safeDownloadUrl(value, targetOrigin, allowedHosts) {
  let sourceUrl
  try {
    sourceUrl = value instanceof URL ? value : new URL(String(value))
  } catch (error) {
    throw new YhtError('Contract file URL is invalid', { code: 'CONTRACT_FILE_URL_INVALID', details: [error.message] })
  }
  if (!['http:', 'https:'].includes(sourceUrl.protocol) || sourceUrl.username || sourceUrl.password) {
    throw new YhtError('Contract file URL is unsafe', { code: 'CONTRACT_FILE_URL_INVALID' })
  }
  if (sourceUrl.origin !== targetOrigin) {
    if (sourceUrl.protocol !== 'https:' || !isPublicAddress(sourceUrl.hostname)) {
      throw new YhtError('Cross-origin contract download must use a public HTTPS host', { code: 'CONTRACT_FILE_URL_INVALID' })
    }
    if (!allowedHosts.has(sourceUrl.hostname.toLowerCase())) {
      throw new YhtError('Contract download host is not in allowed download hosts', {
        code: 'CONTRACT_DOWNLOAD_HOST_NOT_ALLOWED',
        details: [{ host: sourceUrl.hostname }],
      })
    }
  }
  return sourceUrl
}

export function looksLikePdf(bytes) {
  if (!bytes?.length || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return false
  return bytes.subarray(Math.max(0, bytes.length - 2048)).toString('latin1').includes('%%EOF')
}

export function isCompletedState(value) {
  return value === 1 || ['1', 'completed', 'complete', 'signed', 'finished'].includes(String(value || '').toLowerCase())
}

export function serializeEndTime(endTime) {
  const date = new Date(endTime)
  if (!Number.isFinite(date.getTime())) {
    throw new YhtError('Draft end time must be a valid ISO date-time', { code: 'END_TIME_INVALID' })
  }
  const beijing = new Date(date.getTime() + 8 * 60 * 60 * 1000)
  const pad = (n) => String(n).padStart(2, '0')
  return `${beijing.getUTCFullYear()}-${pad(beijing.getUTCMonth() + 1)}-${pad(beijing.getUTCDate())} ${pad(beijing.getUTCHours())}:${pad(beijing.getUTCMinutes())}:${pad(beijing.getUTCSeconds())}`
}

export function pageRecords(data) {
  if (Array.isArray(data)) return data
  for (const key of ['records', 'list', 'rows']) {
    if (Array.isArray(data?.[key])) return data[key]
  }
  return []
}

export function safeUser(user) {
  if (!user) return null
  return {
    id: user.id === undefined || user.id === null ? null : String(user.id),
    nickname: user.nickname || null,
    phone: maskPhone(user.phone),
    authentication: Boolean(user.authentication),
    identityType: user.identityType ?? 0,
    companyId: user.companyId === undefined || user.companyId === null ? null : String(user.companyId),
    companyName: user.companyName || null,
    passwordChangeRequired: user.passwordChangeRequired === true,
  }
}

export function safeParticipant(signer) {
  if (signer.type === 0 || signer.signerType === 1) {
    return {
      type: 'personal',
      slot: signer.signerFlag || null,
      ctSignerId: signer.ctSignerId ?? null,
      name: signer.person?.name || signer.name || null,
      mobile: maskPhone(signer.person?.mobile || signer.mobile),
      requireVideo: Boolean(signer.requireVideo),
      state: signer.state ?? null,
    }
  }
  return {
    type: 'company',
    slot: signer.signerFlag || null,
    ctSignerId: signer.ctSignerId ?? null,
    name: signer.company?.name || signer.companyName || null,
    agentName: signer.company?.agentName || signer.agentName || null,
    agentMobile: maskPhone(signer.company?.agentMobile || signer.agentMobile || signer.mobile),
    requireVideo: Boolean(signer.requireVideo),
    state: signer.state ?? null,
  }
}

export function componentCapabilities(component) {
  let options = {}
  if (typeof component.componentOptions === 'string' && component.componentOptions.trim()) {
    try { options = JSON.parse(component.componentOptions) } catch {}
  } else if (component.componentOptions && typeof component.componentOptions === 'object') {
    options = component.componentOptions
  }
  const type = Number(component.componentType)
  return {
    supported: [1, 2, 3, 5].includes(type),
    systemGenerated: type === 5,
    hasDefault: [1, 2].includes(type)
      && options.defaultValue !== undefined
      && options.defaultValue !== null
      && String(options.defaultValue).trim() !== '',
  }
}

export function safeComponent(component) {
  const capabilities = componentCapabilities(component)
  return {
    id: component.id ?? null,
    name: component.name || null,
    componentType: component.componentType ?? null,
    ctSignerId: component.ctSignerId ?? null,
    fieldKey: component.fieldKey || null,
    parentFieldKey: component.parentFieldKey || null,
    required: Boolean(component.required),
    configured: String(component.value || '').length > 0,
    ...capabilities,
  }
}

export function safeContract(item) {
  if (!item || typeof item !== 'object') return item
  const rawId = item.id ?? item.contractId
  return {
    id: rawId === undefined || rawId === null ? null : String(rawId),
    name: item.name ?? item.contractName ?? null,
    state: item.state ?? item.status ?? null,
    recordNo: item.recordNo ?? null,
    initiatorName: item.initiatorName ?? null,
    endTime: item.endTime ?? null,
    createTime: item.createTime ?? item.createdAt ?? null,
  }
}

export function safeApproval(item) {
  if (!item || typeof item !== 'object') return item
  return {
    id: item.id === undefined || item.id === null ? null : String(item.id),
    templateId: item.templateId === undefined || item.templateId === null ? null : String(item.templateId),
    templateName: item.templateName || null,
    contractName: item.contractName || null,
    flowId: item.flowId === undefined || item.flowId === null ? null : String(item.flowId),
    flowName: item.flowName || null,
    approvalStatus: item.approvalStatus ?? null,
    currentNodeName: item.currentNodeName || null,
    currentTaskId: item.currentTaskId === undefined || item.currentTaskId === null ? null : String(item.currentTaskId),
    formalContractId: item.formalContractId === undefined || item.formalContractId === null ? null : String(item.formalContractId),
    submitTime: item.submitTime || null,
    approvedTime: item.approvedTime || null,
    rejectedTime: item.rejectedTime || null,
  }
}

function sanitizePdfFilename(name, contractId) {
  const cleaned = String(name || `contract-${contractId}`)
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .trim()
    .slice(0, 120)
  const base = cleaned || `contract-${contractId}`
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`
}

function isRequestResult(body) {
  return body && typeof body === 'object' && ('flag' in body || ('code' in body && 'data' in body))
}

function remoteErrorCode({ status, body }) {
  const candidates = [body?.code, body?.errorCode, body?.data?.code, body?.reasonCode]
  for (const value of candidates) {
    if (typeof value === 'string' && (KNOWN_REMOTE_CODES.has(value) || /^[A-Z][A-Z0-9_]+$/.test(value))) {
      return value
    }
  }
  if (status === 401) return 'AUTH_REQUIRED'
  if (status === 403) return 'ACCESS_DENIED'
  if (Number(body?.code) === 1000) return 'AUTH_SESSION_EXPIRED'
  return 'REMOTE_REQUEST_FAILED'
}

export class YihetongHeadlessClient {
  constructor({
    apiBaseUrl,
    accessToken = null,
    subject = null,
    internalSecret = null,
    fetchImpl = globalThis.fetch,
    lookupImpl = dnsLookup,
    timeoutMs = 15_000,
    launchHosts = [],
    downloadHosts = [],
  } = {}) {
    this.apiBaseUrl = normalizeBaseUrl(apiBaseUrl, 'apiBaseUrl')
    this.targetOrigin = new URL(this.apiBaseUrl).origin
    this.accessToken = accessToken ? String(accessToken) : null
    this.subject = normalizeSubject(subject, { required: false })
    this.internalSecret = internalSecret ? String(internalSecret) : null
    this.fetchImpl = fetchImpl
    this.lookupImpl = lookupImpl
    this.timeoutMs = Number(timeoutMs) > 0 ? Number(timeoutMs) : 15_000
    this.launchHosts = launchHosts instanceof Set
      ? new Set(launchHosts)
      : parseHostAllowlist(launchHosts, 'launchHosts')
    this.downloadHosts = downloadHosts instanceof Set
      ? new Set(downloadHosts)
      : parseHostAllowlist(downloadHosts, 'downloadHosts')
  }

  withSession({ accessToken, subject } = {}) {
    return new YihetongHeadlessClient({
      apiBaseUrl: this.apiBaseUrl,
      accessToken: accessToken !== undefined ? accessToken : this.accessToken,
      subject: subject !== undefined ? subject : this.subject,
      internalSecret: this.internalSecret,
      fetchImpl: this.fetchImpl,
      lookupImpl: this.lookupImpl,
      timeoutMs: this.timeoutMs,
      launchHosts: this.launchHosts,
      downloadHosts: this.downloadHosts,
    })
  }

  targetUrl(route, query = {}) {
    const url = new URL(`${this.apiBaseUrl}${route.startsWith('/') ? route : `/${route}`}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value))
      }
    }
    return url
  }

  async _send(route, {
    method = 'GET',
    query,
    body,
    form,
    auth = true,
    internal = false,
    pfAccessToken = null,
    retry = method === 'GET',
    writeOutcomeUnknown = false,
    extraHeaders = {},
  } = {}) {
    const url = this.targetUrl(route, query)
    const headers = { Accept: 'application/json', ...extraHeaders }
    if (internal) {
      if (!this.internalSecret || this.internalSecret.length < 16) {
        throw new YhtError('Internal AI gateway secret is not configured', { code: 'INTERNAL_SECRET_REQUIRED', exitCode: 4 })
      }
      headers['X-Yht-Ai-Gateway-Secret'] = this.internalSecret
    } else if (pfAccessToken !== null && pfAccessToken !== undefined) {
      const cleanPfToken = nonEmpty(pfAccessToken, 'pfAccessToken', 'ADMIN_AUTH_REQUIRED')
      headers['pf-access-token'] = cleanPfToken
    } else if (auth) {
      if (!this.accessToken) {
        throw new YhtError('Yihetong user access token is required', { code: 'AUTH_REQUIRED', exitCode: 4 })
      }
      headers['x-access-token'] = this.accessToken
      if (this.subject) {
        headers['X-Yht-Subject'] = this.subject
      }
    }

    let requestBody
    if (form) {
      requestBody = form
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      requestBody = JSON.stringify(body)
    }

    const attempts = retry ? 2 : 1
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      let response
      try {
        response = await this.fetchImpl(url, {
          method,
          headers,
          body: requestBody,
          redirect: 'error',
          signal: AbortSignal.timeout(this.timeoutMs),
        })
      } catch {
        if (attempt < attempts) continue
        throw new YhtError(
          writeOutcomeUnknown
            ? 'The write may have reached Yihetong API; reconcile status before retrying'
            : 'Yihetong API is unreachable',
          {
            code: writeOutcomeUnknown ? 'WRITE_OUTCOME_UNKNOWN' : 'NETWORK_ERROR',
            details: [{ target: this.targetOrigin }],
          },
        )
      }

      let text
      try {
        text = await response.text()
      } catch {
        if (attempt < attempts) continue
        throw new YhtError(
          writeOutcomeUnknown
            ? 'The write response stream failed; reconcile status before retrying'
            : 'Failed to read Yihetong API response body',
          {
            code: writeOutcomeUnknown ? 'WRITE_OUTCOME_UNKNOWN' : 'NETWORK_ERROR',
            details: [{ httpStatus: response.status }],
          },
        )
      }
      let parsed = null
      if (text) {
        try {
          parsed = JSON.parse(text)
        } catch (error) {
          if (writeOutcomeUnknown && (response.ok || response.status >= 500)) {
            throw new YhtError('The write response could not be parsed; reconcile before retrying', {
              code: 'WRITE_OUTCOME_UNKNOWN',
              details: [{ httpStatus: response.status }],
            })
          }
          if (!response.ok && response.status >= 500 && attempt < attempts && [502, 503, 504].includes(response.status)) {
            continue
          }
          throw new YhtError('Yihetong API returned invalid JSON', {
            code: 'REMOTE_RESPONSE_INVALID',
            details: [{ httpStatus: response.status, cause: error.message }],
          })
        }
      }

      if (!response.ok) {
        if (attempt < attempts && [502, 503, 504].includes(response.status)) continue
        if (writeOutcomeUnknown && response.status >= 500) {
          throw new YhtError('Yihetong API failed after receiving the write; reconcile before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
            details: [{ httpStatus: response.status }],
          })
        }
        throw new YhtError(parsed?.msg || parsed?.message || `Yihetong API returned HTTP ${response.status}`, {
          code: remoteErrorCode({ status: response.status, body: parsed }),
          details: [{ httpStatus: response.status }],
          exitCode: response.status === 401 || response.status === 403 ? 4 : 2,
        })
      }

      if (isRequestResult(parsed)) {
        if (parsed.flag !== true && Number(parsed.code) === 1300 && attempt < attempts) continue
        if (parsed.flag !== true) {
          throw new YhtError(parsed?.msg || parsed?.message || 'Yihetong API rejected the request', {
            code: remoteErrorCode({ status: response.status, body: parsed }),
          })
        }
        return parsed.data
      }
      return parsed
    }

    throw new YhtError('Yihetong API request failed', { code: 'NETWORK_ERROR' })
  }

  // ---- Internal Gateway Auth Endpoints ----

  async internalHealth() {
    return this._send('/internal/v1/ai-gateway/health', {
      method: 'GET',
      internal: true,
      auth: false,
      retry: false,
    })
  }

  async mintPrincipalSession({ externalProvider, externalUserId, subject } = {}) {
    const provider = nonEmpty(externalProvider, 'externalProvider')
    if (!PROVIDER_PATTERN.test(provider)) {
      throw new YhtError('externalProvider format is invalid', { code: 'INPUT_INVALID' })
    }
    const extUser = nonEmpty(externalUserId, 'externalUserId')
    const normalizedSubject = normalizeSubject(subject, { required: false })
    const data = await this._send('/internal/v1/ai-gateway/sessions/mint', {
      method: 'POST',
      internal: true,
      auth: false,
      retry: false,
      body: {
        externalProvider: provider,
        externalUserId: extUser,
        ...(normalizedSubject ? { subject: normalizedSubject } : {}),
      },
    })
    return data
  }

  async issueBindCode({ externalProvider, externalUserId } = {}) {
    const provider = nonEmpty(externalProvider, 'externalProvider')
    if (!PROVIDER_PATTERN.test(provider)) {
      throw new YhtError('externalProvider format is invalid', { code: 'INPUT_INVALID' })
    }
    const extUser = nonEmpty(externalUserId, 'externalUserId')
    return this._send('/internal/v1/ai-gateway/bindings/issue-code', {
      method: 'POST',
      internal: true,
      auth: false,
      retry: false,
      body: { externalProvider: provider, externalUserId: extUser },
    })
  }

  async confirmBinding({ bindCode } = {}) {
    return this._send('/api/v1/ai-gateway/bindings/confirm', {
      method: 'POST',
      auth: true,
      retry: false,
      body: { bindCode: nonEmpty(bindCode, 'bindCode') },
    })
  }

  // ---- Internal Admin Gateway Auth Endpoints (Physically isolated from x-access-token) ----

  async mintAdminSession({ externalProvider, externalUserId } = {}) {
    const provider = nonEmpty(externalProvider, 'externalProvider')
    if (!PROVIDER_PATTERN.test(provider)) {
      throw new YhtError('externalProvider format is invalid', { code: 'INPUT_INVALID' })
    }
    const extUser = nonEmpty(externalUserId, 'externalUserId')
    return this._send('/internal/v1/ai-gateway/admin-sessions/mint', {
      method: 'POST',
      internal: true,
      auth: false,
      retry: false,
      body: { externalProvider: provider, externalUserId: extUser },
    })
  }

  async issueAdminBindCode({ externalProvider, externalUserId } = {}) {
    const provider = nonEmpty(externalProvider, 'externalProvider')
    if (!PROVIDER_PATTERN.test(provider)) {
      throw new YhtError('externalProvider format is invalid', { code: 'INPUT_INVALID' })
    }
    const extUser = nonEmpty(externalUserId, 'externalUserId')
    return this._send('/internal/v1/ai-gateway/admin-bindings/issue-code', {
      method: 'POST',
      internal: true,
      auth: false,
      retry: false,
      body: { externalProvider: provider, externalUserId: extUser },
    })
  }

  // ---- User Context & Bootstrap ----

  async userInfo() {
    return this._send('/api/v3/u/info')
  }

  async personalAuthState() {
    return this._send('/api/v3/u/auth/state')
  }

  async contextBootstrap() {
    const [
      user,
      authState,
      commercial,
      meal,
      readiness,
      brand,
      clientConfig,
      companyPage,
    ] = await Promise.all([
      this._send('/api/v3/u/info'),
      this._send('/api/v3/u/auth/state'),
      this._send('/api/v2/system/license/status', { auth: false }),
      this._send('/api/meal/v1/surplus'),
      this._send('/api/v1/brand-config/license-status'),
      this._send('/api/v1/brand-config/active').catch(() => null),
      this._send('/api/v1/client-config').catch(() => null),
      this._send('/api/company/v1', { query: { pageNum: 1, pageSize: 100 } }).catch(() => ({ records: [] })),
    ])

    const activeSubject = this.subject
      || (Number(user?.identityType) === 1 && user?.companyId
        ? `company:${user.companyId}`
        : 'personal')
    const activeParts = subjectParts(activeSubject)

    const seen = new Set()
    const companies = pageRecords(companyPage)
      .filter((item) => {
        const id = item.companyId ?? item.id
        if (id === undefined || id === null || seen.has(String(id))) return false
        seen.add(String(id))
        return true
      })
      .map((item) => ({
        key: `company:${item.companyId ?? item.id}`,
        type: 'company',
        id: String(item.companyId ?? item.id),
        name: item.alias || item.companyName || null,
        authentication: Boolean(item.authentication),
        quotaHint: item.companyMealCount ?? null,
      }))

    const subjects = [
      {
        key: 'personal',
        type: 'personal',
        id: user?.id === undefined || user?.id === null ? null : String(user.id),
        name: user?.nickname || null,
        authentication: Boolean(user?.authentication),
      },
      ...companies,
    ]

    const localAuthState = Number(authState?.localAuthState || 1)
    const globalAuthState = Number(authState?.globalAuthState || 1)
    const personalAuthenticated = localAuthState === 3 || globalAuthState === 2
    const personalPending = !personalAuthenticated && (localAuthState === 2 || globalAuthState === 3)

    const signingCreationAllowed = commercial?.authorization?.signingCreationAllowed === true
    const mealSelectedAvailable = activeParts.identityType === 1
      ? Number(meal?.companyMealCount || 0)
      : Number(meal?.personalMealCount || 0)
    const readinessQuota = readiness?.contractQuota === null || readiness?.contractQuota === undefined
      ? null
      : Number(readiness.contractQuota)
    const selectedAvailable = readinessQuota !== null && Number.isFinite(readinessQuota)
      ? readinessQuota
      : mealSelectedAvailable

    const productAuthorization = {
      status: signingCreationAllowed ? 'authorized' : 'required',
      signingCreationAllowed,
      licenseState: commercial?.authorization?.state || commercial?.status || null,
    }
    const signingReadiness = {
      configured: Boolean(readiness?.configured),
      openPlatformAvailable: Boolean(readiness?.openPlatformAvailable),
      startContractAllowed: Boolean(readiness?.startContractAllowed),
      reasonCode: readiness?.reasonCode || null,
      reasonText: readiness?.reasonText || null,
      subjectType: readiness?.subjectType || null,
      subjectId: readiness?.subjectId ?? null,
      quotaSource: readinessQuota !== null && Number.isFinite(readinessQuota) ? 'signing_readiness' : 'meal_surplus',
    }
    const contractQuota = {
      available: selectedAvailable,
      personal: Number(meal?.personalMealCount || 0),
      company: Number(meal?.companyMealCount || 0),
      sufficient: selectedAvailable > 0 && readiness?.reasonCode !== 'CONTRACT_QUOTA_INSUFFICIENT',
      message: selectedAvailable <= 0 || readiness?.reasonCode === 'CONTRACT_QUOTA_INSUFFICIENT'
        ? CONTRACT_QUOTA_INSUFFICIENT_MESSAGE
        : null,
    }

    const configuredEntries = [
      {
        id: 'mini_program_recharge',
        label: '小程序充值',
        type: 'configured_qr',
        target: optionalConfiguredLaunchUrl(brand?.websiteMiniProgramQrCode, this.targetOrigin, this.launchHosts),
      },
      {
        id: 'h5_recharge',
        label: 'H5充值',
        type: 'configured_url',
        target: optionalConfiguredLaunchUrl(brand?.websiteH5Url, this.targetOrigin, this.launchHosts),
      },
      {
        id: 'user_portal_recharge',
        label: '用户端充值',
        type: 'configured_url',
        target: optionalConfiguredLaunchUrl(brand?.websiteUserUrl, this.targetOrigin, this.launchHosts),
      },
    ]
    const commercialPortal = clientConfig?.officialCommercialPortal
    const commercialPortalTarget = commercialPortal?.enabled === true
      ? optionalConfiguredLaunchUrl(commercialPortal.url, this.targetOrigin, this.launchHosts)
      : null
    const platformTarget = [
      commercial?.authorization?.commercialPlatformUrl,
      brand?.websiteOpenPlatformUrl,
      commercialPortal?.url,
    ].map((value) => optionalConfiguredLaunchUrl(value, this.targetOrigin, this.launchHosts)).find(Boolean) || null

    const openIntelligentPlatform = platformTarget
      ? { label: '开放智能平台', url: platformTarget.href }
      : null
    const quotaRecoveryOptions = [
      ...(commercialPortalTarget ? [{
        id: 'contract_redemption_code',
        label: '合同兑换码',
        type: 'one_time_portal',
        url: commercialPortalTarget.href,
      }] : []),
      ...configuredEntries
        .filter((entry) => entry.target)
        .map((entry) => ({
          id: entry.id,
          label: entry.label,
          type: entry.type,
          url: entry.target.href,
        })),
    ]

    return {
      bound: true,
      user: safeUser(user),
      activeSubject,
      subjects,
      personalAuth: {
        authenticated: personalAuthenticated,
        pending: personalPending,
        state: personalAuthenticated ? 'authenticated' : personalPending ? 'pending' : 'not_authenticated',
        localAuthState,
        globalAuthState,
        entryAvailable: Boolean(authState?.authUrl),
      },
      gates: {
        productAuthorization,
        signingReadiness,
        contractQuota,
        startAllowed: productAuthorization.signingCreationAllowed
          && signingReadiness.configured
          && signingReadiness.openPlatformAvailable
          && signingReadiness.startContractAllowed
          && contractQuota.sufficient,
      },
      recoveryEntries: {
        openIntelligentPlatform,
        quotaRecoveryOptions,
      },
      brand: brand ? {
        projectName: brand.projectName || null,
        subtitle: brand.subtitle || null,
      } : null,
    }
  }

  // ---- Templates, Signers, Seals, Auth ----

  async templateList({ pageNum = 1, pageSize = 20, name, categoryId } = {}) {
    const data = await this._send('/api/v1/contract/template', {
      query: { pageNum, pageSize, name, categoryId },
    })
    return {
      total: Number(data?.total ?? pageRecords(data).length),
      pageNum: Number(data?.pageNum ?? data?.current ?? pageNum),
      pageSize: Number(data?.pageSize ?? data?.size ?? pageSize),
      records: pageRecords(data).map((item) => ({
        id: item.id === undefined || item.id === null ? null : String(item.id),
        name: item.name || null,
        description: item.description || null,
        categoryName: item.categoryName || null,
        enabled: item.enableState !== false,
      })),
    }
  }

  async templateGet(templateId, { includeInternalSource = false } = {}) {
    const id = positiveInteger(templateId, 'templateId')
    const [template, approvalConfig] = await Promise.all([
      this._send(`/api/v1/contract/template/${id}`),
      this._send(`/api/v1/contract-approval/template/${id}/config`).catch((error) => {
        const httpStatus = error?.details?.[0]?.httpStatus
        if (httpStatus === 404 || error?.code === 'NOT_FOUND') {
          return { requiresApproval: false }
        }
        throw new YhtError('Unable to verify template approval policy; refusing to fail open', {
          code: 'APPROVAL_POLICY_UNAVAILABLE',
          details: [{ templateId: id, causeCode: error?.code || 'REMOTE_ERROR' }],
        })
      }),
    ])
    const rawPolicyFlag = approvalConfig?.requiresApproval ?? approvalConfig?.approvalRequired ?? approvalConfig?.enabled
    if (typeof rawPolicyFlag !== 'boolean') {
      throw new YhtError('Template approval policy response is missing a boolean flag; refusing to fail open', {
        code: 'APPROVAL_POLICY_UNAVAILABLE',
        details: [{ templateId: id }],
      })
    }
    const approvalRequired = rawPolicyFlag
    const rawSigners = Array.isArray(template?.signers) ? template.signers : []
    const rawComponents = Array.isArray(template?.components) ? template.components : []
    const safeComponents = rawComponents.map(safeComponent)
    const unsupportedComponents = safeComponents.filter((item) => !item.supported)

    const result = {
      id: String(template?.id ?? id),
      name: template?.name || null,
      description: template?.description || null,
      fileName: template?.fileName || template?.name || null,
      approvalRequired,
      approvalFlowId: approvalConfig?.flowId === undefined || approvalConfig?.flowId === null
        ? null
        : String(approvalConfig.flowId),
      approvalFlowName: approvalConfig?.flowName || null,
      signers: rawSigners.map((item) => ({
        id: item.id ?? null,
        ctSignerId: item.ctSignerId ?? null,
        signerType: item.signerType,
        type: Number(item.signerType) === 1 ? 'personal' : 'company',
        signerFlag: item.signerFlag || null,
        slot: item.signerFlag || null,
        signerBoxColor: item.signerBoxColor || null,
      })),
      components: safeComponents,
      hasUnsupportedComponents: unsupportedComponents.length > 0,
      unsupportedComponents,
    }
    if (includeInternalSource) {
      result._internal = {
        templateSourceUrl: template?.pdfUrl || template?.fileUrl || null,
        templateFileSize: template?.fileSize ?? null,
        rawSigners,
        rawComponents,
      }
    }
    return result
  }

  async signerContactsList({ userType } = {}) {
    const data = await this._send('/api/v1/u/con-signer', { query: { userType } })
    const records = pageRecords(data)
    return {
      total: records.length,
      records: records.map((item) => ({
        id: item.id === undefined || item.id === null ? null : String(item.id),
        userType: item.userType ?? null,
        type: Number(item.userType) === 1 ? 'company' : 'personal',
        name: item.name || item.nickname || item.personName || null,
        mobileMasked: maskPhone(item.mobile || item.phone || item.agentMobile),
        companyName: item.companyName || null,
        agentName: item.agentName || null,
      })),
    }
  }

  async companySealList({ sealType } = {}) {
    const data = await this._send('/api/v3/company/member/sealList', { query: { sealType } })
    const records = pageRecords(data)
    return {
      total: records.length,
      records: records.map((item) => ({
        id: item.id === undefined || item.id === null
          ? (item.sealId === undefined || item.sealId === null ? null : String(item.sealId))
          : String(item.id),
        sealId: item.sealId === undefined || item.sealId === null ? null : String(item.sealId),
        name: item.name || item.sealName || null,
        sealType: item.sealType ?? null,
        sealStatus: item.sealStatus ?? item.status ?? null,
        defaultFlag: Boolean(item.defaultFlag),
        authorized: item.authorized !== false,
      })),
    }
  }

  async companyAuthStatus({ type, params } = {}) {
    const data = await this._send('/api/v3/company/auth/state', { query: { type, params } })
    const localAuthState = Number(data?.localAuthState || 1)
    const globalAuthState = Number(data?.globalAuthState || 1)
    const authenticated = localAuthState === 3 || globalAuthState === 2
    const pending = !authenticated && (localAuthState === 2 || globalAuthState === 3)
    const safeUrl = data?.authUrl
      ? optionalConfiguredLaunchUrl(data.authUrl, this.targetOrigin, this.launchHosts)?.href || null
      : null
    return {
      authenticated,
      pending,
      state: authenticated ? 'authenticated' : pending ? 'pending' : 'not_authenticated',
      localAuthState,
      globalAuthState,
      entryAvailable: Boolean(data?.authUrl),
      handoffUrl: safeUrl,
    }
  }

  async companyOcr(fileUrl) {
    const url = nonEmpty(fileUrl, 'fileUrl')
    const data = await this._send('/api/v3/company/ocr', {
      method: 'GET',
      query: { fileUrl: url },
      retry: false,
    })
    return {
      name: data?.name || null,
      creditCode: data?.creditCode || null,
      nickname: data?.nickname || null,
      legalRepresentative: data?.nickname || data?.legalRepName || null,
      beginTime: data?.beginTime || null,
      endTime: data?.endTime || null,
    }
  }

  async companyAuthStart(payload = {}) {
    const data = await this._send('/api/v3/company/auth', {
      method: 'POST',
      retry: false,
      body: payload,
    })
    const rawUrl = typeof data === 'string' ? data : data?.authUrl
    const safeUrl = rawUrl
      ? safeLaunchUrl(rawUrl, this.targetOrigin, this.launchHosts).href
      : null
    return { started: true, handoffUrl: safeUrl }
  }

  async personalAuthStart(payload = {}) {
    const data = await this._send('/api/v3/u/auth', {
      method: 'POST',
      retry: false,
      body: payload,
    })
    const rawUrl = typeof data === 'string' ? data : data?.authUrl
    const safeUrl = rawUrl
      ? safeLaunchUrl(rawUrl, this.targetOrigin, this.launchHosts).href
      : null
    return { started: true, handoffUrl: safeUrl }
  }

  async personalAuthHandoff() {
    const data = await this.personalAuthState()
    const localAuthState = Number(data?.localAuthState || 1)
    const globalAuthState = Number(data?.globalAuthState || 1)
    const authenticated = localAuthState === 3 || globalAuthState === 2
    const pending = !authenticated && (localAuthState === 2 || globalAuthState === 3)
    const safeUrl = data?.authUrl
      ? safeLaunchUrl(data.authUrl, this.targetOrigin, this.launchHosts).href
      : null
    return {
      authenticated,
      pending,
      state: authenticated ? 'authenticated' : pending ? 'pending' : 'not_authenticated',
      handoffUrl: safeUrl,
    }
  }

  // ---- File Upload ----

  async fileIngestBuffer({ bytes, filename, contentType = 'application/octet-stream' }) {
    const safeName = path.basename(nonEmpty(filename, 'filename'))
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
    if (buffer.length <= 0 || buffer.length > CONTRACT_MAX_UPLOAD_BYTES) {
      throw new YhtError('Upload must be a non-empty file no larger than 20 MiB', { code: 'FILE_SIZE_INVALID' })
    }
    const ext = path.extname(safeName).toLowerCase()
    if (!CONTRACT_ALLOWED_EXTENSIONS.has(ext)) {
      throw new YhtError(`Unsupported contract file extension: ${ext || '<none>'}`, { code: 'FILE_TYPE_UNSUPPORTED' })
    }
    const form = new FormData()
    form.append('file', new Blob([buffer], { type: contentType }), safeName)
    const url = await this._send('/api/upload/v1/oss', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      form,
    })
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
      throw new YhtError('Upload response has no valid file URL', { code: 'REMOTE_RESPONSE_INVALID' })
    }
    return {
      url,
      name: safeName,
      size: buffer.length,
      sha256: sha256(buffer),
      contentType,
    }
  }

  async imagesToPdf(imageUrls) {
    if (!Array.isArray(imageUrls) || imageUrls.length < 1 || imageUrls.length > 20) {
      throw new YhtError('imageUrls must contain between 1 and 20 image URLs', { code: 'INPUT_INVALID' })
    }
    const normalized = imageUrls.map((item, idx) => nonEmpty(item, `imageUrls[${idx}]`))
    const pdfUrl = await this._send('/api/v1/contract-tools/images-to-pdf', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      body: { imageUrls: normalized },
    })
    if (typeof pdfUrl !== 'string' || !/^https?:\/\//i.test(pdfUrl)) {
      throw new YhtError('images-to-pdf response has no valid PDF URL', { code: 'REMOTE_RESPONSE_INVALID' })
    }
    return { url: pdfUrl }
  }

  // ---- Contracts & Approvals ----

  async contractStartFile(payload) {
    return this._send('/api/v5/contract', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      body: payload,
    })
  }

  async contractStartTemplate(payload) {
    return this._send('/api/v5/contract/create-by-template', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      body: payload,
    })
  }

  async contractStartBatch(payload) {
    return this._send('/api/v5/contract/create-by-template-support-batch', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      body: payload,
    })
  }

  async approvalSubmit(payload) {
    return this._send('/api/v1/contract-approval/submit', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      body: payload,
    })
  }

  async approvalSubmitBatch(payload) {
    return this._send('/api/v1/contract-approval/submit-template-batch', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      body: payload,
    })
  }

  async approvalListMine() {
    const data = await this._send('/api/v1/contract-approval/mine')
    const records = pageRecords(data)
    return {
      total: records.length,
      records: records.map(safeApproval),
    }
  }

  async approvalDetail(id) {
    const approvalId = positiveInteger(id, 'approvalId')
    const data = await this._send(`/api/v1/contract-approval/${approvalId}`)
    return safeApproval(data)
  }

  async approvalContinue(id) {
    const approvalId = positiveInteger(id, 'approvalId')
    const data = await this._send(`/api/v1/contract-approval/${approvalId}/continue`, {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
    })
    const contractId = data?.id === undefined || data?.id === null
      ? null
      : positiveInteger(data.id, 'contractId')
    const rawSignUrl = typeof data?.signUrl === 'string' && data.signUrl.trim() ? data.signUrl.trim() : null
    const signingUrl = rawSignUrl
      ? optionalConfiguredLaunchUrl(rawSignUrl, this.targetOrigin, this.launchHosts)?.href || null
      : null
    return {
      approvalId,
      contractId,
      isSigner: Boolean(data?.isSigner),
      signingUrl,
    }
  }

  async contractList({ state, self, startedByMe, pageNum = 1, pageSize = 20 } = {}) {
    const data = await this._send('/api/v4/contract', {
      query: { state, self, showStartWithMe: startedByMe, pageNum, pageSize },
    })
    return {
      total: Number(data?.total ?? pageRecords(data).length),
      pageNum: Number(data?.pageNum ?? data?.current ?? pageNum),
      pageSize: Number(data?.pageSize ?? data?.size ?? pageSize),
      records: pageRecords(data).map(safeContract),
    }
  }

  async contractStatus(id, { sync = false } = {}) {
    const contractId = positiveInteger(id, 'contractId')
    let synchronized = false
    if (sync === true) {
      synchronized = Boolean(await this._send(`/api/v4/contract/${contractId}/sync-sign-status`, {
        method: 'PUT',
        retry: false,
      }))
    }
    const detail = await this._send(`/api/v4/contract/${contractId}`)
    const signingUrlAvailable = Boolean(this._extractSigningUrl(detail))
    return {
      contract: safeContract(detail),
      synchronized,
      completed: isCompletedState(detail?.state ?? detail?.status),
      signers: Array.isArray(detail?.signers) ? detail.signers.map(safeParticipant) : [],
      signingEntry: { available: signingUrlAvailable },
    }
  }

  _extractSigningUrl(detail, userId = null) {
    if (typeof detail?.signUrl === 'string' && detail.signUrl.trim()) return detail.signUrl.trim()
    if (!Array.isArray(detail?.signers)) return null
    const candidates = detail.signers.filter((item) => (item?.state === 0 || item?.state === undefined)
      && typeof item?.signUrl === 'string' && item.signUrl.trim())
    if (userId !== null && userId !== undefined && String(userId).trim() !== '') {
      const own = candidates.find((item) => String(item?.userId ?? '').trim() === String(userId).trim())
      return own ? own.signUrl.trim() : null
    }
    return null
  }

  async contractSigningLink({ contractId, contractIds, userId = null } = {}) {
    const list = Array.isArray(contractIds) && contractIds.length > 0
      ? contractIds.map((item) => positiveInteger(item, 'contractId'))
      : null
    if (list && list.length > 1) {
      if (list.length > 10) {
        throw new YhtError('Batch signing supports at most 10 contracts at once', { code: 'INPUT_INVALID' })
      }
      const rawUrl = await this._send('/api/v5/contract/batch-sign', {
        method: 'POST',
        retry: false,
        body: { ids: list.map((item) => Number(item)) },
      })
      const urlString = typeof rawUrl === 'string' ? rawUrl : rawUrl?.signUrl || rawUrl?.url
      if (!urlString) {
        return { mode: 'batch', contractIds: list, available: false, signingUrl: null }
      }
      const safe = safeLaunchUrl(urlString, this.targetOrigin, this.launchHosts)
      return { mode: 'batch', contractIds: list, available: true, signingUrl: safe.href }
    }
    const singleId = positiveInteger(list ? list[0] : contractId, 'contractId')
    const detail = await this._send(`/api/v4/contract/${singleId}`)
    const rawUrl = this._extractSigningUrl(detail, userId)
    if (!rawUrl) {
      return { mode: 'single', contractId: singleId, available: false, signingUrl: null }
    }
    const safe = safeLaunchUrl(rawUrl, this.targetOrigin, this.launchHosts)
    return { mode: 'single', contractId: singleId, available: true, signingUrl: safe.href }
  }

  async contractUrge(id) {
    const contractId = positiveInteger(id, 'contractId')
    await this._send(`/api/v5/contract/${contractId}/urgeContract`, {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
    })
    return { contractId, urged: true }
  }

  async contractRevoke(id, reason = '') {
    const contractId = positiveInteger(id, 'contractId')
    const normalizedReason = String(reason || '').trim()
    await this._send(`/api/v3/contract/${contractId}/revoke`, {
      method: 'PUT',
      retry: false,
      writeOutcomeUnknown: true,
      body: { reason: normalizedReason },
    })
    return { contractId, revoked: true, reason: normalizedReason || null }
  }

  async contractArchiveDownload(id, { sync = false } = {}) {
    const contractId = positiveInteger(id, 'contractId')
    if (sync === true) {
      await this._send(`/api/v4/contract/${contractId}/sync-sign-status`, {
        method: 'PUT',
        retry: false,
      })
    }
    const detail = await this._send(`/api/v4/contract/${contractId}`)
    if (!isCompletedState(detail?.state ?? detail?.status)) {
      throw new YhtError('Only a completed contract can be downloaded', { code: 'CONTRACT_NOT_COMPLETED' })
    }
    const source = detail?.url
    if (typeof source !== 'string' || !/^https?:\/\//i.test(source)) {
      throw new YhtError('Completed contract detail has no downloadable URL', { code: 'CONTRACT_FILE_UNAVAILABLE' })
    }
    let sourceUrl = safeDownloadUrl(source, this.targetOrigin, this.downloadHosts)
    let response
    for (let redirect = 0; redirect <= 5; redirect += 1) {
      if (sourceUrl.origin !== this.targetOrigin) {
        let addresses
        try {
          addresses = await this.lookupImpl(sourceUrl.hostname, { all: true, verbatim: true })
        } catch (error) {
          throw new YhtError('Contract download host could not be resolved', {
            code: 'CONTRACT_DOWNLOAD_HOST_UNRESOLVED',
            details: [error.message],
          })
        }
        const records = Array.isArray(addresses) ? addresses : [addresses]
        if (!records.length || records.some((item) => !isPublicAddress(item.address))) {
          throw new YhtError('Contract download host does not resolve exclusively to public addresses', {
            code: 'CONTRACT_FILE_URL_INVALID',
          })
        }
      }
      const headers = {}
      if (sourceUrl.origin === this.targetOrigin && this.accessToken) {
        headers['x-access-token'] = this.accessToken
        if (this.subject) headers['X-Yht-Subject'] = this.subject
      }
      try {
        response = await this.fetchImpl(sourceUrl, {
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(this.timeoutMs),
        })
      } catch (error) {
        throw new YhtError('Contract archive download failed', {
          code: 'NETWORK_ERROR',
          details: [error.message],
        })
      }
      if (![301, 302, 303, 307, 308].includes(response.status)) break
      if (redirect === 5) {
        throw new YhtError('Contract archive download redirected too many times', { code: 'CONTRACT_DOWNLOAD_FAILED' })
      }
      const location = response.headers.get('location')
      if (!location) {
        throw new YhtError('Contract archive redirect has no destination', { code: 'CONTRACT_DOWNLOAD_FAILED' })
      }
      sourceUrl = safeDownloadUrl(new URL(location, sourceUrl), this.targetOrigin, this.downloadHosts)
    }

    if (!response.ok) {
      throw new YhtError(`Contract archive download returned HTTP ${response.status}`, { code: 'CONTRACT_DOWNLOAD_FAILED' })
    }
    const contentLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > CONTRACT_MAX_DOWNLOAD_BYTES) {
      throw new YhtError('Downloaded contract file exceeds 100 MiB', { code: 'CONTRACT_DOWNLOAD_SIZE_INVALID' })
    }

    const chunks = []
    let total = 0
    for await (const chunk of response.body) {
      const buffer = Buffer.from(chunk)
      total += buffer.length
      if (total > CONTRACT_MAX_DOWNLOAD_BYTES) {
        await response.body.cancel().catch(() => {})
        throw new YhtError('Downloaded contract file exceeds 100 MiB', { code: 'CONTRACT_DOWNLOAD_SIZE_INVALID' })
      }
      chunks.push(buffer)
    }
    const bytes = Buffer.concat(chunks)
    if (!looksLikePdf(bytes)) {
      throw new YhtError('Downloaded contract archive is not a valid PDF payload', { code: 'CONTRACT_DOWNLOAD_FILE_INVALID' })
    }
    return {
      contractId,
      bytes,
      size: bytes.length,
      sha256: sha256(bytes),
      filename: sanitizePdfFilename(detail?.name ?? detail?.contractName, contractId),
    }
  }

  async contractAiCompare(payload) {
    const data = await this._send('/api/ai/contract-compare', {
      method: 'POST',
      retry: false,
      body: payload,
    })
    if (!data || typeof data !== 'object') return data
    const {
      sourceFileUrl: _omitSourceUrl,
      targetFileUrl: _omitTargetUrl,
      ...rest
    } = data
    return rest
  }

  // ---- Platform Admin Endpoints (Strictly pf-access-token only, never x-access-token) ----

  async approvalTodoList(pfAccessToken) {
    const cleanPfToken = nonEmpty(pfAccessToken, 'pfAccessToken', 'ADMIN_AUTH_REQUIRED')
    const data = await this._send('/pf/v1/contract-approval/todo', {
      method: 'GET',
      auth: false,
      pfAccessToken: cleanPfToken,
    })
    const records = pageRecords(data)
    return {
      total: records.length,
      records: records.map(safeApproval),
    }
  }

  async approvalTaskDecide(pfAccessToken, { taskId, decision, comment } = {}) {
    const cleanPfToken = nonEmpty(pfAccessToken, 'pfAccessToken', 'ADMIN_AUTH_REQUIRED')
    const cleanTaskId = positiveInteger(taskId, 'taskId')
    const normalizedDecision = String(decision || '').trim().toLowerCase()
    if (!['approve', 'reject'].includes(normalizedDecision)) {
      throw new YhtError('decision must be approve or reject', { code: 'INPUT_INVALID' })
    }
    const cleanComment = comment === undefined || comment === null ? '' : String(comment).trim()
    const data = await this._send(`/pf/v1/contract-approval/task/${cleanTaskId}/${normalizedDecision}`, {
      method: 'POST',
      auth: false,
      pfAccessToken: cleanPfToken,
      retry: false,
      writeOutcomeUnknown: true,
      body: { comment: cleanComment },
    })
    return {
      taskId: cleanTaskId,
      decision: normalizedDecision,
      comment: cleanComment || null,
      approval: safeApproval(data),
    }
  }

  async adminOpsDiagnostics(pfAccessToken) {
    const cleanPfToken = nonEmpty(pfAccessToken, 'pfAccessToken', 'ADMIN_AUTH_REQUIRED')
    return this._send('/pf/v1/ops/diagnostics', {
      method: 'GET',
      auth: false,
      pfAccessToken: cleanPfToken,
    })
  }

  async adminSmsTemplatesStatus(pfAccessToken) {
    const cleanPfToken = nonEmpty(pfAccessToken, 'pfAccessToken', 'ADMIN_AUTH_REQUIRED')
    const data = await this._send('/pf/v1/sms-templates', {
      method: 'GET',
      auth: false,
      pfAccessToken: cleanPfToken,
    })
    if (!data || typeof data !== 'object') return data
    const templates = Array.isArray(data.templates)
      ? data.templates.map((item) => ({
          id: item?.id ?? null,
          code: item?.code ?? null,
          bizCode: item?.bizCode ?? null,
          businessKey: item?.businessKey ?? null,
          templateCode: item?.templateCode ?? null,
          signName: item?.signName ?? null,
          enabled: item?.enabled ?? null,
          synced: item?.synced ?? null,
        }))
      : []
    return {
      messagePlan: data.messagePlan ?? null,
      captchaOverrideConfigured: Boolean(data.captchaOverrideConfigured),
      redisCachePresent: Boolean(data.redisCachePresent),
      dbRedisInSync: Boolean(data.dbRedisInSync),
      templates,
    }
  }
}

export function createHeadlessClient(options = {}) {
  return new YihetongHeadlessClient(options)
}
