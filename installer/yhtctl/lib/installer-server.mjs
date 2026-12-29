import { randomBytes } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createInstallerSession,
  listInstallerSessions,
  publicInstallerSession,
  readInstallerSession,
  storeInstallerSecrets,
  updateInstallerSessionConfig,
} from './installer-session.mjs'
import { probeInstallerHost, runInstallerAction } from './installer-session-runner.mjs'
import { YhtError } from './common.mjs'
import { redactDisplayText, translateYhtError } from './human-format.mjs'

const moduleRoot = path.dirname(fileURLToPath(import.meta.url))
const defaultStaticRoot = path.resolve(moduleRoot, '..', 'wizard', 'dist')
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}

function sanitizeErrorDetails(details) {
  if (!Array.isArray(details)) return []
  return details.map((item) => {
    if (typeof item === 'string') return redactDisplayText(item)
    if (item && typeof item === 'object') {
      return Object.fromEntries(
        Object.entries(item).map(([key, value]) => [
          key,
          typeof value === 'string' ? redactDisplayText(value) : value,
        ]),
      )
    }
    return item
  })
}

function sendJson(response, status, body) {
  const content = `${JSON.stringify(body)}\n`
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(content),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(content)
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > 256 * 1024) {
        reject(new YhtError('Request body is too large', { code: 'REQUEST_BODY_TOO_LARGE' }))
        request.destroy()
      } else chunks.push(chunk)
    })
    request.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) }
      catch { reject(new YhtError('Request body must be JSON', { code: 'REQUEST_JSON_INVALID' })) }
    })
    request.on('error', reject)
  })
}

function serveStatic(response, staticRoot, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  const candidate = path.resolve(staticRoot, relative)
  const root = path.resolve(staticRoot)
  const safe = candidate === root || candidate.startsWith(`${root}${path.sep}`)
  const target = safe && existsSync(candidate) && statSync(candidate).isFile() ? candidate : path.join(root, 'index.html')
  if (!existsSync(target)) {
    response.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('Installer wizard assets are not built. Run npm run build in tools/yhtctl/wizard.\n')
    return
  }
  response.writeHead(200, {
    'content-type': contentTypes[path.extname(target)] || 'application/octet-stream',
    'cache-control': path.basename(target) === 'index.html' ? 'no-store' : 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  })
  createReadStream(target).pipe(response)
}

export async function startInstallerServer({ host = '127.0.0.1', port = 0, stateRoot, packageRoot = path.resolve(moduleRoot, '..', '..', '..'), staticRoot = defaultStaticRoot } = {}) {
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new YhtError('Installer wizard may only bind to loopback', { code: 'INSTALLER_LOOPBACK_REQUIRED' })
  }
  const token = randomBytes(24).toString('base64url')
  const server = createServer(async (request, response) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || '127.0.0.1'}`)
    try {
      if (request.method === 'GET' && url.pathname === '/api/health') return sendJson(response, 200, { status: 'pass', service: 'yihetong-installer' })
      if (request.method === 'GET' && url.pathname === '/api/preflight') {
        return sendJson(response, 200, {
          status: 'pass',
          ...probeInstallerHost({ packageRoot }),
          recentSessions: listInstallerSessions({ root: stateRoot, limit: 5 }),
        })
      }
      if (request.method === 'GET' && url.pathname === '/api/sessions') {
        return sendJson(response, 200, {
          sessions: listInstallerSessions({ root: stateRoot, limit: 10 }),
        })
      }
      if (url.pathname.startsWith('/api/') && request.method !== 'GET' && request.headers['x-yht-installer-token'] !== token) {
        const tokenError = new YhtError('本机会话令牌无效，请从安装器重新打开向导。', { code: 'INSTALLER_TOKEN_REQUIRED' })
        tokenError.humanHint = {
          title: '本机会话令牌无效',
          plainMessage: '提交操作时缺少或携带了无效的本机会话令牌，请求已被安全拒绝。',
          nextStep: '请从安装器重新打开向导页面（保留地址栏中的 #token=... 参数）后重试。',
        }
        return sendJson(response, 403, {
          status: 'fail',
          code: tokenError.code,
          message: redactDisplayText(tokenError.message),
          details: tokenError.details,
          humanHint: translateYhtError(tokenError),
        })
      }
      if (request.method === 'POST' && url.pathname === '/api/sessions') {
        const body = await readBody(request)
        const session = createInstallerSession({
          root: stateRoot,
          packageRoot,
          mode: body.mode,
          platform: body.platform || process.platform,
          config: body.config || {},
          createdBy: 'web',
        })
        return sendJson(response, 201, publicInstallerSession({ root: stateRoot, id: session.id }))
      }
      const match = /^\/api\/sessions\/([0-9a-f-]{36})(?:\/(secrets|checklist|actions\/([a-z-]+)))?$/.exec(url.pathname)
      if (match && request.method === 'GET' && !match[2]) return sendJson(response, 200, publicInstallerSession({ root: stateRoot, id: match[1] }))
      if (match && request.method === 'PATCH' && !match[2]) {
        const body = await readBody(request)
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          throw new YhtError('Request body must be a JSON object', { code: 'REQUEST_JSON_INVALID' })
        }
        return sendJson(response, 200, updateInstallerSessionConfig({
          root: stateRoot,
          id: match[1],
          mode: body.mode,
          config: body.config,
        }))
      }
      if (match && request.method === 'GET' && match[2] === 'checklist') {
        const session = readInstallerSession({ root: stateRoot, id: match[1] })
        const workspaceRoot = session.config?.workspaceRoot ? path.resolve(String(session.config.workspaceRoot)) : ''
        const checklistPath = workspaceRoot ? path.join(workspaceRoot, 'REQUIRED_CONFIGURATION_CHECKLIST.md') : ''
        if (!workspaceRoot || !existsSync(checklistPath)) {
          const checklistError = new YhtError('Configuration checklist has not been generated yet', {
            code: 'INSTALLER_CHECKLIST_NOT_FOUND',
          })
          checklistError.humanHint = {
            title: '尚未生成配置准备清单',
            plainMessage: '当前会话尚未生成正式配置工作区，暂无可展示的必要配置清单。',
            nextStep: '请先在向导最后一步点击「生成并校验配置」（或执行 configure）后重新加载清单。',
          }
          throw checklistError
        }
        const checklistMarkdown = redactDisplayText(readFileSync(checklistPath, 'utf8'))
        const handoffPath = path.join(workspaceRoot, 'generated', 'CUSTOMER_ONBOARDING_HANDOFF.md')
        const payload = { workspaceRoot, checklistMarkdown }
        if (existsSync(handoffPath)) {
          payload.handoffMarkdown = redactDisplayText(readFileSync(handoffPath, 'utf8'))
        }
        return sendJson(response, 200, payload)
      }
      if (match && request.method === 'POST' && match[2] === 'secrets') {
        const body = await readBody(request)
        return sendJson(response, 200, storeInstallerSecrets({ root: stateRoot, id: match[1], secrets: body.secrets || {} }))
      }
      if (match && request.method === 'POST' && match[3]) {
        const body = await readBody(request)
        const result = await runInstallerAction({ root: stateRoot, id: match[1], action: match[3], dryRun: body.dryRun === true })
        return sendJson(response, 200, result)
      }
      if (url.pathname.startsWith('/api/')) return sendJson(response, 404, { status: 'fail', code: 'NOT_FOUND' })
      return serveStatic(response, staticRoot, url.pathname)
    } catch (error) {
      const status = ['INSTALLER_SESSION_NOT_FOUND', 'INSTALLER_CHECKLIST_NOT_FOUND'].includes(error?.code) ? 404 : 400
      const rawMessage = error && typeof error === 'object' && 'message' in error ? error.message : error
      return sendJson(response, status, {
        status: 'fail',
        code: error?.code || 'INSTALLER_REQUEST_FAILED',
        message: redactDisplayText(rawMessage || 'Request failed'),
        details: sanitizeErrorDetails(error?.details),
        humanHint: translateYhtError(error),
      })
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolve)
  })
  const address = server.address()
  const origin = `http://${host.includes(':') ? `[${host}]` : host}:${address.port}`
  return { server, host, port: address.port, origin, token, url: `${origin}/#token=${token}` }
}
