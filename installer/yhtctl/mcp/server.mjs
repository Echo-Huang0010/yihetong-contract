#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import { z } from 'zod/v4'
import { createContractClient } from '../lib/contract-client.mjs'
import { connectionClientOptions, resolveContractConnection } from '../lib/contract-connection-profile.mjs'
import { YhtError } from '../lib/common.mjs'
import { CONTRACT_PLUGIN_VERSION } from '../lib/contract-version.mjs'
import { SecureInteractionManager } from './secure-interaction.mjs'

const common = {}
const CONNECTION_SETUP_CODES = new Set([
  'CONNECTION_PROFILE_REQUIRED',
  'CONNECTION_PROFILE_FILE_NOT_FOUND',
  'CONNECTION_PROFILE_NOT_FOUND',
])

function isRecoverableConnectionSetupError(error) {
  if (CONNECTION_SETUP_CODES.has(error?.code)) return true
  return error?.code === 'CONNECTION_PROFILE_INVALID'
    && Array.isArray(error.details)
    && error.details.some((detail) => detail?.field === 'apiBaseUrl')
}

function success(operation, data) {
  const output = { status: 'pass', operation, data }
  return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output }
}

function failure(error) {
  const output = error instanceof YhtError
    ? { status: 'fail', code: error.code, message: error.message, details: error.details || [] }
    : { status: 'fail', code: 'UNEXPECTED_ERROR', message: error?.message || String(error) }
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output }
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

export async function contractStartWithQuotaRecovery(client, secureInteractions, input) {
  try {
    return await client.contractStart(input)
  } catch (error) {
    if (error?.code === 'CONTRACT_QUOTA_INSUFFICIENT') {
      try {
        const interaction = await secureInteractions.beginQuotaRecovery()
        error.details = [...(Array.isArray(error.details) ? error.details : []), { recoveryInteraction: interaction }]
      } catch (popupError) {
        error.details = [...(Array.isArray(error.details) ? error.details : []), {
          recoveryInteraction: { state: 'open_failed', code: popupError?.code || 'SECURE_INTERACTION_OPEN_FAILED' },
        }]
      }
    }
    throw error
  }
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
const localIdempotentWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const localNonIdempotentWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const remoteIdempotentWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }
const remoteNonIdempotentWrite = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
const destructiveRemoteWrite = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }

export const CONTRACT_MCP_INSTRUCTIONS = `Use this server as a fail-closed contract workflow, not as an autonomous signer.
Begin with setup_status. If ready=false, stop the contract workflow and tell the human that the customer Yihetong API domain must be configured by the delivery owner. The fixed official Yihetong connection requires no profile editing; private deployments require an explicitly supplied customer Profile whose apiBaseUrl is the customer's own HTTPS Yihetong API domain.
Then call auth_status. When login is needed, ask whether to use password or SMS and call auth_login_begin with that method. The human completes credentials only in the protected local page; poll auth_login_status after the human finishes. Never request a phone, password or SMS code in chat or MCP arguments.
If a default password is actually detected, explain the risk once and ask the human to choose: continue now, change it through the protected local page, or open the Yihetong platform password page. Do not block contract work only because the password is still the default. Do not show this prompt when the account is not detected as using the default password. If direct change is unavailable on the current server, offer continue or platform instead of stopping the workflow.
After login call identity_status. If personal identity is not authenticated, offer to verify now, defer verification while preparing and reviewing the contract, or choose an already authenticated company subject. Do not treat identity setup as a universal blocker; explain it only when the selected subject or final start actually requires it.
Explicitly select or reselect the intended personal or company subject.
Treat product authorization, signing-application readiness, private-deployment platform quota, and selected-subject contract shares as separate facts. If authorization or signing-application readiness fails, return the configured open intelligent platform address and do not present recharge as the remedy. If only contract shares are insufficient, present recharge choices and the configured open intelligent platform address.
After selecting the signing subject, call quota_show. If the selected subject has zero contract quota, state exactly "当前可用合同数量不足，请补充额度后重试。" and use quota_recovery_begin so the human can choose an entry configured by the current deployment. contract_start also opens this protected recovery page automatically when this gate fails.
Only after a concrete file or template is selected and the usable draft, participants and template fields are complete, call draft_content_open so this device opens the current real source. Never ask for contract review before that content exists and is readable.
Then ask exactly whether the human wants the current Agent to review contract risks and extract key points. The Agent performs the review itself without calling an additional contract-review service. Record reviewed or explicitly skipped with draft_review_decision; a source or draft change invalidates it. draft_preview itself returns redacted metadata only.
Call contract_start only after the human has actually reviewed that content and only with confirm=true and contentReviewed=true.
After start, use contract_signing_open only when the human asks to sign and the ordinary contract detail API exposes the current user's signing entry. Never sign, approve, or impersonate the human.
Signing QR-code creation is not available in this ordinary-user MCP surface. A configured mini-program recharge QR may be opened only through the quota recovery page.
If a write has an unknown outcome, never retry it blindly; reconcile status first.
Never place credentials, SMS codes, participant details, or field values in tool arguments or environment variables. Use the protected local pages opened by the begin tools.`

function buildConnectionSetupMcpServer(connectionError) {
  const server = new McpServer(
    { name: 'yihetong-contract', version: CONTRACT_PLUGIN_VERSION },
    { instructions: `${CONTRACT_MCP_INSTRUCTIONS}\nThis MCP is in customer connection setup-only mode. Only setup_status is available until a valid customer Profile is configured and the MCP process is restarted.` },
  )
  register(server, 'setup_status', {
    title: 'Show required Yihetong customer connection setup',
    description: 'Return a safe, actionable reminder when customer mode has no valid Yihetong API domain/Profile. No contract or login tools are exposed until configuration is complete.',
    inputSchema: z.object(common).strict(),
    annotations: readOnly,
  }, () => ({
    ready: false,
    mode: 'private',
    code: connectionError?.code || 'CONNECTION_PROFILE_REQUIRED',
    message: '当前客户尚未配置一合通 API 域名，请由交付方配置客户自己的 HTTPS apiBaseUrl 和对应 Profile 后重启 MCP。',
    requiredConfiguration: {
      apiBaseUrl: '客户自己的一合通 HTTPS API 域名',
      profileId: '客户 Profile ID',
      profileFile: '交付方管理的非秘密连接 Profile 文件',
    },
    openPlatformDomainManagedByBackend: true,
    manualShellRequired: false,
    manualJsonRequired: false,
  }))
  return server
}

export function buildContractMcpServer({ connection, connectionError, interactionManager, client } = {}) {
  if (connectionError) return buildConnectionSetupMcpServer(connectionError)
  const pinnedConnection = connection || resolveContractConnection()
  const sessionInstructions = `${CONTRACT_MCP_INSTRUCTIONS}\nThis MCP process is session-bound to connectionId=${pinnedConnection.connectionId}, profileId=${pinnedConnection.profileId}, tenantId=${pinnedConnection.tenantId}, customerId=${pinnedConnection.customerId}. Stop and start a separately configured process to change customer connections.`
  const server = new McpServer(
    { name: 'yihetong-contract', version: CONTRACT_PLUGIN_VERSION },
    { instructions: sessionInstructions },
  )
  const initial = client || createContractClient({ ...connectionClientOptions(pinnedConnection), persistSensitive: false })
  const pinnedStatePath = initial.statePath
  const contractClient = () => initial
  const secureInteractions = interactionManager || new SecureInteractionManager({ clientFactory: contractClient })

  register(server, 'setup_status', {
    title: 'Check AI-managed Yihetong setup',
    description: 'Return local, non-secret readiness facts. The official target is built in; the AI should not ask the user to edit JSON or run setup commands.',
    inputSchema: z.object(common).strict(),
    annotations: readOnly,
  }, () => ({
    ready: true,
    mode: pinnedConnection.profileId === 'yihetong-official' ? 'official' : 'private',
    connection: {
      profileId: pinnedConnection.profileId,
      connectionId: pinnedConnection.connectionId,
      apiBaseUrl: pinnedConnection.apiBaseUrl,
    },
    login: {
      methods: ['sms', 'password'],
      defaultMethod: 'sms',
      protectedLocalInteraction: true,
      passwordChangeFlow: true,
      passwordChangeAvailability: 'checked_when_selected',
      defaultPasswordWriteBlocked: false,
      defaultPasswordChoices: ['continue', 'change_here', 'platform'],
    },
    legacySensitiveState: contractClient().legacySensitiveStatus(),
    humanActions: [
      'Complete phone, human check and SMS code only in the protected local page opened by this MCP',
      'Complete identity documents and face verification only in the protected local page and allowlisted official H5',
      'Choose the personal or company signing subject',
      'Review the actual contract content opened on this device',
      'Explicitly confirm contract start and perform the signature personally',
    ],
    manualShellRequired: false,
    manualJsonRequired: false,
  }))

  register(server, 'legacy_sensitive_cleanup', {
    title: 'Remove detected legacy sensitive state',
    description: 'After one explicit human confirmation, replace the old state file with its non-sensitive durable projection. Returns only a count and never the removed contents.',
    inputSchema: z.object({ ...common, confirm: z.literal(true) }).strict(),
    annotations: destructiveRemoteWrite,
  }, (input) => contractClient().legacySensitiveCleanup(input))

  register(server, 'auth_login_begin', {
    title: 'Open protected Yihetong login',
    description: 'Open a loopback-only page for password or SMS login. Phone, password, challenge answer and code never enter MCP arguments or AI chat.',
    inputSchema: z.object({ ...common, method: z.enum(['sms', 'password']) }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, (input) => secureInteractions.beginLogin(input.method))

  register(server, 'auth_login_status', {
    title: 'Check protected login progress',
    description: 'Return only safe progress for a protected password or SMS login session. Never returns credentials.',
    inputSchema: z.object({ ...common, sessionId: z.string().uuid() }).strict(),
    annotations: readOnly,
  }, (input) => secureInteractions.status(input.sessionId, 'auth_login'))

  register(server, 'auth_password_options', {
    title: 'Show default-password choices',
    description: 'When the current login is actually detected as using the default password, return the non-blocking choices: continue, protected direct change, or open the Yihetong platform. Returns no password or URL.',
    inputSchema: z.object(common).strict(),
    annotations: readOnly,
  }, () => contractClient().authPasswordOptions())

  register(server, 'auth_password_change_begin', {
    title: 'Open protected password change',
    description: 'If the current server supports session-bound temporary-code password change, open a loopback-only page for the temporary code and the new password twice. No SMS is sent and no secret enters chat. If unsupported, the workflow remains usable and offers continue or platform instead.',
    inputSchema: z.object(common).strict(),
    annotations: destructiveRemoteWrite,
  }, () => secureInteractions.beginPasswordChange())

  register(server, 'auth_password_change_status', {
    title: 'Check protected password change progress',
    description: 'Return safe password-change progress without returning the phone, temporary code, password or hash.',
    inputSchema: z.object({ ...common, sessionId: z.string().uuid() }).strict(),
    annotations: readOnly,
  }, (input) => secureInteractions.status(input.sessionId, 'password_change'))

  register(server, 'auth_password_platform_open', {
    title: 'Open Yihetong password page',
    description: 'Open the current Yihetong deployment password page on this device without returning its full URL to the model. This is optional and does not block continued plugin use.',
    inputSchema: z.object(common).strict(),
    annotations: localNonIdempotentWrite,
  }, () => contractClient().authPasswordPlatformOpen())

  register(server, 'identity_status', {
    title: 'Check personal identity verification',
    description: 'Return normalized personal identity verification status and non-blocking choices without returning an authorization URL or identity data.',
    inputSchema: z.object(common).strict(),
    annotations: readOnly,
  }, () => contractClient().identityStatus())

  register(server, 'identity_start_begin', {
    title: 'Open protected personal identity setup',
    description: 'After explicit human agreement, open a loopback-only page for name and identity number, then open the allowlisted official verification H5. Sensitive identity data never enters MCP arguments or AI chat.',
    inputSchema: z.object(common).strict(),
    annotations: remoteNonIdempotentWrite,
  }, () => secureInteractions.beginIndividualIdentity())

  register(server, 'identity_start_status', {
    title: 'Check protected identity setup progress',
    description: 'Return only safe progress for the protected identity setup page. Never returns a name, identity number or authorization URL.',
    inputSchema: z.object({ ...common, sessionId: z.string().uuid() }).strict(),
    annotations: readOnly,
  }, (input) => secureInteractions.status(input.sessionId, 'individual_identity'))

  register(server, 'identity_open', {
    title: 'Resume personal identity verification',
    description: 'Open an existing allowlisted official personal verification entry on this device without returning its URL.',
    inputSchema: z.object(common).strict(),
    annotations: localNonIdempotentWrite,
  }, () => contractClient().identityOpen())

  register(server, 'connection_probe', {
    title: 'Probe the Yihetong API',
    description: 'Make one read-only call to the fixed connection and report whether the API responded. This does not log in or create a contract.',
    inputSchema: z.object(common).strict(),
    annotations: readOnly,
  }, () => contractClient().connectionProbe())

  register(server, 'auth_status', {
    title: 'Show safe login status',
    description: 'Verify the saved ordinary user session and return a redacted user context.',
    inputSchema: z.object(common).strict(),
    annotations: remoteIdempotentWrite,
  }, () => contractClient().authStatus())

  register(server, 'auth_logout', {
    title: 'Log out and remove local session',
    description: 'Log out remotely when possible and always remove the local access token.',
    inputSchema: z.object({ ...common, purge: z.boolean().default(false) }).strict(),
    annotations: remoteIdempotentWrite,
  }, (input) => contractClient().authLogout(input))

  register(server, 'subject_list', {
    title: 'List signing subjects',
    description: 'List the personal identity and companies available to the logged-in user.',
    inputSchema: z.object(common).strict(),
    annotations: readOnly,
  }, () => contractClient().subjectList())

  register(server, 'subject_select', {
    title: 'Select signing subject',
    description: 'Explicitly select personal or company identity. Contract start reselects the draft subject again.',
    inputSchema: z.object({ ...common, subject: z.string().regex(/^(personal|company:\d+)$/) }).strict(),
    annotations: remoteIdempotentWrite,
  }, (input) => contractClient().subjectSelect({ subject: input.subject }))

  register(server, 'quota_show', {
    title: 'Show authorization, quota and readiness',
    description: 'Return commercial authorization, selected-subject contract quota and provider readiness as separate gates.',
    inputSchema: z.object(common).strict(),
    annotations: readOnly,
  }, () => contractClient().quotaShow())

  register(server, 'quota_recovery_begin', {
    title: 'Open contract quota recovery options',
    description: 'When the selected subject has zero contract quota, open a protected local page with the currently configured contract redemption, mini-program QR, H5 recharge and user-portal recharge entries. Unconfigured or non-allowlisted entries are omitted.',
    inputSchema: z.object(common).strict(),
    annotations: localNonIdempotentWrite,
  }, () => secureInteractions.beginQuotaRecovery())

  register(server, 'quota_recovery_status', {
    title: 'Check contract quota recovery progress',
    description: 'Return only safe progress for the protected quota recovery page. Never returns a one-time commercial portal code.',
    inputSchema: z.object({ ...common, sessionId: z.string().uuid() }).strict(),
    annotations: readOnly,
  }, (input) => secureInteractions.status(input.sessionId, 'quota_recovery'))

  register(server, 'template_list', {
    title: 'List contract templates',
    description: 'List enabled contract template metadata without exposing template file URLs.',
    inputSchema: z.object({
      ...common,
      pageNum: z.int().positive().default(1),
      pageSize: z.int().positive().max(100).default(20),
      name: z.string().optional(),
      categoryId: z.union([z.string().regex(/^\d+$/), z.int().positive()]).optional(),
    }).strict(),
    annotations: readOnly,
  }, (input) => contractClient().templateList(input))

  register(server, 'file_upload_begin', {
    title: 'Open protected contract file selector',
    description: 'Open a loopback-only file picker and stream the selected file to Yihetong without copying it into plugin storage or exposing its path/content to MCP arguments.',
    inputSchema: z.object(common).strict(),
    annotations: remoteNonIdempotentWrite,
  }, () => secureInteractions.beginFileUpload())

  register(server, 'file_upload_status', {
    title: 'Check protected file upload progress',
    description: 'Return only the uploaded file name, size, SHA-256 and local upload id; never the local path, storage URL or content.',
    inputSchema: z.object({ ...common, sessionId: z.string().uuid() }).strict(),
    annotations: readOnly,
  }, (input) => secureInteractions.status(input.sessionId, 'file_upload'))

  register(server, 'draft_create', {
    title: 'Create local contract draft',
    description: 'Create a versioned local file- or template-backed draft bound to a business number and signing subject. This does not start a contract.',
    inputSchema: z.object({
      ...common,
      draftId: z.string().min(1).optional(),
      mode: z.enum(['file', 'template']),
      businessNo: z.string().min(1),
      name: z.string().min(1),
      endTime: z.string().min(1),
      subject: z.string().regex(/^(personal|company:\d+)$/),
      uploadId: z.string().min(1).optional(),
      templateId: z.union([z.string().regex(/^\d+$/), z.int().positive()]).optional(),
      requireVideo: z.boolean().default(false),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, (input) => contractClient().draftCreate(input))

  register(server, 'draft_show', {
    title: 'Show redacted local draft',
    description: 'Return a safe draft projection with masked participant mobiles and no field values or storage URLs.',
    inputSchema: z.object({ ...common, draftId: z.string().min(1) }).strict(),
    annotations: readOnly,
  }, (input) => contractClient().draftShow(input))

  register(server, 'draft_content_open', {
    title: 'Open actual contract content',
    description: 'Open the current file or template source on this device and record a version-bound review gate. No URL or local path is returned.',
    inputSchema: z.object({ ...common, draftId: z.string().min(1) }).strict(),
    annotations: localNonIdempotentWrite,
  }, (input) => contractClient().draftContentOpen(input))

  register(server, 'participant_set_begin', {
    title: 'Open protected participant form',
    description: 'Open a loopback-only page for participant name, mobile and company agent. Sensitive values never enter MCP arguments, environment variables or AI chat.',
    inputSchema: z.object({
      ...common,
      draftId: z.string().min(1),
      type: z.enum(['personal', 'company']),
      slot: z.string().min(1).optional(),
      ctSignerId: z.union([z.string().regex(/^\d+$/), z.int().positive()]).optional(),
      requireVideo: z.boolean().default(false),
    }).strict(),
    annotations: localNonIdempotentWrite,
  }, (input) => secureInteractions.beginParticipant(input))

  register(server, 'participant_set_status', {
    title: 'Check protected participant progress',
    description: 'Return only redacted participant progress and draft metadata.',
    inputSchema: z.object({ ...common, sessionId: z.string().uuid() }).strict(),
    annotations: readOnly,
  }, (input) => secureInteractions.status(input.sessionId, 'participant'))

  register(server, 'draft_field_set_begin', {
    title: 'Open protected template field form',
    description: 'Open a loopback-only page for a template field value. The value never enters MCP arguments, environment variables or AI chat.',
    inputSchema: z.object({
      ...common,
      draftId: z.string().min(1),
      fieldKey: z.string().min(1).optional(),
      componentId: z.union([z.string().regex(/^\d+$/), z.int().positive()]).optional(),
    }).strict(),
    annotations: localIdempotentWrite,
  }, (input) => secureInteractions.beginDraftField(input))

  register(server, 'draft_field_set_status', {
    title: 'Check protected template field progress',
    description: 'Return only field configuration status and a one-way value digest.',
    inputSchema: z.object({ ...common, sessionId: z.string().uuid() }).strict(),
    annotations: readOnly,
  }, (input) => secureInteractions.status(input.sessionId, 'draft_field'))

  register(server, 'draft_review_decision', {
    title: 'Record Agent contract review decision',
    description: 'Record that the current Agent reviewed the current source, or that the human explicitly skipped review. Stores only decision, current source SHA-256 and draft version; never stores contract text or review output.',
    inputSchema: z.object({
      ...common,
      draftId: z.string().min(1),
      decision: z.enum(['reviewed', 'skipped']),
    }).strict(),
    annotations: localIdempotentWrite,
  }, (input) => contractClient().draftReviewDecision(input))

  register(server, 'draft_preview', {
    title: 'Preview contract start',
    description: 'Reselect the draft subject, validate participants and fields, fetch all three gates, and return a redacted deterministic preview plus request hash.',
    inputSchema: z.object({ ...common, draftId: z.string().min(1) }).strict(),
    annotations: remoteIdempotentWrite,
  }, (input) => contractClient().draftPreview(input))

  register(server, 'contract_start', {
    title: 'Start a contract after explicit confirmation',
    description: 'Start the exact previously previewed draft. confirm and contentReviewed must both be true. Local idempotency is scoped to target, account, subject and business number; unknown writes are never automatically retried.',
    inputSchema: z.object({
      ...common,
      draftId: z.string().min(1),
      confirm: z.literal(true),
      contentReviewed: z.literal(true),
    }).strict(),
    annotations: remoteNonIdempotentWrite,
  }, (input) => contractStartWithQuotaRecovery(contractClient(), secureInteractions, input))

  register(server, 'contract_list', {
    title: 'List contracts',
    description: 'List contracts in the current identity context with URLs and participant secrets removed.',
    inputSchema: z.object({
      ...common,
      state: z.int().optional(),
      self: z.int().optional(),
      startedByMe: z.boolean().optional(),
      pageNum: z.int().positive().default(1),
      pageSize: z.int().positive().max(100).default(20),
    }).strict(),
    annotations: readOnly,
  }, (input) => contractClient().contractList(input))

  register(server, 'contract_status', {
    title: 'Show contract status',
    description: 'Return redacted contract detail and optionally synchronize provider status first.',
    inputSchema: z.object({ ...common, contractId: z.union([z.string().regex(/^\d+$/), z.int().positive()]), sync: z.boolean().default(false) }).strict(),
    annotations: remoteIdempotentWrite,
  }, (input) => contractClient().contractStatus(input))

  register(server, 'contract_signing_open', {
    title: 'Open signing entry for the human',
    description: 'Open the current user signing entry on this device when the ordinary contract detail API exposes one. The URL is never returned; QR creation is unsupported.',
    inputSchema: z.object({ ...common, contractId: z.union([z.string().regex(/^\d+$/), z.int().positive()]) }).strict(),
    annotations: localNonIdempotentWrite,
  }, (input) => contractClient().contractSigningOpen(input))

  register(server, 'contract_download', {
    title: 'Download completed contract',
    description: 'Download a completed signed contract to an explicit local path. Returns path, byte count and digest, never the source URL.',
    inputSchema: z.object({
      ...common,
      contractId: z.union([z.string().regex(/^\d+$/), z.int().positive()]),
      outputPath: z.string().min(1),
      sync: z.boolean().default(false),
      overwrite: z.boolean().default(false),
    }).strict(),
    annotations: destructiveRemoteWrite,
  }, (input) => contractClient().contractDownload(input))

  return server
}

export async function runContractMcpServer() {
  let connection
  let connectionError
  try {
    connection = resolveContractConnection()
  } catch (error) {
    if (!isRecoverableConnectionSetupError(error)) throw error
    connectionError = error
  }
  const server = buildContractMcpServer({ connection, connectionError })
  await server.connect(new StdioServerTransport())
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runContractMcpServer().catch((error) => {
    process.stderr.write(`yihetong-contract MCP failed: ${error.message}\n`)
    process.exitCode = 1
  })
}
