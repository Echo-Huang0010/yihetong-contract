#!/usr/bin/env node

import { pathToFileURL } from 'node:url'
import process from 'node:process'
import { Server } from '@modelcontextprotocol/server'
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { CONTRACT_PLUGIN_VERSION } from '../lib/contract-version.mjs'
import { normalizeSubject } from '../lib/ai-gateway-client.mjs'
import { YhtError } from '../lib/common.mjs'
import {
  CANONICAL_HEADERS,
  DEFAULT_TOOL_PACKS,
  MCP_BASELINE_SCHEMA,
  UNIFIED_AUTH_MODES,
  UNIFIED_MCP_INSTRUCTIONS,
  buildCanonicalToolList,
  buildSetupStatusPayload,
  deriveGatewayMcpUrl,
  deriveOAuthDiscoveryUrl,
  deriveOpenApiUrl,
  resolveEnabledToolMetadata,
} from '../lib/mcp-baseline.mjs'

function parseSseJsonRpc(text, expectedId = undefined) {
  const events = text.split(/\r?\n\r?\n/)
  let matchedPayload = null
  let lastPayload = null
  for (const block of events) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean)
    if (!dataLines.length) continue
    const joined = dataLines.join('\n')
    try {
      const parsed = JSON.parse(joined)
      if (parsed && typeof parsed === 'object' && ('result' in parsed || 'error' in parsed)) {
        lastPayload = parsed
        if (expectedId !== undefined && parsed.id === expectedId) {
          matchedPayload = parsed
        }
      }
    } catch {}
  }
  return matchedPayload ?? lastPayload
}

function parseResourceMetadataHeader(wwwAuthenticate) {
  if (!wwwAuthenticate || typeof wwwAuthenticate !== 'string') return null
  const match = /resource_metadata="([^"]+)"/i.exec(wwwAuthenticate)
  return match?.[1] || null
}

function toolSuccess(operation, data) {
  const output = { status: 'pass', operation, data }
  return {
    content: [{ type: 'text', text: JSON.stringify(output) }],
    structuredContent: output,
  }
}

function toolFailure(payload) {
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
  }
}

export function createStdioBridge({
  gatewayUrl = process.env.YHT_MCP_GATEWAY_URL,
  bearerToken = process.env.YHT_MCP_GATEWAY_TOKEN || null,
  externalUser = process.env.YHT_MCP_EXTERNAL_USER || null,
  externalProvider = process.env.YHT_MCP_EXTERNAL_PROVIDER || null,
  subject = process.env.YHT_MCP_SUBJECT || null,
  mode = null,
  connection = null,
  authMode = null,
  authModes = UNIFIED_AUTH_MODES,
  instructions = UNIFIED_MCP_INSTRUCTIONS,
  serverName = 'yihetong-mcp-stdio-bridge',
  fetchImpl = globalThis.fetch,
  timeoutMs = Number(process.env.YHT_MCP_BRIDGE_TIMEOUT_MS || 30_000),
} = {}) {
  if (!gatewayUrl) {
    throw new YhtError('YHT_MCP_GATEWAY_URL is required for stdio bridge', { code: 'GATEWAY_URL_REQUIRED' })
  }
  const normalizedHref = deriveGatewayMcpUrl({ mcpUrl: gatewayUrl })
  const normalizedUrl = new URL(normalizedHref)
  const defaultOAuthDiscoveryUrl = deriveOAuthDiscoveryUrl(normalizedHref)
  const defaultOpenApiUrl = deriveOpenApiUrl(normalizedHref)
  const fallbackToolCount = resolveEnabledToolMetadata(DEFAULT_TOOL_PACKS).length
  const normalizedSubject = normalizeSubject(subject, { required: false })
  const effectiveMode = mode || (connection?.profileId === 'yihetong-official' ? 'official' : 'private')
  const effectiveAuthModes = Array.isArray(authModes) && authModes.length > 0
    ? authModes.map((item) => String(item).trim()).filter(Boolean)
    : [...UNIFIED_AUTH_MODES]
  const rawAuthMode = String(authMode || connection?.authMode || (externalUser ? 's2s' : 'oauth2')).trim().toLowerCase()
  const effectiveAuthMode = ['oauth2', 's2s'].includes(rawAuthMode) ? rawAuthMode : (externalUser ? 's2s' : 'oauth2')

  let nextId = 1

  async function rpc(method, params = {}) {
    const id = nextId
    nextId += 1
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    }
    if (bearerToken) headers[CANONICAL_HEADERS.authorization] = `Bearer ${bearerToken}`
    if (effectiveAuthMode === 's2s') {
      if (externalUser) headers[CANONICAL_HEADERS.externalUser] = String(externalUser)
      if (externalProvider) headers[CANONICAL_HEADERS.externalProvider] = String(externalProvider)
    }
    if (normalizedSubject) headers[CANONICAL_HEADERS.subject] = normalizedSubject

    const response = await fetchImpl(normalizedUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })

    const contentType = String(response.headers.get('content-type') || '').toLowerCase()
    const rawText = await response.text()
    if (!response.ok) {
      const discoveredMeta = parseResourceMetadataHeader(response.headers.get('www-authenticate'))
        || defaultOAuthDiscoveryUrl
      if (response.status === 401) {
        throw new YhtError(
          '远程一合通 MCP 网关要求先完成鉴权。请通过支持 OAuth 2.1 的宿主完成授权（Discovery URL 见 oauthDiscoveryUrl），或在宿主运行环境中配置 YHT_MCP_GATEWAY_TOKEN（严禁在聊天中提供密码/短信验证码或启用 127.0.0.1 本地弹窗）。',
          {
            code: 'AUTH_REQUIRED',
            details: [{ httpStatus: 401, oauthDiscoveryUrl: discoveredMeta, gatewayUrl: normalizedHref }],
          },
        )
      }
      throw new YhtError(`Remote MCP gateway returned HTTP ${response.status}`, {
        code: 'GATEWAY_HTTP_ERROR',
        details: [{ httpStatus: response.status, gatewayUrl: normalizedHref }],
      })
    }

    const message = contentType.includes('text/event-stream')
      ? parseSseJsonRpc(rawText, id)
      : JSON.parse(rawText)
    if (!message || message.id !== id) {
      throw new YhtError('Remote MCP gateway returned an empty or mismatched JSON-RPC response', { code: 'GATEWAY_RESPONSE_EMPTY' })
    }
    if (message.error) {
      throw new YhtError(message.error.message || 'Remote MCP gateway returned an RPC error', {
        code: 'GATEWAY_RPC_ERROR',
        details: [{ rpcCode: message.error.code }],
      })
    }
    return message.result
  }

  const server = new Server(
    { name: serverName, version: CONTRACT_PLUGIN_VERSION },
    { capabilities: { tools: {} }, instructions },
  )

  server.setRequestHandler('tools/list', async (request) => {
    try {
      const result = await rpc('tools/list', request.params || {})
      if (result && Array.isArray(result.tools)) {
        if (result.tools.some((tool) => tool?.name === 'setup_status')) {
          return result
        }
        const [setupStatusTool] = buildCanonicalToolList(DEFAULT_TOOL_PACKS)
        return { ...result, tools: [setupStatusTool, ...result.tools] }
      }
    } catch {
      // Remote gateway returned 401 or is temporarily unreachable:
      // expose only the default core-signing 24-tool surface without leaking disabled admin packs.
    }
    return { tools: buildCanonicalToolList(DEFAULT_TOOL_PACKS) }
  })

  server.setRequestHandler('tools/call', async (request) => {
    const toolName = request.params?.name
    if (toolName === 'setup_status') {
      return toolSuccess('setup_status', buildSetupStatusPayload({
        ready: true,
        mode: effectiveMode,
        transport: 'stdio-bridge',
        connection,
        authMode: effectiveAuthMode,
        authModes: effectiveAuthModes,
        gatewayUrl: normalizedHref,
        openApiUrl: defaultOpenApiUrl,
        enabledPacks: [...DEFAULT_TOOL_PACKS],
        toolCount: fallbackToolCount,
      }))
    }

    try {
      return await rpc('tools/call', {
        name: toolName,
        arguments: request.params?.arguments || {},
      })
    } catch (error) {
      if (error instanceof YhtError && error.code === 'AUTH_REQUIRED') {
        const oauthDiscoveryUrl = error.details?.[0]?.oauthDiscoveryUrl || defaultOAuthDiscoveryUrl
        return toolFailure({
          status: 'fail',
          code: 'AUTH_REQUIRED',
          baselineVersion: MCP_BASELINE_SCHEMA,
          gatewayUrl: normalizedHref,
          oauthDiscoveryUrl,
          authModes: effectiveAuthModes,
          message: error.message,
          remediation: {
            oauth2: `Use OAuth 2.1 + PKCE discovery at ${oauthDiscoveryUrl}`,
            tokenEnv: 'Set YHT_MCP_GATEWAY_TOKEN in the MCP host environment (never pass secrets in chat)',
          },
        })
      }
      const code = error instanceof YhtError ? error.code : 'GATEWAY_REQUEST_FAILED'
      return toolFailure({
        status: 'fail',
        code,
        baselineVersion: MCP_BASELINE_SCHEMA,
        gatewayUrl: normalizedHref,
        oauthDiscoveryUrl: defaultOAuthDiscoveryUrl,
        message: error?.message || String(error),
      })
    }
  })

  return {
    server,
    rpc,
    gatewayUrl: normalizedHref,
    oauthDiscoveryUrl: defaultOAuthDiscoveryUrl,
    openApiUrl: defaultOpenApiUrl,
  }
}

export async function runStdioBridge(options = {}) {
  const { server } = createStdioBridge(options)
  await server.connect(new StdioServerTransport())
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runStdioBridge().catch((error) => {
    process.stderr.write(`yihetong-mcp-stdio-bridge failed: ${error.message}\n`)
    process.exitCode = 1
  })
}
