import { createHash, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { lookup as dnsLookup } from 'node:dns/promises'
import { createServer } from 'node:http'
import {
  chmodSync,
  closeSync,
  createReadStream,
  linkSync,
  mkdirSync,
  openSync,
  openAsBlob,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import { isIP } from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { atomicWrite, canonicalJson, readJson, sha256, sha256Object, YhtError } from './common.mjs'

export const CONTRACT_STATE_SCHEMA = 'yht-contract-state/v1'
export const CONTRACT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024
export const CONTRACT_ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg', '.bmp'])
export const CONTRACT_QUOTA_INSUFFICIENT_MESSAGE = '当前可用合同数量不足，请补充额度后重试。'

const KNOWN_REMOTE_CODES = new Set([
  'COMMERCIAL_AUTHORIZATION_REQUIRED',
  'CONTRACT_QUOTA_INSUFFICIENT',
  'SIGNING_PROVIDER_UNAVAILABLE',
])
const START_LOCK_WAIT_MS = 10_000
const START_LOCK_STALE_MS = 120_000
const STATE_LOCK_WAIT_MS = 30_000
const STATE_LOCK_STALE_MS = 120_000
const VOLATILE_STATE_KEYS = ['auth', 'selectedSubject', 'smsChallenge', 'uploads', 'drafts', 'signingEntries']

function emptyState() {
  return {
    schemaVersion: CONTRACT_STATE_SCHEMA,
    revision: 0,
    target: null,
    connection: null,
    owner: null,
    auth: null,
    selectedSubject: null,
    smsChallenge: null,
    uploads: {},
    drafts: {},
    idempotency: {},
    signingEntries: {},
  }
}

export function defaultContractStatePath() {
  const root = process.env.APPDATA || path.join(os.homedir(), '.config')
  return path.join(root, 'yihetong', 'contract-client.json')
}

function normalizeBaseUrl(value) {
  if (!value) throw new YhtError('Contract API base URL is required', { code: 'TARGET_REQUIRED' })
  let parsed
  try {
    parsed = new URL(String(value))
  } catch (error) {
    throw new YhtError('Contract API base URL is invalid', { code: 'TARGET_INVALID', details: [error.message] })
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new YhtError('Contract API target must be an HTTP(S) URL without credentials, query or fragment', { code: 'TARGET_INVALID' })
  }
  if (parsed.protocol === 'http:' && !isLoopbackTarget(parsed.hostname)) {
    throw new YhtError('Contract credentials require HTTPS; plain HTTP is allowed only for loopback development', { code: 'TARGET_INSECURE' })
  }
  let pathname = parsed.pathname.replace(/\/+$/, '')
  if (pathname.endsWith('/api')) pathname = pathname.slice(0, -4)
  parsed.pathname = pathname || '/'
  return parsed.toString().replace(/\/$/, '')
}

function normalizeConnectionProfile(profile, baseUrl) {
  if (!profile) return null
  const required = (field) => {
    const value = profile[field]
    if (value === undefined || value === null || String(value).trim() === '') {
      throw new YhtError(`Contract connection profile is missing ${field}`, { code: 'CONNECTION_PROFILE_INVALID', details: [{ field }] })
    }
    return String(value).trim()
  }
  return {
    profileId: required('profileId'),
    connectionId: required('connectionId'),
    tenantId: required('tenantId'),
    customerId: required('customerId'),
    baseUrl: normalizeBaseUrl(baseUrl || profile.apiBaseUrl || profile.baseUrl),
  }
}

function connectionFingerprint(connection) {
  if (!connection) return null
  return sha256Object({
    profileId: connection.profileId,
    connectionId: connection.connectionId,
    tenantId: connection.tenantId,
    customerId: connection.customerId,
    baseUrl: connection.baseUrl,
  })
}

function parseStoredState(statePath) {
  try {
    const state = readJson(statePath)
    if (state.schemaVersion !== CONTRACT_STATE_SCHEMA) {
      throw new YhtError('Contract state schema is unsupported', { code: 'STATE_SCHEMA_UNSUPPORTED' })
    }
    return {
      ...emptyState(),
      ...state,
      revision: Number.isSafeInteger(state.revision) && state.revision >= 0 ? state.revision : 0,
      owner: state.owner || (state.auth?.userId ? {
        userId: state.auth.userId,
        phoneSha256: state.auth.phone ? sha256(String(state.auth.phone)) : null,
      } : null),
      uploads: state.uploads || {},
      drafts: state.drafts || {},
      idempotency: state.idempotency || {},
      signingEntries: state.signingEntries || {},
    }
  } catch (error) {
    if (error.code === 'ENOENT' || (error.code === 'INVALID_JSON' && error.details?.some((item) => item.includes('ENOENT')))) return emptyState()
    throw error
  }
}

function maskPhone(value) {
  const text = String(value || '')
  if (text.length < 7) return text ? '<masked>' : null
  return `${text.slice(0, 3)}****${text.slice(-4)}`
}

function nonEmpty(value, label, code = 'INPUT_REQUIRED') {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw new YhtError(`${label} is required`, { code })
  }
  return String(value).trim()
}

function positiveInteger(value, label) {
  const text = value === null || value === undefined ? '' : String(value).trim()
  if (!/^\d+$/.test(text) || text === '0' || /^0\d/.test(text)) {
    throw new YhtError(`${label} must be a positive integer`, { code: 'INPUT_INVALID' })
  }
  return text
}

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value === 'boolean') return value
  if (['true', '1', 'yes'].includes(String(value).toLowerCase())) return true
  if (['false', '0', 'no'].includes(String(value).toLowerCase())) return false
  throw new YhtError(`Invalid boolean: ${value}`, { code: 'INPUT_INVALID' })
}

function pageRecords(data) {
  if (Array.isArray(data)) return data
  for (const key of ['records', 'list', 'rows']) {
    if (Array.isArray(data?.[key])) return data[key]
  }
  return []
}

function safeUser(user) {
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
    loginMethod: ['sms', 'password'].includes(user.loginMethod) ? user.loginMethod : null,
  }
}

async function sha256File(filePath) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) digest.update(chunk)
  return digest.digest('hex')
}

function durableState(state) {
  const idempotency = Object.fromEntries(Object.entries(state.idempotency || {}).map(([key, value]) => [key, {
    requestHash: value.requestHash || null,
    ownerUserId: value.ownerUserId || null,
    subject: value.subject || null,
    status: value.status || null,
    contractId: value.contractId || null,
    errorCode: value.errorCode || null,
    startedAt: value.startedAt || null,
    completedAt: value.completedAt || null,
    updatedAt: value.updatedAt || null,
  }]))
  return {
    ...emptyState(),
    revision: state.revision,
    target: state.target,
    connection: state.connection,
    owner: state.owner,
    idempotency,
  }
}

function sensitiveStateItemCount(state) {
  return Number(Boolean(state.auth?.token))
    + Number(Boolean(state.smsChallenge))
    + Object.keys(state.uploads || {}).length
    + Object.keys(state.drafts || {}).length
    + Object.keys(state.signingEntries || {}).length
}

function safeParticipant(signer) {
  if (signer.type === 0 || signer.signerType === 1) {
    return {
      type: 'personal',
      slot: signer.signerFlag || null,
      ctSignerId: signer.ctSignerId ?? null,
      name: signer.person?.name || null,
      mobile: maskPhone(signer.person?.mobile),
      requireVideo: Boolean(signer.requireVideo),
    }
  }
  return {
    type: 'company',
    slot: signer.signerFlag || null,
    ctSignerId: signer.ctSignerId ?? null,
    name: signer.company?.name || null,
    agentName: signer.company?.agentName || null,
    agentMobile: maskPhone(signer.company?.agentMobile),
    requireVideo: Boolean(signer.requireVideo),
  }
}

function componentCapabilities(component) {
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

function safeComponent(component) {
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

function subjectFromKey(subjectKey) {
  const key = nonEmpty(subjectKey, 'subject')
  if (key === 'personal') return { key, identityType: 0, companyId: null }
  const match = /^company:(\d+)$/.exec(key)
  if (!match) throw new YhtError('Subject must be personal or company:<id>', { code: 'SUBJECT_INVALID' })
  return { key, identityType: 1, companyId: positiveInteger(match[1], 'company id') }
}

function safeContract(item) {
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

function errorCode({ status, body }) {
  const candidates = [body?.code, body?.errorCode, body?.data?.code, body?.reasonCode]
  for (const value of candidates) {
    if (typeof value === 'string' && (KNOWN_REMOTE_CODES.has(value) || /^[A-Z][A-Z0-9_]+$/.test(value))) return value
  }
  if (status === 401) return 'AUTH_REQUIRED'
  if (status === 403) return 'ACCESS_DENIED'
  if (Number(body?.code) === 1000) return 'AUTH_SESSION_EXPIRED'
  return 'REMOTE_REQUEST_FAILED'
}

function isRequestResult(body) {
  return body && typeof body === 'object' && ('flag' in body || ('code' in body && 'data' in body))
}

function isCompletedState(value) {
  return value === 1 || ['1', 'completed', 'complete', 'signed', 'finished'].includes(String(value || '').toLowerCase())
}

function looksLikePdf(bytes) {
  if (!bytes?.length || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') return false
  return bytes.subarray(Math.max(0, bytes.length - 2048)).toString('latin1').includes('%%EOF')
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
    const number = Number.parseInt(item, 16)
    return [number >> 8, number & 0xff]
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

function isPublicAddress(hostname) {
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

function isLoopbackTarget(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost')) return true
  const ipv4 = ipv4Bytes(host)
  if (ipv4) return ipv4[0] === 127
  const ipv6 = ipv6Bytes(host)
  return Boolean(ipv6 && ipv6.slice(0, 15).every((byte) => byte === 0) && ipv6[15] === 1)
}

function safeDownloadUrl(value, targetOrigin, allowedHosts) {
  let sourceUrl
  try {
    sourceUrl = value instanceof URL ? value : new URL(value)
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
      throw new YhtError('Contract download host is not in YHT_CONTRACT_DOWNLOAD_HOSTS', {
        code: 'CONTRACT_DOWNLOAD_HOST_NOT_ALLOWED',
        details: [{ host: sourceUrl.hostname }],
      })
    }
  }
  return sourceUrl
}

function parseHostAllowlist(value, label = 'YHT_CONTRACT_DOWNLOAD_HOSTS') {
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

function parseUploadRoots(value) {
  const values = Array.isArray(value) ? value : String(value || '').split(path.delimiter)
  return values.map((item) => String(item || '').trim()).filter(Boolean).map((item) => {
    if (!path.isAbsolute(item)) throw new YhtError('Upload roots must be absolute directories', { code: 'UPLOAD_ROOT_INVALID' })
    return path.resolve(item)
  })
}

function pathWithin(candidate, root) {
  const normalize = (value) => process.platform === 'win32' ? value.toLowerCase() : value
  const candidateIdentity = normalize(path.resolve(candidate))
  const rootIdentity = normalize(path.resolve(root))
  return candidateIdentity === rootIdentity || candidateIdentity.startsWith(`${rootIdentity}${path.sep}`)
}

function safeLaunchUrl(value, targetOrigin, allowedHosts) {
  let launchUrl
  try {
    launchUrl = value instanceof URL ? value : new URL(value)
  } catch (error) {
    throw new YhtError('The external entry URL is invalid', { code: 'EXTERNAL_ENTRY_INVALID', details: [error.message] })
  }
  if (!['http:', 'https:'].includes(launchUrl.protocol) || launchUrl.username || launchUrl.password) {
    throw new YhtError('The external entry URL is unsafe', { code: 'EXTERNAL_ENTRY_INVALID' })
  }
  if (launchUrl.origin !== targetOrigin) {
    if (launchUrl.protocol !== 'https:' || !allowedHosts.has(launchUrl.hostname.toLowerCase())) {
      throw new YhtError('The external entry host is not allowed by this connection Profile', { code: 'EXTERNAL_ENTRY_HOST_NOT_ALLOWED' })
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

function defaultOpenResource(resource) {
  const target = String(resource)
  const [command, args] = process.platform === 'win32'
    ? ['rundll32.exe', ['url.dll,FileProtocolHandler', target]]
    : process.platform === 'darwin'
      ? ['open', [target]]
      : ['xdg-open', [target]]
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

async function openMemoryDocument(bytes, name, mimeType, openImpl) {
  const token = randomUUID()
  const server = createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== `/${token}`) {
      response.writeHead(404, { 'cache-control': 'no-store' })
      response.end()
      return
    }
    response.writeHead(200, {
      'content-type': mimeType || 'application/octet-stream',
      'content-length': bytes.length,
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
      'cache-control': 'no-store, max-age=0',
      pragma: 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    })
    response.end(bytes)
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const timer = setTimeout(() => server.close(), 120_000)
  timer.unref?.()
  try {
    await openImpl(`http://127.0.0.1:${server.address().port}/${token}`)
  } catch (error) {
    server.close()
    throw error
  }
}

function processIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function lockRecord(lockPath) {
  try {
    return JSON.parse(readFileSync(lockPath, 'utf8'))
  } catch {
    return null
  }
}

async function withExclusiveLock(lockPath, action, {
  waitMs = START_LOCK_WAIT_MS,
  staleMs = START_LOCK_STALE_MS,
  busyCode = 'CONTRACT_START_IN_PROGRESS',
  busyMessage = 'Another contract start is in progress for this user and target',
} = {}) {
  mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 })
  const owner = randomUUID()
  const deadline = Date.now() + waitMs
  let descriptor
  while (descriptor === undefined) {
    try {
      descriptor = openSync(lockPath, 'wx', 0o600)
      writeFileSync(descriptor, canonicalJson({ owner, pid: process.pid, acquiredAt: new Date().toISOString() }))
      closeSync(descriptor)
    } catch (error) {
      if (descriptor !== undefined) {
        try { closeSync(descriptor) } catch {}
        descriptor = undefined
      }
      if (error.code !== 'EEXIST') throw error
      const record = lockRecord(lockPath)
      let stale = false
      try {
        stale = Date.now() - statSync(lockPath).mtimeMs > staleMs
      } catch (statError) {
        if (statError.code === 'ENOENT') continue
        throw statError
      }
      const ownerPid = Number(record?.pid)
      const ownerKnown = Number.isSafeInteger(ownerPid) && ownerPid > 0
      if ((ownerKnown && !processIsAlive(ownerPid)) || (stale && !ownerKnown)) {
        rmSync(lockPath, { force: true })
        continue
      }
      if (Date.now() >= deadline) {
        throw new YhtError(busyMessage, {
          code: busyCode,
          details: [{ lockOwnerPid: Number.isSafeInteger(record?.pid) ? record.pid : null }],
        })
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
  try {
    return await action()
  } finally {
    if (lockRecord(lockPath)?.owner === owner) rmSync(lockPath, { force: true })
  }
}

function atomicWriteBuffer(filePath, content, mode = 0o640, overwrite = false) {
  mkdirSync(path.dirname(filePath), { recursive: true })
  const temporary = `${filePath}.tmp-${process.pid}-${randomUUID()}`
  try {
    writeFileSync(temporary, content, { mode })
    chmodSync(temporary, mode)
    if (overwrite) {
      renameSync(temporary, filePath)
      return
    }
    try {
      linkSync(temporary, filePath)
    } catch (error) {
      if (error.code === 'EEXIST') throw new YhtError('Download destination already exists; use overwrite explicitly', { code: 'OUTPUT_EXISTS' })
      throw error
    }
  } finally {
    rmSync(temporary, { force: true })
  }
}

export class ContractClient {
  constructor({
    statePath = defaultContractStatePath(),
    baseUrl,
    connectionProfile,
    fetchImpl = globalThis.fetch,
    lookupImpl = dnsLookup,
    downloadHosts = process.env.YHT_CONTRACT_DOWNLOAD_HOSTS,
    launchHosts = process.env.YHT_CONTRACT_LAUNCH_HOSTS,
    uploadRoots = process.env.YHT_CONTRACT_UPLOAD_ROOTS,
    openImpl = defaultOpenResource,
    requestTimeoutMs = 30_000,
    persistSensitive = true,
  } = {}) {
    this.statePath = path.resolve(statePath)
    this.fetchImpl = fetchImpl
    this.lookupImpl = lookupImpl
    this.downloadHosts = parseHostAllowlist(downloadHosts)
    this.launchHosts = parseHostAllowlist(launchHosts, 'YHT_CONTRACT_LAUNCH_HOSTS')
    this.uploadRoots = parseUploadRoots(uploadRoots)
    this.openImpl = openImpl
    this.requestTimeoutMs = requestTimeoutMs
    this.persistSensitive = persistSensitive
    this.configuredConnection = connectionProfile ? normalizeConnectionProfile(connectionProfile, baseUrl) : null
    this.configuredBaseUrl = baseUrl
      ? normalizeBaseUrl(baseUrl)
      : this.configuredConnection?.baseUrl || null
    const storedState = parseStoredState(this.statePath)
    this.legacySensitiveItemsDetected = persistSensitive ? 0 : sensitiveStateItemCount(storedState)
    this.state = persistSensitive ? storedState : durableState(storedState)
    this.applyConfiguredTarget()
  }

  legacySensitiveStatus() {
    return {
      detectedItems: this.legacySensitiveItemsDetected,
      cleanupRequired: this.legacySensitiveItemsDetected > 0,
      contentsReturned: false,
    }
  }

  legacySensitiveCleanup({ confirm = false } = {}) {
    if (confirm !== true) throw new YhtError('Explicit confirmation is required to remove legacy sensitive state', { code: 'CONFIRMATION_REQUIRED' })
    atomicWrite(this.statePath, canonicalJson(durableState(this.state)), 0o600)
    const removedItems = this.legacySensitiveItemsDetected
    this.legacySensitiveItemsDetected = 0
    return { removedItems, contentsReturned: false }
  }

  setTarget(baseUrl) {
    this.configuredBaseUrl = normalizeBaseUrl(baseUrl)
    this.applyConfiguredTarget()
    return { baseUrl: this.configuredBaseUrl }
  }

  applyConfiguredTarget() {
    const normalized = this.configuredBaseUrl
    if (!normalized) return
    const targetBoundState = this.state.owner || this.state.selectedSubject || this.state.auth?.token || this.state.smsChallenge
      || Object.keys(this.state.uploads || {}).length
      || Object.keys(this.state.drafts || {}).length
      || Object.keys(this.state.idempotency || {}).length
      || Object.keys(this.state.signingEntries || {}).length
    if (this.configuredConnection && this.state.connection) {
      const requested = { ...this.configuredConnection, baseUrl: normalized }
      if (connectionFingerprint(this.state.connection) !== connectionFingerprint(requested)) {
        throw new YhtError('The protected state file belongs to another customer connection profile', {
          code: 'CONNECTION_PROFILE_MISMATCH',
          details: [{ configuredProfileId: this.state.connection.profileId, requestedProfileId: requested.profileId }],
        })
      }
    }
    if (this.state.target?.baseUrl && this.state.target.baseUrl !== normalized && targetBoundState) {
      throw new YhtError('Use a new protected state file when changing the contract API target', {
        code: 'TARGET_MISMATCH',
        details: [{ configured: this.state.target.baseUrl, requested: normalized }],
      })
    }
    this.state.target = { baseUrl: normalized }
    if (this.configuredConnection) {
      const requested = { ...this.configuredConnection, baseUrl: normalized }
      if (!this.state.connection && targetBoundState) {
        throw new YhtError('Legacy contract state is not bound to a customer connection profile; use a new protected state file', {
          code: 'CONNECTION_PROFILE_STATE_LEGACY',
        })
      }
      this.state.connection = requested
    }
  }

  connectionSummary() {
    const connection = this.configuredConnection || this.state.connection
    if (!connection) return null
    return {
      profileId: connection.profileId,
      connectionId: connection.connectionId,
      tenantId: connection.tenantId,
      customerId: connection.customerId,
    }
  }

  save() {
    this.state.revision = Number(this.state.revision || 0) + 1
    atomicWrite(this.statePath, canonicalJson(this.persistSensitive ? this.state : durableState(this.state)), 0o600)
  }

  reload() {
    const volatile = this.persistSensitive
      ? null
      : Object.fromEntries(VOLATILE_STATE_KEYS.map((key) => [key, this.state?.[key]]))
    this.state = parseStoredState(this.statePath)
    if (volatile) {
      for (const key of VOLATILE_STATE_KEYS) this.state[key] = volatile[key]
    }
    this.applyConfiguredTarget()
    return this.state
  }

  stateLockPath() {
    const identity = process.platform === 'win32' ? this.statePath.toLowerCase() : this.statePath
    const lockId = sha256(identity)
    return path.join(os.tmpdir(), 'yihetong-contract-state-locks', `${lockId}.lock`)
  }

  async withStateLock(action) {
    return withExclusiveLock(this.stateLockPath(), async () => {
      this.reload()
      return action()
    }, {
      waitMs: STATE_LOCK_WAIT_MS,
      staleMs: STATE_LOCK_STALE_MS,
      busyCode: 'CONTRACT_STATE_BUSY',
      busyMessage: 'Another process is updating this contract state file',
    })
  }

  workspaceHasData() {
    return Boolean(Object.keys(this.state.uploads || {}).length
      || Object.keys(this.state.drafts || {}).length
      || Object.keys(this.state.idempotency || {}).length
      || Object.keys(this.state.signingEntries || {}).length)
  }

  requireOwner() {
    const userId = this.normalizeOwnerId(this.state.owner?.userId ?? this.state.auth?.userId)
    if (userId === null) {
      throw new YhtError('The protected state file is not bound to an authenticated user', { code: 'STATE_OWNER_REQUIRED' })
    }
    return { ...this.state.owner, userId }
  }

  assertLoginOwner(phone) {
    const phoneSha256 = sha256(String(phone))
    if (this.state.owner?.phoneSha256 && this.state.owner.phoneSha256 !== phoneSha256) {
      throw new YhtError('Use a separate protected state file for another account, or purge this state explicitly', { code: 'STATE_OWNER_MISMATCH' })
    }
    if (!this.state.owner && this.workspaceHasData()) {
      throw new YhtError('Legacy contract state has workspace data but no account owner; purge it or use a new state file', { code: 'STATE_OWNER_REQUIRED' })
    }
    return phoneSha256
  }

  bindOwner(user, phoneSha256) {
    const userId = this.normalizeOwnerId(user?.id ?? user?.userId)
    if (userId === null) {
      throw new YhtError('Login response has no stable user id', { code: 'AUTH_CONTEXT_INCOMPLETE' })
    }
    const existingOwnerId = this.normalizeOwnerId(this.state.owner?.userId)
    if (existingOwnerId !== null && existingOwnerId !== userId) {
      throw new YhtError('The authenticated account does not own this protected state file', { code: 'STATE_OWNER_MISMATCH' })
    }
    this.state.owner = { userId, phoneSha256: phoneSha256 || this.state.owner?.phoneSha256 || null }
    return this.state.owner
  }

  normalizeOwnerId(value) {
    if (value === null || value === undefined) return null
    const text = String(value).trim()
    if (!/^\d+$/.test(text)) return null
    return text.replace(/^0+(?=\d)/, '') || null
  }

  startLockPath() {
    this.requireAuth()
    const owner = this.requireOwner()
    const connection = this.connectionSummary()
    const lockId = sha256(`${connection?.connectionId || this.state.target?.baseUrl}|${connection?.tenantId || ''}|${connection?.customerId || ''}|${owner.userId}`)
    return path.join(os.tmpdir(), 'yihetong-contract-start-locks', `${lockId}.lock`)
  }

  targetUrl(route, query = {}) {
    if (!this.state.target?.baseUrl) throw new YhtError('Configure --base-url before network operations', { code: 'TARGET_REQUIRED' })
    const url = new URL(`${this.state.target.baseUrl}${route.startsWith('/') ? route : `/${route}`}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
    return url
  }

  requireAuth() {
    if (!this.state.auth?.token) throw new YhtError('Contract login is required', { code: 'AUTH_REQUIRED', exitCode: 4 })
    return this.state.auth
  }

  async request(route, {
    method = 'GET',
    query,
    body,
    form,
    auth = true,
    retry = method === 'GET',
    writeOutcomeUnknown = false,
  } = {}) {
    const url = this.targetUrl(route, query)
    const headers = { Accept: 'application/json' }
    const connection = this.configuredConnection || this.state.connection
    if (connection) {
      headers['x-yht-connection-id'] = connection.connectionId
      headers['x-yht-tenant-id'] = connection.tenantId
      headers['x-yht-customer-id'] = connection.customerId
    }
    if (auth) headers['x-access-token'] = this.requireAuth().token
    let requestBody
    if (form) requestBody = form
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      requestBody = JSON.stringify(body)
    }
    const attempts = retry ? 3 : 1
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      let response
      try {
        response = await this.fetchImpl(url, {
          method,
          headers,
          body: requestBody,
          redirect: 'error',
          signal: AbortSignal.timeout(this.requestTimeoutMs),
        })
      } catch (error) {
        if (attempt < attempts) continue
        throw new YhtError(writeOutcomeUnknown ? 'The write may have reached the server; inspect before retrying' : 'Contract API is unreachable', {
          code: writeOutcomeUnknown ? 'WRITE_OUTCOME_UNKNOWN' : 'NETWORK_ERROR',
          details: [{ target: url.origin }],
        })
      }
      const text = await response.text()
      let parsed = null
      if (text) {
        try {
          parsed = JSON.parse(text)
        } catch (error) {
          if (writeOutcomeUnknown && response.ok) {
            throw new YhtError('The write response could not be interpreted; inspect before retrying', {
              code: 'WRITE_OUTCOME_UNKNOWN',
              details: [{ httpStatus: response.status }],
            })
          }
          throw new YhtError('Contract API returned invalid JSON', {
            code: 'REMOTE_RESPONSE_INVALID',
            details: [{ httpStatus: response.status, cause: error.message }],
          })
        }
      }
      if (!response.ok) {
        if (attempt < attempts && [502, 503, 504].includes(response.status)) continue
        if (writeOutcomeUnknown && response.status >= 500) {
          throw new YhtError('The server failed after receiving the write; inspect before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
            details: [{ httpStatus: response.status }],
          })
        }
        const message = `Contract API returned HTTP ${response.status}`
        throw new YhtError(message, {
          code: errorCode({ status: response.status, body: parsed }),
          details: [{ httpStatus: response.status }],
          exitCode: response.status === 401 || response.status === 403 ? 4 : 2,
        })
      }
      if (isRequestResult(parsed)) {
        if (parsed.flag !== true && Number(parsed.code) === 1300 && attempt < attempts) continue
        if (parsed.flag !== true) {
          throw new YhtError('Contract API rejected the request', { code: errorCode({ status: response.status, body: parsed }) })
        }
        return parsed.data
      }
      return parsed
    }
    throw new YhtError('Contract API request failed', { code: 'NETWORK_ERROR' })
  }

  async authChallenge({ phone }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.authChallenge({ phone }, { stateLockHeld: true }))
    const normalizedPhone = nonEmpty(phone, 'phone')
    this.assertLoginOwner(normalizedPhone)
    const data = await this.request(`/api/u/${encodeURIComponent(normalizedPhone)}/sms-login-challenge`, { auth: false, retry: false })
    const challengeToken = data?.challengeToken || data?.token
    if (!challengeToken) throw new YhtError('SMS challenge response has no challenge token', { code: 'REMOTE_RESPONSE_INVALID' })
    this.state.smsChallenge = {
      phone: normalizedPhone,
      challengeToken,
      issuedAt: new Date().toISOString(),
    }
    this.save()
    return {
      phone: maskPhone(normalizedPhone),
      question: data.question || data.challenge || data.prompt || null,
      challengeType: data.challengeType || data.type || null,
    }
  }

  async authSendCode({ phone, challengeAnswer }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.authSendCode({ phone, challengeAnswer }, { stateLockHeld: true }))
    const normalizedPhone = nonEmpty(phone, 'phone')
    const answer = nonEmpty(challengeAnswer, 'challenge answer')
    this.assertLoginOwner(normalizedPhone)
    const challenge = this.state.smsChallenge
    if (!challenge?.challengeToken || challenge.phone !== normalizedPhone) {
      throw new YhtError('Create a fresh SMS challenge for this phone first', { code: 'SMS_CHALLENGE_REQUIRED' })
    }
    await this.request(`/api/u/${encodeURIComponent(normalizedPhone)}/verification-code/1`, {
      auth: false,
      retry: false,
      writeOutcomeUnknown: true,
      query: { challengeToken: challenge.challengeToken, challengeAnswer: answer },
    })
    this.state.smsChallenge = { ...challenge, codeSentAt: new Date().toISOString() }
    this.save()
    return { phone: maskPhone(normalizedPhone), codeSent: true }
  }

  async authLogin({ phone, secret, method = 'password', inviteCode }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.authLogin({ phone, secret, method, inviteCode }, { stateLockHeld: true }))
    const normalizedPhone = nonEmpty(phone, 'phone')
    const normalizedSecret = nonEmpty(secret, method === 'sms' ? 'verification code' : 'password')
    const phoneSha256 = this.assertLoginOwner(normalizedPhone)
    const sms = method === 'sms'
    if (!sms && method !== 'password') throw new YhtError('Login method must be password or sms', { code: 'INPUT_INVALID' })
    const data = await this.request(sms ? '/api/u/sms-login' : '/api/u/login', {
      method: 'POST',
      auth: false,
      retry: false,
      body: sms
        ? { phone: normalizedPhone, verificationCode: normalizedSecret, ...(inviteCode ? { inviteCode } : {}) }
        : { phone: normalizedPhone, password: normalizedSecret },
    })
    if (!data?.token) throw new YhtError('Login response has no access token', { code: 'REMOTE_RESPONSE_INVALID' })
    const owner = this.bindOwner(data, phoneSha256)
    const localDefaultPasswordDetected = !sms && normalizedSecret === normalizedPhone.slice(-6)
    const passwordChangeRequired = data.passwordChangeRequired === true || localDefaultPasswordDetected
    this.state.auth = {
      token: data.token,
      phone: normalizedPhone,
      userId: owner.userId,
      passwordChangeRequired,
      loginMethod: sms ? 'sms' : 'password',
      loggedInAt: new Date().toISOString(),
    }
    this.state.selectedSubject = null
    this.state.smsChallenge = null
    this.save()
    return {
      authenticated: true,
      passwordChangeRequired,
      defaultPasswordDetected: passwordChangeRequired,
      passwordChangeRecommended: passwordChangeRequired,
      contractUseBlocked: false,
      loginMethod: sms ? 'sms' : 'password',
      user: safeUser(data),
      target: this.state.target.baseUrl,
      ...(this.connectionSummary() ? { connection: this.connectionSummary() } : {}),
    }
  }

  async authStatus(_input, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.authStatus(undefined, { stateLockHeld: true }))
    if (!this.state.auth?.token) return {
      authenticated: false,
      target: this.state.target?.baseUrl || null,
      ...(this.connectionSummary() ? { connection: this.connectionSummary() } : {}),
    }
    try {
      const user = await this.request('/api/v3/u/info')
      const owner = this.bindOwner(user, this.state.owner?.phoneSha256 || (user?.phone ? sha256(String(user.phone)) : null))
      this.state.auth.userId = owner.userId
      this.state.auth.phone = user?.phone ?? this.state.auth.phone
      if (typeof user?.passwordChangeRequired === 'boolean') this.state.auth.passwordChangeRequired = user.passwordChangeRequired
      if (['sms', 'password'].includes(user?.loginMethod)) this.state.auth.loginMethod = user.loginMethod
      this.save()
      return {
        authenticated: true,
        passwordChangeRequired: this.state.auth.passwordChangeRequired === true,
        defaultPasswordDetected: this.state.auth.passwordChangeRequired === true,
        passwordChangeRecommended: this.state.auth.passwordChangeRequired === true,
        contractUseBlocked: false,
        loginMethod: this.state.auth.loginMethod || null,
        user: safeUser(user),
        target: this.state.target.baseUrl,
        ...(this.connectionSummary() ? { connection: this.connectionSummary() } : {}),
      }
    } catch (error) {
      if (error.code === 'AUTH_SESSION_EXPIRED' || error.code === 'AUTH_REQUIRED') {
        this.state.auth = null
        this.state.selectedSubject = null
        this.save()
      }
      throw error
    }
  }

  async identityStatus() {
    this.requireAuth()
    const data = await this.request('/api/v3/u/auth/state')
    const localAuthState = Number(data?.localAuthState || 1)
    const globalAuthState = Number(data?.globalAuthState || 1)
    const authenticated = localAuthState === 3 || globalAuthState === 2
    const pending = !authenticated && (localAuthState === 2 || globalAuthState === 3)
    return {
      authenticated,
      pending,
      state: authenticated ? 'authenticated' : pending ? 'pending' : 'not_authenticated',
      localAuthState,
      globalAuthState,
      entryAvailable: Boolean(data?.authUrl),
      workflowBlocked: false,
      choices: authenticated
        ? []
        : [
            { id: pending ? 'resume_verification' : 'verify_now', available: true },
            { id: 'defer_and_prepare', available: true },
            { id: 'choose_authenticated_company', available: true },
          ],
      startMayRequireVerification: !authenticated,
    }
  }

  async identityStart({ nickname, idNumber, reAuth = false }) {
    this.requireAuth()
    const authUrl = await this.request('/api/v3/u/auth', {
      method: 'POST',
      retry: false,
      writeOutcomeUnknown: true,
      body: {
        nickname: nonEmpty(nickname, 'nickname'),
        idNumber: nonEmpty(idNumber, 'idNumber'),
        reAuth: Boolean(reAuth),
      },
    })
    const safeEntry = safeLaunchUrl(authUrl, new URL(this.state.target.baseUrl).origin, this.launchHosts)
    try {
      await this.openImpl(safeEntry.href)
    } catch (error) {
      throw new YhtError('The identity verification entry could not be opened on this device', {
        code: 'IDENTITY_ENTRY_OPEN_FAILED',
        details: [{ cause: error.message }],
      })
    }
    return { started: true, entryOpened: true, state: 'pending' }
  }

  async identityOpen() {
    this.requireAuth()
    const data = await this.request('/api/v3/u/auth/state')
    if (!data?.authUrl) throw new YhtError('No resumable identity verification entry is available', { code: 'IDENTITY_ENTRY_UNAVAILABLE' })
    const safeEntry = safeLaunchUrl(data.authUrl, new URL(this.state.target.baseUrl).origin, this.launchHosts)
    try {
      await this.openImpl(safeEntry.href)
    } catch (error) {
      throw new YhtError('The identity verification entry could not be opened on this device', {
        code: 'IDENTITY_ENTRY_OPEN_FAILED',
        details: [{ cause: error.message }],
      })
    }
    return { entryOpened: true, state: 'pending' }
  }

  async authLogout({ purge = false } = {}, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.authLogout({ purge }, { stateLockHeld: true }))
    let remoteLogout = 'not_attempted'
    if (this.state.auth?.token) {
      try {
        await this.request('/api/v3/u/logout', { method: 'POST', retry: false })
        remoteLogout = 'completed'
      } catch (error) {
        remoteLogout = 'failed_local_session_removed'
      }
    }
    if (bool(purge)) {
      const target = this.state.target
      const connection = this.state.connection
      this.state = { ...emptyState(), target, connection }
    } else {
      this.state.auth = null
      this.state.selectedSubject = null
      this.state.smsChallenge = null
    }
    this.save()
    return { authenticated: false, remoteLogout, purged: bool(purge) }
  }

  authPasswordOptions() {
    const auth = this.requireAuth()
    const detected = auth.passwordChangeRequired === true
    return {
      defaultPasswordDetected: detected,
      passwordChangeRecommended: detected,
      contractUseBlocked: false,
      promptRequired: detected,
      options: detected
        ? [
            { id: 'continue', available: true },
            { id: 'change_here', available: null, availability: 'checked_when_selected', protectedLocalInteraction: true },
            { id: 'platform', available: true, opensLocally: true },
          ]
        : [],
    }
  }

  async authCreateDefaultPasswordChangeChallenge() {
    const auth = this.requireAuth()
    if (auth.passwordChangeRequired !== true) {
      throw new YhtError('The current login was not detected as using the default password', {
        code: 'PASSWORD_CHANGE_NOT_RECOMMENDED',
        exitCode: 4,
      })
    }
    let data
    try {
      data = await this.request('/mgt/v1/u/default-password-change/challenge', {
        method: 'POST',
        retry: false,
        writeOutcomeUnknown: true,
      })
    } catch (error) {
      const missingRoute = error?.code === 'REMOTE_REQUEST_FAILED'
        && error?.details?.some((item) => Number(item?.httpStatus) === 404)
      if (!missingRoute) throw error
      throw new YhtError('Direct password change is not available on this Yihetong server. The account can continue to use the plugin, or the password can be changed on the Yihetong platform.', {
        code: 'PASSWORD_CHANGE_DIRECT_UNAVAILABLE',
        details: [{ alternatives: ['continue', 'platform'] }],
        exitCode: 4,
      })
    }
    if (!data?.challengeId || !/^\d{8}$/.test(String(data?.temporaryCode || ''))) {
      throw new YhtError('Default-password challenge response is invalid', { code: 'REMOTE_RESPONSE_INVALID' })
    }
    return {
      challengeId: String(data.challengeId),
      temporaryCode: String(data.temporaryCode),
      expiresInSeconds: Number(data.expiresInSeconds || 0),
    }
  }

  async authChangePassword({ challengeId, temporaryCode, password, confirmPassword }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) {
      return this.withStateLock(() => this.authChangePassword(
        { challengeId, temporaryCode, password, confirmPassword },
        { stateLockHeld: true },
      ))
    }
    this.requireAuth()
    await this.request('/mgt/v1/u/default-password-change', {
      method: 'PUT',
      retry: false,
      writeOutcomeUnknown: true,
      body: {
        challengeId: nonEmpty(challengeId, 'challenge id'),
        temporaryCode: nonEmpty(temporaryCode, 'temporary code'),
        password: nonEmpty(password, 'new password'),
        confirmPassword: nonEmpty(confirmPassword, 'confirmed password'),
      },
    })
    this.state.auth = null
    this.state.selectedSubject = null
    this.state.smsChallenge = null
    this.save()
    return { passwordChanged: true, reloginRequired: true }
  }

  async authPasswordPlatformOpen() {
    this.requireAuth()
    const targetOrigin = new URL(this.state.target.baseUrl).origin
    const resetEntry = safeLaunchUrl(new URL('/h5/#/pages/login/reset', targetOrigin), targetOrigin, this.launchHosts)
    try {
      await this.openImpl(resetEntry.href)
    } catch (error) {
      throw new YhtError('The Yihetong password page could not be opened on this device', {
        code: 'PASSWORD_PLATFORM_OPEN_FAILED',
        details: [{ cause: error.message }],
      })
    }
    return { opened: true, destination: 'yihetong_password_page' }
  }

  async subjectList() {
    const user = await this.request('/api/v3/u/info')
    const companies = []
    let pageNum = 1
    const pageSize = 100
    while (pageNum <= 100) {
      const data = await this.request('/api/company/v1', { query: { pageNum, pageSize } })
      companies.push(...pageRecords(data))
      const total = Number(data?.total ?? companies.length)
      if (companies.length >= total || pageRecords(data).length < pageSize) break
      pageNum += 1
    }
    const seen = new Set()
    return {
      selected: this.state.selectedSubject?.key || null,
      subjects: [
        {
          key: 'personal',
          type: 'personal',
          id: user?.id ?? null,
          name: user?.nickname || null,
          authentication: Boolean(user?.authentication),
        },
        ...companies.filter((item) => {
          const id = item.companyId ?? item.id
          if (id == null || seen.has(String(id))) return false
          seen.add(String(id))
          return true
        }).map((item) => ({
          key: `company:${item.companyId ?? item.id}`,
          type: 'company',
          id: item.companyId ?? item.id,
          name: item.alias || item.companyName || null,
          authentication: Boolean(item.authentication),
          quotaHint: item.companyMealCount ?? null,
        })),
      ],
    }
  }

  async subjectSelect({ subject }, { locksHeld = false } = {}) {
    if (!locksHeld) {
      return this.withStateLock(async () => {
        if (!this.requireAuth().userId) await this.authStatus(undefined, { stateLockHeld: true })
        return withExclusiveLock(this.startLockPath(), () => this.subjectSelect({ subject }, { locksHeld: true }))
      })
    }
    const selected = subjectFromKey(subject)
    const data = await this.request('/api/v3/u/switch-identities', {
      method: 'PUT',
      retry: false,
      body: { identityType: selected.identityType, companyId: selected.companyId },
    })
    if (Number(data?.identityType ?? selected.identityType) !== selected.identityType
      || (selected.identityType === 1 && String(data?.companyId).trim() !== String(selected.companyId))) {
      throw new YhtError('Server did not confirm the requested signing subject', { code: 'SUBJECT_SELECTION_MISMATCH' })
    }
    this.state.selectedSubject = { ...selected, selectedAt: new Date().toISOString() }
    if (this.state.auth) this.state.auth.userId = data?.id ?? this.state.auth.userId
    this.save()
    return { selected: selected.key, user: safeUser(data) }
  }

  async connectionProbe() {
    const startedAt = Date.now()
    const commercial = await this.request('/api/v2/system/license/status', { auth: false })
    return {
      reachable: true,
      apiBaseUrl: this.configuredBaseUrl,
      latencyMs: Date.now() - startedAt,
      authorizationState: commercial?.authorization?.state || commercial?.status || null,
      signingCreationAllowed: commercial?.authorization?.signingCreationAllowed === true,
    }
  }

  async quotaShow(_input, { locksHeld = false } = {}) {
    if (!locksHeld) {
      return this.withStateLock(() => withExclusiveLock(this.startLockPath(), () => this.quotaShow(undefined, { locksHeld: true })))
    }
    this.requireAuth()
    const selected = this.state.selectedSubject
    if (!selected) throw new YhtError('Select a signing subject first', { code: 'SUBJECT_REQUIRED' })
    const [commercial, meal, readiness, brand, clientConfig] = await Promise.all([
      this.request('/api/v2/system/license/status', { auth: false }),
      this.request('/api/meal/v1/surplus'),
      this.request('/api/v1/brand-config/license-status'),
      this.request('/api/v1/brand-config/active').catch(() => null),
      this.request('/api/v1/client-config').catch(() => null),
    ])
    const signingCreationAllowed = commercial?.authorization?.signingCreationAllowed === true
    const mealSelectedAvailable = selected.identityType === 1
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
    const officialContractShares = {
      status: 'available',
      selectedAvailable,
      personal: Number(meal?.personalMealCount || 0),
      company: Number(meal?.companyMealCount || 0),
    }
    const signingService = {
      configured: Boolean(readiness?.configured),
      openPlatformAvailable: Boolean(readiness?.openPlatformAvailable),
      startContractAllowed: Boolean(readiness?.startContractAllowed),
      reasonCode: readiness?.reasonCode || null,
      reasonText: readiness?.reasonText || null,
      subjectType: readiness?.subjectType || null,
      subjectId: readiness?.subjectId ?? null,
      quotaSource: readinessQuota !== null && Number.isFinite(readinessQuota) ? 'signing_readiness' : 'meal_surplus',
    }
    const targetOrigin = new URL(this.state.target.baseUrl).origin
    const configuredEntries = [
      {
        id: 'mini_program_recharge',
        label: '小程序充值',
        type: 'configured_qr',
        target: optionalConfiguredLaunchUrl(brand?.websiteMiniProgramQrCode, targetOrigin, this.launchHosts),
      },
      {
        id: 'h5_recharge',
        label: 'H5充值',
        type: 'configured_url',
        target: optionalConfiguredLaunchUrl(brand?.websiteH5Url, targetOrigin, this.launchHosts),
      },
      {
        id: 'user_portal_recharge',
        label: '用户端充值',
        type: 'configured_url',
        target: optionalConfiguredLaunchUrl(brand?.websiteUserUrl, targetOrigin, this.launchHosts),
      },
    ]
    const commercialPortal = clientConfig?.officialCommercialPortal
    const commercialPortalTarget = commercialPortal?.enabled === true
      ? optionalConfiguredLaunchUrl(commercialPortal.url, targetOrigin, this.launchHosts)
      : null
    const platformTarget = [
      commercial?.authorization?.commercialPlatformUrl,
      brand?.websiteOpenPlatformUrl,
      commercialPortal?.url,
    ].map((value) => optionalConfiguredLaunchUrl(value, targetOrigin, this.launchHosts)).find(Boolean) || null
    const openIntelligentPlatform = platformTarget
      ? { label: '开放智能平台', url: platformTarget.href }
      : null
    const quotaRecoveryOptions = [
      ...(commercialPortalTarget ? [{
        id: 'contract_redemption_code',
        label: '合同兑换码',
        type: 'one_time_portal',
        target: commercialPortalTarget.href,
      }] : []),
      ...configuredEntries
        .filter((entry) => entry.target)
        .map((entry) => ({ ...entry, target: entry.target.href })),
    ]
    const quotaRecovery = {
      required: selectedAvailable <= 0 || readiness?.reasonCode === 'CONTRACT_QUOTA_INSUFFICIENT',
      message: CONTRACT_QUOTA_INSUFFICIENT_MESSAGE,
      options: quotaRecoveryOptions,
      platform: openIntelligentPlatform,
    }
    return {
      subject: selected.key,
      productAuthorization,
      privateDeploymentPlatformQuota: {
        status: 'unsupported',
        available: null,
        reasonCode: 'ORDINARY_USER_API_UNAVAILABLE',
      },
      officialContractShares,
      signingService,
      commercialAuthorization: productAuthorization,
      contractQuota: { available: selectedAvailable, personal: officialContractShares.personal, company: officialContractShares.company },
      signingReadiness: signingService,
      quotaRecovery,
      openIntelligentPlatform,
    }
  }

  async quotaRecoveryOpen({ option } = {}, { locksHeld = false } = {}) {
    if (!locksHeld) {
      return this.withStateLock(() => withExclusiveLock(
        this.startLockPath(),
        () => this.quotaRecoveryOpen({ option }, { locksHeld: true }),
      ))
    }
    const optionId = nonEmpty(option, 'quota recovery option')
    const gates = await this.quotaShow(undefined, { locksHeld: true })
    if (gates.contractQuota.available > 0) {
      throw new YhtError('当前合同额度已可用，请返回后重试发起签署。', { code: 'CONTRACT_QUOTA_AVAILABLE' })
    }
    const selected = optionId === 'open_intelligent_platform' && gates.openIntelligentPlatform
      ? { id: optionId, label: gates.openIntelligentPlatform.label, target: gates.openIntelligentPlatform.url }
      : gates.quotaRecovery.options.find((entry) => entry.id === optionId)
    if (!selected) {
      throw new YhtError('该补充额度入口未配置或不在当前连接 Profile 白名单中。', {
        code: 'QUOTA_RECOVERY_OPTION_UNAVAILABLE',
      })
    }
    let launchUrl = selected.target
    if (selected.id === 'contract_redemption_code') {
      const issued = await this.request('/api/v1/commercial-portal/sso-code', {
        method: 'POST',
        retry: false,
        body: {},
      })
      launchUrl = issued?.launchUrl
    }
    const safeEntry = safeLaunchUrl(launchUrl, new URL(this.state.target.baseUrl).origin, this.launchHosts)
    await this.openImpl(safeEntry.href)
    return { option: selected.id, label: selected.label, status: 'opened' }
  }

  async templateList({ pageNum = 1, pageSize = 20, name, categoryId } = {}) {
    const data = await this.request('/api/v1/contract/template', { query: { pageNum, pageSize, name, categoryId } })
    return {
      total: Number(data?.total ?? pageRecords(data).length),
      records: pageRecords(data).map((item) => ({
        id: item.id === undefined || item.id === null ? null : String(item.id),
        name: item.name,
        description: item.description || null,
        categoryName: item.categoryName || null,
        enabled: item.enableState !== false,
      })),
    }
  }

  async fileUpload({ filePath }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.fileUpload({ filePath }, { stateLockHeld: true }))
    this.requireAuth()
    const resolved = path.resolve(nonEmpty(filePath, 'file path'))
    if (!this.uploadRoots.length) {
      throw new YhtError('This connection Profile has no approved upload directory', { code: 'UPLOAD_ROOT_REQUIRED' })
    }
    if (!this.uploadRoots.some((root) => pathWithin(resolved, root))) {
      throw new YhtError('The selected file is outside this connection Profile upload directories', { code: 'FILE_UPLOAD_NOT_ALLOWED' })
    }
    let stats
    try {
      stats = statSync(resolved)
    } catch (error) {
      throw new YhtError('Upload file is unreadable', { code: 'FILE_READ_FAILED', details: [error.message] })
    }
    if (!stats.isFile() || stats.size <= 0 || stats.size > CONTRACT_MAX_UPLOAD_BYTES) {
      throw new YhtError('Upload must be a non-empty file no larger than 20 MiB', { code: 'FILE_SIZE_INVALID' })
    }
    const extension = path.extname(resolved).toLowerCase()
    if (!CONTRACT_ALLOWED_EXTENSIONS.has(extension)) {
      throw new YhtError(`Unsupported contract file extension: ${extension || '<none>'}`, { code: 'FILE_TYPE_UNSUPPORTED' })
    }
    const form = new FormData()
    form.append('file', await openAsBlob(resolved), path.basename(resolved))
    const url = await this.request('/api/upload/v1/oss', { method: 'POST', retry: false, writeOutcomeUnknown: true, form })
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
      throw new YhtError('Upload response has no valid file URL', { code: 'REMOTE_RESPONSE_INVALID' })
    }
    const uploadId = `upl_${randomUUID()}`
    const record = {
      id: uploadId,
      name: path.basename(resolved),
      size: stats.size,
      sha256: await sha256File(resolved),
      url,
      sourcePath: resolved,
      uploadedAt: new Date().toISOString(),
    }
    this.state.uploads[uploadId] = record
    this.save()
    return { uploadId, name: record.name, bytes: record.size, sha256: record.sha256 }
  }

  async fileUploadBuffer({ name, bytes, mimeType = 'application/octet-stream' }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.fileUploadBuffer({ name, bytes, mimeType }, { stateLockHeld: true }))
    this.requireAuth()
    const safeName = path.basename(nonEmpty(name, 'file name'))
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
    if (buffer.length <= 0 || buffer.length > CONTRACT_MAX_UPLOAD_BYTES) {
      throw new YhtError('Upload must be a non-empty file no larger than 20 MiB', { code: 'FILE_SIZE_INVALID' })
    }
    const extension = path.extname(safeName).toLowerCase()
    if (!CONTRACT_ALLOWED_EXTENSIONS.has(extension)) {
      throw new YhtError(`Unsupported contract file extension: ${extension || '<none>'}`, { code: 'FILE_TYPE_UNSUPPORTED' })
    }
    const form = new FormData()
    form.append('file', new Blob([buffer], { type: mimeType }), safeName)
    const url = await this.request('/api/upload/v1/oss', { method: 'POST', retry: false, writeOutcomeUnknown: true, form })
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
      throw new YhtError('Upload response has no valid file URL', { code: 'REMOTE_RESPONSE_INVALID' })
    }
    const uploadId = `upl_${randomUUID()}`
    const record = {
      id: uploadId,
      name: safeName,
      size: buffer.length,
      sha256: sha256(buffer),
      url,
      sourceBytes: buffer,
      mimeType,
      uploadedAt: new Date().toISOString(),
    }
    this.state.uploads[uploadId] = record
    this.save()
    return { uploadId, name: record.name, bytes: record.size, sha256: record.sha256 }
  }

  async draftCreate({
    draftId,
    mode = 'file',
    businessNo,
    name,
    endTime,
    subject,
    uploadId,
    templateId,
    requireVideo = false,
  }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) {
      return this.withStateLock(() => this.draftCreate({
        draftId, mode, businessNo, name, endTime, subject, uploadId, templateId, requireVideo,
      }, { stateLockHeld: true }))
    }
    this.requireAuth()
    this.requireOwner()
    if (!['file', 'template'].includes(mode)) throw new YhtError('Draft mode must be file or template', { code: 'INPUT_INVALID' })
    const id = draftId ? nonEmpty(draftId, 'draft id') : `draft_${randomUUID()}`
    if (this.state.drafts[id]) throw new YhtError('Draft id already exists', { code: 'DRAFT_EXISTS' })
    const deadline = nonEmpty(endTime, 'end time')
    if (!Number.isFinite(Date.parse(deadline)) || Date.parse(deadline) <= Date.now()) {
      throw new YhtError('Draft end time must be a future ISO date-time', { code: 'END_TIME_INVALID' })
    }
    const subjectKey = subject || this.state.selectedSubject?.key
    subjectFromKey(subjectKey)
    const draft = {
      id,
      version: 1,
      mode,
      externalBusinessNo: nonEmpty(businessNo, 'external business number'),
      name: nonEmpty(name, 'contract name'),
      endTime: deadline,
      subject: subjectKey,
      requireVideo: bool(requireVideo),
      signers: [],
      components: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    if (mode === 'file') {
      const upload = this.state.uploads[nonEmpty(uploadId, 'upload id')]
      if (!upload) throw new YhtError('Upload id does not exist in this state file', { code: 'UPLOAD_NOT_FOUND' })
      draft.uploadId = upload.id
    } else {
      const idValue = positiveInteger(templateId, 'template id')
      const template = await this.request(`/api/v1/contract/template/${idValue}`)
      draft.templateId = idValue
      draft.templateName = template?.name || null
      draft.templateSourceName = template?.fileName || template?.name || null
      draft.templateSourceUrl = template?.pdfUrl || template?.fileUrl || null
      draft.signers = (template?.signers || []).map((item) => ({
        id: item.id ?? null,
        signerType: item.signerType,
        signerFlag: item.signerFlag,
        signerBoxColor: item.signerBoxColor,
        ctSignerId: item.ctSignerId,
        person: null,
        company: null,
        requireVideo: false,
      }))
      draft.components = (template?.components || []).map((item) => ({
        id: item.id ?? null,
        name: item.name ?? null,
        componentType: item.componentType,
        ctSignerId: item.ctSignerId,
        required: Boolean(item.required),
        positionX: item.positionX,
        positionY: item.positionY,
        pageNum: item.pageNum,
        width: item.width,
        height: item.height,
        pageWidth: item.pageWidth,
        pageHeight: item.pageHeight,
        fieldKey: item.fieldKey ?? null,
        parentFieldKey: item.parentFieldKey ?? null,
        componentOptions: item.componentOptions ?? null,
        value: '',
      }))
    }
    this.state.drafts[id] = draft
    this.save()
    return this.safeDraft(draft)
  }

  safeDraft(draft) {
    return {
      id: draft.id,
      version: draft.version,
      mode: draft.mode,
      externalBusinessNo: draft.externalBusinessNo,
      name: draft.name,
      endTime: draft.endTime,
      subject: draft.subject,
      requireVideo: draft.requireVideo,
      source: draft.mode === 'file'
        ? { uploadId: draft.uploadId, name: this.state.uploads[draft.uploadId]?.name || null }
        : { templateId: draft.templateId, templateName: draft.templateName },
      signerCount: draft.signers.length,
      signers: draft.signers.map(safeParticipant),
      componentCount: draft.components.length,
      configuredComponentCount: draft.components.filter((item) => String(item.value || '').length > 0).length,
      fields: draft.components.map(safeComponent),
    }
  }

  getDraft(draftId) {
    const draft = this.state.drafts[nonEmpty(draftId, 'draft id')]
    if (!draft) throw new YhtError('Draft was not found', { code: 'DRAFT_NOT_FOUND' })
    return draft
  }

  async draftShow({ draftId }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.draftShow({ draftId }, { stateLockHeld: true }))
    return this.safeDraft(this.getDraft(draftId))
  }

  async draftContentOpen({ draftId }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.draftContentOpen({ draftId }, { stateLockHeld: true }))
    const draft = this.getDraft(draftId)
    let resource
    let memoryDocument
    let sourceName
    let sourceSha256 = null
    if (draft.mode === 'file') {
      const upload = this.state.uploads[draft.uploadId]
      if (!upload?.sourcePath && !upload?.sourceBytes) {
        throw new YhtError('The original local source is unavailable; upload the file again before review', { code: 'CONTENT_SOURCE_UNAVAILABLE' })
      }
      let bytes = upload.sourceBytes
      if (!bytes) {
        try {
          bytes = readFileSync(upload.sourcePath)
        } catch (error) {
          throw new YhtError('The original local source cannot be opened', { code: 'CONTENT_SOURCE_UNAVAILABLE', details: [error.message] })
        }
      }
      if (!Buffer.isBuffer(bytes)) bytes = Buffer.from(bytes)
      if (sha256(bytes) !== upload.sha256) {
        throw new YhtError('The local source changed after upload; upload it again', { code: 'CONTENT_SOURCE_CHANGED' })
      }
      sourceName = upload.name
      sourceSha256 = upload.sha256
      if (upload.sourcePath) resource = pathToFileURL(upload.sourcePath).href
      else memoryDocument = { bytes, name: upload.name, mimeType: upload.mimeType }
    } else {
      if (!draft.templateSourceUrl) {
        throw new YhtError('The selected template has no reviewable source', { code: 'CONTENT_SOURCE_UNAVAILABLE' })
      }
      resource = safeLaunchUrl(draft.templateSourceUrl, new URL(this.state.target.baseUrl).origin, this.launchHosts).href
      sourceName = draft.templateSourceName || draft.templateName || null
    }
    try {
      if (memoryDocument) await openMemoryDocument(memoryDocument.bytes, memoryDocument.name, memoryDocument.mimeType, this.openImpl)
      else await this.openImpl(resource)
    } catch (error) {
      throw new YhtError('The contract content could not be opened on this device', { code: 'CONTENT_OPEN_FAILED', details: [error.message] })
    }
    draft.contentReview = {
      draftVersion: draft.version,
      openedAt: new Date().toISOString(),
      ownerUserId: this.requireOwner().userId,
      sourceSha256,
      sourceReferenceHash: sha256(resource || `memory:${sourceSha256}`),
    }
    this.save()
    return {
      draftId: draft.id,
      opened: true,
      sourceType: draft.mode,
      sourceName,
      sourceSha256,
      reviewRecorded: true,
    }
  }

  async participantSet({ draftId, type, name, mobile, agentName, slot, ctSignerId, requireVideo = false }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) {
      return this.withStateLock(() => this.participantSet({
        draftId, type, name, mobile, agentName, slot, ctSignerId, requireVideo,
      }, { stateLockHeld: true }))
    }
    this.requireAuth()
    const draft = this.getDraft(draftId)
    if (!['personal', 'company'].includes(type)) throw new YhtError('Participant type must be personal or company', { code: 'INPUT_INVALID' })
    const participant = type === 'personal'
      ? { person: { name: nonEmpty(name, 'person name'), mobile: nonEmpty(mobile, 'person mobile') }, company: null }
      : { person: null, company: { name: nonEmpty(name, 'company name'), agentName: nonEmpty(agentName, 'agent name'), agentMobile: nonEmpty(mobile, 'agent mobile') } }
    if (draft.mode === 'file') {
      if (slot !== undefined || ctSignerId !== undefined) throw new YhtError('File drafts do not accept template signer locators', { code: 'SIGNER_LOCATOR_INVALID' })
      draft.signers.push({ type: type === 'personal' ? 0 : 1, ...participant, requireVideo: bool(requireVideo) })
    } else {
      if (Boolean(slot) === (ctSignerId !== undefined && ctSignerId !== null && ctSignerId !== '')) {
        throw new YhtError('Specify exactly one template signer locator: slot or ctSignerId', { code: 'SIGNER_LOCATOR_INVALID' })
      }
      const numericSlot = ctSignerId === undefined ? null : positiveInteger(ctSignerId, 'template signer id')
      const signer = draft.signers.find((item) => numericSlot != null
        ? String(item.ctSignerId).trim() === numericSlot
        : item.signerFlag === slot)
      if (!signer) throw new YhtError('Template signer slot was not found', { code: 'SIGNER_SLOT_NOT_FOUND' })
      const expected = Number(signer.signerType) === 1 ? 'personal' : 'company'
      if (expected !== type) throw new YhtError(`Template signer slot requires ${expected}`, { code: 'SIGNER_TYPE_MISMATCH' })
      Object.assign(signer, participant, { requireVideo: bool(requireVideo) })
    }
    draft.version += 1
    draft.updatedAt = new Date().toISOString()
    this.save()
    return this.safeDraft(draft)
  }

  async draftFieldSet({ draftId, fieldKey, componentId, value }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) {
      return this.withStateLock(() => this.draftFieldSet({ draftId, fieldKey, componentId, value }, { stateLockHeld: true }))
    }
    this.requireAuth()
    const draft = this.getDraft(draftId)
    if (draft.mode !== 'template') throw new YhtError('Fields only apply to template drafts', { code: 'DRAFT_MODE_INVALID' })
    if (Boolean(fieldKey) === (componentId !== undefined && componentId !== null && componentId !== '')) {
      throw new YhtError('Specify exactly one template field locator: fieldKey or componentId', { code: 'FIELD_LOCATOR_INVALID' })
    }
    const normalizedValue = value === undefined || value === null ? '' : String(value)
    const numericId = componentId === undefined ? null : positiveInteger(componentId, 'component id')
    const matched = draft.components.filter((item) => numericId != null
      ? String(item.id).trim() === numericId
      : item.fieldKey === fieldKey)
    if (!matched.length) throw new YhtError('Template field was not found', { code: 'TEMPLATE_FIELD_NOT_FOUND' })
    for (const component of matched) component.value = normalizedValue
    draft.version += 1
    draft.updatedAt = new Date().toISOString()
    this.save()
    const contentOpened = draft.contentReview?.draftVersion === draft.version
      && this.normalizeOwnerId(draft.contentReview?.ownerUserId) === this.requireOwner().userId
    return {
      draftId: draft.id,
      fieldKey: fieldKey || matched[0].fieldKey || null,
      componentIds: matched.map((item) => item.id),
      configured: normalizedValue.length > 0,
      valueSha256: normalizedValue ? sha256(normalizedValue) : null,
    }
  }

  draftSourceSha256(draft) {
    if (draft.mode === 'file') return this.state.uploads[draft.uploadId]?.sha256 || null
    return draft.templateSourceUrl ? sha256(draft.templateSourceUrl) : null
  }

  async draftReviewDecision({ draftId, decision }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.draftReviewDecision({ draftId, decision }, { stateLockHeld: true }))
    if (!['reviewed', 'skipped'].includes(decision)) {
      throw new YhtError('Review decision must be reviewed or skipped', { code: 'INPUT_INVALID' })
    }
    const draft = this.getDraft(draftId)
    const sourceSha256 = this.draftSourceSha256(draft)
    if (!sourceSha256) throw new YhtError('The current contract source has no stable digest', { code: 'CONTENT_SOURCE_UNAVAILABLE' })
    draft.agentReview = {
      decision,
      draftVersion: draft.version,
      sourceSha256,
      ownerUserId: this.requireOwner().userId,
      decidedAt: new Date().toISOString(),
    }
    this.save()
    return { draftId: draft.id, decision, sourceSha256, valid: true }
  }

  currentReviewDecision(draft) {
    const review = draft.agentReview
    const valid = Boolean(review
      && review.draftVersion === draft.version
      && review.sourceSha256 === this.draftSourceSha256(draft)
      && this.normalizeOwnerId(review.ownerUserId) === this.requireOwner().userId)
    return {
      required: true,
      valid,
      decision: valid ? review.decision : null,
      sourceSha256: this.draftSourceSha256(draft),
    }
  }

  serializeEndTime(endTime) {
    const date = new Date(endTime)
    if (!Number.isFinite(date.getTime())) {
      throw new YhtError('Draft end time must still be in the future', { code: 'END_TIME_INVALID' })
    }
    const beijing = new Date(date.getTime() + 8 * 60 * 60 * 1000)
    const pad = (number) => String(number).padStart(2, '0')
    return `${beijing.getUTCFullYear()}-${pad(beijing.getUTCMonth() + 1)}-${pad(beijing.getUTCDate())} ${pad(beijing.getUTCHours())}:${pad(beijing.getUTCMinutes())}:${pad(beijing.getUTCSeconds())}`
  }

  buildPayload(draft) {
    if (!Number.isFinite(Date.parse(draft.endTime)) || Date.parse(draft.endTime) <= Date.now()) {
      throw new YhtError('Draft end time must still be in the future', { code: 'END_TIME_INVALID' })
    }
    if (!draft.signers.length) throw new YhtError('At least one participant is required', { code: 'PARTICIPANT_REQUIRED' })
    for (const signer of draft.signers) {
      if ((signer.type === 0 || signer.signerType === 1) && (!signer.person?.name || !signer.person?.mobile)) {
        throw new YhtError(`Personal signer ${signer.signerFlag || ''} is incomplete`, { code: 'PARTICIPANT_INCOMPLETE' })
      }
      if ((signer.type === 1 || signer.signerType === 2) && (!signer.company?.name || !signer.company?.agentName || !signer.company?.agentMobile)) {
        throw new YhtError(`Company signer ${signer.signerFlag || ''} is incomplete`, { code: 'PARTICIPANT_INCOMPLETE' })
      }
    }
    const unsupported = draft.components.filter((item) => !componentCapabilities(item).supported)
    if (unsupported.length) {
      throw new YhtError('This template contains image or identity-card components that the first CLI/MCP release cannot safely populate', {
        code: 'TEMPLATE_COMPONENT_UNSUPPORTED',
        details: unsupported.map((item) => ({ id: item.id, name: item.name || null, componentType: item.componentType })),
      })
    }
    if (draft.mode === 'file') {
      const upload = this.state.uploads[draft.uploadId]
      if (!upload?.url) throw new YhtError('Draft upload is unavailable', { code: 'UPLOAD_NOT_FOUND' })
      return {
        name: draft.name,
        signers: draft.signers,
        endTime: this.serializeEndTime(draft.endTime),
        url: upload.url,
        fileSize: upload.size,
        recordNo: draft.externalBusinessNo,
        requireVideo: draft.requireVideo,
        notifySigners: false,
      }
    }
    const missing = draft.components.filter((item) => {
      const capabilities = componentCapabilities(item)
      return item.required && !capabilities.systemGenerated && !capabilities.hasDefault && !String(item.value || '').trim()
    })
    if (missing.length) {
      throw new YhtError('Required template fields are incomplete', {
        code: 'TEMPLATE_FIELDS_INCOMPLETE',
        details: missing.map((item) => ({ id: item.id, fieldKey: item.fieldKey || null, name: item.name || null })),
      })
    }
    return {
      ctId: draft.templateId,
      endTime: this.serializeEndTime(draft.endTime),
      name: draft.name,
      signers: draft.signers,
      components: draft.components,
      requireVideo: draft.requireVideo,
      notifySigners: false,
    }
  }

  requestIdentity(draft, payload) {
    const owner = this.requireOwner()
    return {
      target: this.state.target?.baseUrl,
      userId: owner.userId,
      subject: draft.subject,
      externalBusinessNo: draft.externalBusinessNo,
      payload,
    }
  }

  requestHashFor(draft, payload = this.buildPayload(draft)) {
    return sha256Object(this.requestIdentity(draft, payload))
  }

  ledgerKeyFor(draft) {
    const owner = this.requireOwner()
    return sha256(`${this.state.target.baseUrl}|${owner.userId}|${draft.subject}|${draft.externalBusinessNo}`)
  }

  async draftPreview({ draftId }, { locksHeld = false } = {}) {
    if (!locksHeld) {
      return this.withStateLock(() => withExclusiveLock(
        this.startLockPath(),
        () => this.draftPreview({ draftId }, { locksHeld: true }),
      ))
    }
    const subject = this.getDraft(draftId).subject
    await this.subjectSelect({ subject }, { locksHeld: true })
    const draft = this.getDraft(draftId)
    const payload = this.buildPayload(draft)
    const gates = await this.quotaShow(undefined, { locksHeld: true })
    const requestHash = this.requestHashFor(draft, payload)
    draft.lastPreview = {
      requestHash,
      ownerUserId: this.requireOwner().userId,
      subject: draft.subject,
      at: new Date().toISOString(),
    }
    this.save()
    const upload = draft.mode === 'file' ? this.state.uploads[draft.uploadId] : null
    const contentOpened = draft.contentReview?.draftVersion === draft.version
      && this.normalizeOwnerId(draft.contentReview?.ownerUserId) === this.requireOwner().userId
    const agentReview = this.currentReviewDecision(draft)
    return {
      ...this.safeDraft(draft),
      participants: draft.signers.map(safeParticipant),
      requestHash,
      previewType: 'metadata',
      contentReview: {
        required: true,
        completed: contentOpened,
        renderAvailable: Boolean(upload?.sourcePath || draft.templateSourceUrl),
        sourceName: upload?.name || draft.templateName || null,
        sourceSha256: upload?.sha256 || null,
        instruction: contentOpened
          ? 'The current source was opened on this device. Human confirmation is still required before start.'
          : 'Open and review the actual source document before confirming start.',
      },
      agentReview,
      gates,
      startAllowed: gates.commercialAuthorization.signingCreationAllowed
        && gates.contractQuota.available > 0
        && gates.signingReadiness.startContractAllowed
        && agentReview.valid,
      confirmationRequired: true,
    }
  }

  async contractStart({ draftId, confirm = false, contentReviewed = false }, { locksHeld = false } = {}) {
    if (confirm !== true) throw new YhtError('Review the draft preview, then pass explicit confirmation', { code: 'CONFIRMATION_REQUIRED' })
    if (contentReviewed !== true) throw new YhtError('Open and review the actual contract content, then confirm contentReviewed explicitly', { code: 'CONTENT_REVIEW_REQUIRED' })
    if (!locksHeld) {
      return this.withStateLock(async () => {
        if (!this.requireAuth().userId) await this.authStatus(undefined, { stateLockHeld: true })
        return withExclusiveLock(
          this.startLockPath(),
          () => this.contractStart({ draftId, confirm, contentReviewed }, { locksHeld: true }),
        )
      })
    }
    this.requireAuth()
    const draft = this.getDraft(draftId)
    if (draft.contentReview?.draftVersion !== draft.version
      || this.normalizeOwnerId(draft.contentReview?.ownerUserId) !== this.requireOwner().userId) {
      throw new YhtError('Open the current contract content before confirming start', { code: 'CONTENT_OPEN_REQUIRED' })
    }
    if (!this.currentReviewDecision(draft).valid) {
      throw new YhtError('Choose contract review or explicitly skip it for the current source before start', {
        code: 'CONTRACT_REVIEW_DECISION_REQUIRED',
      })
    }
    const payload = this.buildPayload(draft)
    const requestHash = this.requestHashFor(draft, payload)
      if (draft.lastPreview?.requestHash !== requestHash) {
        throw new YhtError('Draft changed after preview; run preview again', { code: 'PREVIEW_REQUIRED' })
      }
      if (this.normalizeOwnerId(draft.lastPreview?.ownerUserId) !== this.requireOwner().userId || draft.lastPreview?.subject !== draft.subject) {
        throw new YhtError('Preview identity no longer matches this account and subject', { code: 'PREVIEW_REQUIRED' })
      }
      const ledgerKey = this.ledgerKeyFor(draft)
      const legacyLedgerKey = `${this.state.target.baseUrl}|${draft.externalBusinessNo}`
      if (this.state.idempotency[legacyLedgerKey]) {
        throw new YhtError('Legacy idempotency state is not account/subject bound; inspect it manually and use a new or explicitly purged state file', {
          code: 'IDEMPOTENCY_STATE_LEGACY',
          details: [{ externalBusinessNo: draft.externalBusinessNo }],
        })
      }
      const existing = this.state.idempotency[ledgerKey]
      if (existing) {
        if (existing.requestHash !== requestHash) throw new YhtError('Business number is already bound to a different request', { code: 'IDEMPOTENCY_CONFLICT' })
        if (existing.status === 'completed') {
          const entry = this.state.signingEntries[String(existing.contractId)]
          return {
            contractId: existing.contractId,
            externalBusinessNo: draft.externalBusinessNo,
            requestHash,
            replayed: true,
            nextActions: {
              directSign: entry?.url ? { status: 'available' } : { status: entry?.status || 'check_required' },
              signingSms: { status: 'check_required' },
              pc: { status: 'check_required' },
              h5: { status: 'check_required' },
              miniProgram: { status: 'check_required' },
            },
            handoffId: `contract:${existing.contractId}`,
          }
        }
        if (['pending', 'unknown'].includes(existing.status)) {
          throw new YhtError('The previous start outcome is unknown; inspect contract list before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
            details: [{ externalBusinessNo: draft.externalBusinessNo, requestHash }],
          })
        }
      }
      await this.subjectSelect({ subject: draft.subject }, { locksHeld: true })
      const gates = await this.quotaShow(undefined, { locksHeld: true })
      if (!gates.commercialAuthorization.signingCreationAllowed) {
        throw new YhtError('当前客户实例未获得正式签署授权，请前往开放智能平台完成授权后重试。', {
          code: 'COMMERCIAL_AUTHORIZATION_REQUIRED',
          exitCode: 4,
          details: [{ openIntelligentPlatform: gates.openIntelligentPlatform }],
        })
      }
      if (!gates.signingReadiness.configured || !gates.signingReadiness.openPlatformAvailable) {
        throw new YhtError(gates.signingReadiness.reasonText || '当前客户实例的签署应用未配置或未完成授权，请前往开放智能平台处理后重试。', {
          code: 'SIGNING_PROVIDER_UNAVAILABLE',
          exitCode: 4,
          details: [{ reasonCode: gates.signingReadiness.reasonCode, openIntelligentPlatform: gates.openIntelligentPlatform }],
        })
      }
      if (gates.contractQuota.available <= 0 || gates.signingReadiness.reasonCode === 'CONTRACT_QUOTA_INSUFFICIENT') {
        throw new YhtError(CONTRACT_QUOTA_INSUFFICIENT_MESSAGE, {
          code: 'CONTRACT_QUOTA_INSUFFICIENT',
          exitCode: 4,
          details: [{ quotaRecovery: gates.quotaRecovery, openIntelligentPlatform: gates.openIntelligentPlatform }],
        })
      }
      if (!gates.signingReadiness.startContractAllowed) {
        const code = KNOWN_REMOTE_CODES.has(gates.signingReadiness.reasonCode)
          ? gates.signingReadiness.reasonCode
          : 'SIGNING_PROVIDER_UNAVAILABLE'
        throw new YhtError(gates.signingReadiness.reasonText || 'Signing provider is not ready', { code, exitCode: 4 })
      }
      await this.subjectSelect({ subject: draft.subject }, { locksHeld: true })
      this.state.idempotency[ledgerKey] = {
        externalBusinessNoHash: sha256(draft.externalBusinessNo),
        requestHash,
        ownerUserId: this.requireOwner().userId,
        subject: draft.subject,
        status: 'pending',
        startedAt: new Date().toISOString(),
      }
      this.save()
      try {
        const data = await this.request(draft.mode === 'file' ? '/api/v5/contract' : '/api/v5/contract/create-by-template', {
          method: 'POST',
          retry: false,
          writeOutcomeUnknown: true,
          body: payload,
        })
        if (data?.status === false) throw new YhtError(data.reason || 'Contract creation failed', { code: 'CONTRACT_START_FAILED' })
        if (data?.id === undefined || data?.id === null) {
          throw new YhtError('Contract start response has no contract id; inspect before retrying', { code: 'WRITE_OUTCOME_UNKNOWN' })
        }
        const contractId = positiveInteger(data.id, 'contract id')
        this.state.idempotency[ledgerKey] = {
          ...this.state.idempotency[ledgerKey],
          status: 'completed',
          contractId,
          completedAt: new Date().toISOString(),
        }
        let signingEntry = { status: 'unavailable' }
        const returnedSignUrl = typeof data?.signUrl === 'string' && data.signUrl.trim()
          ? data.signUrl
          : this.findCurrentSigningUrl(data)
        if (Boolean(data?.isSigner) && returnedSignUrl) {
          try {
            const safeEntry = safeLaunchUrl(returnedSignUrl, new URL(this.state.target.baseUrl).origin, this.launchHosts)
            this.state.signingEntries[String(contractId)] = {
              url: safeEntry.href,
              ownerUserId: this.requireOwner().userId,
              status: 'available',
              capturedAt: new Date().toISOString(),
            }
            signingEntry = { status: 'available' }
          } catch (error) {
            this.state.signingEntries[String(contractId)] = {
              ownerUserId: this.requireOwner().userId,
              status: 'unavailable',
              reasonCode: error.code || 'EXTERNAL_ENTRY_INVALID',
              capturedAt: new Date().toISOString(),
            }
            signingEntry = { status: 'unavailable', reasonCode: error.code || 'EXTERNAL_ENTRY_INVALID' }
          }
        }
        this.save()
        return {
          contractId,
          externalBusinessNo: draft.externalBusinessNo,
          requestHash,
          replayed: false,
          isSigner: Boolean(data?.isSigner),
          nextActions: {
            directSign: signingEntry.status === 'available' ? { status: 'available' } : { status: 'check_required' },
            signingSms: { status: 'check_required' },
            pc: { status: 'check_required' },
            h5: { status: 'check_required' },
            miniProgram: { status: 'check_required' },
          },
          handoffId: `contract:${contractId}`,
        }
      } catch (error) {
        this.state.idempotency[ledgerKey] = {
          ...this.state.idempotency[ledgerKey],
          status: error.code === 'WRITE_OUTCOME_UNKNOWN' ? 'unknown' : 'failed',
          errorCode: error.code || 'UNEXPECTED_ERROR',
          updatedAt: new Date().toISOString(),
        }
        this.save()
        throw error
      }
  }

  async contractList({ state, self, startedByMe, pageNum = 1, pageSize = 20 } = {}) {
    const data = await this.request('/api/v4/contract', {
      query: { state, self, showStartWithMe: startedByMe, pageNum, pageSize },
    })
    return {
      total: Number(data?.total ?? pageRecords(data).length),
      pageNum: Number(data?.pageNum ?? data?.current ?? pageNum),
      pageSize: Number(data?.pageSize ?? data?.size ?? pageSize),
      records: pageRecords(data).map(safeContract),
    }
  }

  async contractStatus({ contractId, sync = false }) {
    const id = positiveInteger(contractId, 'contract id')
    let synchronized = false
    if (bool(sync)) synchronized = Boolean(await this.request(`/api/v4/contract/${id}/sync-sign-status`, { method: 'PUT', retry: false }))
    const detail = await this.request(`/api/v4/contract/${id}`)
    return {
      contract: safeContract(detail),
      synchronized,
      signingEntry: { status: this.findCurrentSigningUrl(detail) ? 'available' : 'unavailable' },
      qrCode: { status: 'unsupported' },
    }
  }

  findCurrentSigningUrl(detail) {
    if (typeof detail?.signUrl === 'string' && detail.signUrl.trim()) return detail.signUrl
    if (!Array.isArray(detail?.signers)) return null
    const ownerId = this.requireOwner().userId
    const signer = detail.signers.find((item) => this.normalizeOwnerId(item?.userId) === ownerId
      && (item?.state === 0 || item?.state === undefined)
      && typeof item?.signUrl === 'string' && item.signUrl.trim())
    return signer?.signUrl || null
  }

  async contractSigningOpen({ contractId }, { stateLockHeld = false } = {}) {
    if (!stateLockHeld) return this.withStateLock(() => this.contractSigningOpen({ contractId }, { stateLockHeld: true }))
    const id = positiveInteger(contractId, 'contract id')
    let entry = this.state.signingEntries[String(id)]
    if (!entry?.url) {
      const detail = await this.request(`/api/v4/contract/${id}`)
      const launchUrl = this.findCurrentSigningUrl(detail)
      if (!launchUrl) {
        return { contractId: id, status: 'unavailable', qrCode: { status: 'unsupported' } }
      }
      const safeEntry = safeLaunchUrl(launchUrl, new URL(this.state.target.baseUrl).origin, this.launchHosts)
      entry = {
        url: safeEntry.href,
        ownerUserId: this.requireOwner().userId,
        status: 'available',
        capturedAt: new Date().toISOString(),
      }
      this.state.signingEntries[String(id)] = entry
      this.save()
    }
    if (this.normalizeOwnerId(entry.ownerUserId) !== this.requireOwner().userId) {
      throw new YhtError('The signing entry belongs to another account', { code: 'STATE_OWNER_MISMATCH' })
    }
    try {
      await this.openImpl(entry.url)
    } catch (error) {
      throw new YhtError('The signing entry could not be opened on this device', { code: 'SIGNING_ENTRY_OPEN_FAILED', details: [error.message] })
    }
    return { contractId: id, status: 'opened', qrCode: { status: 'unsupported' } }
  }

  async contractDownload({ contractId, outputPath, sync = false, overwrite = false }) {
    const id = positiveInteger(contractId, 'contract id')
    if (bool(sync)) await this.request(`/api/v4/contract/${id}/sync-sign-status`, { method: 'PUT', retry: false })
    const detail = await this.request(`/api/v4/contract/${id}`)
    if (!isCompletedState(detail?.state ?? detail?.status)) {
      throw new YhtError('Only a completed contract can be downloaded', { code: 'CONTRACT_NOT_COMPLETED' })
    }
    const source = detail?.url
    if (typeof source !== 'string' || !/^https?:\/\//i.test(source)) {
      throw new YhtError('Completed contract detail has no downloadable URL', { code: 'CONTRACT_FILE_UNAVAILABLE' })
    }
    const destination = path.resolve(nonEmpty(outputPath, 'output path'))
    try {
      if (!bool(overwrite) && statSync(destination).isFile()) throw new YhtError('Download destination already exists; use overwrite explicitly', { code: 'OUTPUT_EXISTS' })
    } catch (error) {
      if (error instanceof YhtError) throw error
      if (error.code !== 'ENOENT') throw error
    }
    const targetOrigin = new URL(this.state.target.baseUrl).origin
    let sourceUrl = safeDownloadUrl(source, targetOrigin, this.downloadHosts)
    let response
    for (let redirect = 0; redirect <= 5; redirect += 1) {
      if (sourceUrl.origin !== targetOrigin) {
        let addresses
        try {
          addresses = await this.lookupImpl(sourceUrl.hostname, { all: true, verbatim: true })
        } catch (error) {
          throw new YhtError('Contract download host could not be resolved', { code: 'CONTRACT_DOWNLOAD_HOST_UNRESOLVED', details: [error.message] })
        }
        const records = Array.isArray(addresses) ? addresses : [addresses]
        if (!records.length || records.some((item) => !isPublicAddress(item.address))) {
          throw new YhtError('Contract download host does not resolve exclusively to globally routable addresses', { code: 'CONTRACT_FILE_URL_INVALID' })
        }
      }
      const headers = {}
      if (sourceUrl.origin === targetOrigin) headers['x-access-token'] = this.requireAuth().token
      try {
        response = await this.fetchImpl(sourceUrl, {
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(this.requestTimeoutMs),
        })
      } catch (error) {
        throw new YhtError('Contract file download failed', { code: 'NETWORK_ERROR', details: [error.message] })
      }
      if (![301, 302, 303, 307, 308].includes(response.status)) break
      if (redirect === 5) throw new YhtError('Contract file download redirected too many times', { code: 'CONTRACT_DOWNLOAD_FAILED' })
      const location = response.headers.get('location')
      if (!location) throw new YhtError('Contract file redirect has no destination', { code: 'CONTRACT_DOWNLOAD_FAILED' })
      sourceUrl = safeDownloadUrl(new URL(location, sourceUrl), targetOrigin, this.downloadHosts)
    }
    if (!response.ok) throw new YhtError(`Contract file download returned HTTP ${response.status}`, { code: 'CONTRACT_DOWNLOAD_FAILED' })
    const maximum = 100 * 1024 * 1024
    const contentLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > maximum) {
      throw new YhtError('Downloaded contract file is larger than 100 MiB', { code: 'CONTRACT_DOWNLOAD_SIZE_INVALID' })
    }
    const chunks = []
    let total = 0
    for await (const chunk of response.body) {
      const buffer = Buffer.from(chunk)
      total += buffer.length
      if (total > maximum) {
        await response.body.cancel().catch(() => {})
        throw new YhtError('Downloaded contract file is larger than 100 MiB', { code: 'CONTRACT_DOWNLOAD_SIZE_INVALID' })
      }
      chunks.push(buffer)
    }
    const bytes = Buffer.concat(chunks)
    if (!looksLikePdf(bytes)) {
      throw new YhtError('Downloaded contract file is not a valid PDF payload', { code: 'CONTRACT_DOWNLOAD_FILE_INVALID' })
    }
    atomicWriteBuffer(destination, bytes, 0o640, bool(overwrite))
    return { contractId: id, output: destination, bytes: bytes.length, sha256: sha256(bytes) }
  }
}

export function createContractClient(options) {
  return new ContractClient(options)
}
