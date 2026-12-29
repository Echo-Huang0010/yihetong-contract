import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { atomicWrite, sha256, YhtError } from './common.mjs'

export const AI_GATEWAY_STORE_SCHEMA = 'yht-ai-gateway-store/v2'

const DEFAULT_TTLS = {
  draftMs: 24 * 60 * 60 * 1000,
  uploadMs: 24 * 60 * 60 * 1000,
  confirmationMs: 15 * 60 * 1000,
  downloadMs: 5 * 60 * 1000,
  downloadTombstoneMs: 15 * 60 * 1000,
  idempotencyMs: 7 * 24 * 60 * 60 * 1000,
  authCodeMs: 5 * 60 * 1000,
  accessTokenMs: 60 * 60 * 1000,
  refreshTokenMs: 7 * 24 * 60 * 60 * 1000,
}

function emptyStoreData() {
  return {
    schemaVersion: AI_GATEWAY_STORE_SCHEMA,
    drafts: {},
    uploads: {},
    confirmations: {},
    downloads: {},
    idempotency: {},
    usedAssertions: {},
    oauth: {
      clients: {},
      authCodes: {},
      accessTokens: {},
      refreshTokens: {},
    },
  }
}

function randomToken(prefix, bytes = 24) {
  return `${prefix}_${randomBytes(bytes).toString('base64url')}`
}

function clone(value) {
  if (value === undefined || value === null) return value
  return structuredClone(value)
}

function hasOwn(obj, key) {
  return Boolean(obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key))
}

function ownRecord(obj, key) {
  const k = String(key || '')
  if (!k || !hasOwn(obj, k)) return null
  return obj[k]
}

export function scopeKeyFor(tenantId = 'default', principalKey) {
  const tenant = String(tenantId || 'default').trim()
  const principal = String(principalKey || '').trim()
  if (!principal) {
    throw new YhtError('Principal key is required for state isolation', { code: 'PRINCIPAL_REQUIRED' })
  }
  return JSON.stringify([tenant, principal])
}

export class AiGatewayStore {
  constructor({
    stateDir = null,
    stateFile = null,
    nowImpl = () => Date.now(),
    ttlDefaults = {},
  } = {}) {
    this.nowImpl = nowImpl
    this.ttls = { ...DEFAULT_TTLS, ...ttlDefaults }
    this.stateFile = stateFile
      ? path.resolve(stateFile)
      : stateDir
        ? path.join(path.resolve(stateDir), 'ai-gateway-state.json')
        : null
    this.data = this._load()
  }

  now() {
    return this.nowImpl()
  }

  _load() {
    if (!this.stateFile || !existsSync(this.stateFile)) return emptyStoreData()
    let parsed
    try {
      parsed = JSON.parse(readFileSync(this.stateFile, 'utf8'))
    } catch (error) {
      throw new YhtError(`AI gateway state file is corrupted and cannot be parsed: ${error.message}`, {
        code: 'STATE_FILE_CORRUPTED',
      })
    }
    if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== AI_GATEWAY_STORE_SCHEMA) {
      throw new YhtError('AI gateway state file schemaVersion is incompatible; refusing to overwrite existing state', {
        code: 'STATE_FILE_INCOMPATIBLE',
      })
    }
    const base = emptyStoreData()
    return {
      ...base,
      ...parsed,
      oauth: {
        ...base.oauth,
        ...(parsed.oauth || {}),
      },
    }
  }

  persist() {
    if (!this.stateFile) return
    atomicWrite(this.stateFile, `${JSON.stringify(this.data, null, 2)}\n`, 0o600)
  }

  pruneExpired(now = this.now()) {
    let changed = false
    const pruneMap = (map, expiryFn) => {
      for (const [key, item] of Object.entries(map)) {
        if (!item || expiryFn(item) <= now) {
          delete map[key]
          changed = true
        }
      }
    }
    pruneMap(this.data.drafts, (item) => Number(item.expiresAt || 0))
    pruneMap(this.data.uploads, (item) => Number(item.expiresAt || 0))
    pruneMap(this.data.confirmations, (item) => Number(item.expiresAt || 0))
    pruneMap(this.data.downloads, (item) => {
      if (item.consumed) return Number(item.tombstoneUntil || item.expiresAt || 0)
      return Number(item.expiresAt || 0)
    })
    pruneMap(this.data.idempotency, (item) => Number(item.expiresAt || 0))
    pruneMap(this.data.usedAssertions, (item) => Number(item.expiresAt || 0))
    pruneMap(this.data.oauth.authCodes, (item) => Number(item.expiresAt || 0))
    pruneMap(this.data.oauth.accessTokens, (item) => Number(item.expiresAt || 0))
    pruneMap(this.data.oauth.refreshTokens, (item) => Number(item.expiresAt || 0))
    if (changed) this.persist()
    return changed
  }

  // ---- Drafts ----

  _draftKey(tenantId, principalKey, draftId) {
    const tenant = String(tenantId || 'default').trim()
    const principal = String(principalKey || '').trim()
    if (!principal) {
      throw new YhtError('Principal key is required for state isolation', { code: 'PRINCIPAL_REQUIRED' })
    }
    return JSON.stringify([tenant, principal, String(draftId || '').trim()])
  }

  getDraft({ tenantId = 'default', principalKey, draftId }) {
    this.pruneExpired()
    const normalizedTenant = String(tenantId || 'default').trim()
    const normalizedPrincipal = String(principalKey || '').trim()
    const key = this._draftKey(normalizedTenant, normalizedPrincipal, draftId)
    const record = ownRecord(this.data.drafts, key)
    if (!record) return null
    if (record.tenantId !== normalizedTenant || record.principalKey !== normalizedPrincipal) return null
    return clone(record)
  }

  putDraft({ tenantId = 'default', principalKey, draftId }, draft, { ttlMs, expectedVersion = null } = {}) {
    this.pruneExpired()
    const now = this.now()
    const normalizedTenant = String(tenantId || 'default').trim()
    const normalizedPrincipal = String(principalKey || '').trim()
    const key = this._draftKey(normalizedTenant, normalizedPrincipal, draftId)
    const existing = ownRecord(this.data.drafts, key)
    if (existing && (existing.tenantId !== normalizedTenant || existing.principalKey !== normalizedPrincipal)) {
      throw new YhtError('Draft ownership mismatch', { code: 'DRAFT_OWNERSHIP_MISMATCH' })
    }
    if (expectedVersion !== null && (!existing || Number(existing.version) !== Number(expectedVersion))) {
      throw new YhtError('Draft was deleted or modified concurrently; re-run draft_prepare', { code: 'DRAFT_CONFLICT' })
    }
    const record = {
      ...clone(draft),
      draftId: String(draftId),
      tenantId: normalizedTenant,
      principalKey: normalizedPrincipal,
      updatedAt: new Date(now).toISOString(),
      expiresAt: now + (ttlMs ?? this.ttls.draftMs),
    }
    if (!record.createdAt) record.createdAt = record.updatedAt
    this.data.drafts[key] = record
    this.persist()
    return clone(record)
  }

  listDrafts({ tenantId = 'default', principalKey }) {
    this.pruneExpired()
    const normalizedTenant = String(tenantId || 'default').trim()
    const normalizedPrincipal = String(principalKey || '').trim()
    scopeKeyFor(normalizedTenant, normalizedPrincipal)
    return Object.values(this.data.drafts)
      .filter((value) => value && value.tenantId === normalizedTenant && value.principalKey === normalizedPrincipal)
      .map((value) => clone(value))
  }

  deleteDraft({ tenantId = 'default', principalKey, draftId }) {
    this.pruneExpired()
    const normalizedTenant = String(tenantId || 'default').trim()
    const normalizedPrincipal = String(principalKey || '').trim()
    const key = this._draftKey(normalizedTenant, normalizedPrincipal, draftId)
    const existing = ownRecord(this.data.drafts, key)
    if (!existing || existing.tenantId !== normalizedTenant || existing.principalKey !== normalizedPrincipal) return false
    delete this.data.drafts[key]
    this.persist()
    return true
  }

  // ---- Uploads ----

  _uploadKey(tenantId, principalKey, fileToken) {
    const tenant = String(tenantId || 'default').trim()
    const principal = String(principalKey || '').trim()
    if (!principal) {
      throw new YhtError('Principal key is required for state isolation', { code: 'PRINCIPAL_REQUIRED' })
    }
    return JSON.stringify([tenant, principal, String(fileToken || '').trim()])
  }

  putUpload({
    tenantId = 'default',
    principalKey,
    url,
    name,
    size,
    sha256: digest,
    contentType = 'application/octet-stream',
    ttlMs,
  }) {
    this.pruneExpired()
    const now = this.now()
    const normalizedTenant = String(tenantId || 'default')
    const fileToken = randomToken('ft', 20)
    const key = this._uploadKey(normalizedTenant, principalKey, fileToken)
    const record = {
      fileToken,
      tenantId: normalizedTenant,
      principalKey: String(principalKey),
      url: String(url),
      name: String(name),
      size: Number(size),
      sha256: String(digest),
      contentType: String(contentType),
      createdAt: new Date(now).toISOString(),
      expiresAt: now + (ttlMs ?? this.ttls.uploadMs),
    }
    this.data.uploads[key] = record
    this.persist()
    return {
      fileToken: record.fileToken,
      name: record.name,
      size: record.size,
      sha256: record.sha256,
      contentType: record.contentType,
      createdAt: record.createdAt,
      expiresAt: new Date(record.expiresAt).toISOString(),
    }
  }

  getUpload({ tenantId = 'default', principalKey, fileToken }) {
    this.pruneExpired()
    const normalizedTenant = String(tenantId || 'default').trim()
    const normalizedPrincipal = String(principalKey || '').trim()
    const key = this._uploadKey(normalizedTenant, normalizedPrincipal, fileToken)
    const record = ownRecord(this.data.uploads, key)
    if (!record) return null
    if (record.tenantId !== normalizedTenant || record.principalKey !== normalizedPrincipal) return null
    return clone(record)
  }

  // ---- Confirmations ----

  createConfirmation({
    tenantId = 'default',
    principalKey,
    action,
    draftId = null,
    previewHash = null,
    contractId = null,
    subject = null,
    summary = {},
    ttlMs,
  }) {
    this.pruneExpired()
    const now = this.now()
    const token = randomToken('cfm', 24)
    const record = {
      token,
      csrfToken: randomToken('csrf', 18),
      txCookie: randomToken('tx', 18),
      tenantId: String(tenantId || 'default').trim(),
      principalKey: String(principalKey).trim(),
      action: String(action),
      draftId: draftId === null || draftId === undefined ? null : String(draftId),
      previewHash: previewHash === null || previewHash === undefined ? null : String(previewHash),
      contractId: contractId === null || contractId === undefined ? null : String(contractId),
      subject: subject === null || subject === undefined ? null : String(subject),
      summary: clone(summary),
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      decidedAt: null,
      consumedAt: null,
      consumedByIdempotencyKey: null,
      expiresAt: now + (ttlMs ?? this.ttls.confirmationMs),
    }
    this.data.confirmations[token] = record
    this.persist()
    return clone(record)
  }

  getConfirmation(token) {
    this.pruneExpired()
    const record = ownRecord(this.data.confirmations, token)
    if (!record) return null
    return clone(record)
  }

  decideConfirmation(token, decision, { csrfToken = null, txCookie = null } = {}) {
    this.pruneExpired()
    const normalized = String(decision || '').trim().toLowerCase()
    if (!['approve', 'reject'].includes(normalized)) {
      throw new YhtError('Decision must be approve or reject', { code: 'INPUT_INVALID' })
    }
    const key = String(token || '')
    const record = ownRecord(this.data.confirmations, key)
    if (!record) {
      throw new YhtError('Confirmation token was not found or has expired', { code: 'CONFIRMATION_NOT_FOUND' })
    }
    if (record.expiresAt <= this.now()) {
      delete this.data.confirmations[key]
      this.persist()
      throw new YhtError('Confirmation token has expired', { code: 'CONFIRMATION_EXPIRED' })
    }
    if (csrfToken !== null && (!record.csrfToken || String(csrfToken) !== record.csrfToken)) {
      throw new YhtError('Confirmation CSRF token mismatch', { code: 'CONFIRMATION_CSRF_INVALID' })
    }
    if (txCookie !== null && (!record.txCookie || String(txCookie) !== record.txCookie)) {
      throw new YhtError('Confirmation browser session cookie mismatch', { code: 'CONFIRMATION_SESSION_INVALID' })
    }
    if (record.status !== 'pending') {
      throw new YhtError(`Confirmation token is already ${record.status}`, { code: 'CONFIRMATION_ALREADY_DECIDED' })
    }
    record.status = normalized === 'approve' ? 'approved' : 'rejected'
    record.decidedAt = new Date(this.now()).toISOString()
    this.persist()
    return clone(record)
  }

  verifyApprovedConfirmation({
    token,
    tenantId = 'default',
    principalKey,
    action,
    draftId = null,
    previewHash = null,
    contractId = null,
    subject = null,
    idempotencyKey = null,
    consume = true,
  }) {
    this.pruneExpired()
    const key = String(token || '')
    const record = ownRecord(this.data.confirmations, key)
    if (!record) {
      throw new YhtError('Confirmation token was not found or has expired', { code: 'CONFIRMATION_NOT_FOUND' })
    }
    if (record.expiresAt <= this.now()) {
      delete this.data.confirmations[key]
      this.persist()
      throw new YhtError('Confirmation token has expired', { code: 'CONFIRMATION_EXPIRED' })
    }
    const normalizedTenant = String(tenantId || 'default').trim()
    const normalizedPrincipal = String(principalKey || '').trim()
    if (record.tenantId !== normalizedTenant || record.principalKey !== normalizedPrincipal) {
      throw new YhtError('Confirmation token does not belong to the current principal', { code: 'CONFIRMATION_PRINCIPAL_MISMATCH' })
    }
    if (record.action !== String(action)) {
      throw new YhtError('Confirmation token action mismatch', { code: 'CONFIRMATION_ACTION_MISMATCH' })
    }
    if (draftId !== null && record.draftId !== String(draftId)) {
      throw new YhtError('Confirmation token draft mismatch', { code: 'CONFIRMATION_TARGET_MISMATCH' })
    }
    if (contractId !== null && record.contractId !== String(contractId)) {
      throw new YhtError('Confirmation token contract mismatch', { code: 'CONFIRMATION_TARGET_MISMATCH' })
    }
    if (subject !== null && record.subject !== null && record.subject !== String(subject)) {
      throw new YhtError('Confirmation token subject mismatch', { code: 'CONFIRMATION_SUBJECT_MISMATCH' })
    }
    if (previewHash !== null && record.previewHash !== String(previewHash)) {
      throw new YhtError('Confirmation token previewHash no longer matches current draft', { code: 'PREVIEW_HASH_MISMATCH' })
    }
    if (record.status === 'rejected') {
      throw new YhtError('Human rejected this confirmation request', { code: 'CONFIRMATION_REJECTED' })
    }
    if (record.status === 'consumed') {
      if (idempotencyKey && record.consumedByIdempotencyKey === String(idempotencyKey)) {
        return clone(record)
      }
      throw new YhtError('Confirmation token has already been used for an operation', { code: 'CONFIRMATION_ALREADY_USED' })
    }
    if (record.status !== 'approved') {
      throw new YhtError('Confirmation token has not been approved by a human yet', { code: 'CONFIRMATION_NOT_APPROVED' })
    }
    if (consume) {
      record.status = 'consumed'
      record.consumedAt = new Date(this.now()).toISOString()
      record.consumedByIdempotencyKey = idempotencyKey ? String(idempotencyKey) : null
      this.persist()
    }
    return clone(record)
  }

  // ---- One-Time Downloads ----

  createDownload({
    tenantId = 'default',
    principalKey,
    contractId,
    filename,
    bytes,
    sha256: digest,
    size,
    ttlMs,
  }) {
    this.pruneExpired()
    const now = this.now()
    const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes || [])
    const effectiveTtl = ttlMs ?? this.ttls.downloadMs
    const token = randomToken('dl', 24)
    const record = {
      token,
      tenantId: String(tenantId || 'default'),
      principalKey: String(principalKey),
      contractId: String(contractId),
      filename: String(filename),
      bytesBase64: buffer.toString('base64'),
      sha256: String(digest || sha256(buffer)),
      size: Number(size ?? buffer.length),
      createdAt: new Date(now).toISOString(),
      expiresAt: now + effectiveTtl,
      tombstoneUntil: now + Math.max(effectiveTtl, this.ttls.downloadTombstoneMs),
      consumed: false,
      consumedAt: null,
    }
    this.data.downloads[token] = record
    this.persist()
    return {
      downloadToken: token,
      contractId: record.contractId,
      filename: record.filename,
      sha256: record.sha256,
      size: record.size,
      expiresAt: new Date(record.expiresAt).toISOString(),
      expiresInSeconds: Math.floor(effectiveTtl / 1000),
    }
  }

  consumeDownload(token) {
    const now = this.now()
    const key = String(token || '')
    const record = ownRecord(this.data.downloads, key)
    if (!record) return { status: 'not_found' }
    if (record.consumed) return { status: 'consumed' }
    if (record.expiresAt <= now) {
      record.consumed = true
      record.bytesBase64 = null
      this.persist()
      return { status: 'expired' }
    }
    const bytes = Buffer.from(record.bytesBase64 || '', 'base64')
    record.consumed = true
    record.consumedAt = new Date(now).toISOString()
    record.bytesBase64 = null
    this.persist()
    return {
      status: 'ok',
      contractId: record.contractId,
      filename: record.filename,
      bytes,
      sha256: record.sha256,
      size: record.size,
    }
  }

  // ---- Idempotency ----

  idempotencyKeyFor({ tenantId = 'default', principalKey, subject = 'default', idempotencyKey }) {
    const cleanKey = String(idempotencyKey || '').trim()
    if (!cleanKey) {
      throw new YhtError('idempotencyKey is required', { code: 'IDEMPOTENCY_KEY_REQUIRED' })
    }
    return JSON.stringify([
      String(tenantId || 'default').trim(),
      String(principalKey || '').trim(),
      String(subject || 'default').trim(),
      cleanKey,
    ])
  }

  getIdempotency(scope) {
    this.pruneExpired()
    const key = this.idempotencyKeyFor(scope)
    const record = ownRecord(this.data.idempotency, key)
    if (!record) return null
    if (record.tenantId && record.tenantId !== String(scope.tenantId || 'default').trim()) return null
    if (record.principalKey && record.principalKey !== String(scope.principalKey || '').trim()) return null
    return clone(record)
  }

  reserveIdempotency(scope, { requestHash, ttlMs } = {}) {
    this.pruneExpired()
    const now = this.now()
    const key = this.idempotencyKeyFor(scope)
    const existing = ownRecord(this.data.idempotency, key)
    if (existing) {
      if (existing.requestHash !== String(requestHash)) {
        return { reserved: false, status: 'conflict', existing: clone(existing) }
      }
      if (existing.status === 'completed' && existing.result) {
        return { reserved: false, status: 'completed', existing: clone(existing) }
      }
      if (existing.status === 'pending' || existing.status === 'unknown') {
        return { reserved: false, status: existing.status, existing: clone(existing) }
      }
    }
    const entry = {
      key,
      tenantId: String(scope.tenantId || 'default').trim(),
      principalKey: String(scope.principalKey || '').trim(),
      subject: String(scope.subject || 'default').trim(),
      requestHash: String(requestHash),
      status: 'pending',
      result: null,
      errorCode: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      expiresAt: now + (ttlMs ?? this.ttls.idempotencyMs),
    }
    this.data.idempotency[key] = entry
    this.persist()
    return { reserved: true, status: 'pending', existing: clone(entry) }
  }

  putIdempotency(scope, record, { ttlMs } = {}) {
    this.pruneExpired()
    const now = this.now()
    const key = this.idempotencyKeyFor(scope)
    const entry = {
      key,
      tenantId: String(scope.tenantId || 'default').trim(),
      principalKey: String(scope.principalKey || '').trim(),
      subject: String(scope.subject || 'default').trim(),
      requestHash: String(record.requestHash),
      status: String(record.status),
      result: record.result === undefined ? null : clone(record.result),
      errorCode: record.errorCode || null,
      createdAt: record.createdAt || new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      expiresAt: now + (ttlMs ?? this.ttls.idempotencyMs),
    }
    this.data.idempotency[key] = entry
    this.persist()
    return clone(entry)
  }

  // ---- S2S Assertion Anti-Replay ----

  checkAndRecordAssertion({
    nonceKey,
    tenantId = 'default',
    principalKey,
    action,
    targetId,
    previewHash,
    idempotencyKey = null,
    subject = 'default',
    expiresAt,
  }) {
    const now = this.now()
    this.pruneExpired(now)
    const expiry = Number(expiresAt)
    if (!Number.isFinite(expiry) || expiry <= now) {
      throw new YhtError('Approval assertion has expired', { code: 'APPROVAL_ASSERTION_EXPIRED' })
    }
    const normalizedTenant = String(tenantId || 'default').trim()
    const normalizedSubject = String(subject || 'default').trim()
    const existing = ownRecord(this.data.usedAssertions, nonceKey)
    if (existing) {
      const sameIdempotentCompleted = Boolean(
        idempotencyKey
        && existing.tenantId === normalizedTenant
        && existing.principalKey === String(principalKey)
        && existing.action === String(action)
        && existing.targetId === String(targetId)
        && existing.previewHash === String(previewHash)
        && existing.subject === normalizedSubject
        && existing.idempotencyKey === String(idempotencyKey)
        && this.getIdempotency({
          tenantId: normalizedTenant,
          principalKey,
          subject: normalizedSubject,
          idempotencyKey,
        })?.status === 'completed',
      )
      if (!sameIdempotentCompleted) {
        throw new YhtError('Approval assertion nonce was already consumed', { code: 'APPROVAL_ASSERTION_REPLAYED' })
      }
      return { replayedIdempotent: true }
    }
    this.data.usedAssertions[nonceKey] = {
      tenantId: normalizedTenant,
      principalKey: String(principalKey),
      action: String(action),
      targetId: String(targetId),
      previewHash: String(previewHash),
      subject: normalizedSubject,
      idempotencyKey: idempotencyKey ? String(idempotencyKey) : null,
      expiresAt: expiry,
    }
    this.persist()
    return { replayedIdempotent: false }
  }

  // ---- OAuth 2.1 Storage ----

  registerOAuthClient({
    clientName = 'mcp-client',
    redirectUris,
    grantTypes = ['authorization_code', 'refresh_token'],
    responseTypes = ['code'],
    tokenEndpointAuthMethod = 'none',
  }) {
    const clientId = randomToken('yht_cli', 16)
    const now = this.now()
    const record = {
      clientId,
      clientName: String(clientName || 'mcp-client').slice(0, 128),
      redirectUris: [...redirectUris],
      grantTypes: [...grantTypes],
      responseTypes: [...responseTypes],
      tokenEndpointAuthMethod: String(tokenEndpointAuthMethod || 'none'),
      createdAt: new Date(now).toISOString(),
      issuedAtSeconds: Math.floor(now / 1000),
    }
    this.data.oauth.clients[clientId] = record
    this.persist()
    return clone(record)
  }

  getOAuthClient(clientId) {
    const record = ownRecord(this.data.oauth.clients, clientId)
    return record ? clone(record) : null
  }

  createAuthCode({
    tenantId = 'default',
    clientId,
    redirectUri,
    codeChallenge,
    codeChallengeMethod = 'S256',
    scope = 'mcp:tools',
    resource = null,
    userId,
    principalKey,
    phoneMasked = null,
    yhtAccessToken,
    subject = null,
    ttlMs,
  }) {
    this.pruneExpired()
    const now = this.now()
    const code = randomToken('yht_code', 24)
    const effectiveTtl = ttlMs ?? this.ttls.authCodeMs
    const record = {
      code,
      tenantId: String(tenantId || 'default').trim(),
      clientId: String(clientId),
      redirectUri: String(redirectUri),
      codeChallenge: String(codeChallenge),
      codeChallengeMethod: String(codeChallengeMethod),
      scope: String(scope || 'mcp:tools'),
      resource: resource ? String(resource) : null,
      userId: String(userId),
      principalKey: String(principalKey),
      phoneMasked: phoneMasked ? String(phoneMasked) : null,
      yhtAccessToken: String(yhtAccessToken),
      subject: subject ? String(subject) : null,
      consumed: false,
      createdAt: new Date(now).toISOString(),
      expiresAt: now + effectiveTtl,
    }
    this.data.oauth.authCodes[code] = record
    this.persist()
    return { code, expiresAt: record.expiresAt }
  }

  getAuthCode(code, { tenantId = null } = {}) {
    this.pruneExpired()
    const record = ownRecord(this.data.oauth.authCodes, code)
    if (!record || record.consumed || record.expiresAt <= this.now()) return null
    if (tenantId !== null && (record.tenantId || 'default') !== String(tenantId || 'default').trim()) return null
    return clone(record)
  }

  consumeAuthCode(code, { tenantId = null } = {}) {
    const now = this.now()
    const record = ownRecord(this.data.oauth.authCodes, code)
    if (!record || record.consumed || record.expiresAt <= now) return false
    if (tenantId !== null && (record.tenantId || 'default') !== String(tenantId || 'default').trim()) return false
    record.consumed = true
    record.yhtAccessToken = ''
    this.persist()
    return true
  }

  issueOAuthTokens({
    tenantId = 'default',
    clientId,
    userId,
    principalKey,
    phoneMasked = null,
    yhtAccessToken,
    subject = null,
    scope = 'mcp:tools',
    resource = null,
    accessTtlMs,
    refreshTtlMs,
    persist = true,
  }) {
    this.pruneExpired()
    const now = this.now()
    const accessToken = randomToken('yht_at', 24)
    const refreshToken = randomToken('yht_rt', 24)
    const accessHash = sha256(accessToken)
    const refreshHash = sha256(refreshToken)
    const effAccessTtl = accessTtlMs ?? this.ttls.accessTokenMs
    const effRefreshTtl = refreshTtlMs ?? this.ttls.refreshTokenMs

    const base = {
      tenantId: String(tenantId || 'default').trim(),
      clientId: String(clientId),
      userId: String(userId),
      principalKey: String(principalKey),
      phoneMasked: phoneMasked ? String(phoneMasked) : null,
      yhtAccessToken: String(yhtAccessToken),
      subject: subject ? String(subject) : null,
      scope: String(scope || 'mcp:tools'),
      resource: resource ? String(resource) : null,
      createdAt: new Date(now).toISOString(),
    }

    this.data.oauth.accessTokens[accessHash] = {
      ...base,
      tokenHash: accessHash,
      revoked: false,
      expiresAt: now + effAccessTtl,
    }
    this.data.oauth.refreshTokens[refreshHash] = {
      ...base,
      tokenHash: refreshHash,
      rotated: false,
      expiresAt: now + effRefreshTtl,
    }
    if (persist) this.persist()

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: Math.floor(effAccessTtl / 1000),
      scope: base.scope,
    }
  }

  getAccessToken(rawToken, { tenantId = null } = {}) {
    this.pruneExpired()
    if (!rawToken || typeof rawToken !== 'string') return null
    const tokenHash = sha256(rawToken)
    const record = ownRecord(this.data.oauth.accessTokens, tokenHash)
    if (!record || record.revoked || record.expiresAt <= this.now()) return null
    if (tenantId !== null && (record.tenantId || 'default') !== String(tenantId || 'default').trim()) return null
    return clone(record)
  }

  rotateRefreshToken(rawRefreshToken, { clientId, tenantId = null } = {}) {
    this.pruneExpired()
    if (!rawRefreshToken || typeof rawRefreshToken !== 'string') return null
    if (!clientId || typeof clientId !== 'string') return null
    const tokenHash = sha256(rawRefreshToken)
    const record = ownRecord(this.data.oauth.refreshTokens, tokenHash)
    if (!record || record.rotated || record.expiresAt <= this.now()) return null
    if (record.clientId !== String(clientId)) return null
    if (tenantId !== null && (record.tenantId || 'default') !== String(tenantId || 'default').trim()) return null
    const snapshot = clone(record)
    record.rotated = true
    record.yhtAccessToken = ''
    const issued = this.issueOAuthTokens({
      tenantId: snapshot.tenantId || 'default',
      clientId: snapshot.clientId,
      userId: snapshot.userId,
      principalKey: snapshot.principalKey,
      phoneMasked: snapshot.phoneMasked,
      yhtAccessToken: snapshot.yhtAccessToken,
      subject: snapshot.subject,
      scope: snapshot.scope,
      resource: snapshot.resource,
      persist: false,
    })
    this.persist()
    return issued
  }

  revokeOAuthToken(rawToken, { tenantId = null } = {}) {
    this.pruneExpired()
    if (!rawToken || typeof rawToken !== 'string') return false
    const tokenHash = sha256(rawToken)
    let revoked = false
    const access = ownRecord(this.data.oauth.accessTokens, tokenHash)
    if (access && (tenantId === null || (access.tenantId || 'default') === String(tenantId || 'default').trim())) {
      access.revoked = true
      access.yhtAccessToken = ''
      revoked = true
    }
    const refresh = ownRecord(this.data.oauth.refreshTokens, tokenHash)
    if (refresh && (tenantId === null || (refresh.tenantId || 'default') === String(tenantId || 'default').trim())) {
      refresh.rotated = true
      refresh.yhtAccessToken = ''
      revoked = true
    }
    if (revoked) this.persist()
    return revoked
  }
}

export function createAiGatewayStore(options = {}) {
  return new AiGatewayStore(options)
}
