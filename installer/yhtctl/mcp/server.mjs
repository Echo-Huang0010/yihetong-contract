#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import { z } from 'zod/v4'
import { resolveContractConnection } from '../lib/contract-connection-profile.mjs'
import { CONTRACT_PLUGIN_VERSION } from '../lib/contract-version.mjs'
import {
  MCP_BASELINE_SCHEMA,
  OFFICIAL_MCP_GATEWAY_URL,
  UNIFIED_AUTH_MODES,
  UNIFIED_MCP_INSTRUCTIONS,
  buildSetupStatusPayload,
  deriveGatewayMcpUrl,
} from '../lib/mcp-baseline.mjs'
import { createStdioBridge } from './stdio-bridge.mjs'

const CONNECTION_SETUP_CODES = new Set([
  'CONNECTION_PROFILE_REQUIRED',
  'CONNECTION_PROFILE_FILE_NOT_FOUND',
  'CONNECTION_PROFILE_NOT_FOUND',
])

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

export const CONTRACT_MCP_INSTRUCTIONS = UNIFIED_MCP_INSTRUCTIONS

function isRecoverableConnectionSetupError(error) {
  if (CONNECTION_SETUP_CODES.has(error?.code)) return true
  return error?.code === 'CONNECTION_PROFILE_INVALID'
    && Array.isArray(error.details)
    && error.details.some((detail) => detail?.field === 'apiBaseUrl')
}

function buildConnectionSetupMcpServer(connectionError) {
  const server = new McpServer(
    { name: 'yihetong-contract', version: CONTRACT_PLUGIN_VERSION },
    {
      instructions: `${CONTRACT_MCP_INSTRUCTIONS}\nThis MCP is in customer connection setup-only mode (${MCP_BASELINE_SCHEMA}). Only setup_status is available until YHT_MCP_GATEWAY_URL or a valid customer Profile is configured and the MCP process is restarted.`,
    },
  )

  server.registerTool('setup_status', {
    title: 'Show required Yihetong customer connection setup',
    description: 'Return a safe, actionable reminder when private mode has no valid Yihetong API domain/Profile or YHT_MCP_GATEWAY_URL. No contract tools are exposed until configuration is complete.',
    inputSchema: z.object({}).strict(),
    annotations: readOnly,
  }, () => {
    const data = buildSetupStatusPayload({
      ready: false,
      mode: 'private',
      transport: 'stdio-bridge',
      authModes: UNIFIED_AUTH_MODES,
      gatewayUrl: null,
      code: connectionError?.code || 'CONNECTION_PROFILE_REQUIRED',
      message: '当前客户尚未配置一合通 API 域名或 MCP 网关地址，请由交付方配置 HTTPS YHT_MCP_GATEWAY_URL 或客户自己的 HTTPS apiBaseUrl 与 Profile 后重启 MCP。',
      requiredConfiguration: {
        apiBaseUrl: '客户自己的一合通 HTTPS API 域名',
        mcpUrl: '客户一合通 MCP 网关 HTTPS 地址（可选，默认 <apiBaseUrl>/mcp）',
        profileId: '客户 Profile ID',
        profileFile: '交付方管理的非秘密连接 Profile 文件',
      },
      openPlatformDomainManagedByBackend: true,
    })
    const output = { status: 'pass', operation: 'setup_status', data }
    return {
      content: [{ type: 'text', text: JSON.stringify(output) }],
      structuredContent: output,
    }
  })

  return server
}

function resolveBearerTokenFromEnv(explicitToken, connection, environment, { authMode = 'oauth2', allowProfileCredentials = true } = {}) {
  if (explicitToken !== undefined && explicitToken !== null && String(explicitToken).trim() !== '') {
    return String(explicitToken).trim()
  }
  if (environment.YHT_MCP_GATEWAY_TOKEN) {
    return String(environment.YHT_MCP_GATEWAY_TOKEN).trim()
  }
  if (!allowProfileCredentials || !connection?.mcpAuth) {
    return null
  }
  const tokenRef = connection.mcpAuth.bearerTokenRef
  const s2sRef = connection.mcpAuth.s2sSecretRef
  const orderedRefs = authMode === 's2s' ? [s2sRef, tokenRef] : [tokenRef]
  for (const ref of orderedRefs) {
    if (ref && environment[ref]) {
      return String(environment[ref]).trim()
    }
  }
  return null
}

export function buildUnifiedContractStdioServer({
  connection = null,
  connectionError = null,
  gatewayUrl = null,
  bearerToken = null,
  externalUser = null,
  externalProvider = null,
  subject = null,
  environment = process.env,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (connectionError) {
    return buildConnectionSetupMcpServer(connectionError)
  }

  const explicitGatewayUrl = gatewayUrl || environment.YHT_MCP_GATEWAY_URL || null
  let resolvedConnection = connection

  if (!resolvedConnection) {
    try {
      resolvedConnection = resolveContractConnection({ environment })
    } catch (error) {
      if (!explicitGatewayUrl) {
        if (isRecoverableConnectionSetupError(error)) {
          return buildConnectionSetupMcpServer(error)
        }
        throw error
      }
      if (!isRecoverableConnectionSetupError(error)) {
        throw error
      }
      resolvedConnection = null
    }
  }

  const profileGatewayUrl = resolvedConnection
    ? deriveGatewayMcpUrl({
        mcpUrl: resolvedConnection.mcpUrl,
        apiBaseUrl: resolvedConnection.apiBaseUrl || OFFICIAL_MCP_GATEWAY_URL,
      })
    : null
  const targetGatewayUrl = explicitGatewayUrl
    ? deriveGatewayMcpUrl({ mcpUrl: explicitGatewayUrl })
    : (profileGatewayUrl || deriveGatewayMcpUrl({ apiBaseUrl: OFFICIAL_MCP_GATEWAY_URL }))
  const allowProfileCredentials = Boolean(
    resolvedConnection
    && profileGatewayUrl
    && new URL(targetGatewayUrl).origin === new URL(profileGatewayUrl).origin,
  )

  const envMode = String(environment.YHT_CONTRACT_MODE || '').trim().toLowerCase()
  const mode = envMode === 'private'
    ? 'private'
    : (resolvedConnection?.profileId === 'yihetong-official' || targetGatewayUrl === OFFICIAL_MCP_GATEWAY_URL
        ? 'official'
        : 'private')

  const resolvedExternalUser = externalUser ?? environment.YHT_MCP_EXTERNAL_USER ?? null
  const resolvedExternalProvider = externalProvider ?? environment.YHT_MCP_EXTERNAL_PROVIDER ?? null
  const resolvedSubject = subject ?? environment.YHT_MCP_SUBJECT ?? null
  const rawAuthMode = String(resolvedConnection?.authMode || (resolvedExternalUser ? 's2s' : 'oauth2')).trim().toLowerCase()
  const authMode = ['oauth2', 's2s'].includes(rawAuthMode) ? rawAuthMode : (resolvedExternalUser ? 's2s' : 'oauth2')
  const resolvedBearerToken = resolveBearerTokenFromEnv(bearerToken, resolvedConnection, environment, {
    authMode,
    allowProfileCredentials,
  })

  const sessionBinding = resolvedConnection
    ? `connectionId=${resolvedConnection.connectionId}, profileId=${resolvedConnection.profileId}, tenantId=${resolvedConnection.tenantId}, customerId=${resolvedConnection.customerId}, gatewayUrl=${targetGatewayUrl}`
    : `gatewayUrl=${targetGatewayUrl}`

  const bridge = createStdioBridge({
    gatewayUrl: targetGatewayUrl,
    bearerToken: resolvedBearerToken,
    externalUser: resolvedExternalUser,
    externalProvider: resolvedExternalProvider,
    subject: resolvedSubject,
    mode,
    connection: resolvedConnection,
    authMode,
    authModes: UNIFIED_AUTH_MODES,
    serverName: 'yihetong-contract',
    instructions: `${CONTRACT_MCP_INSTRUCTIONS}\nThis unified MCP stdio bridge (${MCP_BASELINE_SCHEMA}) is session-bound to ${sessionBinding}.`,
    fetchImpl,
  })

  return bridge.server
}

export async function runContractMcpServer(options = {}) {
  const environment = options.environment || process.env
  const explicitGatewayUrl = options.gatewayUrl || environment.YHT_MCP_GATEWAY_URL || null
  let connection = options.connection || null
  let connectionError = options.connectionError || null

  if (!connection && !connectionError && !explicitGatewayUrl) {
    try {
      connection = resolveContractConnection({ environment })
    } catch (error) {
      if (!isRecoverableConnectionSetupError(error)) throw error
      connectionError = error
    }
  }

  const server = buildUnifiedContractStdioServer({
    ...options,
    connection,
    connectionError,
    gatewayUrl: explicitGatewayUrl,
    environment,
  })
  await server.connect(new StdioServerTransport())
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runContractMcpServer().catch((error) => {
    process.stderr.write(`yihetong-contract MCP failed: ${error.message}\n`)
    process.exitCode = 1
  })
}
