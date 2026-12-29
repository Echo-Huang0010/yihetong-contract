import { YhtError } from './common.mjs'
import { isLoopbackTarget, normalizeBaseUrl } from './ai-gateway-client.mjs'

export const MCP_BASELINE_SCHEMA = 'yht-mcp-baseline/v1'
export const OFFICIAL_MCP_GATEWAY_URL = 'https://esign.yi-types.com/mcp'
export const UNIFIED_AUTH_MODES = Object.freeze(['oauth2', 's2s'])

export const DEFAULT_TOOL_PACKS = Object.freeze(['core-signing'])
export const VALID_TOOL_PACKS = Object.freeze(['core-signing', 'approval-admin', 'admin-ops'])

export const CANONICAL_HEADERS = Object.freeze({
  authorization: 'Authorization',
  externalProvider: 'X-Yht-External-Provider',
  externalUser: 'X-Yht-External-User',
  subject: 'X-Yht-Subject',
  approvalAssertion: 'X-Yht-Approval-Assertion',
  gatewaySecret: 'X-Yht-Ai-Gateway-Secret',
  idempotencyKey: 'Idempotency-Key',
  toolPacks: 'X-Yht-Tool-Packs',
})

const CANONICAL_TOOL_DESCRIPTIONS = Object.freeze({
  setup_status: 'Return unified non-secret MCP baseline readiness, gateway URL, OAuth 2.1 discovery URL, OpenAPI 3.1 URL, enabled tool packs, auth modes, and active tool count.',
  context_bootstrap: 'Aggregate redacted user profile, available signing subjects, personal auth state, three readiness gates, and allowlisted recovery entries.',
  auth_handoff_link: 'Generate a hosted or allowlisted browser handoff link for account binding, personal/company authentication, or quota recovery.',
  company_auth_status: 'Check enterprise authentication status and allowlisted verification handoff link for the active company signing subject.',
  company_ocr: 'Run business license OCR on an uploaded principal-scoped fileToken without exposing storage URLs.',
  template_list: 'List enabled contract templates with non-secret metadata.',
  template_get: 'Fetch contract template detail, approval requirement, signer slots, and component capabilities.',
  signer_contacts_list: 'List saved signer contacts with masked mobile numbers.',
  company_seal_list: 'List available company seals for the active company signing subject.',
  file_ingest: 'Ingest a contract document (base64 payload) and return a principal-scoped fileToken.',
  file_images_to_pdf: 'Merge 1 to 20 uploaded image fileTokens into a single PDF and register the result as a new principal-scoped fileToken.',
  draft_upsert: 'Create or update an isolated contract draft including participants, template fields, and reviewDecision.',
  draft_prepare: 'Validate the draft against all readiness gates, compute previewHash, and issue a hosted /ai-confirm/:token confirmation link.',
  contract_commit: 'Commit a prepared draft into a real contract or internal approval flow after explicit human confirmation.',
  contract_batch_commit: 'Batch-create 1 to 50 template contracts (or submit batch internal approval when approvalRequired=true) after explicit human confirmation and quota verification.',
  contract_list: 'List contracts in the active signing subject with redacted metadata.',
  contract_status: 'Fetch redacted contract detail and optionally synchronize signing status.',
  contract_signing_link: 'Return an allowlisted signing link for the current user without signing on their behalf.',
  contract_urge: 'Send a signing reminder for an in-progress contract after explicit human confirmation.',
  contract_revoke: 'Revoke an in-progress contract after explicit human confirmation.',
  contract_archive_fetch: 'Mint a single-use 5-minute hosted PDF download link for a completed contract.',
  approval_list: 'List internal contract approval records for the active signing subject.',
  approval_continue: 'Continue and finalize an approved contract workflow into signing.',
  contract_ai_compare: 'Compare two contract documents or drafts and return structured differences.',
  approval_todo_list: 'List pending internal contract approval tasks assigned to the bound platform administrator (requires isolated admin pf binding).',
  approval_task_decide: 'Approve or reject a pending internal contract approval task after explicit human confirmation (requires isolated admin pf binding).',
  admin_ops_diagnostics: 'Fetch sanitized platform operational diagnostics snapshot (requires isolated admin pf binding).',
  admin_sms_templates_status: 'Fetch business SMS template configuration and Redis cache sync status (requires isolated admin pf binding).',
})

const CORE_SIGNING_TOOL_LIST = Object.freeze([
  Object.freeze({ name: 'setup_status', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'context_bootstrap', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'auth_handoff_link', pack: 'core-signing', scope: 'contract', category: 'handoff', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'company_auth_status', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'company_ocr', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'template_list', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'template_get', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'signer_contacts_list', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'company_seal_list', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'file_ingest', pack: 'core-signing', scope: 'contract', category: 'prepare', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'file_images_to_pdf', pack: 'core-signing', scope: 'contract', category: 'prepare', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'draft_upsert', pack: 'core-signing', scope: 'contract', category: 'prepare', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'draft_prepare', pack: 'core-signing', scope: 'contract', category: 'prepare', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'contract_commit', pack: 'core-signing', scope: 'contract', category: 'gated_write', requiresConfirmation: true, destructive: false }),
  Object.freeze({ name: 'contract_batch_commit', pack: 'core-signing', scope: 'contract', category: 'gated_write', requiresConfirmation: true, destructive: false }),
  Object.freeze({ name: 'contract_list', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'contract_status', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'contract_signing_link', pack: 'core-signing', scope: 'contract', category: 'handoff', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'contract_urge', pack: 'core-signing', scope: 'contract', category: 'gated_write', requiresConfirmation: true, destructive: false }),
  Object.freeze({ name: 'contract_revoke', pack: 'core-signing', scope: 'contract', category: 'gated_write', requiresConfirmation: true, destructive: true }),
  Object.freeze({ name: 'contract_archive_fetch', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'approval_list', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'approval_continue', pack: 'core-signing', scope: 'contract', category: 'gated_write', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'contract_ai_compare', pack: 'core-signing', scope: 'contract', category: 'readonly', requiresConfirmation: false, destructive: false }),
])

const APPROVAL_ADMIN_TOOL_LIST = Object.freeze([
  Object.freeze({ name: 'approval_todo_list', pack: 'approval-admin', scope: 'admin', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'approval_task_decide', pack: 'approval-admin', scope: 'admin', category: 'gated_write', requiresConfirmation: true, destructive: false }),
])

const ADMIN_OPS_TOOL_LIST = Object.freeze([
  Object.freeze({ name: 'admin_ops_diagnostics', pack: 'admin-ops', scope: 'admin', category: 'readonly', requiresConfirmation: false, destructive: false }),
  Object.freeze({ name: 'admin_sms_templates_status', pack: 'admin-ops', scope: 'admin', category: 'readonly', requiresConfirmation: false, destructive: false }),
])

export const CORE_SIGNING_TOOL_NAMES = Object.freeze(
  CORE_SIGNING_TOOL_LIST.map((tool) => tool.name),
)

export const APPROVAL_ADMIN_TOOL_NAMES = Object.freeze(
  APPROVAL_ADMIN_TOOL_LIST.map((tool) => tool.name),
)

export const ADMIN_OPS_TOOL_NAMES = Object.freeze(
  ADMIN_OPS_TOOL_LIST.map((tool) => tool.name),
)

export const TOOL_PACKS = Object.freeze({
  'core-signing': Object.freeze({
    id: 'core-signing',
    defaultEnabled: true,
    scope: 'contract',
    requiresAdminBinding: false,
    tools: CORE_SIGNING_TOOL_LIST,
    toolNames: CORE_SIGNING_TOOL_NAMES,
  }),
  'approval-admin': Object.freeze({
    id: 'approval-admin',
    defaultEnabled: false,
    scope: 'admin',
    requiresAdminBinding: true,
    tools: APPROVAL_ADMIN_TOOL_LIST,
    toolNames: APPROVAL_ADMIN_TOOL_NAMES,
  }),
  'admin-ops': Object.freeze({
    id: 'admin-ops',
    defaultEnabled: false,
    scope: 'admin',
    requiresAdminBinding: true,
    tools: ADMIN_OPS_TOOL_LIST,
    toolNames: ADMIN_OPS_TOOL_NAMES,
  }),
})

export const ALL_MCP_TOOLS = Object.freeze([
  ...CORE_SIGNING_TOOL_LIST,
  ...APPROVAL_ADMIN_TOOL_LIST,
  ...ADMIN_OPS_TOOL_LIST,
])

export const ALL_MCP_TOOL_NAMES = Object.freeze(
  ALL_MCP_TOOLS.map((tool) => tool.name),
)

// Default canonical baseline tool surface remains core-signing (24 tools).
export const CANONICAL_MCP_TOOLS = CORE_SIGNING_TOOL_LIST
export const CANONICAL_MCP_TOOL_NAMES = CORE_SIGNING_TOOL_NAMES

const VALID_PACK_SET = new Set(VALID_TOOL_PACKS)

export function parseToolPacks(raw, fallback = DEFAULT_TOOL_PACKS) {
  const defaultList = Array.isArray(fallback) ? [...fallback] : [...DEFAULT_TOOL_PACKS]
  if (raw === undefined || raw === null) {
    return defaultList
  }
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : null
  if (!items) {
    throw new YhtError('toolPacks must be an array or comma-separated string', {
      code: 'TOOL_PACK_INVALID',
      details: [{ validPacks: [...VALID_TOOL_PACKS] }],
    })
  }
  const normalized = []
  const seen = new Set()
  for (const item of items) {
    const pack = String(item ?? '').trim().toLowerCase()
    if (!pack) continue
    if (!VALID_PACK_SET.has(pack)) {
      throw new YhtError(`Unknown tool pack: ${pack}`, {
        code: 'TOOL_PACK_INVALID',
        details: [{ pack, validPacks: [...VALID_TOOL_PACKS] }],
      })
    }
    if (!seen.has(pack)) {
      seen.add(pack)
      normalized.push(pack)
    }
  }
  return normalized.length > 0 ? normalized : defaultList
}

function parseRawRequestedPackTokens(requestedPacks) {
  if (requestedPacks === undefined || requestedPacks === null) return null
  if (Array.isArray(requestedPacks)) {
    return requestedPacks.map((item) => String(item ?? '').trim().toLowerCase()).filter(Boolean)
  }
  if (typeof requestedPacks === 'string') {
    const trimmed = requestedPacks.trim()
    if (!trimmed) return null
    return trimmed.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean)
  }
  return []
}

/**
 * Security invariant: requestedPacks may ONLY narrow server-enabled packs via set intersection.
 * It can NEVER escalate or enable a pack that the server did not enable.
 */
export function resolveEffectiveToolPacks(enabledPacks = DEFAULT_TOOL_PACKS, requestedPacks = null) {
  if (Array.isArray(enabledPacks) && enabledPacks.length === 0) {
    return []
  }
  const serverPacks = parseToolPacks(enabledPacks, DEFAULT_TOOL_PACKS)
  const requestedTokens = parseRawRequestedPackTokens(requestedPacks)
  if (requestedTokens === null) {
    return serverPacks
  }
  const requestedSet = new Set(requestedTokens)
  return serverPacks.filter((pack) => requestedSet.has(pack))
}

export function resolveEnabledToolMetadata(enabledPacks = DEFAULT_TOOL_PACKS, requestedPacks = null) {
  const effectivePacks = resolveEffectiveToolPacks(enabledPacks, requestedPacks)
  const activeSet = new Set(effectivePacks)
  return ALL_MCP_TOOLS.filter((tool) => activeSet.has(tool.pack))
}

export const UNIFIED_MCP_INSTRUCTIONS = `You are connected to the unified Yihetong external MCP baseline (${MCP_BASELINE_SCHEMA}).
1. Start with setup_status (non-secret baseline readiness, enabled tool packs, OAuth 2.1 discovery URL, and OpenAPI 3.1 URL) and context_bootstrap (account binding, signing subjects personal or company:<id>, personal auth state, and the three independent readiness gates: commercial authorization, signing readiness, and contract quota).
2. Authenticate exclusively through OAuth 2.1 + PKCE (via /.well-known/oauth-protected-resource) or server-to-server (S2S) multi-user headers with per-request X-Yht-Subject isolation. Never request passwords, SMS verification codes, or raw tokens in chat, and never rely on local 127.0.0.1 desktop popups.
3. If bound=false, present the bindCode / bindUrl (or call auth_handoff_link) so the human completes binding or verification in the browser. Use company_auth_status and company_ocr (via principal-scoped fileToken) for enterprise authentication preparation.
4. For contract creation, inspect templates with template_list / template_get (checking approvalRequired and component capabilities), upload files via /ai-gw/v1/files/upload or file_ingest (or merge 1-20 images via file_images_to_pdf), assemble drafts with draft_upsert (recording reviewDecision), and call draft_prepare to compute previewHash and generate a hosted confirmation link (/ai-confirm/:token).
5. Never call contract_commit, contract_batch_commit, contract_urge, contract_revoke, or approval_task_decide without explicit human confirmation (an approved confirmationToken or a server-signed X-Yht-Approval-Assertion). Modifying a draft invalidates previewHash and requires re-running draft_prepare.
6. When a template has approvalRequired=true, contract_commit and contract_batch_commit automatically route to internal contract approval; track status via approval_list and finalize via approval_continue once approved.
7. After contract completion, use contract_archive_fetch to mint a single-use 5-minute PDF download link (/ai-gw/v1/files/:downloadToken). Never echo raw access tokens, pf-access-token values, internal secrets, or unmasked phone numbers.`

function normalizeBaselineMcpPath(rawPath = '/mcp') {
  const value = String(rawPath || '/mcp').trim()
  if (!/^\/[A-Za-z0-9/_-]{1,64}$/.test(value)) {
    throw new YhtError('Invalid mcpPath format', { code: 'CONFIG_INVALID' })
  }
  return value.length > 1 ? value.replace(/\/+$/, '') : value
}

export function deriveGatewayMcpUrl({ mcpUrl, apiBaseUrl, mcpPath = '/mcp' } = {}) {
  const normalizedMcpPath = normalizeBaselineMcpPath(mcpPath)

  if (mcpUrl !== undefined && mcpUrl !== null && String(mcpUrl).trim() !== '') {
    let parsed
    try {
      parsed = new URL(String(mcpUrl).trim())
    } catch (error) {
      throw new YhtError('MCP gateway URL is invalid', {
        code: 'TARGET_INVALID',
        details: [error.message],
      })
    }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new YhtError('MCP gateway URL must be an HTTP(S) URL without credentials, query or fragment', {
        code: 'TARGET_INVALID',
      })
    }
    if (parsed.protocol === 'http:' && !isLoopbackTarget(parsed.hostname)) {
      throw new YhtError('MCP gateway URL requires HTTPS; plain HTTP is allowed only for loopback', {
        code: 'TARGET_INSECURE',
      })
    }
    const rawPathname = parsed.pathname.replace(/\/+$/, '')
    const finalPath = rawPathname || normalizedMcpPath
    return `${parsed.origin}${finalPath}`
  }

  const normalizedApiBase = normalizeBaseUrl(apiBaseUrl, 'apiBaseUrl')
  const originUrl = new URL(normalizedApiBase)
  return `${originUrl.origin}${normalizedMcpPath}`
}

export function deriveOAuthDiscoveryUrl(gatewayUrl) {
  if (!gatewayUrl) return null
  const parsed = new URL(String(gatewayUrl))
  return `${parsed.origin}/.well-known/oauth-protected-resource`
}

export function deriveOpenApiUrl(gatewayUrl) {
  if (!gatewayUrl) return null
  const parsed = new URL(String(gatewayUrl))
  return `${parsed.origin}/ai-gw/v1/openapi.json`
}

function projectSafeConnection(connection, gatewayUrl) {
  if (!connection || typeof connection !== 'object') return null
  const projected = {}
  if (connection.profileId) projected.profileId = String(connection.profileId)
  if (connection.connectionId) projected.connectionId = String(connection.connectionId)
  if (connection.apiBaseUrl) projected.apiBaseUrl = String(connection.apiBaseUrl)
  const resolvedMcpUrl = connection.mcpUrl || gatewayUrl || null
  if (resolvedMcpUrl) projected.mcpUrl = String(resolvedMcpUrl)
  if (connection.tenantId) projected.tenantId = String(connection.tenantId)
  if (connection.customerId) projected.customerId = String(connection.customerId)
  return Object.keys(projected).length > 0 ? projected : null
}

export function buildSetupStatusPayload({
  ready,
  mode,
  connection,
  authModes,
  gatewayUrl,
  openApiUrl,
  enabledPacks,
  toolCount,
  code,
  message,
  transport = 'streamable-http',
  authMode,
  requiredConfiguration,
  openPlatformDomainManagedByBackend,
} = {}) {
  const normalizedGatewayUrl = gatewayUrl
    ? deriveGatewayMcpUrl({ mcpUrl: gatewayUrl })
    : null
  const oauthDiscoveryUrl = deriveOAuthDiscoveryUrl(normalizedGatewayUrl)
  const resolvedOpenApiUrl = openApiUrl !== undefined
    ? openApiUrl
    : deriveOpenApiUrl(normalizedGatewayUrl)
  const resolvedPacks = Array.isArray(enabledPacks) && enabledPacks.length === 0
    ? []
    : parseToolPacks(enabledPacks, DEFAULT_TOOL_PACKS)
  const effectiveToolCount = Number.isInteger(toolCount) && toolCount >= 0
    ? toolCount
    : (resolvedPacks.length === 0 ? 0 : resolveEnabledToolMetadata(resolvedPacks).length)
  const effectiveAuthModes = Array.isArray(authModes) && authModes.length > 0
    ? authModes.map((item) => String(item).trim()).filter(Boolean)
    : [...UNIFIED_AUTH_MODES]
  const effectiveMode = mode
    || (connection?.profileId === 'yihetong-official' ? 'official' : 'private')
  const safeConnection = projectSafeConnection(connection, normalizedGatewayUrl)

  const payload = {
    baselineVersion: MCP_BASELINE_SCHEMA,
    transport: String(transport || 'streamable-http'),
    ready: Boolean(ready),
    mode: effectiveMode,
    gatewayUrl: normalizedGatewayUrl,
    oauthDiscoveryUrl,
    openApiUrl: resolvedOpenApiUrl,
    enabledPacks: resolvedPacks,
    authModes: effectiveAuthModes,
    toolCount: effectiveToolCount,
    manualShellRequired: false,
    manualJsonRequired: false,
  }

  if (authMode) payload.authMode = String(authMode)
  if (safeConnection) payload.connection = safeConnection
  if (code) payload.code = String(code)
  if (message) payload.message = String(message)
  if (requiredConfiguration) payload.requiredConfiguration = requiredConfiguration
  if (openPlatformDomainManagedByBackend !== undefined) {
    payload.openPlatformDomainManagedByBackend = Boolean(openPlatformDomainManagedByBackend)
  }
  return payload
}

export function buildCanonicalToolList(enabledPacks = DEFAULT_TOOL_PACKS, requestedPacks = null) {
  return resolveEnabledToolMetadata(enabledPacks, requestedPacks).map((tool) => {
    const isReadOnly = tool.category === 'readonly'
    return {
      name: tool.name,
      description: CANONICAL_TOOL_DESCRIPTIONS[tool.name] || tool.name,
      inputSchema: tool.name === 'setup_status'
        ? { type: 'object', properties: {}, additionalProperties: false }
        : { type: 'object', properties: {}, additionalProperties: true },
      annotations: {
        readOnlyHint: isReadOnly,
        destructiveHint: tool.destructive,
        idempotentHint: isReadOnly,
        openWorldHint: tool.name !== 'setup_status' && tool.name !== 'draft_upsert',
      },
    }
  })
}
