import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import path from 'node:path'
import { z } from 'zod/v4'
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  buildOAuthProtectedResourceMetadata,
} from '@modelcontextprotocol/server'
import { sha256, sha256Object, YhtError } from '../lib/common.mjs'
import { CONTRACT_PLUGIN_VERSION } from '../lib/contract-version.mjs'
import { createAiGatewayStore } from '../lib/ai-gateway-store.mjs'
import {
  ALL_MCP_TOOLS,
  DEFAULT_TOOL_PACKS,
  MCP_BASELINE_SCHEMA,
  UNIFIED_AUTH_MODES,
  buildSetupStatusPayload,
  parseToolPacks,
  resolveEffectiveToolPacks,
  resolveEnabledToolMetadata,
} from '../lib/mcp-baseline.mjs'
import {
  CONTRACT_ALLOWED_EXTENSIONS,
  CONTRACT_MAX_UPLOAD_BYTES,
  CONTRACT_QUOTA_INSUFFICIENT_MESSAGE,
  YihetongHeadlessClient,
  componentCapabilities,
  isLoopbackTarget,
  maskPhone,
  normalizeBaseUrl,
  normalizeSubject,
  parseHostAllowlist,
  positiveInteger,
  safeApproval,
  safeComponent,
  safeLaunchUrl,
  safeParticipant,
  safeUser,
  serializeEndTime,
} from '../lib/ai-gateway-client.mjs'

const SERVICE_NAME = 'yihetong-mcp-gateway'
const DEFAULT_MCP_PATH = '/mcp'
const DEFAULT_PORT = 8765
const DEFAULT_HOST = '127.0.0.1'
const ASSERTION_WINDOW_SECONDS = 300
const MAX_JSON_BODY_BYTES = 32 * 1024 * 1024
const PROVIDER_PATTERN = /^[a-z0-9_-]{2,32}$/
const RESERVED_S2S_PROVIDERS = new Set(['yht', 'yht_oauth'])
const NONCE_PATTERN = /^[A-Za-z0-9_-]{8,128}$/
const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/
const PKCE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/
const SUPPORTED_OAUTH_SCOPES = new Set(['mcp:tools', 'contract', 'contract:read', 'contract:write'])
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.bmp'])
const TOOL_METADATA_BY_NAME = new Map(ALL_MCP_TOOLS.map((item) => [item.name, item]))

const idSchema = z.union([z.string().regex(/^[1-9]\d*$/), z.int().positive()])
const subjectSchema = z.string().regex(/^(personal|company:[1-9]\d*)$/)

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
const localNonIdempotentWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const remoteIdempotentWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }
const remoteNonIdempotentWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
const destructiveRemoteWrite = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }

export const AI_GATEWAY_INSTRUCTIONS = `You are connected to the Yihetong headless multi-user Streamable HTTP MCP gateway (${MCP_BASELINE_SCHEMA}).
1. Start with setup_status (baseline readiness, enabled tool packs, OAuth 2.1 discovery, and OpenAPI 3.1 URL) and context_bootstrap to verify whether the current principal is bound to a Yihetong account, inspect available signing subjects (personal or company:<id>), personal authentication state, and the three independent readiness gates (product authorization, signing readiness, and contract quota).
2. If bound=false, present the bindCode / bindUrl (or call auth_handoff_link) so the human binds their Yihetong account in the browser; do not ask for passwords, SMS codes, or tokens in chat. Use company_auth_status and company_ocr (via principal-scoped fileToken) for enterprise verification preparation.
3. For contract creation, inspect templates with template_list / template_get (checking approvalRequired and component capabilities), upload files via /ai-gw/v1/files/upload or file_ingest (or merge 1-20 images via file_images_to_pdf), assemble drafts with draft_upsert, and call draft_prepare to compute previewHash and generate a hosted confirmation link (/ai-confirm/:token).
4. Never call contract_commit, contract_batch_commit, contract_urge, contract_revoke, or approval_task_decide without explicit human confirmation (an approved confirmationToken or a server-signed X-Yht-Approval-Assertion). Modifying a draft invalidates previewHash and requires re-running draft_prepare.
5. When a template has approvalRequired=true, contract_commit and contract_batch_commit automatically submit to internal contract approval; track status via approval_list and finalize via approval_continue once approved.
6. After contract completion, use contract_archive_fetch to mint a single-use 5-minute PDF download link (/ai-gw/v1/files/:downloadToken). Never request or echo raw access tokens, pf-access-token values, internal secrets, or unmasked phone numbers.`

function safeEqualStrings(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const a = Buffer.from(left, 'utf8')
  const b = Buffer.from(right, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export function computeActionPreviewHash({
  action,
  tenantId = 'default',
  principalKey,
  subject = 'personal',
  contractId = null,
  taskId = null,
  decision = null,
  comment = null,
  reason = null,
  adminId = null,
}) {
  const normalizedAction = String(action || '').trim()
  const normalizedTenant = String(tenantId || 'default').trim()
  const normalizedPrincipal = String(principalKey || '').trim()
  if (normalizedAction === 'approval_task_decide') {
    return sha256Object({
      action: normalizedAction,
      tenantId: normalizedTenant,
      principalKey: normalizedPrincipal,
      adminId: String(adminId ?? ''),
      taskId: String(taskId ?? ''),
      decision: String(decision || '').trim().toLowerCase(),
      comment: String(comment || '').trim(),
    })
  }
  if (normalizedAction === 'contract_revoke') {
    return sha256Object({
      action: normalizedAction,
      tenantId: normalizedTenant,
      principalKey: normalizedPrincipal,
      subject: String(subject || 'personal').trim(),
      contractId: String(contractId ?? ''),
      reason: String(reason || '').trim(),
    })
  }
  if (normalizedAction === 'contract_urge') {
    return sha256Object({
      action: normalizedAction,
      tenantId: normalizedTenant,
      principalKey: normalizedPrincipal,
      subject: String(subject || 'personal').trim(),
      contractId: String(contractId ?? ''),
    })
  }
  throw new YhtError(`Unsupported action for preview hash: ${normalizedAction}`, { code: 'INPUT_INVALID' })
}

function assertSafeAssertionField(value, fieldName) {
  const text = String(value ?? '')
  if (!text || text.includes('|') || /[\r\n\0]/.test(text)) {
    throw new YhtError(`Invalid ${fieldName} in approval assertion`, { code: 'APPROVAL_ASSERTION_INVALID' })
  }
  return text
}

export function signApprovalAssertion({
  secret,
  provider = 'emoo',
  externalUser,
  targetId,
  previewHash,
  ts = Math.floor(Date.now() / 1000),
  nonce = randomBytes(16).toString('base64url'),
}) {
  if (!secret || typeof secret !== 'string') {
    throw new YhtError('Signing secret is required', { code: 'SECRET_REQUIRED' })
  }
  const timestamp = Math.trunc(Number(ts))
  const cleanProvider = assertSafeAssertionField(provider, 'provider')
  const cleanUser = assertSafeAssertionField(externalUser, 'externalUser')
  const cleanTarget = assertSafeAssertionField(targetId, 'targetId')
  const cleanHash = assertSafeAssertionField(previewHash, 'previewHash')
  const cleanNonce = assertSafeAssertionField(nonce, 'nonce')
  const message = `${cleanProvider}|${cleanUser}|${cleanTarget}|${cleanHash}|${timestamp}|${cleanNonce}`
  const hexHmac = createHmac('sha256', secret).update(message, 'utf8').digest('hex')
  return `${timestamp}.${cleanNonce}.${hexHmac}`
}

export function verifyApprovalAssertion({
  headerValue,
  secret,
  provider,
  externalUser,
  targetId,
  previewHash,
  nowMs = Date.now(),
}) {
  if (!headerValue || typeof headerValue !== 'string') {
    throw new YhtError('Missing X-Yht-Approval-Assertion header', { code: 'CONFIRMATION_REQUIRED' })
  }
  if (!secret || typeof secret !== 'string') {
    throw new YhtError('S2S secret is not configured for approval assertions', { code: 'APPROVAL_ASSERTION_INVALID' })
  }
  const parts = headerValue.trim().split('.')
  if (parts.length !== 3) {
    throw new YhtError('Malformed X-Yht-Approval-Assertion header', { code: 'APPROVAL_ASSERTION_INVALID' })
  }
  const [tsRaw, nonce, sigHex] = parts
  if (!/^\d{9,12}$/.test(tsRaw) || !NONCE_PATTERN.test(nonce) || !SHA256_HEX_PATTERN.test(sigHex)) {
    throw new YhtError('Invalid X-Yht-Approval-Assertion format', { code: 'APPROVAL_ASSERTION_INVALID' })
  }
  const ts = Number.parseInt(tsRaw, 10)
  const nowSeconds = Math.floor(nowMs / 1000)
  if (Math.abs(nowSeconds - ts) > ASSERTION_WINDOW_SECONDS) {
    throw new YhtError('X-Yht-Approval-Assertion timestamp is outside the 5-minute window', {
      code: 'APPROVAL_ASSERTION_EXPIRED',
    })
  }
  const cleanProvider = assertSafeAssertionField(provider, 'provider')
  const cleanUser = assertSafeAssertionField(externalUser, 'externalUser')
  const cleanTarget = assertSafeAssertionField(targetId, 'targetId')
  const cleanHash = assertSafeAssertionField(previewHash, 'previewHash')
  const message = `${cleanProvider}|${cleanUser}|${cleanTarget}|${cleanHash}|${ts}|${nonce}`
  const expectedHex = createHmac('sha256', secret).update(message, 'utf8').digest('hex')
  if (!safeEqualStrings(sigHex, expectedHex)) {
    throw new YhtError('X-Yht-Approval-Assertion signature verification failed', {
      code: 'APPROVAL_ASSERTION_INVALID',
    })
  }
  return {
    ts,
    nonce,
    nonceKey: sha256(`${cleanProvider}|${cleanUser}|${ts}|${nonce}`),
    expiresAt: (ts + ASSERTION_WINDOW_SECONDS + 60) * 1000,
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function parseList(value, fallback = []) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean)
  if (typeof value === 'string') return value.split(',').map((item) => item.trim()).filter(Boolean)
  return [...fallback]
}

function normalizeMcpPath(raw) {
  const value = String(raw || DEFAULT_MCP_PATH).trim()
  if (!/^\/[A-Za-z0-9/_-]{1,64}$/.test(value)) {
    throw new YhtError('Invalid mcpPath format', { code: 'CONFIG_INVALID' })
  }
  return value.length > 1 ? value.replace(/\/+$/, '') : value
}

function success(operation, data) {
  const output = { status: 'pass', operation, data }
  return {
    content: [{ type: 'text', text: JSON.stringify(output) }],
    structuredContent: output,
  }
}

function failure(error) {
  const output = error instanceof YhtError
    ? { status: 'fail', code: error.code, message: error.message, details: error.details || [] }
    : { status: 'fail', code: 'UNEXPECTED_ERROR', message: error?.message || String(error) }
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(output) }],
    structuredContent: output,
  }
}

function register(server, name, config, callback) {
  server.registerTool(name, config, async (input) => {
    try {
      return success(name, await callback(input))
    } catch (error) {
      return failure(error)
    }
  })
}

async function readRequestBuffer(req, maxBytes = MAX_JSON_BODY_BYTES) {
  const contentLength = Number(req.headers['content-length'])
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new YhtError(`Request body exceeds ${maxBytes} bytes`, { code: 'PAYLOAD_TOO_LARGE' })
  }
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.length
    if (total > maxBytes) {
      throw new YhtError(`Request body exceeds ${maxBytes} bytes`, { code: 'PAYLOAD_TOO_LARGE' })
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

function sendHtml(res, status, html, extraHeaders = {}) {
  const body = Buffer.from(html, 'utf8')
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
    ...extraHeaders,
  })
  res.end(body)
}

function parseFormOrJsonBody(contentType, buffer) {
  const ct = String(contentType || '').toLowerCase()
  const text = buffer.toString('utf8')
  if (ct.includes('application/json')) {
    if (!text.trim()) return {}
    try {
      return JSON.parse(text)
    } catch {
      throw new YhtError('Invalid JSON request body', { code: 'INVALID_JSON' })
    }
  }
  if (ct.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(text).entries())
  }
  if (!text.trim()) return {}
  try {
    return JSON.parse(text)
  } catch {
    return Object.fromEntries(new URLSearchParams(text).entries())
  }
}

function validateRedirectUri(rawUri, allowedRedirectHosts) {
  let parsed
  try {
    parsed = new URL(String(rawUri))
  } catch {
    throw new YhtError('Invalid redirect_uri', { code: 'INVALID_REDIRECT_URI' })
  }
  if (parsed.username || parsed.password || parsed.hash) {
    throw new YhtError('redirect_uri must not contain credentials or fragment', { code: 'INVALID_REDIRECT_URI' })
  }
  if (parsed.protocol === 'http:') {
    if (!isLoopbackTarget(parsed.hostname)) {
      throw new YhtError('Plain HTTP redirect_uri is only allowed for loopback hosts', { code: 'INVALID_REDIRECT_URI' })
    }
    return parsed.href
  }
  if (parsed.protocol === 'https:') {
    if (allowedRedirectHosts.size > 0 && !allowedRedirectHosts.has(parsed.hostname.toLowerCase())) {
      throw new YhtError('redirect_uri host is not in allowedRedirectHosts', { code: 'INVALID_REDIRECT_URI' })
    }
    return parsed.href
  }
  throw new YhtError('Unsupported redirect_uri protocol', { code: 'INVALID_REDIRECT_URI' })
}

function buildAuthorizationServerMetadata(publicBaseUrl) {
  const issuer = publicBaseUrl.replace(/\/+$/, '')
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    revocation_endpoint: `${issuer}/oauth/revoke`,
    registration_endpoint: `${issuer}/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['mcp:tools', 'contract:read', 'contract:write'],
    authorization_response_iss_parameter_supported: true,
  }
}

function parseCookies(cookieHeader) {
  const result = Object.create(null)
  if (!cookieHeader || typeof cookieHeader !== 'string') return result
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=')
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const val = part.slice(idx + 1).trim()
    if (key) result[key] = decodeURIComponent(val)
  }
  return result
}

function hasOAuthWriteScope(scopeString) {
  const tokens = String(scopeString || '').trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return false
  return tokens.some((tok) => tok === 'mcp:tools' || tok === 'contract' || tok === 'contract:write')
}

function safeDraftProjection(draft, upload = null) {
  return {
    draftId: draft.draftId,
    version: draft.version,
    mode: draft.mode,
    businessNo: draft.businessNo,
    name: draft.name,
    endTime: draft.endTime,
    subject: draft.subject,
    requireVideo: Boolean(draft.requireVideo),
    approvalRequired: Boolean(draft.approvalRequired),
    approvalFlowId: draft.approvalFlowId ?? null,
    approvalFlowName: draft.approvalFlowName ?? null,
    source: draft.mode === 'file'
      ? { fileToken: draft.fileToken || null, filename: upload?.name || draft.fileName || null, sha256: upload?.sha256 || draft.fileSha256 || null }
      : { templateId: draft.templateId || null, templateName: draft.templateName || null },
    signerCount: (draft.signers || []).length,
    signers: (draft.signers || []).map(safeParticipant),
    componentCount: (draft.components || []).length,
    configuredComponentCount: (draft.components || []).filter((item) => String(item.value || '').length > 0).length,
    fields: (draft.components || []).map(safeComponent),
    reviewDecision: draft.reviewDecision
      ? {
          decision: draft.reviewDecision.decision,
          valid: draft.reviewDecision.draftVersion === draft.version,
          decidedAt: draft.reviewDecision.decidedAt,
        }
      : null,
    previewHash: draft.previewHash || null,
    updatedAt: draft.updatedAt,
  }
}

function buildDraftPayload(draft, upload, nowMs) {
  if (!Number.isFinite(Date.parse(draft.endTime)) || Date.parse(draft.endTime) <= nowMs) {
    throw new YhtError('Draft endTime must be in the future', { code: 'END_TIME_INVALID' })
  }
  if (!Array.isArray(draft.signers) || draft.signers.length === 0) {
    throw new YhtError('At least one participant is required', { code: 'PARTICIPANT_REQUIRED' })
  }
  for (const signer of draft.signers) {
    if ((signer.type === 0 || Number(signer.signerType) === 1) && (!signer.person?.name || !signer.person?.mobile)) {
      throw new YhtError(`Personal signer ${signer.signerFlag || ''} is incomplete`, { code: 'PARTICIPANT_INCOMPLETE' })
    }
    if ((signer.type === 1 || Number(signer.signerType) === 2)
      && (!signer.company?.name || !signer.company?.agentName || !signer.company?.agentMobile)) {
      throw new YhtError(`Company signer ${signer.signerFlag || ''} is incomplete`, { code: 'PARTICIPANT_INCOMPLETE' })
    }
  }
  const unsupported = (draft.components || []).filter((item) => !componentCapabilities(item).supported)
  if (unsupported.length > 0) {
    throw new YhtError('Template contains unsupported image or ID-card components', {
      code: 'TEMPLATE_COMPONENT_UNSUPPORTED',
      details: unsupported.map((item) => ({ id: item.id, name: item.name || null, componentType: item.componentType })),
    })
  }
  const serializedEndTime = serializeEndTime(draft.endTime)
  if (draft.mode === 'file') {
    if (!upload?.url) {
      throw new YhtError('Uploaded file token is missing or expired', { code: 'UPLOAD_NOT_FOUND' })
    }
    return {
      route: 'contract_start_file',
      payload: {
        name: draft.name,
        signers: draft.signers,
        endTime: serializedEndTime,
        url: upload.url,
        fileSize: upload.size,
        recordNo: draft.businessNo,
        requireVideo: Boolean(draft.requireVideo),
        notifySigners: false,
      },
    }
  }
  const missingFields = (draft.components || []).filter((item) => {
    const cap = componentCapabilities(item)
    return item.required && !cap.systemGenerated && !cap.hasDefault && !String(item.value || '').trim()
  })
  if (missingFields.length > 0) {
    throw new YhtError('Required template fields are incomplete', {
      code: 'TEMPLATE_FIELDS_INCOMPLETE',
      details: missingFields.map((item) => ({ id: item.id, fieldKey: item.fieldKey || null, name: item.name || null })),
    })
  }
  if (draft.approvalRequired === true) {
    const pdfUrl = draft.templateSourceUrl || upload?.url
    if (!pdfUrl) {
      throw new YhtError('Template approval requires a PDF source URL', { code: 'TEMPLATE_SOURCE_UNAVAILABLE' })
    }
    return {
      route: 'approval_submit',
      payload: {
        templateId: Number(draft.templateId),
        contractName: draft.name,
        pdfUrl,
        fileSize: draft.templateFileSize ?? upload?.size ?? null,
        endTime: serializedEndTime,
        requireVideo: Boolean(draft.requireVideo),
        componentsJson: JSON.stringify(draft.components || []),
        signersJson: JSON.stringify(draft.signers || []),
        templateSignersJson: JSON.stringify(draft.signers || []),
        signers: draft.signers || [],
      },
    }
  }
  return {
    route: 'contract_start_template',
    payload: {
      ctId: draft.templateId,
      endTime: serializedEndTime,
      name: draft.name,
      signers: draft.signers,
      components: draft.components || [],
      requireVideo: Boolean(draft.requireVideo),
      notifySigners: false,
    },
  }
}

function computeDraftPreviewHash({ tenantId, principalKey, draft, route, payload }) {
  return sha256Object({
    tenantId,
    principalKey,
    subject: draft.subject,
    businessNo: draft.businessNo,
    mode: draft.mode,
    approvalRequired: Boolean(draft.approvalRequired),
    version: draft.version,
    route,
    payload,
  })
}

function renderOAuthAuthorizeHtml({
  clientName,
  clientId,
  redirectUri,
  codeChallenge,
  codeChallengeMethod,
  state,
  scope,
  resource,
  errorMessage = null,
}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>一合通 MCP 网关授权</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 520px; margin: 40px auto; padding: 0 16px; color: #1f2937; }
  .card { border: 1px solid #d1d5db; border-radius: 10px; padding: 24px; }
  h1 { font-size: 20px; margin: 0 0 12px; }
  .meta { font-size: 13px; color: #4b5563; margin-bottom: 16px; }
  label { display: block; font-size: 13px; font-weight: 600; margin: 12px 0 4px; }
  input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #9ca3af; border-radius: 6px; }
  .actions { display: flex; gap: 12px; margin-top: 20px; }
  button { padding: 9px 16px; border-radius: 6px; border: 1px solid #d1d5db; cursor: pointer; }
  button.primary { background: #1d4ed8; color: #fff; border-color: #1d4ed8; }
  .err { background: #fef2f2; color: #991b1b; padding: 10px; border-radius: 6px; margin-bottom: 12px; font-size: 13px; }
</style>
</head>
<body>
  <div class="card">
    <h1>授权接入一合通 MCP 网关</h1>
    <p class="meta">客户端：<strong>${escapeHtml(clientName || clientId)}</strong><br/>权限范围：${escapeHtml(scope || 'mcp:tools')}</p>
    ${errorMessage ? `<div class="err">${escapeHtml(errorMessage)}</div>` : ''}
    <form method="post" action="/oauth/authorize">
      <input type="hidden" name="response_type" value="code" />
      <input type="hidden" name="client_id" value="${escapeHtml(clientId)}" />
      <input type="hidden" name="redirect_uri" value="${escapeHtml(redirectUri)}" />
      <input type="hidden" name="code_challenge" value="${escapeHtml(codeChallenge)}" />
      <input type="hidden" name="code_challenge_method" value="${escapeHtml(codeChallengeMethod)}" />
      <input type="hidden" name="state" value="${escapeHtml(state || '')}" />
      <input type="hidden" name="scope" value="${escapeHtml(scope || 'mcp:tools')}" />
      <input type="hidden" name="resource" value="${escapeHtml(resource || '')}" />
      <label for="yhtAccessToken">一合通会话令牌（由已登录网页回传）</label>
      <input id="yhtAccessToken" name="yhtAccessToken" type="password" autocomplete="off" required />
      <label for="subject">默认签署主体（可选：personal 或 company:&lt;id&gt;）</label>
      <input id="subject" name="subject" type="text" placeholder="personal" />
      <div class="actions">
        <button class="primary" type="submit" name="decision" value="approve">确认授权</button>
        <button type="submit" name="decision" value="deny" formnovalidate>拒绝</button>
      </div>
    </form>
  </div>
</body>
</html>`
}

function renderConfirmationHtml(record, publicBaseUrl) {
  const s = record.summary || {}
  const signersHtml = Array.isArray(s.signers) && s.signers.length > 0
    ? `<ul>${s.signers.map((item) => `<li>${escapeHtml(item.type === 'company' ? `${item.name || ''}（经办人：${item.agentName || ''} ${item.agentMobile || ''}）` : `${item.name || ''} ${item.mobile || ''}`)}</li>`).join('')}</ul>`
    : '<p>无</p>'
  const statusLabel = record.status === 'approved'
    ? '已批准'
    : record.status === 'rejected'
      ? '已拒绝'
      : '待人工确认'

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>一合通操作核对确认</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 560px; margin: 40px auto; padding: 0 16px; color: #1f2937; }
  .card { border: 1px solid #d1d5db; border-radius: 10px; padding: 24px; }
  h1 { font-size: 20px; margin: 0 0 14px; }
  dl { display: grid; grid-template-columns: 120px 1fr; gap: 8px 12px; font-size: 14px; }
  dt { color: #6b7280; }
  dd { margin: 0; word-break: break-all; }
  .actions { display: flex; gap: 12px; margin-top: 20px; }
  button { padding: 9px 18px; border-radius: 6px; border: 1px solid #d1d5db; cursor: pointer; }
  button.approve { background: #047857; color: #fff; border-color: #047857; }
  button.reject { background: #fff; color: #b91c1c; border-color: #fca5a5; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #eff6ff; color: #1d4ed8; font-size: 12px; }
</style>
</head>
<body>
  <div class="card">
    <h1>人工核对确认 <span class="badge">${escapeHtml(statusLabel)}</span></h1>
    <dl>
      <dt>操作类型</dt><dd>${escapeHtml(record.action)}</dd>
      ${s.contractName ? `<dt>合同名称</dt><dd>${escapeHtml(s.contractName)}</dd>` : ''}
      ${s.itemCount ? `<dt>批量份数</dt><dd>${escapeHtml(s.itemCount)}</dd>` : ''}
      ${s.subject ? `<dt>签署主体</dt><dd>${escapeHtml(s.subject)}</dd>` : ''}
      ${s.mode ? `<dt>发起方式</dt><dd>${escapeHtml(s.mode)}${s.approvalRequired ? '（需内部审批）' : ''}</dd>` : ''}
      ${record.draftId ? `<dt>目标标识</dt><dd>${escapeHtml(record.draftId)}</dd>` : ''}
      ${record.contractId ? `<dt>合同编号</dt><dd>${escapeHtml(record.contractId)}</dd>` : ''}
      ${s.taskId ? `<dt>审批任务</dt><dd>${escapeHtml(s.taskId)}</dd>` : ''}
      ${s.decision ? `<dt>审批决策</dt><dd>${escapeHtml(s.decision)}</dd>` : ''}
      ${s.comment ? `<dt>审批意见</dt><dd>${escapeHtml(s.comment)}</dd>` : ''}
      ${record.previewHash ? `<dt>预览指纹</dt><dd>${escapeHtml(record.previewHash.slice(0, 16))}…</dd>` : ''}
      ${s.reason ? `<dt>撤销原因</dt><dd>${escapeHtml(s.reason)}</dd>` : ''}
    </dl>
    ${Array.isArray(s.signers) ? `<div><strong>签署方（已脱敏）</strong>${signersHtml}</div>` : ''}
    ${record.status === 'pending' ? `
    <form method="post" action="${escapeHtml(`${publicBaseUrl}/ai-confirm/${encodeURIComponent(record.token)}`)}">
      ${record.csrfToken ? `<input type="hidden" name="csrfToken" value="${escapeHtml(record.csrfToken)}" />` : ''}
      <div class="actions">
        <button class="approve" type="submit" name="decision" value="approve">确认执行</button>
        <button class="reject" type="submit" name="decision" value="reject">拒绝操作</button>
      </div>
    </form>` : `<p>该确认单已处理（状态：${escapeHtml(record.status)}）。</p>`}
  </div>
</body>
</html>`
}

function zodToOpenApiSchema(zodSchema) {
  const jsonSchema = z.toJSONSchema(zodSchema, {
    io: 'input',
    unrepresentable: 'any',
  })
  if (jsonSchema && typeof jsonSchema === 'object') {
    delete jsonSchema.$schema
  }
  return jsonSchema
}

function buildOpenApiDocument({ publicBaseUrl, toolDefs, effectivePacks }) {
  const paths = {}
  for (const def of toolDefs) {
    const parameters = [
      { $ref: '#/components/parameters/YhtSubjectHeader' },
      { $ref: '#/components/parameters/YhtToolPacksHeader' },
    ]
    if (def.requiresConfirmation) {
      parameters.push(
        { $ref: '#/components/parameters/YhtApprovalAssertionHeader' },
        { $ref: '#/components/parameters/IdempotencyKeyHeader' },
      )
    }
    paths[`/ai-gw/v1/tools/${def.name}`] = {
      post: {
        operationId: def.name,
        summary: def.title,
        description: def.description,
        tags: [def.pack],
        'x-yht-pack': def.pack,
        'x-yht-scope': def.scope,
        'x-yht-category': def.category,
        'x-yht-requires-confirmation': Boolean(def.requiresConfirmation),
        parameters,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: zodToOpenApiSchema(def.inputSchema),
            },
          },
        },
        responses: {
          200: {
            description: 'Tool execution succeeded',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ToolPassResponse' },
              },
            },
          },
          400: {
            description: 'Validation or business gate failure',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ToolFailResponse' },
              },
            },
          },
          401: { description: 'Bearer authentication required' },
          403: { description: 'Insufficient OAuth scope or principal unbound' },
          404: { description: 'Tool or target resource not found / not enabled in active tool packs' },
          409: { description: 'Idempotency conflict or confirmation already decided' },
          410: { description: 'Confirmation or one-time download token expired' },
          413: { description: 'Request payload exceeds size limit' },
        },
      },
    }
  }

  return {
    openapi: '3.1.0',
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    info: {
      title: 'Yihetong Unified AI Gateway API',
      version: CONTRACT_PLUGIN_VERSION,
      description: `Co-sourced OpenAPI 3.1.0 specification generated from the unified ${MCP_BASELINE_SCHEMA} tool registry.`,
      'x-yht-baseline': MCP_BASELINE_SCHEMA,
      'x-yht-enabled-packs': [...effectivePacks],
      'x-yht-tool-count': toolDefs.length,
    },
    servers: [
      { url: publicBaseUrl, description: 'Yihetong Unified AI Gateway' },
    ],
    security: [
      { bearerAuth: [] },
      { bearerAuth: [], s2sHeaders: [] },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'OAuth2 or S2S Secret',
          description: 'OAuth 2.1 Bearer access token or S2S client secret paired with X-Yht-External-User and X-Yht-External-Provider.',
        },
        s2sHeaders: {
          type: 'apiKey',
          in: 'header',
          name: 'X-Yht-External-User',
          description: 'External principal identifier required in S2S multi-user mode alongside Authorization: Bearer <s2sClientSecret> and optional X-Yht-External-Provider (default: emoo).',
        },
      },
      parameters: {
        YhtSubjectHeader: {
          name: 'X-Yht-Subject',
          in: 'header',
          required: false,
          description: 'Request-scoped signing subject isolation: personal or company:<positive-id>.',
          schema: { type: 'string', pattern: '^(personal|company:[1-9]\\d*)$' },
        },
        YhtApprovalAssertionHeader: {
          name: 'X-Yht-Approval-Assertion',
          in: 'header',
          required: false,
          description: 'Server-signed S2S HMAC-SHA256 human approval assertion (<ts>.<nonce>.<hexHmac>) for confirmation-gated writes.',
          schema: { type: 'string' },
        },
        IdempotencyKeyHeader: {
          name: 'Idempotency-Key',
          in: 'header',
          required: false,
          description: 'Client idempotency key for write deduplication and payload conflict detection.',
          schema: { type: 'string', minLength: 1, maxLength: 128 },
        },
        YhtToolPacksHeader: {
          name: 'X-Yht-Tool-Packs',
          in: 'header',
          required: false,
          description: 'Optional comma-separated tool packs to narrow (never expand) server-enabled packs.',
          schema: { type: 'string' },
        },
      },
      schemas: {
        ToolPassResponse: {
          type: 'object',
          properties: {
            status: { const: 'pass' },
            operation: { type: 'string' },
            data: {},
          },
          required: ['status', 'operation', 'data'],
        },
        ToolFailResponse: {
          type: 'object',
          properties: {
            status: { const: 'fail' },
            code: { type: 'string' },
            message: { type: 'string' },
            details: { type: 'array', items: {} },
          },
          required: ['status', 'code', 'message'],
        },
      },
    },
    paths,
  }
}

function assertBatchGatesReady(bootstrap, requiredCount) {
  const { productAuthorization, signingReadiness, contractQuota } = bootstrap.gates
  if (!productAuthorization.signingCreationAllowed) {
    throw new YhtError('当前客户实例未获得正式签署授权，请前往开放智能平台完成授权后重试。', {
      code: 'COMMERCIAL_AUTHORIZATION_REQUIRED',
      details: [{ openIntelligentPlatform: bootstrap.recoveryEntries.openIntelligentPlatform }],
    })
  }
  if (!signingReadiness.configured || !signingReadiness.openPlatformAvailable) {
    throw new YhtError(signingReadiness.reasonText || '当前签署应用未配置或不可用，请检查配置后重试。', {
      code: 'SIGNING_PROVIDER_UNAVAILABLE',
      details: [{ reasonCode: signingReadiness.reasonCode }],
    })
  }
  const available = Number(contractQuota.available || 0)
  if (!contractQuota.sufficient || available < requiredCount) {
    throw new YhtError(CONTRACT_QUOTA_INSUFFICIENT_MESSAGE, {
      code: 'CONTRACT_QUOTA_INSUFFICIENT',
      details: [{
        requiredCount,
        available,
        quotaRecovery: bootstrap.recoveryEntries,
        recoveryEntries: bootstrap.recoveryEntries,
      }],
    })
  }
  if (!signingReadiness.startContractAllowed) {
    throw new YhtError(signingReadiness.reasonText || 'Signing provider is not ready', {
      code: 'SIGNING_PROVIDER_UNAVAILABLE',
    })
  }
}

function resolveBatchTemplateItems(tpl, items) {
  const rawSigners = tpl._internal?.rawSigners || []
  const rawComponents = tpl._internal?.rawComponents || []
  const unsupported = rawComponents.filter((item) => !componentCapabilities(item).supported)
  if (unsupported.length > 0) {
    throw new YhtError('Template contains unsupported image or ID-card components', {
      code: 'TEMPLATE_COMPONENT_UNSUPPORTED',
      details: unsupported.map((item) => ({ id: item.id, name: item.name || null, componentType: item.componentType })),
    })
  }

  return items.map((item, itemIndex) => {
    const mappedSigners = rawSigners.map((signer) => ({
      id: signer.id ?? null,
      signerType: signer.signerType,
      signerFlag: signer.signerFlag,
      signerBoxColor: signer.signerBoxColor,
      ctSignerId: signer.ctSignerId,
      person: null,
      company: null,
      requireVideo: false,
    }))
    const mappedComponents = rawComponents.map((comp) => ({
      id: comp.id ?? null,
      name: comp.name ?? null,
      componentType: comp.componentType,
      ctSignerId: comp.ctSignerId,
      required: Boolean(comp.required),
      positionX: comp.positionX,
      positionY: comp.positionY,
      pageNum: comp.pageNum,
      width: comp.width,
      height: comp.height,
      pageWidth: comp.pageWidth,
      pageHeight: comp.pageHeight,
      fieldKey: comp.fieldKey ?? null,
      parentFieldKey: comp.parentFieldKey ?? null,
      componentOptions: comp.componentOptions ?? null,
      value: '',
    }))

    for (const p of item.signers) {
      const hasSlot = Boolean(p.slot)
      const hasCtId = p.ctSignerId !== undefined && p.ctSignerId !== null && p.ctSignerId !== ''
      let targetSigner = null
      if (!hasSlot && !hasCtId && mappedSigners.length === 1 && item.signers.length === 1) {
        targetSigner = mappedSigners[0]
      } else {
        if (hasSlot === hasCtId) {
          throw new YhtError(`Batch item[${itemIndex}] must specify exactly one template signer locator: slot or ctSignerId`, {
            code: 'SIGNER_LOCATOR_INVALID',
          })
        }
        const numericSlot = hasCtId ? positiveInteger(p.ctSignerId, 'ctSignerId') : null
        targetSigner = mappedSigners.find((candidate) => (numericSlot !== null
          ? String(candidate.ctSignerId).trim() === numericSlot
          : candidate.signerFlag === p.slot))
      }
      if (!targetSigner) {
        throw new YhtError(`Batch item[${itemIndex}] template signer slot was not found`, { code: 'SIGNER_SLOT_NOT_FOUND' })
      }
      const expectedType = Number(targetSigner.signerType) === 1 ? 'personal' : 'company'
      if (expectedType !== p.type) {
        throw new YhtError(`Batch item[${itemIndex}] template signer slot requires ${expectedType}`, { code: 'SIGNER_TYPE_MISMATCH' })
      }
      if (p.type === 'personal') {
        targetSigner.person = { name: p.name.trim(), mobile: p.mobile.trim() }
        targetSigner.company = null
      } else {
        if (!p.agentName) {
          throw new YhtError(`Batch item[${itemIndex}] agentName is required for company participants`, { code: 'INPUT_REQUIRED' })
        }
        targetSigner.person = null
        targetSigner.company = { name: p.name.trim(), agentName: p.agentName.trim(), agentMobile: p.mobile.trim() }
      }
      targetSigner.requireVideo = Boolean(p.requireVideo)
    }

    for (const signer of mappedSigners) {
      if ((signer.type === 0 || Number(signer.signerType) === 1) && (!signer.person?.name || !signer.person?.mobile)) {
        throw new YhtError(`Batch item[${itemIndex}] personal signer ${signer.signerFlag || ''} is incomplete`, { code: 'PARTICIPANT_INCOMPLETE' })
      }
      if ((signer.type === 1 || Number(signer.signerType) === 2)
        && (!signer.company?.name || !signer.company?.agentName || !signer.company?.agentMobile)) {
        throw new YhtError(`Batch item[${itemIndex}] company signer ${signer.signerFlag || ''} is incomplete`, { code: 'PARTICIPANT_INCOMPLETE' })
      }
    }

    if (Array.isArray(item.components)) {
      for (const field of item.components) {
        const hasKey = Boolean(field.fieldKey)
        const hasCompId = field.componentId !== undefined && field.componentId !== null && field.componentId !== ''
        if (hasKey === hasCompId) {
          throw new YhtError(`Batch item[${itemIndex}] must specify exactly one template field locator: fieldKey or componentId`, {
            code: 'FIELD_LOCATOR_INVALID',
          })
        }
        const numericId = hasCompId ? positiveInteger(field.componentId, 'componentId') : null
        const matched = mappedComponents.filter((candidate) => (numericId !== null
          ? String(candidate.id).trim() === numericId
          : candidate.fieldKey === field.fieldKey))
        if (matched.length === 0) {
          throw new YhtError(`Batch item[${itemIndex}] template field was not found: ${field.fieldKey || field.componentId}`, {
            code: 'TEMPLATE_FIELD_NOT_FOUND',
          })
        }
        for (const comp of matched) comp.value = field.value
      }
    }

    const missingFields = mappedComponents.filter((comp) => {
      const cap = componentCapabilities(comp)
      return comp.required && !cap.systemGenerated && !cap.hasDefault && !String(comp.value || '').trim()
    })
    if (missingFields.length > 0) {
      throw new YhtError(`Batch item[${itemIndex}] required template fields are incomplete`, {
        code: 'TEMPLATE_FIELDS_INCOMPLETE',
        details: missingFields.map((comp) => ({ itemIndex, id: comp.id, fieldKey: comp.fieldKey || null, name: comp.name || null })),
      })
    }

    return {
      signers: mappedSigners,
      components: mappedComponents,
    }
  })
}

function buildGatewayToolDefinitions({
  config,
  store,
  baseClient,
  requestContext = null,
  getPublicBaseUrl,
  effectivePacks = config.enabledPacks,
}) {
  const tenantId = config.tenantId
  const nowMs = () => config.nowImpl()
  const definedByName = new Map()

  const defineTool = (name, meta, handler) => {
    const baseline = TOOL_METADATA_BY_NAME.get(name)
    if (!baseline) {
      throw new YhtError(`Tool ${name} is not declared in ALL_MCP_TOOLS`, { code: 'CONFIG_INVALID' })
    }
    definedByName.set(name, {
      ...baseline,
      title: meta.title,
      description: meta.description,
      inputSchema: meta.inputSchema,
      annotations: meta.annotations,
      handler,
    })
  }

  async function resolveBoundSession(subjectOverride = null) {
    if (!requestContext) {
      throw new YhtError('Authentication context is required', { code: 'AUTH_REQUIRED' })
    }
    const requestedSubject = subjectOverride !== undefined && subjectOverride !== null
      ? normalizeSubject(subjectOverride, { required: false })
      : requestContext.subject

    if (requestContext.authMode === 'oauth2') {
      const effectiveSubject = requestedSubject || requestContext.subject || null
      return {
        bound: true,
        principalKey: requestContext.principalKey,
        userId: requestContext.userId,
        subject: effectiveSubject,
        client: baseClient.withSession({
          accessToken: requestContext.yhtAccessToken,
          subject: effectiveSubject,
        }),
      }
    }

    // S2S mode: mint short-lived Yihetong session per request (with optional subject check)
    const cacheKey = requestedSubject || '__default__'
    if (!requestContext._mintCache) requestContext._mintCache = new Map()
    let minted = requestContext._mintCache.get(cacheKey)
    if (!minted) {
      minted = await baseClient.mintPrincipalSession({
        externalProvider: requestContext.externalProvider,
        externalUserId: requestContext.externalUserId,
        subject: requestedSubject || undefined,
      })
      requestContext._mintCache.set(cacheKey, minted)
    }

    if (!minted || minted.bound === false || minted.code === 'AI_PRINCIPAL_UNBOUND') {
      return {
        bound: false,
        code: 'AI_PRINCIPAL_UNBOUND',
        principalKey: requestContext.principalKey,
        externalProvider: requestContext.externalProvider,
        externalUserId: requestContext.externalUserId,
        subject: requestedSubject || null,
        client: null,
      }
    }
    if (!minted.accessToken) {
      throw new YhtError('Session mint response did not contain an access token', {
        code: 'REMOTE_RESPONSE_INVALID',
      })
    }
    const effectiveSubject = requestedSubject || minted.subject || null
    return {
      bound: true,
      principalKey: requestContext.principalKey,
      userId: minted.userId === undefined || minted.userId === null ? null : String(minted.userId),
      phoneMasked: minted.phoneMasked || null,
      subject: effectiveSubject,
      client: baseClient.withSession({
        accessToken: minted.accessToken,
        subject: effectiveSubject,
      }),
    }
  }

  async function requireBoundSession(subjectOverride = null) {
    const session = await resolveBoundSession(subjectOverride)
    if (!session.bound) {
      throw new YhtError('当前外部账号尚未绑定一合通账号，请先调用 context_bootstrap 或 auth_handoff_link 获取绑定入口。', {
        code: 'AI_PRINCIPAL_UNBOUND',
        details: [{ bindRequired: true, externalProvider: session.externalProvider }],
      })
    }
    return session
  }

  async function resolveBoundAdminSession() {
    if (!requestContext) {
      throw new YhtError('Authentication context is required', { code: 'AUTH_REQUIRED' })
    }
    const externalProvider = requestContext.authMode === 's2s'
      ? requestContext.externalProvider
      : 'yht_oauth'
    const externalUserId = requestContext.authMode === 's2s'
      ? requestContext.externalUserId
      : String(requestContext.userId || '')
    if (!externalUserId) {
      throw new YhtError('Unable to resolve external principal for admin binding', { code: 'ADMIN_AUTH_REQUIRED' })
    }
    if (!requestContext._adminMintCache) {
      requestContext._adminMintCache = await baseClient.mintAdminSession({
        externalProvider,
        externalUserId,
      })
    }
    const minted = requestContext._adminMintCache
    if (!minted || minted.bound === false || minted.code === 'AI_ADMIN_PRINCIPAL_UNBOUND') {
      return {
        bound: false,
        code: 'AI_ADMIN_PRINCIPAL_UNBOUND',
        externalProvider,
        externalUserId,
        pfAccessToken: null,
      }
    }
    if (!minted.pfAccessToken || typeof minted.pfAccessToken !== 'string') {
      throw new YhtError('Admin session mint response did not contain a pfAccessToken', {
        code: 'REMOTE_RESPONSE_INVALID',
      })
    }
    return {
      bound: true,
      principalType: 'admin',
      adminId: minted.adminId === undefined || minted.adminId === null ? null : String(minted.adminId),
      phoneMasked: minted.phoneMasked || null,
      approvalRoleId: minted.approvalRoleId ?? null,
      pfAccessToken: minted.pfAccessToken,
      externalProvider,
      externalUserId,
    }
  }

  async function buildAdminBindHandoff(externalProvider, externalUserId) {
    const issued = await baseClient.issueAdminBindCode({
      externalProvider,
      externalUserId,
    })
    const adminBindCode = issued?.bindCode
    if (!adminBindCode) {
      throw new YhtError('Yihetong API did not return an admin bindCode', { code: 'REMOTE_RESPONSE_INVALID' })
    }
    const bindBase = config.adminBindPortalBaseUrl || `${getPublicBaseUrl()}/ai-admin-bind`
    const bindUrlObj = new URL(bindBase)
    bindUrlObj.searchParams.set('bindCode', adminBindCode)
    bindUrlObj.searchParams.set('provider', externalProvider)
    bindUrlObj.searchParams.set('principalType', 'admin')
    return {
      bound: false,
      code: 'AI_ADMIN_PRINCIPAL_UNBOUND',
      principalType: 'admin',
      externalProvider,
      externalUserId,
      adminBindCode,
      expiresInSeconds: Number(issued?.expiresInSeconds || 600),
      adminBindUrl: bindUrlObj.href,
    }
  }

  async function requireBoundAdminSession() {
    const session = await resolveBoundAdminSession()
    if (!session.bound) {
      return {
        bound: false,
        handoff: await buildAdminBindHandoff(session.externalProvider, session.externalUserId),
      }
    }
    return session
  }

  async function buildBindHandoff() {
    const issued = await baseClient.issueBindCode({
      externalProvider: requestContext.externalProvider,
      externalUserId: requestContext.externalUserId,
    })
    const bindCode = issued?.bindCode
    if (!bindCode) {
      throw new YhtError('Yihetong API did not return a bindCode', { code: 'REMOTE_RESPONSE_INVALID' })
    }
    const bindBase = config.bindPortalBaseUrl || `${getPublicBaseUrl()}/ai-bind`
    const bindUrlObj = new URL(bindBase)
    bindUrlObj.searchParams.set('bindCode', bindCode)
    bindUrlObj.searchParams.set('provider', requestContext.externalProvider)
    return {
      bound: false,
      code: 'AI_PRINCIPAL_UNBOUND',
      externalProvider: requestContext.externalProvider,
      externalUserId: requestContext.externalUserId,
      bindCode,
      expiresInSeconds: Number(issued?.expiresInSeconds || 600),
      bindUrl: bindUrlObj.href,
    }
  }

  function verifyActionConfirmation({
    action,
    confirmationToken,
    draftId = null,
    contractId = null,
    targetId,
    previewHash,
    idempotencyKey = null,
    subject = 'default',
  }) {
    if (confirmationToken) {
      store.verifyApprovedConfirmation({
        token: confirmationToken,
        tenantId,
        principalKey: requestContext.principalKey,
        action,
        draftId,
        contractId,
        previewHash,
        subject,
        idempotencyKey,
        consume: true,
      })
      return { verifiedBy: 'confirmation_token' }
    }
    if (requestContext.authMode === 's2s' && requestContext.approvalAssertionHeader) {
      const approvalSecret = config.approvalSigningSecret || config.s2sClientSecret
      const verified = verifyApprovalAssertion({
        headerValue: requestContext.approvalAssertionHeader,
        secret: approvalSecret,
        provider: requestContext.externalProvider,
        externalUser: requestContext.externalUserId,
        targetId,
        previewHash,
        nowMs: nowMs(),
      })
      store.checkAndRecordAssertion({
        nonceKey: verified.nonceKey,
        tenantId,
        principalKey: requestContext.principalKey,
        action,
        targetId,
        previewHash,
        idempotencyKey,
        subject,
        expiresAt: verified.expiresAt,
      })
      return { verifiedBy: 's2s_approval_assertion' }
    }
    throw new YhtError(`Explicit human confirmation is required for ${action}`, {
      code: 'CONFIRMATION_REQUIRED',
      details: [{ action, targetId: String(targetId) }],
    })
  }

  // 1. setup_status
  defineTool('setup_status', {
    title: 'Show unified Yihetong MCP baseline readiness',
    description: 'Return non-secret baseline version, transport, gateway URL, OAuth 2.1 discovery URL, OpenAPI 3.1 URL, enabled tool packs, supported auth modes, and active tool count.',
    inputSchema: z.object({}).strict(),
    annotations: readOnly,
  }, () => {
    const publicBaseUrl = getPublicBaseUrl()
    const gatewayUrl = `${publicBaseUrl}${config.mcpPath}`
    const activeMetadata = resolveEnabledToolMetadata(effectivePacks)
    return buildSetupStatusPayload({
      ready: true,
      mode: config.tenantId === 'yihetong-official' ? 'official' : 'private',
      transport: 'streamable-http',
      authMode: requestContext?.authMode || null,
      authModes: config.authModes,
      gatewayUrl,
      openApiUrl: `${publicBaseUrl}/ai-gw/v1/openapi.json`,
      enabledPacks: [...effectivePacks],
      toolCount: activeMetadata.length,
      connection: {
        tenantId: config.tenantId,
        apiBaseUrl: config.apiBaseUrl,
        mcpUrl: gatewayUrl,
      },
    })
  })

  // 2. context_bootstrap
  defineTool('context_bootstrap', {
    title: 'Bootstrap Yihetong user context and gates',
    description: 'Aggregate redacted user profile, available signing subjects, personal auth status, three readiness gates, and allowlisted recovery entries. For unbound S2S principals, returns bound=false with bindCode and bindUrl.',
    inputSchema: z.object({
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await resolveBoundSession(input.subject)
    if (!session.bound) {
      return buildBindHandoff()
    }
    const data = await session.client.contextBootstrap()
    return {
      ...data,
      principalKey: session.principalKey,
      authMode: requestContext.authMode,
    }
  })

  // 2. auth_handoff_link
  defineTool('auth_handoff_link', {
    title: 'Generate hosted or allowlisted auth/recovery handoff link',
    description: 'Generate a browser handoff link for account binding, personal authentication, company authentication, or contract quota recovery without desktop popups.',
    inputSchema: z.object({
      purpose: z.enum(['bind_account', 'personal_auth', 'company_auth', 'quota_recovery']).default('bind_account'),
      subject: subjectSchema.optional(),
      recoveryOption: z.string().min(1).optional(),
      personalAuthPayload: z.object({
        nickname: z.string().min(1).optional(),
        idNumber: z.string().min(1).optional(),
        reAuth: z.boolean().optional(),
      }).strict().optional(),
      companyAuthPayload: z.object({
        name: z.string().min(1).optional(),
        creditCode: z.string().min(1).optional(),
        nickName: z.string().min(1).optional(),
        idNumber: z.string().min(1).optional(),
        license: z.string().min(1).optional(),
        type: z.int().optional(),
        reAuth: z.boolean().optional(),
      }).strict().optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    if (input.purpose === 'bind_account') {
      if (requestContext.authMode === 's2s') {
        const session = await resolveBoundSession(input.subject)
        const handoff = await buildBindHandoff()
        return { ...handoff, bound: session.bound, purpose: 'bind_account' }
      }
      return { bound: true, purpose: 'bind_account', message: 'Already authenticated via OAuth 2.1' }
    }
    const session = await requireBoundSession(input.subject)
    if (input.purpose === 'personal_auth') {
      const result = input.personalAuthPayload
        ? await session.client.personalAuthStart(input.personalAuthPayload)
        : await session.client.personalAuthHandoff()
      return { purpose: 'personal_auth', ...result }
    }
    if (input.purpose === 'company_auth') {
      const result = input.companyAuthPayload
        ? await session.client.companyAuthStart(input.companyAuthPayload)
        : await session.client.companyAuthStatus()
      return { purpose: 'company_auth', ...result }
    }
    const bootstrap = await session.client.contextBootstrap()
    const options = bootstrap.recoveryEntries.quotaRecoveryOptions
    const platform = bootstrap.recoveryEntries.openIntelligentPlatform
    const selected = input.recoveryOption === 'open_intelligent_platform' && platform
      ? { id: 'open_intelligent_platform', label: platform.label, url: platform.url }
      : input.recoveryOption
        ? options.find((item) => item.id === input.recoveryOption) || null
        : options[0] || (platform ? { id: 'open_intelligent_platform', label: platform.label, url: platform.url } : null)
    return {
      purpose: 'quota_recovery',
      options,
      openIntelligentPlatform: platform,
      selectedOption: selected,
      handoffUrl: selected?.url || null,
    }
  })

  // 3. template_list
  defineTool('template_list', {
    title: 'List contract templates',
    description: 'List available contract templates with redacted metadata and no raw storage URLs.',
    inputSchema: z.object({
      pageNum: z.int().positive().default(1),
      pageSize: z.int().positive().max(100).default(20),
      name: z.string().optional(),
      categoryId: idSchema.optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.templateList(input)
  })

  // 4. template_get
  defineTool('template_get', {
    title: 'Inspect contract template details and approval policy',
    description: 'Fetch contract template signer slots, component capabilities, and internal approval config (approvalRequired).',
    inputSchema: z.object({
      templateId: idSchema,
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.templateGet(input.templateId, { includeInternalSource: false })
  })

  // 5. signer_contacts_list
  defineTool('signer_contacts_list', {
    title: 'List frequent signer contacts',
    description: 'List saved signer contacts for the current user with masked phone numbers.',
    inputSchema: z.object({
      userType: z.int().min(0).max(2).optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.signerContactsList({ userType: input.userType })
  })

  // 6. company_seal_list
  defineTool('company_seal_list', {
    title: 'List available company seals',
    description: 'List authorized company seals for the active company signing subject.',
    inputSchema: z.object({
      sealType: z.int().optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.companySealList({ sealType: input.sealType })
  })

  // 7. file_ingest
  defineTool('file_ingest', {
    title: 'Upload contract file from base64 payload',
    description: 'Validate extension and 20 MiB size limit, upload to Yihetong storage, and return an isolated fileToken without exposing storage URLs.',
    inputSchema: z.object({
      filename: z.string().min(1).max(255),
      contentBase64: z.string().min(1),
      contentType: z.string().min(1).default('application/octet-stream'),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const buffer = Buffer.from(input.contentBase64, 'base64')
    if (buffer.length <= 0 || buffer.length > CONTRACT_MAX_UPLOAD_BYTES) {
      throw new YhtError('File payload must be non-empty and at most 20 MiB', { code: 'FILE_SIZE_INVALID' })
    }
    const ext = path.extname(path.basename(input.filename)).toLowerCase()
    if (!CONTRACT_ALLOWED_EXTENSIONS.has(ext)) {
      throw new YhtError(`Unsupported contract file extension: ${ext || '<none>'}`, { code: 'FILE_TYPE_UNSUPPORTED' })
    }
    const uploaded = await session.client.fileIngestBuffer({
      bytes: buffer,
      filename: input.filename,
      contentType: input.contentType,
    })
    const stored = store.putUpload({
      tenantId,
      principalKey: session.principalKey,
      url: uploaded.url,
      name: uploaded.name,
      size: uploaded.size,
      sha256: uploaded.sha256,
      contentType: uploaded.contentType,
    })
    return {
      fileToken: stored.fileToken,
      filename: stored.name,
      size: stored.size,
      sha256: stored.sha256,
      contentType: stored.contentType,
    }
  })

  const participantInputSchema = z.object({
    type: z.enum(['personal', 'company']),
    slot: z.string().min(1).optional(),
    ctSignerId: idSchema.optional(),
    name: z.string().min(1),
    mobile: z.string().min(5).max(32),
    agentName: z.string().min(1).optional(),
    requireVideo: z.boolean().default(false),
  }).strict()

  const fieldInputSchema = z.object({
    fieldKey: z.string().min(1).optional(),
    componentId: idSchema.optional(),
    value: z.union([z.string(), z.number(), z.boolean()]).transform(String),
  }).strict()

  // 8. draft_upsert
  defineTool('draft_upsert', {
    title: 'Create or update an isolated contract draft',
    description: 'Create or update a file- or template-based draft including participants, template fields, and reviewDecision. Any content change increments version and invalidates previous previewHash.',
    inputSchema: z.object({
      draftId: z.string().min(1).max(128).optional(),
      mode: z.enum(['file', 'template']).optional(),
      businessNo: z.string().min(1).max(128).optional(),
      name: z.string().min(1).max(200).optional(),
      endTime: z.string().min(1).optional(),
      subject: subjectSchema.optional(),
      fileToken: z.string().min(1).optional(),
      templateId: idSchema.optional(),
      requireVideo: z.boolean().optional(),
      participants: z.array(participantInputSchema).optional(),
      fields: z.array(fieldInputSchema).optional(),
      reviewDecision: z.enum(['reviewed', 'skipped']).optional(),
    }).strict(),
    annotations: localNonIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const draftId = input.draftId || `draft_${randomUUID()}`
    const existing = store.getDraft({
      tenantId,
      principalKey: session.principalKey,
      draftId,
    })

    let draft
    let mutated = false

    if (!existing) {
      if (!input.mode) throw new YhtError('mode (file or template) is required when creating a draft', { code: 'INPUT_REQUIRED' })
      if (!input.businessNo) throw new YhtError('businessNo is required when creating a draft', { code: 'INPUT_REQUIRED' })
      if (!input.name) throw new YhtError('name is required when creating a draft', { code: 'INPUT_REQUIRED' })
      if (!input.endTime) throw new YhtError('endTime is required when creating a draft', { code: 'INPUT_REQUIRED' })
      if (!Number.isFinite(Date.parse(input.endTime)) || Date.parse(input.endTime) <= nowMs()) {
        throw new YhtError('endTime must be a future ISO date-time', { code: 'END_TIME_INVALID' })
      }
      const draftSubject = normalizeSubject(input.subject || session.subject || 'personal', { required: true })
      draft = {
        draftId,
        version: 1,
        mode: input.mode,
        businessNo: input.businessNo.trim(),
        name: input.name.trim(),
        endTime: input.endTime.trim(),
        subject: draftSubject,
        requireVideo: Boolean(input.requireVideo),
        approvalRequired: false,
        approvalFlowId: null,
        approvalFlowName: null,
        signers: [],
        components: [],
        reviewDecision: null,
        previewHash: null,
        lastPreview: null,
      }
      if (input.mode === 'file') {
        if (!input.fileToken) throw new YhtError('fileToken is required for file drafts', { code: 'INPUT_REQUIRED' })
        const upload = store.getUpload({
          tenantId,
          principalKey: session.principalKey,
          fileToken: input.fileToken,
        })
        if (!upload) throw new YhtError('Uploaded fileToken was not found for this user', { code: 'UPLOAD_NOT_FOUND' })
        draft.fileToken = upload.fileToken
        draft.fileName = upload.name
        draft.fileSha256 = upload.sha256
      } else {
        if (input.templateId === undefined) throw new YhtError('templateId is required for template drafts', { code: 'INPUT_REQUIRED' })
        const tplClient = session.client.withSession({ subject: draftSubject })
        const tpl = await tplClient.templateGet(input.templateId, { includeInternalSource: true })
        draft.templateId = tpl.id
        draft.templateName = tpl.name
        draft.templateSourceName = tpl.fileName
        draft.templateSourceUrl = tpl._internal.templateSourceUrl
        draft.templateFileSize = tpl._internal.templateFileSize
        draft.approvalRequired = tpl.approvalRequired
        draft.approvalFlowId = tpl.approvalFlowId
        draft.approvalFlowName = tpl.approvalFlowName
        draft.signers = tpl._internal.rawSigners.map((item) => ({
          id: item.id ?? null,
          signerType: item.signerType,
          signerFlag: item.signerFlag,
          signerBoxColor: item.signerBoxColor,
          ctSignerId: item.ctSignerId,
          person: null,
          company: null,
          requireVideo: false,
        }))
        draft.components = tpl._internal.rawComponents.map((item) => ({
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
      mutated = true
    } else {
      draft = existing
      if (input.mode && input.mode !== draft.mode) {
        throw new YhtError('Draft mode cannot be changed after creation', { code: 'DRAFT_MODE_INVALID' })
      }
      if (input.name !== undefined) { draft.name = input.name.trim(); mutated = true }
      if (input.businessNo !== undefined) { draft.businessNo = input.businessNo.trim(); mutated = true }
      if (input.endTime !== undefined) {
        if (!Number.isFinite(Date.parse(input.endTime)) || Date.parse(input.endTime) <= nowMs()) {
          throw new YhtError('endTime must be a future ISO date-time', { code: 'END_TIME_INVALID' })
        }
        draft.endTime = input.endTime.trim()
        mutated = true
      }
      if (input.subject !== undefined) {
        draft.subject = normalizeSubject(input.subject, { required: true })
        mutated = true
      }
      if (input.requireVideo !== undefined) { draft.requireVideo = Boolean(input.requireVideo); mutated = true }
      if (input.fileToken !== undefined) {
        if (draft.mode !== 'file') throw new YhtError('fileToken only applies to file drafts', { code: 'DRAFT_MODE_INVALID' })
        const upload = store.getUpload({
          tenantId,
          principalKey: session.principalKey,
          fileToken: input.fileToken,
        })
        if (!upload) throw new YhtError('Uploaded fileToken was not found for this user', { code: 'UPLOAD_NOT_FOUND' })
        draft.fileToken = upload.fileToken
        draft.fileName = upload.name
        draft.fileSha256 = upload.sha256
        mutated = true
      }
    }

    if (Array.isArray(input.participants)) {
      if (draft.mode === 'file') {
        draft.signers = input.participants.map((p) => {
          if (p.slot !== undefined || p.ctSignerId !== undefined) {
            throw new YhtError('File drafts do not accept template signer locators', { code: 'SIGNER_LOCATOR_INVALID' })
          }
          if (p.type === 'personal') {
            return {
              type: 0,
              person: { name: p.name.trim(), mobile: p.mobile.trim() },
              company: null,
              requireVideo: Boolean(p.requireVideo),
            }
          }
          if (!p.agentName) {
            throw new YhtError('agentName is required for company participants', { code: 'INPUT_REQUIRED' })
          }
          return {
            type: 1,
            person: null,
            company: { name: p.name.trim(), agentName: p.agentName.trim(), agentMobile: p.mobile.trim() },
            requireVideo: Boolean(p.requireVideo),
          }
        })
      } else {
        for (const p of input.participants) {
          const hasSlot = Boolean(p.slot)
          const hasCtId = p.ctSignerId !== undefined && p.ctSignerId !== null && p.ctSignerId !== ''
          if (hasSlot === hasCtId) {
            throw new YhtError('Specify exactly one template signer locator: slot or ctSignerId', { code: 'SIGNER_LOCATOR_INVALID' })
          }
          const numericSlot = hasCtId ? positiveInteger(p.ctSignerId, 'ctSignerId') : null
          const targetSigner = draft.signers.find((item) => numericSlot !== null
            ? String(item.ctSignerId).trim() === numericSlot
            : item.signerFlag === p.slot)
          if (!targetSigner) {
            throw new YhtError('Template signer slot was not found', { code: 'SIGNER_SLOT_NOT_FOUND' })
          }
          const expectedType = Number(targetSigner.signerType) === 1 ? 'personal' : 'company'
          if (expectedType !== p.type) {
            throw new YhtError(`Template signer slot requires ${expectedType}`, { code: 'SIGNER_TYPE_MISMATCH' })
          }
          if (p.type === 'personal') {
            targetSigner.person = { name: p.name.trim(), mobile: p.mobile.trim() }
            targetSigner.company = null
          } else {
            if (!p.agentName) throw new YhtError('agentName is required for company participants', { code: 'INPUT_REQUIRED' })
            targetSigner.person = null
            targetSigner.company = { name: p.name.trim(), agentName: p.agentName.trim(), agentMobile: p.mobile.trim() }
          }
          targetSigner.requireVideo = Boolean(p.requireVideo)
        }
      }
      mutated = true
    }

    if (Array.isArray(input.fields)) {
      if (draft.mode !== 'template') {
        throw new YhtError('fields only apply to template drafts', { code: 'DRAFT_MODE_INVALID' })
      }
      for (const field of input.fields) {
        const hasKey = Boolean(field.fieldKey)
        const hasCompId = field.componentId !== undefined && field.componentId !== null && field.componentId !== ''
        if (hasKey === hasCompId) {
          throw new YhtError('Specify exactly one template field locator: fieldKey or componentId', { code: 'FIELD_LOCATOR_INVALID' })
        }
        const numericId = hasCompId ? positiveInteger(field.componentId, 'componentId') : null
        const matched = draft.components.filter((item) => numericId !== null
          ? String(item.id).trim() === numericId
          : item.fieldKey === field.fieldKey)
        if (matched.length === 0) {
          throw new YhtError(`Template field was not found: ${field.fieldKey || field.componentId}`, { code: 'TEMPLATE_FIELD_NOT_FOUND' })
        }
        for (const comp of matched) comp.value = field.value
      }
      mutated = true
    }

    if (existing && mutated) {
      draft.version = Number(draft.version || 1) + 1
      draft.previewHash = null
      draft.lastPreview = null
    }

    if (input.reviewDecision) {
      const sourceSha256 = draft.mode === 'file'
        ? (draft.fileSha256 || null)
        : (draft.templateSourceUrl ? sha256(draft.templateSourceUrl) : sha256(`template:${draft.templateId}`))
      draft.reviewDecision = {
        decision: input.reviewDecision,
        draftVersion: draft.version,
        sourceSha256,
        decidedAt: new Date(nowMs()).toISOString(),
      }
    }

    const saved = store.putDraft({
      tenantId,
      principalKey: session.principalKey,
      draftId,
    }, draft)

    const upload = saved.mode === 'file' && saved.fileToken
      ? store.getUpload({ tenantId, principalKey: session.principalKey, fileToken: saved.fileToken })
      : null
    return safeDraftProjection(saved, upload)
  })

  // 9. draft_prepare
  defineTool('draft_prepare', {
    title: 'Validate draft, check gates, and issue confirmation handle',
    description: 'Validate participants and fields, check live three-gate readiness, compute deterministic previewHash, and create a hosted /ai-confirm/:token confirmation page.',
    inputSchema: z.object({
      draftId: z.string().min(1),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: localNonIdempotentWrite,
  }, async (input) => {
    const baseSession = await requireBoundSession(input.subject)
    const draft = store.getDraft({
      tenantId,
      principalKey: baseSession.principalKey,
      draftId: input.draftId,
    })
    if (!draft) {
      throw new YhtError('Draft was not found for this principal', { code: 'DRAFT_NOT_FOUND' })
    }
    const readVersion = draft.version
    const subjectSession = await requireBoundSession(draft.subject)
    const upload = draft.mode === 'file' && draft.fileToken
      ? store.getUpload({ tenantId, principalKey: baseSession.principalKey, fileToken: draft.fileToken })
      : null

    const { route, payload } = buildDraftPayload(draft, upload, nowMs())
    const previewHash = computeDraftPreviewHash({
      tenantId,
      principalKey: baseSession.principalKey,
      draft,
      route,
      payload,
    })
    const bootstrap = await subjectSession.client.contextBootstrap()

    draft.previewHash = previewHash
    draft.lastPreview = {
      previewHash,
      subject: draft.subject,
      version: draft.version,
      route,
      at: new Date(nowMs()).toISOString(),
    }
    const savedDraft = store.putDraft({
      tenantId,
      principalKey: baseSession.principalKey,
      draftId: draft.draftId,
    }, draft, { expectedVersion: readVersion })

    const confirmation = store.createConfirmation({
      tenantId,
      principalKey: baseSession.principalKey,
      action: 'contract_commit',
      draftId: draft.draftId,
      previewHash,
      subject: draft.subject,
      summary: {
        contractName: draft.name,
        businessNo: draft.businessNo,
        mode: draft.mode,
        subject: draft.subject,
        approvalRequired: Boolean(draft.approvalRequired),
        approvalFlowName: draft.approvalFlowName || null,
        endTime: draft.endTime,
        signers: draft.signers.map(safeParticipant),
      },
    })

    const publicBaseUrl = getPublicBaseUrl()
    const projected = safeDraftProjection(savedDraft, upload)
    return {
      draft: projected,
      draftId: projected.draftId,
      contractName: projected.name,
      signers: projected.signers,
      previewHash,
      route,
      approvalRequired: Boolean(draft.approvalRequired),
      approvalFlowName: draft.approvalFlowName || null,
      gates: bootstrap.gates,
      startAllowed: bootstrap.gates.startAllowed,
      confirmationRequired: true,
      confirmationToken: confirmation.token,
      confirmationUrl: `${publicBaseUrl}/ai-confirm/${encodeURIComponent(confirmation.token)}`,
      expiresAt: new Date(confirmation.expiresAt).toISOString(),
    }
  })

  // 10. contract_commit
  defineTool('contract_commit', {
    title: 'Commit a prepared contract or submit for internal approval',
    description: 'Execute contract creation (or route to /api/v1/contract-approval/submit when approvalRequired=true). Strictly requires matching previewHash, idempotencyKey, and either an approved confirmationToken or a valid S2S X-Yht-Approval-Assertion.',
    inputSchema: z.object({
      draftId: z.string().min(1),
      previewHash: z.string().regex(SHA256_HEX_PATTERN),
      idempotencyKey: z.string().min(1).max(128),
      confirmationToken: z.string().min(1).optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    const baseSession = await requireBoundSession()
    const draft = store.getDraft({
      tenantId,
      principalKey: baseSession.principalKey,
      draftId: input.draftId,
    })
    if (!draft) {
      throw new YhtError('Draft was not found for this principal', { code: 'DRAFT_NOT_FOUND' })
    }
    const upload = draft.mode === 'file' && draft.fileToken
      ? store.getUpload({ tenantId, principalKey: baseSession.principalKey, fileToken: draft.fileToken })
      : null

    const { route, payload } = buildDraftPayload(draft, upload, nowMs())
    const currentPreviewHash = computeDraftPreviewHash({
      tenantId,
      principalKey: baseSession.principalKey,
      draft,
      route,
      payload,
    })

    if (!draft.previewHash || draft.previewHash !== input.previewHash || currentPreviewHash !== input.previewHash) {
      throw new YhtError('Draft changed after draft_prepare or previewHash mismatch; run draft_prepare again', {
        code: 'PREVIEW_HASH_MISMATCH',
      })
    }

    const confirmationResult = verifyActionConfirmation({
      action: 'contract_commit',
      confirmationToken: input.confirmationToken,
      draftId: draft.draftId,
      targetId: draft.draftId,
      previewHash: currentPreviewHash,
      idempotencyKey: input.idempotencyKey,
      subject: draft.subject,
    })

    const idemScope = {
      tenantId,
      principalKey: baseSession.principalKey,
      subject: draft.subject,
      idempotencyKey: input.idempotencyKey,
    }
    const existingIdem = store.getIdempotency(idemScope)
    if (existingIdem) {
      if (existingIdem.requestHash !== currentPreviewHash) {
        throw new YhtError('idempotencyKey is already bound to a different request payload', {
          code: 'IDEMPOTENCY_CONFLICT',
        })
      }
      if (existingIdem.status === 'completed' && existingIdem.result) {
        return {
          ...existingIdem.result,
          replayed: true,
        }
      }
      if (['pending', 'unknown'].includes(existingIdem.status)) {
        throw new YhtError('Previous commit outcome is unknown; reconcile via contract_list or approval_list first', {
          code: 'WRITE_OUTCOME_UNKNOWN',
        })
      }
    }

    const subjectSession = await requireBoundSession(draft.subject)
    if (draft.mode === 'template' && draft.templateId) {
      const liveTpl = await subjectSession.client.templateGet(draft.templateId)
      if (Boolean(liveTpl.approvalRequired) !== Boolean(draft.approvalRequired)) {
        throw new YhtError('Template internal approval policy changed since draft_prepare; re-run draft_upsert and draft_prepare', {
          code: 'APPROVAL_POLICY_CHANGED',
          details: [{ templateId: draft.templateId, liveApprovalRequired: Boolean(liveTpl.approvalRequired) }],
        })
      }
    }
    const bootstrap = await subjectSession.client.contextBootstrap()
    const { productAuthorization, signingReadiness, contractQuota } = bootstrap.gates

    if (!productAuthorization.signingCreationAllowed) {
      throw new YhtError('当前客户实例未获得正式签署授权，请前往开放智能平台完成授权后重试。', {
        code: 'COMMERCIAL_AUTHORIZATION_REQUIRED',
        details: [{ openIntelligentPlatform: bootstrap.recoveryEntries.openIntelligentPlatform }],
      })
    }
    if (!signingReadiness.configured || !signingReadiness.openPlatformAvailable) {
      throw new YhtError(signingReadiness.reasonText || '当前签署应用未配置或不可用，请检查配置后重试。', {
        code: 'SIGNING_PROVIDER_UNAVAILABLE',
        details: [{ reasonCode: signingReadiness.reasonCode }],
      })
    }
    if (!contractQuota.sufficient) {
      throw new YhtError(CONTRACT_QUOTA_INSUFFICIENT_MESSAGE, {
        code: 'CONTRACT_QUOTA_INSUFFICIENT',
        details: [{ recoveryEntries: bootstrap.recoveryEntries }],
      })
    }
    if (!signingReadiness.startContractAllowed) {
      throw new YhtError(signingReadiness.reasonText || 'Signing provider is not ready', {
        code: 'SIGNING_PROVIDER_UNAVAILABLE',
      })
    }

    const reserved = store.reserveIdempotency(idemScope, { requestHash: currentPreviewHash })
    if (!reserved.reserved) {
      if (reserved.status === 'conflict') {
        throw new YhtError('idempotencyKey is already bound to a different request payload', {
          code: 'IDEMPOTENCY_CONFLICT',
        })
      }
      if (reserved.status === 'completed' && reserved.existing?.result) {
        return { ...reserved.existing.result, replayed: true }
      }
      throw new YhtError('Previous commit outcome is unknown or in progress; reconcile via contract_list or approval_list first', {
        code: 'WRITE_OUTCOME_UNKNOWN',
      })
    }

    try {
      let result
      if (route === 'approval_submit') {
        const submitted = await subjectSession.client.approvalSubmit(payload)
        if (submitted?.id === undefined || submitted?.id === null) {
          throw new YhtError('Approval submission response has no approval id; reconcile via approval_list before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
          })
        }
        let approvalId
        try {
          approvalId = positiveInteger(submitted.id, 'approvalId')
        } catch {
          throw new YhtError('Approval submission response returned an invalid approval id; reconcile via approval_list before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
          })
        }
        result = {
          route: 'approval_submit',
          approvalRequired: true,
          approvalId,
          approval: safeApproval(submitted),
          draftId: draft.draftId,
          businessNo: draft.businessNo,
          subject: draft.subject,
          previewHash: currentPreviewHash,
          idempotencyKey: input.idempotencyKey,
          verifiedBy: confirmationResult.verifiedBy,
          replayed: false,
        }
      } else {
        const created = route === 'contract_start_file'
          ? await subjectSession.client.contractStartFile(payload)
          : await subjectSession.client.contractStartTemplate(payload)
        if (created?.status === false) {
          throw new YhtError(created.reason || 'Contract creation failed', { code: 'CONTRACT_START_FAILED' })
        }
        if (created?.id === undefined || created?.id === null) {
          throw new YhtError('Contract start response has no contract id; reconcile before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
          })
        }
        let contractId
        try {
          contractId = positiveInteger(created.id, 'contractId')
        } catch {
          throw new YhtError('Contract start response returned an invalid contract id; reconcile before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
          })
        }
        let signingUrl = null
        if (typeof created?.signUrl === 'string' && created.signUrl.trim()) {
          try {
            signingUrl = safeLaunchUrl(created.signUrl.trim(), subjectSession.client.targetOrigin, subjectSession.client.launchHosts).href
          } catch {
            signingUrl = null
          }
        }
        result = {
          route,
          approvalRequired: false,
          contractId,
          draftId: draft.draftId,
          businessNo: draft.businessNo,
          subject: draft.subject,
          previewHash: currentPreviewHash,
          idempotencyKey: input.idempotencyKey,
          isSigner: Boolean(created?.isSigner),
          signingUrl,
          verifiedBy: confirmationResult.verifiedBy,
          replayed: false,
        }
      }

      store.putIdempotency(idemScope, {
        requestHash: currentPreviewHash,
        status: 'completed',
        result,
      })
      return result
    } catch (error) {
      const definitelyFailed = error?.code === 'CONTRACT_START_FAILED'
      store.putIdempotency(idemScope, {
        requestHash: currentPreviewHash,
        status: definitelyFailed ? 'failed' : 'unknown',
        result: null,
        errorCode: error?.code || 'WRITE_OUTCOME_UNKNOWN',
      })
      throw error
    }
  })

  // 11. contract_list
  defineTool('contract_list', {
    title: 'List contracts',
    description: 'List contracts for the current principal and signing subject with redacted metadata.',
    inputSchema: z.object({
      state: z.int().optional(),
      self: z.int().optional(),
      startedByMe: z.boolean().optional(),
      pageNum: z.int().positive().default(1),
      pageSize: z.int().positive().max(100).default(20),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.contractList(input)
  })

  // 12. contract_status
  defineTool('contract_status', {
    title: 'Get contract status and optional provider sync',
    description: 'Fetch redacted contract detail and optionally synchronize provider signing status first.',
    inputSchema: z.object({
      contractId: idSchema,
      sync: z.boolean().default(false),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.contractStatus(input.contractId, { sync: input.sync })
  })

  // 13. contract_signing_link
  defineTool('contract_signing_link', {
    title: 'Get allowlisted contract signing link',
    description: 'Return an allowlisted signing link for a single contract or batch-sign link for multiple contracts (2..10).',
    inputSchema: z.object({
      contractId: idSchema.optional(),
      contractIds: z.array(idSchema).min(1).max(10).optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteIdempotentWrite,
  }, async (input) => {
    if (input.contractId === undefined && (!input.contractIds || input.contractIds.length === 0)) {
      throw new YhtError('Specify contractId or contractIds', { code: 'INPUT_REQUIRED' })
    }
    const session = await requireBoundSession(input.subject)
    return session.client.contractSigningLink({
      contractId: input.contractId,
      contractIds: input.contractIds,
      userId: session.userId,
    })
  })

  // 14. contract_urge
  defineTool('contract_urge', {
    title: 'Urge pending contract signers',
    description: 'Send a signing reminder for a pending contract. Requires an approved confirmationToken or valid S2S X-Yht-Approval-Assertion (pass prepareConfirmation=true to obtain a confirmation link).',
    inputSchema: z.object({
      contractId: idSchema,
      confirmationToken: z.string().min(1).optional(),
      idempotencyKey: z.string().min(1).max(128).optional(),
      prepareConfirmation: z.boolean().default(false),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const contractId = positiveInteger(input.contractId, 'contractId')
    const effectiveSubject = session.subject || 'personal'
    const actionPreviewHash = computeActionPreviewHash({
      action: 'contract_urge',
      tenantId,
      principalKey: session.principalKey,
      subject: effectiveSubject,
      contractId,
    })
    if (input.prepareConfirmation) {
      const confirmation = store.createConfirmation({
        tenantId,
        principalKey: session.principalKey,
        action: 'contract_urge',
        contractId,
        previewHash: actionPreviewHash,
        subject: effectiveSubject,
        summary: { contractId, subject: effectiveSubject },
      })
      return {
        executed: false,
        confirmationRequired: true,
        action: 'contract_urge',
        contractId,
        subject: effectiveSubject,
        previewHash: actionPreviewHash,
        confirmationToken: confirmation.token,
        confirmationUrl: `${getPublicBaseUrl()}/ai-confirm/${encodeURIComponent(confirmation.token)}`,
        expiresAt: new Date(confirmation.expiresAt).toISOString(),
      }
    }
    const verification = verifyActionConfirmation({
      action: 'contract_urge',
      confirmationToken: input.confirmationToken,
      contractId,
      targetId: contractId,
      previewHash: actionPreviewHash,
      idempotencyKey: input.idempotencyKey || null,
      subject: effectiveSubject,
    })
    const idemScope = input.idempotencyKey
      ? {
          tenantId,
          principalKey: session.principalKey,
          subject: effectiveSubject,
          idempotencyKey: input.idempotencyKey,
        }
      : null
    if (idemScope) {
      const reserved = store.reserveIdempotency(idemScope, { requestHash: actionPreviewHash })
      if (!reserved.reserved) {
        if (reserved.status === 'conflict') {
          throw new YhtError('idempotencyKey is already bound to a different urge request', { code: 'IDEMPOTENCY_CONFLICT' })
        }
        if (reserved.status === 'completed' && reserved.existing?.result) {
          return { ...reserved.existing.result, replayed: true }
        }
        throw new YhtError('Previous urge outcome is unknown; reconcile via contract_status first', { code: 'WRITE_OUTCOME_UNKNOWN' })
      }
    }
    try {
      const upstream = await session.client.contractUrge(contractId)
      const result = {
        ...upstream,
        subject: effectiveSubject,
        previewHash: actionPreviewHash,
        verifiedBy: verification.verifiedBy,
        replayed: false,
      }
      if (idemScope) {
        store.putIdempotency(idemScope, { requestHash: actionPreviewHash, status: 'completed', result })
      }
      return result
    } catch (error) {
      if (idemScope) {
        store.putIdempotency(idemScope, {
          requestHash: actionPreviewHash,
          status: 'unknown',
          result: null,
          errorCode: error?.code || 'WRITE_OUTCOME_UNKNOWN',
        })
      }
      throw error
    }
  })

  // 15. contract_revoke
  defineTool('contract_revoke', {
    title: 'Revoke a pending contract',
    description: 'Revoke a contract with an optional reason. Requires an approved confirmationToken or valid S2S X-Yht-Approval-Assertion binding the exact contractId, subject, and reason (pass prepareConfirmation=true to obtain previewHash and a confirmation link).',
    inputSchema: z.object({
      contractId: idSchema,
      reason: z.string().max(200).optional(),
      confirmationToken: z.string().min(1).optional(),
      idempotencyKey: z.string().min(1).max(128).optional(),
      prepareConfirmation: z.boolean().default(false),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: destructiveRemoteWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const contractId = positiveInteger(input.contractId, 'contractId')
    const effectiveSubject = session.subject || 'personal'
    const normalizedReason = String(input.reason || '').trim()
    const actionPreviewHash = computeActionPreviewHash({
      action: 'contract_revoke',
      tenantId,
      principalKey: session.principalKey,
      subject: effectiveSubject,
      contractId,
      reason: normalizedReason,
    })
    if (input.prepareConfirmation) {
      const confirmation = store.createConfirmation({
        tenantId,
        principalKey: session.principalKey,
        action: 'contract_revoke',
        contractId,
        previewHash: actionPreviewHash,
        subject: effectiveSubject,
        summary: { contractId, reason: normalizedReason || null, subject: effectiveSubject },
      })
      return {
        executed: false,
        confirmationRequired: true,
        action: 'contract_revoke',
        contractId,
        subject: effectiveSubject,
        reason: normalizedReason || null,
        previewHash: actionPreviewHash,
        confirmationToken: confirmation.token,
        confirmationUrl: `${getPublicBaseUrl()}/ai-confirm/${encodeURIComponent(confirmation.token)}`,
        expiresAt: new Date(confirmation.expiresAt).toISOString(),
      }
    }
    const verification = verifyActionConfirmation({
      action: 'contract_revoke',
      confirmationToken: input.confirmationToken,
      contractId,
      targetId: contractId,
      previewHash: actionPreviewHash,
      idempotencyKey: input.idempotencyKey || null,
      subject: effectiveSubject,
    })
    const idemScope = input.idempotencyKey
      ? {
          tenantId,
          principalKey: session.principalKey,
          subject: effectiveSubject,
          idempotencyKey: input.idempotencyKey,
        }
      : null
    if (idemScope) {
      const reserved = store.reserveIdempotency(idemScope, { requestHash: actionPreviewHash })
      if (!reserved.reserved) {
        if (reserved.status === 'conflict') {
          throw new YhtError('idempotencyKey is already bound to a different revoke request', { code: 'IDEMPOTENCY_CONFLICT' })
        }
        if (reserved.status === 'completed' && reserved.existing?.result) {
          return { ...reserved.existing.result, replayed: true }
        }
        throw new YhtError('Previous revoke outcome is unknown; reconcile via contract_status first', { code: 'WRITE_OUTCOME_UNKNOWN' })
      }
    }
    try {
      const upstream = await session.client.contractRevoke(contractId, normalizedReason)
      const result = {
        ...upstream,
        subject: effectiveSubject,
        previewHash: actionPreviewHash,
        verifiedBy: verification.verifiedBy,
        replayed: false,
      }
      if (idemScope) {
        store.putIdempotency(idemScope, { requestHash: actionPreviewHash, status: 'completed', result })
      }
      return result
    } catch (error) {
      if (idemScope) {
        store.putIdempotency(idemScope, {
          requestHash: actionPreviewHash,
          status: 'unknown',
          result: null,
          errorCode: error?.code || 'WRITE_OUTCOME_UNKNOWN',
        })
      }
      throw error
    }
  })

  // 16. contract_archive_fetch
  defineTool('contract_archive_fetch', {
    title: 'Fetch completed contract PDF via one-time download link',
    description: 'Verify completion and PDF integrity, then issue a single-use 5-minute /ai-gw/v1/files/:downloadToken download link without exposing storage URLs.',
    inputSchema: z.object({
      contractId: idSchema,
      sync: z.boolean().default(false),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const archive = await session.client.contractArchiveDownload(input.contractId, { sync: input.sync })
    const download = store.createDownload({
      tenantId,
      principalKey: session.principalKey,
      contractId: archive.contractId,
      filename: archive.filename,
      bytes: archive.bytes,
      sha256: archive.sha256,
      size: archive.size,
    })
    return {
      contractId: download.contractId,
      filename: download.filename,
      size: download.size,
      sha256: download.sha256,
      downloadToken: download.downloadToken,
      downloadUrl: `${getPublicBaseUrl()}/ai-gw/v1/files/${encodeURIComponent(download.downloadToken)}`,
      expiresAt: download.expiresAt,
      expiresInSeconds: download.expiresInSeconds,
      singleUse: true,
    }
  })

  // 17. approval_list
  defineTool('approval_list', {
    title: 'List or inspect internal contract approvals',
    description: 'List my submitted internal contract approvals or inspect a single approval instance by approvalId.',
    inputSchema: z.object({
      approvalId: idSchema.optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    if (input.approvalId !== undefined) {
      const detail = await session.client.approvalDetail(input.approvalId)
      return { detail }
    }
    return session.client.approvalListMine()
  })

  // 18. approval_continue
  defineTool('approval_continue', {
    title: 'Continue approved contract to formal signing',
    description: 'Convert an approved internal contract approval instance into a formal Yihetong signing contract.',
    inputSchema: z.object({
      approvalId: idSchema,
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.approvalContinue(input.approvalId)
  })

  // 19. contract_ai_compare
  defineTool('contract_ai_compare', {
    title: 'Compare two contracts using Yihetong AI compare',
    description: 'Compare two contracts by contractId, uploaded fileToken, or raw text via /api/ai/contract-compare.',
    inputSchema: z.object({
      sourceContractId: idSchema.optional(),
      sourceFileToken: z.string().min(1).optional(),
      sourceFileName: z.string().min(1).optional(),
      sourceText: z.string().min(1).optional(),
      targetContractId: idSchema.optional(),
      targetFileToken: z.string().min(1).optional(),
      targetFileName: z.string().min(1).optional(),
      targetText: z.string().min(1).optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const payload = {}
    if (input.sourceContractId !== undefined) payload.sourceContractId = Number(positiveInteger(input.sourceContractId, 'sourceContractId'))
    if (input.sourceFileToken) {
      const upload = store.getUpload({ tenantId, principalKey: session.principalKey, fileToken: input.sourceFileToken })
      if (!upload) throw new YhtError('sourceFileToken was not found for this principal', { code: 'UPLOAD_NOT_FOUND' })
      payload.sourceFileUrl = upload.url
      payload.sourceFileName = input.sourceFileName || upload.name
    } else if (input.sourceFileName) {
      payload.sourceFileName = input.sourceFileName
    }
    if (input.sourceText) payload.sourceText = input.sourceText

    if (input.targetContractId !== undefined) payload.targetContractId = Number(positiveInteger(input.targetContractId, 'targetContractId'))
    if (input.targetFileToken) {
      const upload = store.getUpload({ tenantId, principalKey: session.principalKey, fileToken: input.targetFileToken })
      if (!upload) throw new YhtError('targetFileToken was not found for this principal', { code: 'UPLOAD_NOT_FOUND' })
      payload.targetFileUrl = upload.url
      payload.targetFileName = input.targetFileName || upload.name
    } else if (input.targetFileName) {
      payload.targetFileName = input.targetFileName
    }
    if (input.targetText) payload.targetText = input.targetText

    const hasSource = payload.sourceContractId !== undefined || Boolean(payload.sourceFileUrl) || Boolean(payload.sourceText)
    const hasTarget = payload.targetContractId !== undefined || Boolean(payload.targetFileUrl) || Boolean(payload.targetText)
    if (!hasSource || !hasTarget) {
      throw new YhtError('Both source and target contract inputs are required for comparison', { code: 'INPUT_REQUIRED' })
    }
    return session.client.contractAiCompare(payload)
  })

  // 21. company_auth_status (core-signing)
  defineTool('company_auth_status', {
    title: 'Inspect enterprise authentication status',
    description: 'Check enterprise real-name authentication status and allowlisted verification handoff link for the active company signing subject.',
    inputSchema: z.object({
      type: z.int().optional(),
      params: z.string().max(1024).optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    return session.client.companyAuthStatus({ type: input.type, params: input.params })
  })

  // 22. company_ocr (core-signing)
  defineTool('company_ocr', {
    title: 'Recognize enterprise business license via OCR',
    description: 'Run business license OCR on a principal-scoped uploaded fileToken without exposing storage URLs.',
    inputSchema: z.object({
      fileToken: z.string().min(1),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: readOnly,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const upload = store.getUpload({
      tenantId,
      principalKey: session.principalKey,
      fileToken: input.fileToken,
    })
    if (!upload) {
      throw new YhtError('Uploaded fileToken was not found for this principal', { code: 'UPLOAD_NOT_FOUND' })
    }
    const ocr = await session.client.companyOcr(upload.url)
    return {
      fileToken: upload.fileToken,
      filename: upload.name,
      ...ocr,
    }
  })

  // 23. file_images_to_pdf (core-signing)
  defineTool('file_images_to_pdf', {
    title: 'Merge 1-20 uploaded images into a PDF fileToken',
    description: 'Merge 1 to 20 principal-scoped uploaded image fileTokens into a single PDF via /api/v1/contract-tools/images-to-pdf and return a new fileToken ready for draft_upsert(mode="file").',
    inputSchema: z.object({
      fileTokens: z.array(z.string().min(1)).min(1).max(20),
      filename: z.string().min(1).max(200).optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    const session = await requireBoundSession(input.subject)
    const uploads = []
    for (const token of input.fileTokens) {
      const upload = store.getUpload({
        tenantId,
        principalKey: session.principalKey,
        fileToken: token,
      })
      if (!upload) {
        throw new YhtError(`Uploaded fileToken was not found for this principal: ${token}`, { code: 'UPLOAD_NOT_FOUND' })
      }
      const ext = path.extname(path.basename(upload.name || '')).toLowerCase()
      if (!IMAGE_EXTENSIONS.has(ext) && !/^image\//i.test(upload.contentType || '')) {
        throw new YhtError(`fileToken ${token} is not a supported image file`, { code: 'FILE_TYPE_UNSUPPORTED' })
      }
      uploads.push(upload)
    }

    const converted = await session.client.imagesToPdf(uploads.map((item) => item.url))
    const rawName = String(input.filename || `merged-images-${uploads.length}.pdf`).trim()
    const cleanBase = path.basename(rawName).replace(/[\\/:*?"<>|\r\n]+/g, '_').trim() || `merged-images-${uploads.length}.pdf`
    const pdfFilename = cleanBase.toLowerCase().endsWith('.pdf') ? cleanBase : `${cleanBase}.pdf`
    const estimatedSize = Math.max(1, uploads.reduce((sum, item) => sum + Number(item.size || 0), 0))
    const stored = store.putUpload({
      tenantId,
      principalKey: session.principalKey,
      url: converted.url,
      name: pdfFilename,
      size: estimatedSize,
      sha256: sha256Object({
        sourceSha256s: uploads.map((item) => item.sha256),
        filename: pdfFilename,
      }),
      contentType: 'application/pdf',
    })
    return {
      fileToken: stored.fileToken,
      filename: stored.name,
      contentType: stored.contentType,
      sourceImageCount: uploads.length,
    }
  })

  // 24. contract_batch_commit (core-signing)
  const batchItemInputSchema = z.object({
    signers: z.array(participantInputSchema).min(1),
    components: z.array(fieldInputSchema).optional(),
  }).strict()

  defineTool('contract_batch_commit', {
    title: 'Batch-create template contracts or submit batch internal approvals',
    description: 'Validate 1 to 50 template batch items against live template metadata, three readiness gates, and contract quota (available >= items.length). Call with prepareConfirmation=true first to compute previewHash and issue a confirmation link, then execute with previewHash, idempotencyKey, and approved confirmationToken or S2S X-Yht-Approval-Assertion (targetId="batch:<templateId>").',
    inputSchema: z.object({
      templateId: idSchema,
      name: z.string().min(1).max(200),
      endTime: z.string().min(1),
      items: z.array(batchItemInputSchema).min(1).max(50),
      requireVideo: z.boolean().default(false),
      prepareConfirmation: z.boolean().default(false),
      previewHash: z.string().regex(SHA256_HEX_PATTERN).optional(),
      confirmationToken: z.string().min(1).optional(),
      idempotencyKey: z.string().min(1).max(128).optional(),
      subject: subjectSchema.optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    const baseSession = await requireBoundSession(input.subject)
    const effectiveSubject = normalizeSubject(input.subject || baseSession.subject || 'personal', { required: true })
    const subjectSession = await requireBoundSession(effectiveSubject)

    if (!Number.isFinite(Date.parse(input.endTime)) || Date.parse(input.endTime) <= nowMs()) {
      throw new YhtError('endTime must be a future ISO date-time', { code: 'END_TIME_INVALID' })
    }
    const serializedEndTime = serializeEndTime(input.endTime)
    const tpl = await subjectSession.client.templateGet(input.templateId, { includeInternalSource: true })
    const resolvedItems = resolveBatchTemplateItems(tpl, input.items)
    const route = tpl.approvalRequired ? 'approval_submit_batch' : 'contract_start_batch'
    const batchPayload = {
      ctId: Number(tpl.id),
      endTime: serializedEndTime,
      name: input.name.trim(),
      items: resolvedItems,
      requireVideo: Boolean(input.requireVideo),
    }
    const currentPreviewHash = sha256Object({
      tenantId,
      principalKey: baseSession.principalKey,
      subject: effectiveSubject,
      templateId: tpl.id,
      approvalRequired: Boolean(tpl.approvalRequired),
      route,
      payload: batchPayload,
    })
    const targetId = `batch:${tpl.id}`

    if (input.prepareConfirmation) {
      const bootstrap = await subjectSession.client.contextBootstrap()
      assertBatchGatesReady(bootstrap, resolvedItems.length)
      const confirmation = store.createConfirmation({
        tenantId,
        principalKey: baseSession.principalKey,
        action: 'contract_batch_commit',
        draftId: targetId,
        previewHash: currentPreviewHash,
        summary: {
          contractName: input.name.trim(),
          templateId: tpl.id,
          templateName: tpl.name,
          subject: effectiveSubject,
          mode: 'template_batch',
          itemCount: resolvedItems.length,
          approvalRequired: Boolean(tpl.approvalRequired),
          approvalFlowName: tpl.approvalFlowName || null,
          endTime: input.endTime.trim(),
          signers: resolvedItems.flatMap((it) => it.signers).slice(0, 10).map(safeParticipant),
        },
      })
      return {
        executed: false,
        confirmationRequired: true,
        action: 'contract_batch_commit',
        templateId: tpl.id,
        targetId,
        previewHash: currentPreviewHash,
        itemCount: resolvedItems.length,
        route,
        approvalRequired: Boolean(tpl.approvalRequired),
        approvalFlowName: tpl.approvalFlowName || null,
        gates: bootstrap.gates,
        confirmationToken: confirmation.token,
        confirmationUrl: `${getPublicBaseUrl()}/ai-confirm/${encodeURIComponent(confirmation.token)}`,
        expiresAt: new Date(confirmation.expiresAt).toISOString(),
      }
    }

    if (!input.previewHash || input.previewHash !== currentPreviewHash) {
      throw new YhtError('Batch parameters changed or previewHash mismatch; run contract_batch_commit with prepareConfirmation=true again', {
        code: 'PREVIEW_HASH_MISMATCH',
      })
    }
    if (!input.idempotencyKey) {
      throw new YhtError('idempotencyKey is required for contract_batch_commit', {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
      })
    }

    const confirmationResult = verifyActionConfirmation({
      action: 'contract_batch_commit',
      confirmationToken: input.confirmationToken,
      draftId: targetId,
      targetId,
      previewHash: currentPreviewHash,
      idempotencyKey: input.idempotencyKey,
      subject: effectiveSubject,
    })

    const idemScope = {
      tenantId,
      principalKey: baseSession.principalKey,
      subject: effectiveSubject,
      idempotencyKey: input.idempotencyKey,
    }
    const existingIdem = store.getIdempotency(idemScope)
    if (existingIdem) {
      if (existingIdem.requestHash !== currentPreviewHash) {
        throw new YhtError('idempotencyKey is already bound to a different batch payload', {
          code: 'IDEMPOTENCY_CONFLICT',
        })
      }
      if (existingIdem.status === 'completed' && existingIdem.result) {
        return {
          ...existingIdem.result,
          replayed: true,
        }
      }
      if (['pending', 'unknown'].includes(existingIdem.status)) {
        throw new YhtError('Previous batch commit outcome is unknown; reconcile via contract_list or approval_list first', {
          code: 'WRITE_OUTCOME_UNKNOWN',
        })
      }
    }

    const bootstrap = await subjectSession.client.contextBootstrap()
    assertBatchGatesReady(bootstrap, resolvedItems.length)

    const reserved = store.reserveIdempotency(idemScope, { requestHash: currentPreviewHash })
    if (!reserved.reserved) {
      if (reserved.status === 'conflict') {
        throw new YhtError('idempotencyKey is already bound to a different batch payload', {
          code: 'IDEMPOTENCY_CONFLICT',
        })
      }
      if (reserved.status === 'completed' && reserved.existing?.result) {
        return { ...reserved.existing.result, replayed: true }
      }
      throw new YhtError('Previous batch commit outcome is unknown or in progress; reconcile via contract_list or approval_list first', {
        code: 'WRITE_OUTCOME_UNKNOWN',
      })
    }

    try {
      let result
      if (tpl.approvalRequired) {
        const submitted = await subjectSession.client.approvalSubmitBatch(batchPayload)
        const list = Array.isArray(submitted) ? submitted : []
        if (list.length !== resolvedItems.length) {
          throw new YhtError('Batch approval response cardinality does not match request; reconcile via approval_list before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
          })
        }
        const approvals = list.map(safeApproval)
        result = {
          route: 'approval_submit_batch',
          approvalRequired: true,
          templateId: tpl.id,
          itemCount: resolvedItems.length,
          approvals,
          approvalIds: approvals.map((item) => item?.id).filter(Boolean),
          subject: effectiveSubject,
          previewHash: currentPreviewHash,
          idempotencyKey: input.idempotencyKey,
          verifiedBy: confirmationResult.verifiedBy,
          replayed: false,
        }
      } else {
        const created = await subjectSession.client.contractStartBatch(batchPayload)
        const list = Array.isArray(created) ? created : []
        if (list.length !== resolvedItems.length) {
          throw new YhtError('Batch contract start response cardinality does not match request; reconcile via contract_list before retrying', {
            code: 'WRITE_OUTCOME_UNKNOWN',
          })
        }
        const contracts = list.map((entry) => {
          const okStatus = entry?.status !== false && entry?.id !== undefined && entry?.id !== null
          const contractId = entry?.id === undefined || entry?.id === null ? null : String(entry.id)
          let signingUrl = null
          if (typeof entry?.signUrl === 'string' && entry.signUrl.trim()) {
            try {
              signingUrl = safeLaunchUrl(entry.signUrl.trim(), subjectSession.client.targetOrigin, subjectSession.client.launchHosts).href
            } catch {
              signingUrl = null
            }
          }
          return {
            contractId,
            status: okStatus,
            isSigner: Boolean(entry?.isSigner),
            signingUrl,
            reason: okStatus ? null : (entry?.reason || 'Contract creation failed'),
          }
        })
        const successCount = contracts.filter((item) => item.status).length
        const failureCount = contracts.length - successCount
        result = {
          route: 'contract_start_batch',
          approvalRequired: false,
          templateId: tpl.id,
          itemCount: resolvedItems.length,
          successCount,
          failureCount,
          contracts,
          contractIds: contracts.map((item) => item.contractId).filter(Boolean),
          subject: effectiveSubject,
          previewHash: currentPreviewHash,
          idempotencyKey: input.idempotencyKey,
          verifiedBy: confirmationResult.verifiedBy,
          replayed: false,
        }
      }

      store.putIdempotency(idemScope, {
        requestHash: currentPreviewHash,
        status: 'completed',
        result,
      })
      return result
    } catch (error) {
      store.putIdempotency(idemScope, {
        requestHash: currentPreviewHash,
        status: 'unknown',
        result: null,
        errorCode: error?.code || 'WRITE_OUTCOME_UNKNOWN',
      })
      throw error
    }
  })

  // 25. approval_todo_list (approval-admin pack, isolated pf-access-token)
  defineTool('approval_todo_list', {
    title: 'List pending contract approval tasks for platform admin',
    description: 'List pending internal contract approval tasks assigned to the bound platform administrator via /pf/v1/contract-approval/todo (strictly requires isolated admin pf binding).',
    inputSchema: z.object({}).strict(),
    annotations: readOnly,
  }, async () => {
    const adminSession = await requireBoundAdminSession()
    if (!adminSession.bound) {
      return adminSession.handoff
    }
    const todo = await baseClient.approvalTodoList(adminSession.pfAccessToken)
    return {
      bound: true,
      principalType: 'admin',
      adminId: adminSession.adminId,
      ...todo,
    }
  })

  // 26. approval_task_decide (approval-admin pack, isolated pf-access-token + confirmation gate)
  defineTool('approval_task_decide', {
    title: 'Approve or reject a pending contract approval task',
    description: 'Approve or reject a pending contract approval task via /pf/v1/contract-approval/task/:taskId/:decision. Strictly requires isolated admin pf binding plus human confirmation binding the exact taskId, decision, and comment (pass prepareConfirmation=true to obtain previewHash and a hosted confirmation link).',
    inputSchema: z.object({
      taskId: idSchema,
      decision: z.enum(['approve', 'reject']),
      comment: z.string().max(500).optional(),
      prepareConfirmation: z.boolean().default(false),
      confirmationToken: z.string().min(1).optional(),
      idempotencyKey: z.string().min(1).max(128).optional(),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, async (input) => {
    const adminSession = await requireBoundAdminSession()
    if (!adminSession.bound) {
      return adminSession.handoff
    }
    const taskId = positiveInteger(input.taskId, 'taskId')
    const normalizedComment = String(input.comment || '').trim()
    const actionPreviewHash = computeActionPreviewHash({
      action: 'approval_task_decide',
      tenantId,
      principalKey: requestContext.principalKey,
      adminId: adminSession.adminId,
      taskId,
      decision: input.decision,
      comment: normalizedComment,
    })
    if (input.prepareConfirmation) {
      const confirmation = store.createConfirmation({
        tenantId,
        principalKey: requestContext.principalKey,
        action: 'approval_task_decide',
        draftId: taskId,
        previewHash: actionPreviewHash,
        subject: 'admin',
        summary: {
          taskId,
          decision: input.decision,
          comment: normalizedComment || null,
          principalType: 'admin',
          adminId: adminSession.adminId,
        },
      })
      return {
        executed: false,
        confirmationRequired: true,
        action: 'approval_task_decide',
        taskId,
        decision: input.decision,
        comment: normalizedComment || null,
        previewHash: actionPreviewHash,
        confirmationToken: confirmation.token,
        confirmationUrl: `${getPublicBaseUrl()}/ai-confirm/${encodeURIComponent(confirmation.token)}`,
        expiresAt: new Date(confirmation.expiresAt).toISOString(),
      }
    }

    const verification = verifyActionConfirmation({
      action: 'approval_task_decide',
      confirmationToken: input.confirmationToken,
      draftId: taskId,
      targetId: taskId,
      previewHash: actionPreviewHash,
      idempotencyKey: input.idempotencyKey || null,
      subject: 'admin',
    })

    const idemScope = input.idempotencyKey
      ? {
          tenantId,
          principalKey: requestContext.principalKey,
          subject: 'admin',
          idempotencyKey: input.idempotencyKey,
        }
      : null
    if (idemScope) {
      const reserved = store.reserveIdempotency(idemScope, { requestHash: actionPreviewHash })
      if (!reserved.reserved) {
        if (reserved.status === 'conflict') {
          throw new YhtError('idempotencyKey is already bound to a different approval task decision', {
            code: 'IDEMPOTENCY_CONFLICT',
          })
        }
        if (reserved.status === 'completed' && reserved.existing?.result) {
          return { ...reserved.existing.result, replayed: true }
        }
        throw new YhtError('Previous approval task decision outcome is unknown; check approval_todo_list first', {
          code: 'WRITE_OUTCOME_UNKNOWN',
        })
      }
    }

    try {
      const decided = await baseClient.approvalTaskDecide(adminSession.pfAccessToken, {
        taskId,
        decision: input.decision,
        comment: normalizedComment,
      })
      const result = {
        bound: true,
        principalType: 'admin',
        adminId: adminSession.adminId,
        ...decided,
        previewHash: actionPreviewHash,
        verifiedBy: verification.verifiedBy,
        replayed: false,
      }
      if (idemScope) {
        store.putIdempotency(idemScope, { requestHash: actionPreviewHash, status: 'completed', result })
      }
      return result
    } catch (error) {
      if (idemScope) {
        store.putIdempotency(idemScope, {
          requestHash: actionPreviewHash,
          status: 'unknown',
          result: null,
          errorCode: error?.code || 'WRITE_OUTCOME_UNKNOWN',
        })
      }
      throw error
    }
  })

  // 27. admin_ops_diagnostics (admin-ops pack, isolated pf-access-token)
  defineTool('admin_ops_diagnostics', {
    title: 'Fetch sanitized platform operational diagnostics',
    description: 'Fetch read-only sanitized operational diagnostics from /pf/v1/ops/diagnostics (strictly requires isolated admin pf binding).',
    inputSchema: z.object({}).strict(),
    annotations: readOnly,
  }, async () => {
    const adminSession = await requireBoundAdminSession()
    if (!adminSession.bound) {
      return adminSession.handoff
    }
    const diagnostics = await baseClient.adminOpsDiagnostics(adminSession.pfAccessToken)
    return {
      bound: true,
      principalType: 'admin',
      adminId: adminSession.adminId,
      diagnostics,
    }
  })

  // 28. admin_sms_templates_status (admin-ops pack, isolated pf-access-token)
  defineTool('admin_sms_templates_status', {
    title: 'Inspect platform SMS template configuration and cache status',
    description: 'Fetch business SMS template status and DB/Redis cache sync state from /pf/v1/sms-templates (strictly requires isolated admin pf binding).',
    inputSchema: z.object({}).strict(),
    annotations: readOnly,
  }, async () => {
    const adminSession = await requireBoundAdminSession()
    if (!adminSession.bound) {
      return adminSession.handoff
    }
    const sms = await baseClient.adminSmsTemplatesStatus(adminSession.pfAccessToken)
    return {
      bound: true,
      principalType: 'admin',
      adminId: adminSession.adminId,
      ...sms,
    }
  })

  return resolveEnabledToolMetadata(effectivePacks).map((meta) => {
    const def = definedByName.get(meta.name)
    if (!def) {
      throw new YhtError(`Missing gateway tool implementation for ${meta.name}`, { code: 'CONFIG_INVALID' })
    }
    return def
  })
}

function buildGatewayMcpServer({
  config,
  store,
  baseClient,
  requestContext,
  getPublicBaseUrl,
  effectivePacks = config.enabledPacks,
}) {
  const server = new McpServer(
    { name: SERVICE_NAME, version: CONTRACT_PLUGIN_VERSION },
    { capabilities: { tools: {} }, instructions: AI_GATEWAY_INSTRUCTIONS },
  )

  const toolDefs = buildGatewayToolDefinitions({
    config,
    store,
    baseClient,
    requestContext,
    getPublicBaseUrl,
    effectivePacks,
  })

  for (const def of toolDefs) {
    const guardedHandler = async (input) => {
      if (requestContext?.authMode === 'oauth2'
        && def.annotations?.readOnlyHint !== true
        && !hasOAuthWriteScope(requestContext.scope)) {
        throw new YhtError(`OAuth token scope '${requestContext.scope || ''}' does not allow write tool '${def.name}'`, {
          code: 'INSUFFICIENT_SCOPE',
        })
      }
      return def.handler(input)
    }
    register(server, def.name, {
      title: def.title,
      description: def.description,
      inputSchema: def.inputSchema,
      annotations: def.annotations,
    }, guardedHandler)
  }

  return server
}

export function createAiGatewayServer(options = {}) {
  const host = String(options.host || process.env.YHT_AI_GATEWAY_HOST || DEFAULT_HOST).trim()
  const port = options.port !== undefined
    ? Number(options.port)
    : Number(process.env.YHT_AI_GATEWAY_PORT || DEFAULT_PORT)
  const mcpPath = normalizeMcpPath(options.mcpPath || process.env.YHT_AI_GATEWAY_MCP_PATH || DEFAULT_MCP_PATH)
  const apiBaseUrl = normalizeBaseUrl(
    options.apiBaseUrl || process.env.YHT_AI_GATEWAY_API_BASE_URL,
    'apiBaseUrl',
  )
  const tenantId = String(options.tenantId || process.env.YHT_AI_GATEWAY_TENANT_ID || 'default').trim()
  const authModes = parseList(
    options.authModes ?? process.env.YHT_AI_GATEWAY_AUTH_MODES,
    UNIFIED_AUTH_MODES,
  ).filter((mode) => UNIFIED_AUTH_MODES.includes(mode))
  if (authModes.length === 0) {
    throw new YhtError('At least one auth mode (oauth2 or s2s) must be enabled', { code: 'CONFIG_INVALID' })
  }
  const enabledPacks = parseToolPacks(
    options.toolPacks ?? process.env.YHT_AI_GATEWAY_TOOL_PACKS,
    DEFAULT_TOOL_PACKS,
  )

  const internalSecret = options.internalSecret ?? process.env.YHT_AI_GATEWAY_INTERNAL_SECRET ?? null
  const s2sClientSecret = options.s2sClientSecret ?? process.env.YHT_AI_GATEWAY_S2S_CLIENT_SECRET ?? null
  const approvalSigningSecret = options.approvalSigningSecret ?? process.env.YHT_AI_GATEWAY_APPROVAL_SIGNING_SECRET ?? null
  if (authModes.includes('s2s') && (!s2sClientSecret || String(s2sClientSecret).length < 16)) {
    throw new YhtError('s2sClientSecret (>=16 chars) is required when s2s auth mode is enabled', {
      code: 'AI_GATEWAY_S2S_SECRET_REQUIRED',
    })
  }
  if (approvalSigningSecret && String(approvalSigningSecret).length < 16) {
    throw new YhtError('approvalSigningSecret must be at least 16 characters when configured', {
      code: 'CONFIG_INVALID',
    })
  }

  const allowedRedirectHosts = parseHostAllowlist(
    options.allowedRedirectHosts ?? process.env.YHT_AI_GATEWAY_ALLOWED_REDIRECT_HOSTS ?? '',
    'allowedRedirectHosts',
  )
  const launchHosts = parseHostAllowlist(
    options.launchHosts ?? process.env.YHT_AI_GATEWAY_LAUNCH_HOSTS ?? process.env.YHT_CONTRACT_LAUNCH_HOSTS ?? '',
    'launchHosts',
  )
  const downloadHosts = parseHostAllowlist(
    options.downloadHosts ?? process.env.YHT_AI_GATEWAY_DOWNLOAD_HOSTS ?? process.env.YHT_CONTRACT_DOWNLOAD_HOSTS ?? '',
    'downloadHosts',
  )
  const nowImpl = options.nowImpl || (() => Date.now())
  const store = options.store || createAiGatewayStore({
    stateDir: options.stateDir ?? process.env.YHT_AI_GATEWAY_STATE_DIR ?? null,
    stateFile: options.stateFile ?? null,
    nowImpl,
  })
  const baseClient = new YihetongHeadlessClient({
    apiBaseUrl,
    internalSecret,
    fetchImpl: options.fetchImpl || globalThis.fetch,
    lookupImpl: options.lookupImpl,
    timeoutMs: options.timeoutMs ?? Number(process.env.YHT_AI_GATEWAY_TIMEOUT_MS || 15_000),
    launchHosts,
    downloadHosts,
  })

  const configuredPublicBaseUrl = options.publicBaseUrl || process.env.YHT_AI_GATEWAY_PUBLIC_BASE_URL
    ? normalizeBaseUrl(options.publicBaseUrl || process.env.YHT_AI_GATEWAY_PUBLIC_BASE_URL, 'publicBaseUrl')
    : null
  if (!isLoopbackTarget(host) && !configuredPublicBaseUrl) {
    throw new YhtError('Non-loopback AI gateway binding requires an explicit HTTPS publicBaseUrl', {
      code: 'PUBLIC_BASE_URL_REQUIRED',
    })
  }
  if (configuredPublicBaseUrl) {
    const parsedPublic = new URL(configuredPublicBaseUrl)
    if (parsedPublic.protocol !== 'https:' && !isLoopbackTarget(parsedPublic.hostname)) {
      throw new YhtError('Non-loopback publicBaseUrl must use HTTPS', { code: 'PUBLIC_BASE_URL_INSECURE' })
    }
  }
  const bindPortalBaseUrl = options.bindPortalBaseUrl || process.env.YHT_AI_GATEWAY_BIND_PORTAL_URL || null
  const adminBindPortalBaseUrl = options.adminBindPortalBaseUrl || process.env.YHT_AI_GATEWAY_ADMIN_BIND_PORTAL_URL || null
  const openApiCache = new Map()

  let boundAddress = null
  const getPublicBaseUrl = () => {
    if (configuredPublicBaseUrl) return configuredPublicBaseUrl
    if (boundAddress) {
      const addrHost = boundAddress.address === '::' || boundAddress.address === '0.0.0.0'
        ? '127.0.0.1'
        : boundAddress.family === 'IPv6'
          ? `[${boundAddress.address}]`
          : boundAddress.address
      return `http://${addrHost}:${boundAddress.port}`
    }
    return `http://${host}:${port}`
  }

  const config = {
    host,
    port,
    mcpPath,
    apiBaseUrl,
    tenantId,
    authModes,
    enabledPacks,
    allowedRedirectHosts,
    s2sClientSecret,
    approvalSigningSecret,
    bindPortalBaseUrl,
    adminBindPortalBaseUrl,
    nowImpl,
  }

  function resolveRequestEffectivePacks(req, url) {
    let effective = [...enabledPacks]
    const headerPacks = typeof req.headers['x-yht-tool-packs'] === 'string'
      ? req.headers['x-yht-tool-packs'].trim()
      : ''
    if (headerPacks) {
      effective = resolveEffectiveToolPacks(effective, headerPacks)
    }
    const queryPacks = url.searchParams.get('packs')
    if (queryPacks !== null && queryPacks.trim() !== '') {
      effective = resolveEffectiveToolPacks(effective, queryPacks)
    }
    return effective
  }

  function unauthorized(res, message = 'Bearer authentication required') {
    const wwwAuth = authModes.includes('oauth2')
      ? `Bearer resource_metadata="${getPublicBaseUrl()}/.well-known/oauth-protected-resource"`
      : 'Bearer realm="yihetong-ai-gateway"'
    sendJson(res, 401, { error: 'unauthorized', message }, {
      'www-authenticate': wwwAuth,
    })
  }

  function authenticateRequest(req, res) {
    const authHeader = req.headers.authorization
    if (!authHeader || typeof authHeader !== 'string') {
      unauthorized(res)
      return null
    }
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
    if (!match || !match[1]) {
      unauthorized(res, 'Invalid Authorization header')
      return null
    }
    const token = match[1].trim()

    // Channel 1: S2S multi-user mode
    if (authModes.includes('s2s') && s2sClientSecret && safeEqualStrings(token, s2sClientSecret)) {
      const externalUser = String(req.headers['x-yht-external-user'] || '').trim()
      if (!externalUser || externalUser.length > 128) {
        sendJson(res, 400, {
          error: 'invalid_request',
          code: 'EXTERNAL_USER_REQUIRED',
          message: 'X-Yht-External-User header is required in S2S mode',
        })
        return null
      }
      const externalProvider = String(req.headers['x-yht-external-provider'] || 'emoo').trim()
      if (!PROVIDER_PATTERN.test(externalProvider)) {
        sendJson(res, 400, {
          error: 'invalid_request',
          code: 'EXTERNAL_PROVIDER_INVALID',
          message: 'X-Yht-External-Provider header format is invalid',
        })
        return null
      }
      if (RESERVED_S2S_PROVIDERS.has(externalProvider)) {
        sendJson(res, 403, {
          error: 'forbidden_provider',
          code: 'EXTERNAL_PROVIDER_RESERVED',
          message: 'X-Yht-External-Provider uses a reserved internal OAuth namespace',
        })
        return null
      }
      let subject = null
      try {
        subject = normalizeSubject(req.headers['x-yht-subject'], { required: false })
      } catch (error) {
        sendJson(res, 400, { error: 'invalid_request', code: error.code, message: error.message })
        return null
      }
      const approvalAssertionHeader = typeof req.headers['x-yht-approval-assertion'] === 'string'
        ? req.headers['x-yht-approval-assertion'].trim()
        : null
      return {
        authMode: 's2s',
        externalProvider,
        externalUserId: externalUser,
        principalKey: `${externalProvider}:${externalUser}`,
        subject,
        approvalAssertionHeader,
      }
    }

    // Channel 2: OAuth 2.1 Bearer access token
    if (authModes.includes('oauth2')) {
      const tokenRecord = store.getAccessToken(token, { tenantId })
      if (tokenRecord) {
        const expectedBase = getPublicBaseUrl().replace(/\/+$/, '')
        const expectedMcp = `${expectedBase}${mcpPath}`
        if (tokenRecord.resource) {
          const normalizedRes = tokenRecord.resource.replace(/\/+$/, '')
          if (normalizedRes !== expectedBase && normalizedRes !== expectedMcp) {
            unauthorized(res, 'Access token audience does not match this gateway')
            return null
          }
        }
        let headerSubject = null
        try {
          headerSubject = normalizeSubject(req.headers['x-yht-subject'], { required: false })
        } catch (error) {
          sendJson(res, 400, { error: 'invalid_request', code: error.code, message: error.message })
          return null
        }
        return {
          authMode: 'oauth2',
          clientId: tokenRecord.clientId,
          userId: tokenRecord.userId,
          principalKey: tokenRecord.principalKey,
          phoneMasked: tokenRecord.phoneMasked,
          yhtAccessToken: tokenRecord.yhtAccessToken,
          subject: headerSubject || tokenRecord.subject || null,
          scope: tokenRecord.scope,
          resource: tokenRecord.resource || null,
          approvalAssertionHeader: null,
        }
      }
    }

    unauthorized(res, 'Invalid or expired access token')
    return null
  }

  async function handleMcpRequest(req, res, url) {
    const requestContext = authenticateRequest(req, res)
    if (!requestContext) return

    if (req.method !== 'POST') {
      sendJson(res, 405, {
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed on stateless MCP endpoint; use POST' },
        id: null,
      }, { allow: 'POST' })
      return
    }

    let bodyBuffer
    try {
      bodyBuffer = await readRequestBuffer(req, MAX_JSON_BODY_BYTES)
    } catch (error) {
      sendJson(res, 413, {
        jsonrpc: '2.0',
        error: { code: -32000, message: error.message },
        id: null,
      })
      return
    }

    const headers = new Headers()
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue
      if (Array.isArray(value)) headers.set(key, value.join(', '))
      else headers.set(key, value)
    }
    const accept = headers.get('accept') || ''
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      headers.set('accept', 'application/json, text/event-stream')
    }

    const webRequest = new Request(url.href, {
      method: 'POST',
      headers,
      body: bodyBuffer,
    })

    const effectivePacks = resolveRequestEffectivePacks(req, url)
    const mcpServer = buildGatewayMcpServer({
      config,
      store,
      baseClient,
      requestContext,
      getPublicBaseUrl,
      effectivePacks,
    })
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })

    try {
      await mcpServer.connect(transport)
      const webResponse = await transport.handleRequest(webRequest)
      const responseHeaders = {}
      webResponse.headers.forEach((value, key) => {
        responseHeaders[key] = value
      })
      responseHeaders['cache-control'] = 'no-store'
      const responseBytes = Buffer.from(await webResponse.arrayBuffer())
      responseHeaders['content-length'] = String(responseBytes.length)
      res.writeHead(webResponse.status, responseHeaders)
      res.end(responseBytes)
    } finally {
      await transport.close().catch(() => {})
      await mcpServer.close().catch(() => {})
    }
  }

  function handleOpenApiRequest(req, res, url) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, OPTIONS',
      })
      res.end()
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD, OPTIONS' })
      return
    }
    const effectivePacks = resolveRequestEffectivePacks(req, url)
    const cacheKey = `${getPublicBaseUrl()}|${effectivePacks.join(',')}`
    let document = openApiCache.get(cacheKey)
    if (!document) {
      const toolDefs = buildGatewayToolDefinitions({
        config,
        store,
        baseClient,
        requestContext: null,
        getPublicBaseUrl,
        effectivePacks,
      })
      document = buildOpenApiDocument({
        publicBaseUrl: getPublicBaseUrl(),
        toolDefs,
        effectivePacks,
      })
      openApiCache.set(cacheKey, document)
    }
    sendJson(res, 200, document, { 'access-control-allow-origin': '*' })
  }

  async function handleRestToolRequest(req, res, url, toolName) {
    const requestContext = authenticateRequest(req, res)
    if (!requestContext) return

    if (req.method !== 'POST') {
      sendJson(res, 405, { status: 'fail', code: 'METHOD_NOT_ALLOWED', message: 'Use POST to invoke gateway tools' }, { allow: 'POST' })
      return
    }

    const effectivePacks = resolveRequestEffectivePacks(req, url)
    const toolDefs = buildGatewayToolDefinitions({
      config,
      store,
      baseClient,
      requestContext,
      getPublicBaseUrl,
      effectivePacks,
    })
    const def = toolDefs.find((item) => item.name === toolName)
    if (!def) {
      sendJson(res, 404, {
        status: 'fail',
        code: 'TOOL_NOT_ENABLED',
        message: `Tool '${toolName}' is not enabled in the active tool packs`,
        details: [{ toolName, enabledPacks: effectivePacks }],
      })
      return
    }

    if (requestContext.authMode === 'oauth2'
      && def.annotations?.readOnlyHint !== true
      && !hasOAuthWriteScope(requestContext.scope)) {
      sendJson(res, 403, {
        status: 'fail',
        code: 'INSUFFICIENT_SCOPE',
        message: `OAuth token scope '${requestContext.scope || ''}' does not allow write tool '${def.name}'`,
        details: [{ toolName: def.name }],
      })
      return
    }

    let bodyBuffer
    try {
      bodyBuffer = await readRequestBuffer(req, MAX_JSON_BODY_BYTES)
    } catch (error) {
      sendJson(res, 413, {
        status: 'fail',
        code: error.code || 'PAYLOAD_TOO_LARGE',
        message: error.message,
        details: error.details || [],
      })
      return
    }

    let rawInput = {}
    const bodyText = bodyBuffer.toString('utf8').trim()
    if (bodyText) {
      try {
        const parsed = JSON.parse(bodyText)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          sendJson(res, 400, {
            status: 'fail',
            code: 'INVALID_JSON',
            message: 'Tool request body must be a JSON object',
            details: [],
          })
          return
        }
        rawInput = parsed
      } catch {
        sendJson(res, 400, {
          status: 'fail',
          code: 'INVALID_JSON',
          message: 'Invalid JSON request body',
          details: [],
        })
        return
      }
    }

    const headerIdemKey = typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key'].trim()
      : ''
    if (headerIdemKey
      && rawInput.idempotencyKey === undefined
      && def.inputSchema?.shape
      && 'idempotencyKey' in def.inputSchema.shape) {
      rawInput = { ...rawInput, idempotencyKey: headerIdemKey }
    }

    const parsedInput = def.inputSchema.safeParse(rawInput)
    if (!parsedInput.success) {
      sendJson(res, 400, {
        status: 'fail',
        code: 'INPUT_INVALID',
        message: 'Tool input validation failed',
        details: parsedInput.error.issues,
      })
      return
    }

    try {
      const data = await def.handler(parsedInput.data)
      sendJson(res, 200, {
        status: 'pass',
        operation: def.name,
        data,
      })
    } catch (error) {
      if (error instanceof YhtError) {
        const status = error.code === 'AUTH_REQUIRED' || error.code === 'ADMIN_AUTH_REQUIRED' ? 401
          : error.code === 'ACCESS_DENIED' || error.code === 'INSUFFICIENT_SCOPE' ? 403
            : error.code === 'DRAFT_NOT_FOUND' || error.code === 'UPLOAD_NOT_FOUND' || error.code === 'CONFIRMATION_NOT_FOUND' ? 404
              : error.code === 'IDEMPOTENCY_CONFLICT' || error.code === 'CONFIRMATION_ALREADY_DECIDED' || error.code === 'CONFIRMATION_ALREADY_USED' || error.code === 'DRAFT_CONFLICT' ? 409
                : error.code === 'CONFIRMATION_EXPIRED' ? 410
                  : error.code === 'PAYLOAD_TOO_LARGE' ? 413
                    : 400
        sendJson(res, status, {
          status: 'fail',
          code: error.code,
          message: error.message,
          details: error.details || [],
        })
        return
      }
      sendJson(res, 500, {
        status: 'fail',
        code: 'UNEXPECTED_ERROR',
        message: error?.message || String(error),
        details: [],
      })
    }
  }

  async function handleFileUpload(req, res) {
    const requestContext = authenticateRequest(req, res)
    if (!requestContext) return
    if (requestContext.authMode === 'oauth2' && !hasOAuthWriteScope(requestContext.scope)) {
      sendJson(res, 403, { error: 'insufficient_scope', code: 'INSUFFICIENT_SCOPE', message: 'Write scope is required for file upload' })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'POST' })
      return
    }

    let sessionClient
    if (requestContext.authMode === 'oauth2') {
      sessionClient = baseClient.withSession({
        accessToken: requestContext.yhtAccessToken,
        subject: requestContext.subject,
      })
    } else {
      const minted = await baseClient.mintPrincipalSession({
        externalProvider: requestContext.externalProvider,
        externalUserId: requestContext.externalUserId,
        subject: requestContext.subject || undefined,
      })
      if (!minted || minted.bound === false || minted.code === 'AI_PRINCIPAL_UNBOUND') {
        sendJson(res, 403, { error: 'principal_unbound', code: 'AI_PRINCIPAL_UNBOUND' })
        return
      }
      sessionClient = baseClient.withSession({
        accessToken: minted.accessToken,
        subject: requestContext.subject || minted.subject || null,
      })
    }

    const rawCt = String(req.headers['content-type'] || '').toLowerCase()
    const maxBody = rawCt.includes('application/json') ? MAX_JSON_BODY_BYTES : CONTRACT_MAX_UPLOAD_BYTES
    let bodyBuffer
    try {
      bodyBuffer = await readRequestBuffer(req, maxBody)
    } catch (error) {
      sendJson(res, 413, { error: 'payload_too_large', code: error.code, message: error.message })
      return
    }

    let filename
    let bytes
    let contentType
    if (rawCt.includes('application/json')) {
      const parsed = parseFormOrJsonBody(rawCt, bodyBuffer)
      filename = String(parsed.filename || '').trim()
      if (!filename || typeof parsed.contentBase64 !== 'string' || !parsed.contentBase64) {
        sendJson(res, 400, { error: 'invalid_request', message: 'filename and contentBase64 are required' })
        return
      }
      bytes = Buffer.from(parsed.contentBase64, 'base64')
      contentType = String(parsed.contentType || 'application/octet-stream')
    } else {
      const rawName = String(req.headers['x-filename'] || '').trim()
      try {
        filename = decodeURIComponent(rawName)
      } catch {
        filename = rawName
      }
      if (!filename) {
        sendJson(res, 400, { error: 'invalid_request', message: 'x-filename header is required for binary uploads' })
        return
      }
      bytes = bodyBuffer
      contentType = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0].trim()
    }

    if (bytes.length <= 0 || bytes.length > CONTRACT_MAX_UPLOAD_BYTES) {
      sendJson(res, 413, { error: 'file_too_large', code: 'FILE_SIZE_INVALID', message: 'File must be non-empty and <= 20 MiB' })
      return
    }
    const ext = path.extname(path.basename(filename)).toLowerCase()
    if (!CONTRACT_ALLOWED_EXTENSIONS.has(ext)) {
      sendJson(res, 400, { error: 'unsupported_file_type', code: 'FILE_TYPE_UNSUPPORTED', message: `Unsupported extension: ${ext || '<none>'}` })
      return
    }

    const uploaded = await sessionClient.fileIngestBuffer({ bytes, filename, contentType })
    const stored = store.putUpload({
      tenantId,
      principalKey: requestContext.principalKey,
      url: uploaded.url,
      name: uploaded.name,
      size: uploaded.size,
      sha256: uploaded.sha256,
      contentType: uploaded.contentType,
    })
    sendJson(res, 201, {
      fileToken: stored.fileToken,
      filename: stored.name,
      size: stored.size,
      sha256: stored.sha256,
      contentType: stored.contentType,
    })
  }

  function handleFileDownload(req, res, token) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET' })
      return
    }
    const consumed = store.consumeDownload(token)
    if (consumed.status === 'not_found') {
      sendJson(res, 404, { error: 'not_found', message: 'Download token was not found' })
      return
    }
    if (consumed.status === 'consumed' || consumed.status === 'expired') {
      sendJson(res, 410, { error: 'gone', message: 'Download token has already been consumed or expired' })
      return
    }
    const asciiFallback = consumed.filename.replace(/[^A-Za-z0-9._-]/g, '_') || 'contract.pdf'
    res.writeHead(200, {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(consumed.filename)}`,
      'content-length': String(consumed.bytes.length),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-content-sha256': consumed.sha256,
    })
    res.end(consumed.bytes)
  }

  async function handleConfirmRoute(req, res, token) {
    const publicBaseUrl = getPublicBaseUrl()
    const isHttps = publicBaseUrl.startsWith('https://')
    if (req.method === 'GET') {
      const record = store.getConfirmation(token)
      if (!record) {
        sendHtml(res, 404, '<!doctype html><html><body><h1>确认单不存在或已过期</h1></body></html>')
        return
      }
      const extraHeaders = record.txCookie
        ? {
            'set-cookie': `yht_confirm_tx=${encodeURIComponent(record.txCookie)}; Path=/ai-confirm/; HttpOnly; SameSite=Strict${isHttps ? '; Secure' : ''}`,
          }
        : {}
      sendHtml(res, 200, renderConfirmationHtml(record, publicBaseUrl), extraHeaders)
      return
    }
    if (req.method === 'POST') {
      const originHeader = req.headers.origin
      if (originHeader && originHeader !== new URL(publicBaseUrl).origin) {
        sendJson(res, 403, { error: 'forbidden_origin', message: 'Cross-origin confirmation POST is not allowed' })
        return
      }
      const bodyBuffer = await readRequestBuffer(req, 64 * 1024)
      const parsed = parseFormOrJsonBody(req.headers['content-type'], bodyBuffer)
      const cookies = parseCookies(req.headers.cookie)
      const updated = store.decideConfirmation(token, parsed.decision, {
        csrfToken: String(parsed.csrfToken || ''),
        txCookie: String(cookies.yht_confirm_tx || ''),
      })
      const wantsJson = String(req.headers.accept || '').includes('application/json')
        || String(req.headers['content-type'] || '').includes('application/json')
      if (wantsJson) {
        sendJson(res, 200, {
          confirmationToken: updated.token,
          action: updated.action,
          status: updated.status,
          decidedAt: updated.decidedAt,
        })
        return
      }
      sendHtml(res, 200, renderConfirmationHtml(updated, publicBaseUrl))
      return
    }
    sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, POST' })
  }

  async function handleOAuthRegister(req, res) {
    if (!authModes.includes('oauth2')) {
      sendJson(res, 404, { error: 'oauth_disabled' })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'POST' })
      return
    }
    const bodyBuffer = await readRequestBuffer(req, 64 * 1024)
    const body = parseFormOrJsonBody(req.headers['content-type'], bodyBuffer)
    if (!Array.isArray(body.redirect_uris) || body.redirect_uris.length === 0 || body.redirect_uris.length > 10) {
      sendJson(res, 400, { error: 'invalid_client_metadata', error_description: 'redirect_uris must be an array of 1-10 URIs' })
      return
    }
    let validatedUris
    try {
      validatedUris = body.redirect_uris.map((uri) => validateRedirectUri(uri, allowedRedirectHosts))
    } catch (error) {
      sendJson(res, 400, { error: 'invalid_redirect_uri', error_description: error.message })
      return
    }
    const client = store.registerOAuthClient({
      clientName: body.client_name || 'mcp-client',
      redirectUris: validatedUris,
      grantTypes: ['authorization_code', 'refresh_token'],
      responseTypes: ['code'],
      tokenEndpointAuthMethod: 'none',
    })
    sendJson(res, 201, {
      client_id: client.clientId,
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      grant_types: client.grantTypes,
      response_types: client.responseTypes,
      token_endpoint_auth_method: client.tokenEndpointAuthMethod,
      client_id_issued_at: client.issuedAtSeconds,
    })
  }

  function validateAuthorizeParams(params) {
    const responseType = String(params.response_type || '')
    const clientId = String(params.client_id || '')
    const redirectUri = String(params.redirect_uri || '')
    const codeChallenge = String(params.code_challenge || '')
    const codeChallengeMethod = String(params.code_challenge_method || '')
    const state = params.state ? String(params.state) : ''
    const scope = params.scope ? String(params.scope).trim() : 'mcp:tools'
    const resource = params.resource ? String(params.resource).trim() : ''

    if (responseType !== 'code') {
      throw new YhtError('response_type must be code', { code: 'UNSUPPORTED_RESPONSE_TYPE' })
    }
    const client = store.getOAuthClient(clientId)
    if (!client) {
      throw new YhtError('Unknown client_id', { code: 'INVALID_CLIENT' })
    }
    if (!client.redirectUris.includes(redirectUri)) {
      throw new YhtError('redirect_uri does not match registered client redirect_uris', { code: 'INVALID_REDIRECT_URI' })
    }
    if (codeChallengeMethod !== 'S256' || !PKCE_CHALLENGE_PATTERN.test(codeChallenge)) {
      throw new YhtError('PKCE S256 43-char base64url code_challenge is required', { code: 'INVALID_REQUEST' })
    }
    const scopeTokens = scope.split(/\s+/).filter(Boolean)
    if (scopeTokens.length === 0 || scopeTokens.some((tok) => !SUPPORTED_OAUTH_SCOPES.has(tok))) {
      throw new YhtError('Unsupported OAuth scope requested', { code: 'INVALID_SCOPE' })
    }
    if (resource) {
      const expectedBase = getPublicBaseUrl().replace(/\/+$/, '')
      const expectedMcp = `${expectedBase}${mcpPath}`
      const normalizedRes = resource.replace(/\/+$/, '')
      if (normalizedRes !== expectedBase && normalizedRes !== expectedMcp) {
        throw new YhtError('Requested OAuth resource does not match this gateway', { code: 'INVALID_TARGET' })
      }
    }
    return { client, clientId, redirectUri, codeChallenge, codeChallengeMethod, state, scope: scopeTokens.join(' '), resource }
  }

  async function handleOAuthAuthorize(req, res, url) {
    if (!authModes.includes('oauth2')) {
      sendJson(res, 404, { error: 'oauth_disabled' })
      return
    }
    if (req.method === 'GET') {
      const params = Object.fromEntries(url.searchParams.entries())
      let validated
      try {
        validated = validateAuthorizeParams(params)
      } catch (error) {
        sendJson(res, 400, { error: 'invalid_request', error_description: error.message })
        return
      }
      sendHtml(res, 200, renderOAuthAuthorizeHtml({
        clientName: validated.client.clientName,
        ...validated,
      }))
      return
    }
    if (req.method === 'POST') {
      const bodyBuffer = await readRequestBuffer(req, 64 * 1024)
      const body = parseFormOrJsonBody(req.headers['content-type'], bodyBuffer)
      let validated
      try {
        validated = validateAuthorizeParams(body)
      } catch (error) {
        sendJson(res, 400, { error: 'invalid_request', error_description: error.message })
        return
      }
      const decision = String(body.decision || '').trim().toLowerCase()
      if (decision !== 'approve' && decision !== 'deny') {
        sendJson(res, 400, { error: 'invalid_request', error_description: 'Explicit decision (approve or deny) is required' })
        return
      }
      const redirect = new URL(validated.redirectUri)
      const issuer = getPublicBaseUrl().replace(/\/+$/, '')
      if (decision === 'deny') {
        redirect.searchParams.set('error', 'access_denied')
        if (validated.state) redirect.searchParams.set('state', validated.state)
        redirect.searchParams.set('iss', issuer)
        res.writeHead(302, { location: redirect.href, 'cache-control': 'no-store' })
        res.end()
        return
      }

      const yhtAccessToken = String(body.yhtAccessToken || body.yht_access_token || '').trim()
      if (!yhtAccessToken) {
        sendHtml(res, 400, renderOAuthAuthorizeHtml({
          clientName: validated.client.clientName,
          ...validated,
          errorMessage: '请提供有效的一合通会话令牌完成授权。',
        }))
        return
      }
      let subject = null
      try {
        subject = normalizeSubject(body.subject, { required: false })
      } catch (error) {
        sendHtml(res, 400, renderOAuthAuthorizeHtml({
          clientName: validated.client.clientName,
          ...validated,
          errorMessage: error.message,
        }))
        return
      }

      let user
      try {
        user = await baseClient.withSession({ accessToken: yhtAccessToken, subject }).userInfo()
      } catch {
        sendJson(res, 401, { error: 'access_denied', error_description: 'Yihetong session verification failed' })
        return
      }
      const safe = safeUser(user)
      if (!safe?.id) {
        sendJson(res, 401, { error: 'access_denied', error_description: 'Unable to resolve Yihetong user identity' })
        return
      }

      const issued = store.createAuthCode({
        tenantId,
        clientId: validated.clientId,
        redirectUri: validated.redirectUri,
        codeChallenge: validated.codeChallenge,
        codeChallengeMethod: 'S256',
        scope: validated.scope,
        resource: validated.resource || null,
        userId: safe.id,
        principalKey: `yht:${safe.id}`,
        phoneMasked: safe.phone || maskPhone(user?.phone),
        yhtAccessToken,
        subject,
      })

      redirect.searchParams.set('code', issued.code)
      if (validated.state) redirect.searchParams.set('state', validated.state)
      redirect.searchParams.set('iss', issuer)
      res.writeHead(302, { location: redirect.href, 'cache-control': 'no-store' })
      res.end()
      return
    }
    sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, POST' })
  }

  async function handleOAuthToken(req, res) {
    if (!authModes.includes('oauth2')) {
      sendJson(res, 404, { error: 'oauth_disabled' })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'POST' })
      return
    }
    const bodyBuffer = await readRequestBuffer(req, 64 * 1024)
    const body = parseFormOrJsonBody(req.headers['content-type'], bodyBuffer)
    const grantType = String(body.grant_type || '')

    if (grantType === 'authorization_code') {
      const code = String(body.code || '')
      const clientId = String(body.client_id || '')
      const redirectUri = String(body.redirect_uri || '')
      const codeVerifier = String(body.code_verifier || '')
      if (!code || !clientId || !redirectUri || !PKCE_VERIFIER_PATTERN.test(codeVerifier)) {
        sendJson(res, 400, { error: 'invalid_request', error_description: 'code, client_id, redirect_uri, and RFC 7636 code_verifier (43-128 chars) are required' })
        return
      }
      const authCode = store.getAuthCode(code, { tenantId })
      if (!authCode || authCode.clientId !== clientId || authCode.redirectUri !== redirectUri) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'Authorization code is invalid, expired, or mismatched' })
        return
      }
      const computedChallenge = createHash('sha256').update(codeVerifier, 'ascii').digest('base64url')
      if (!safeEqualStrings(computedChallenge, authCode.codeChallenge)) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'PKCE S256 code_verifier verification failed' })
        return
      }
      if (!store.consumeAuthCode(code, { tenantId })) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'Authorization code was already consumed or expired' })
        return
      }
      const tokens = store.issueOAuthTokens({
        tenantId,
        clientId: authCode.clientId,
        userId: authCode.userId,
        principalKey: authCode.principalKey,
        phoneMasked: authCode.phoneMasked,
        yhtAccessToken: authCode.yhtAccessToken,
        subject: authCode.subject,
        scope: authCode.scope,
        resource: authCode.resource,
      })
      sendJson(res, 200, {
        access_token: tokens.accessToken,
        token_type: tokens.tokenType,
        expires_in: tokens.expiresIn,
        refresh_token: tokens.refreshToken,
        scope: tokens.scope,
      }, { pragma: 'no-cache' })
      return
    }

    if (grantType === 'refresh_token') {
      const refreshToken = String(body.refresh_token || '')
      const clientId = String(body.client_id || '')
      if (!refreshToken || !clientId) {
        sendJson(res, 400, { error: 'invalid_request', error_description: 'refresh_token and client_id are required' })
        return
      }
      const rotated = store.rotateRefreshToken(refreshToken, { clientId, tenantId })
      if (!rotated) {
        sendJson(res, 400, { error: 'invalid_grant', error_description: 'Refresh token is invalid, expired, mismatched, or already rotated' })
        return
      }
      sendJson(res, 200, {
        access_token: rotated.accessToken,
        token_type: rotated.tokenType,
        expires_in: rotated.expiresIn,
        refresh_token: rotated.refreshToken,
        scope: rotated.scope,
      }, { pragma: 'no-cache' })
      return
    }

    sendJson(res, 400, { error: 'unsupported_grant_type', error_description: 'Supported grant types: authorization_code, refresh_token' })
  }

  async function handleOAuthRevoke(req, res) {
    if (!authModes.includes('oauth2')) {
      sendJson(res, 404, { error: 'oauth_disabled' })
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'POST' })
      return
    }
    const bodyBuffer = await readRequestBuffer(req, 64 * 1024)
    const body = parseFormOrJsonBody(req.headers['content-type'], bodyBuffer)
    const token = String(body.token || '').trim()
    if (token) {
      store.revokeOAuthToken(token, { tenantId })
    }
    sendJson(res, 200, { revoked: true })
  }

  const httpServer = createServer(async (req, res) => {
    try {
      const base = getPublicBaseUrl()
      const url = new URL(req.url || '/', base)
      const pathname = url.pathname

      // Health check
      if (pathname === '/ai-gw/v1/health') {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD' })
          return
        }
        sendJson(res, 200, {
          status: 'ok',
          service: SERVICE_NAME,
          version: CONTRACT_PLUGIN_VERSION,
          baselineVersion: MCP_BASELINE_SCHEMA,
          enabledPacks: [...enabledPacks],
          openApiUrl: `${base}/ai-gw/v1/openapi.json`,
          toolCount: resolveEnabledToolMetadata(enabledPacks).length,
          mcpPath,
          authModes,
          protocol: 'streamable-http',
        })
        return
      }

      // Co-sourced OpenAPI 3.1.0 specification
      if (pathname === '/ai-gw/v1/openapi.json') {
        handleOpenApiRequest(req, res, url)
        return
      }

      // Co-sourced REST Action tool endpoint
      if (pathname.startsWith('/ai-gw/v1/tools/')) {
        const toolName = decodeURIComponent(pathname.slice('/ai-gw/v1/tools/'.length))
        if (!toolName || toolName.includes('/')) {
          sendJson(res, 404, { status: 'fail', code: 'TOOL_NOT_ENABLED', message: 'Tool not found', details: [] })
          return
        }
        await handleRestToolRequest(req, res, url, toolName)
        return
      }

      // OAuth 2.1 Discovery Metadata
      if (pathname === '/.well-known/oauth-protected-resource'
        || pathname === `/.well-known/oauth-protected-resource${mcpPath}`) {
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, HEAD, OPTIONS',
          })
          res.end()
          return
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD, OPTIONS' })
          return
        }
        if (!authModes.includes('oauth2')) {
          sendJson(res, 404, { error: 'oauth_disabled' })
          return
        }
        const oauthMetadata = buildAuthorizationServerMetadata(base)
        const resourceUrl = new URL(mcpPath, base)
        const protectedMetadata = buildOAuthProtectedResourceMetadata({
          oauthMetadata,
          resourceServerUrl: resourceUrl,
          scopesSupported: oauthMetadata.scopes_supported,
          resourceName: 'Yihetong AI MCP Gateway',
          dangerouslyAllowInsecureIssuerUrl: isLoopbackTarget(resourceUrl.hostname),
        })
        sendJson(res, 200, protectedMetadata, { 'access-control-allow-origin': '*' })
        return
      }

      if (pathname === '/.well-known/oauth-authorization-server') {
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, HEAD, OPTIONS',
          })
          res.end()
          return
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          sendJson(res, 405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD, OPTIONS' })
          return
        }
        if (!authModes.includes('oauth2')) {
          sendJson(res, 404, { error: 'oauth_disabled' })
          return
        }
        sendJson(res, 200, buildAuthorizationServerMetadata(base), { 'access-control-allow-origin': '*' })
        return
      }

      if (pathname === '/oauth/register') {
        await handleOAuthRegister(req, res)
        return
      }
      if (pathname === '/oauth/authorize') {
        await handleOAuthAuthorize(req, res, url)
        return
      }
      if (pathname === '/oauth/token') {
        await handleOAuthToken(req, res)
        return
      }
      if (pathname === '/oauth/revoke') {
        await handleOAuthRevoke(req, res)
        return
      }

      // Hosted file upload
      if (pathname === '/ai-gw/v1/files/upload') {
        await handleFileUpload(req, res)
        return
      }

      // Hosted one-time PDF download
      if (pathname.startsWith('/ai-gw/v1/files/')) {
        const token = decodeURIComponent(pathname.slice('/ai-gw/v1/files/'.length))
        if (!token || token.includes('/')) {
          sendJson(res, 404, { error: 'not_found' })
          return
        }
        handleFileDownload(req, res, token)
        return
      }

      // Hosted human confirmation page
      if (pathname.startsWith('/ai-confirm/')) {
        const token = decodeURIComponent(pathname.slice('/ai-confirm/'.length))
        if (!token || token.includes('/')) {
          sendJson(res, 404, { error: 'not_found' })
          return
        }
        await handleConfirmRoute(req, res, token)
        return
      }

      // MCP Streamable HTTP endpoint
      if (pathname === mcpPath) {
        await handleMcpRequest(req, res, url)
        return
      }

      sendJson(res, 404, { error: 'not_found', message: 'Route not found' })
    } catch (error) {
      if (res.headersSent) {
        res.end()
        return
      }
      const status = error instanceof YhtError
        ? (error.code === 'CONFIRMATION_NOT_FOUND' ? 404
          : error.code === 'CONFIRMATION_EXPIRED' ? 410
            : error.code === 'PAYLOAD_TOO_LARGE' ? 413
              : error.code === 'CONFIRMATION_ALREADY_DECIDED' || error.code === 'CONFIRMATION_ALREADY_USED' ? 409
                : error.code === 'CONFIRMATION_CSRF_INVALID' || error.code === 'CONFIRMATION_SESSION_INVALID' ? 403
                  : 400)
        : 500
      sendJson(res, status, {
        error: error instanceof YhtError ? error.code : 'internal_error',
        message: error instanceof YhtError ? error.message : 'Internal gateway error',
      })
    }
  })

  async function start() {
    await new Promise((resolve, reject) => {
      httpServer.once('error', reject)
      httpServer.listen(port, host, () => {
        httpServer.off('error', reject)
        boundAddress = httpServer.address()
        resolve()
      })
    })
    const publicBaseUrl = getPublicBaseUrl()
    return {
      server: httpServer,
      httpServer,
      host: boundAddress.address,
      port: boundAddress.port,
      publicBaseUrl,
      mcpUrl: `${publicBaseUrl}${mcpPath}`,
      healthUrl: `${publicBaseUrl}/ai-gw/v1/health`,
      openApiUrl: `${publicBaseUrl}/ai-gw/v1/openapi.json`,
      enabledPacks: [...enabledPacks],
      authModes: [...authModes],
      store,
      close,
    }
  }

  async function close() {
    if (!httpServer.listening) return
    await new Promise((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()))
    })
  }

  return {
    server: httpServer,
    httpServer,
    store,
    config: {
      host,
      port,
      mcpPath,
      tenantId,
      baselineVersion: MCP_BASELINE_SCHEMA,
      enabledPacks: [...enabledPacks],
      toolCount: resolveEnabledToolMetadata(enabledPacks).length,
      authModes: [...authModes],
      protocol: 'streamable-http',
    },
    getPublicBaseUrl,
    start,
    close,
  }
}

export async function startAiGatewayServer(options = {}) {
  const gateway = createAiGatewayServer(options)
  return gateway.start()
}
