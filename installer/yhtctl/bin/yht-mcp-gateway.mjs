#!/usr/bin/env node

import { pathToFileURL } from 'node:url'
import process from 'node:process'
import { parseArgs, YhtError } from '../lib/common.mjs'
import { startAiGatewayServer } from '../mcp/gateway-server.mjs'

const HELP_TEXT = `Usage: yht-mcp-gateway [options]

Start the headless multi-user Yihetong Streamable HTTP MCP gateway.

Options:
  --host <addr>                    Bind address (default: YHT_AI_GATEWAY_HOST or 127.0.0.1)
  --port <num>                     Listen port (default: YHT_AI_GATEWAY_PORT or 8765)
  --mcp-path <path>                Streamable HTTP path (default: YHT_AI_GATEWAY_MCP_PATH or /mcp)
  --public-base-url <url>          External HTTPS base URL (default: YHT_AI_GATEWAY_PUBLIC_BASE_URL)
  --api-base-url <url>             Yihetong API base URL (default: YHT_AI_GATEWAY_API_BASE_URL)
  --auth-modes <list>              Comma-separated: oauth2,s2s (default: YHT_AI_GATEWAY_AUTH_MODES)
  --tool-packs <list>              Comma-separated: core-signing,approval-admin,admin-ops (default: YHT_AI_GATEWAY_TOOL_PACKS or core-signing)
  --allowed-redirect-hosts <list>  Comma-separated OAuth redirect host allowlist
  --launch-hosts <list>            Comma-separated signing/auth launch host allowlist
  --download-hosts <list>          Comma-separated archive download host allowlist
  --state-dir <dir>                Persistent state directory (default: YHT_AI_GATEWAY_STATE_DIR)
  --tenant-id <id>                 Tenant isolation namespace (default: YHT_AI_GATEWAY_TENANT_ID or default)
  --help                           Show this help text

Secrets must be provided via environment variables only (never CLI flags):
  YHT_AI_GATEWAY_INTERNAL_SECRET
  YHT_AI_GATEWAY_S2S_CLIENT_SECRET
`

const FORBIDDEN_SECRET_FLAGS = [
  'internal-secret',
  's2s-client-secret',
  's2s-secret',
  'access-token',
]

export function parseGatewayCliOptions(argv = process.argv.slice(2)) {
  const { options } = parseArgs(argv)
  if (options.help) return { help: true }
  for (const forbidden of FORBIDDEN_SECRET_FLAGS) {
    if (options[forbidden] !== undefined) {
      throw new YhtError(`Pass secrets via environment variables instead of --${forbidden}`, {
        code: 'CLI_SECRET_FORBIDDEN',
      })
    }
  }
  const parsed = {}
  if (options.host !== undefined) parsed.host = String(options.host)
  if (options.port !== undefined) {
    const portNum = Number(options.port)
    if (!Number.isInteger(portNum) || portNum < 0 || portNum > 65535) {
      throw new YhtError('--port must be an integer between 0 and 65535', { code: 'INPUT_INVALID' })
    }
    parsed.port = portNum
  }
  if (options['mcp-path'] !== undefined) parsed.mcpPath = String(options['mcp-path'])
  if (options['public-base-url'] !== undefined) parsed.publicBaseUrl = String(options['public-base-url'])
  if (options['api-base-url'] !== undefined) parsed.apiBaseUrl = String(options['api-base-url'])
  if (options['auth-modes'] !== undefined) parsed.authModes = String(options['auth-modes'])
  if (options['tool-packs'] !== undefined) parsed.toolPacks = String(options['tool-packs'])
  if (options['allowed-redirect-hosts'] !== undefined) parsed.allowedRedirectHosts = String(options['allowed-redirect-hosts'])
  if (options['launch-hosts'] !== undefined) parsed.launchHosts = String(options['launch-hosts'])
  if (options['download-hosts'] !== undefined) parsed.downloadHosts = String(options['download-hosts'])
  if (options['state-dir'] !== undefined) parsed.stateDir = String(options['state-dir'])
  if (options['tenant-id'] !== undefined) parsed.tenantId = String(options['tenant-id'])
  return { help: false, options: parsed }
}

export async function runGatewayCli(argv = process.argv.slice(2)) {
  const parsed = parseGatewayCliOptions(argv)
  if (parsed.help) {
    process.stdout.write(HELP_TEXT)
    return null
  }
  const started = await startAiGatewayServer(parsed.options)
  const receipt = {
    status: 'ready',
    service: 'yihetong-mcp-gateway',
    host: started.host,
    port: started.port,
    mcpPath: parsed.options.mcpPath || process.env.YHT_AI_GATEWAY_MCP_PATH || '/mcp',
    publicBaseUrl: started.publicBaseUrl,
    mcpUrl: started.mcpUrl,
    healthUrl: started.healthUrl,
    openApiUrl: started.openApiUrl,
    enabledPacks: started.enabledPacks,
    authModes: started.authModes,
    protocol: 'streamable-http',
  }
  process.stdout.write(`${JSON.stringify(receipt)}\n`)

  const shutdown = async () => {
    await started.close().catch(() => {})
    process.exit(0)
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  return started
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runGatewayCli().catch((error) => {
    const code = error instanceof YhtError ? error.code : 'STARTUP_FAILED'
    process.stderr.write(`${JSON.stringify({ status: 'fail', code, message: error?.message || String(error) })}\n`)
    process.exitCode = error instanceof YhtError ? error.exitCode : 1
  })
}
