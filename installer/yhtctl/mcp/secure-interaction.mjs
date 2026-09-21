import { randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { YhtError } from '../lib/common.mjs'

const DEFAULT_TTL_MS = 10 * 60 * 1000
const MAX_FORM_BYTES = 16 * 1024
const MAX_FILE_BYTES = 20 * 1024 * 1024

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function openLocalPage(resource) {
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

function page(title, content) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>
body{font-family:system-ui,"Microsoft YaHei",sans-serif;background:#f4f7fb;color:#162033;margin:0;padding:32px}main{max-width:460px;margin:7vh auto;background:#fff;border-radius:16px;padding:28px;box-shadow:0 12px 40px #17335a18}h1{font-size:22px;margin:0 0 10px}p{line-height:1.6;color:#536078}label{display:block;font-weight:600;margin:18px 0 8px}input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:9px;font-size:16px}button{width:100%;margin-top:20px;padding:12px;border:0;border-radius:9px;background:#1769e0;color:#fff;font-size:16px;font-weight:700}.choice button{margin-top:10px;background:#fff;color:#1769e0;border:1px solid #8bb8f3}.error{background:#fff1f0;color:#b42318;padding:10px 12px;border-radius:8px}.note{font-size:13px;color:#6b7280}.check{display:flex;gap:8px;align-items:center;font-weight:400}.check input{width:auto;margin:0}</style></head>
<body><main>${content}</main></body></html>`
}

function form(action, fields, submitLabel, note) {
  const inputs = fields.map((field) => {
    if (field.type === 'checkbox') {
      return `<label class="check"><input type="checkbox" name="${field.name}" value="true">${escapeHtml(field.label)}</label>`
    }
    return `<label for="${field.name}">${escapeHtml(field.label)}</label><input id="${field.name}" name="${field.name}" type="${field.type || 'text'}" inputmode="${field.inputmode || 'text'}" autocomplete="${field.autocomplete || 'off'}" maxlength="${field.maxlength || 64}" required>`
  }).join('')
  return `<form method="post" action="${action}">${inputs}<button type="submit">${escapeHtml(submitLabel)}</button></form><p class="note">${escapeHtml(note)}</p>`
}

function readForm(request) {
  return new Promise((resolve, reject) => {
    const length = Number(request.headers['content-length'] || 0)
    if (!Number.isFinite(length) || length < 0 || length > MAX_FORM_BYTES) {
      reject(new YhtError('Secure form payload is too large', { code: 'SECURE_INTERACTION_INPUT_INVALID' }))
      request.resume()
      return
    }
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_FORM_BYTES) {
        reject(new YhtError('Secure form payload is too large', { code: 'SECURE_INTERACTION_INPUT_INVALID' }))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.once('end', () => resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))))
    request.once('error', reject)
  })
}

function readBinary(request) {
  return new Promise((resolve, reject) => {
    const length = Number(request.headers['content-length'] || 0)
    if (!Number.isFinite(length) || length <= 0 || length > MAX_FILE_BYTES) {
      reject(new YhtError('合同文件必须大于 0 且不超过 20 MiB', { code: 'FILE_SIZE_INVALID' }))
      request.resume()
      return
    }
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_FILE_BYTES) {
        reject(new YhtError('合同文件不得超过 20 MiB', { code: 'FILE_SIZE_INVALID' }))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.once('end', () => resolve(Buffer.concat(chunks)))
    request.once('error', reject)
  })
}

function safeError(error) {
  if (error instanceof YhtError) return { code: error.code, message: error.message }
  return { code: 'SECURE_INTERACTION_FAILED', message: 'The secure interaction failed' }
}

function isLoopbackOriginEquivalent(actualOrigin, expectedOrigin) {
  try {
    const actual = new URL(actualOrigin)
    const expected = new URL(expectedOrigin)
    const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]'])
    return actual.protocol === 'http:'
      && expected.protocol === 'http:'
      && actual.port === expected.port
      && loopbackHosts.has(actual.hostname)
      && loopbackHosts.has(expected.hostname)
  } catch {
    return false
  }
}

function isTrustedPostSource(request, session) {
  const origin = request.headers.origin
  if (!origin || origin === session.origin) return true

  // Some Windows embedded/default browsers emit an opaque or localhost-
  // normalized Origin for a form that was rendered by this 127.0.0.1 page.
  // Sec-Fetch-Site is browser-controlled and cannot be forged by page script,
  // so accept that compatibility case only when the browser also confirms the
  // navigation is same-origin. Host and the high-entropy session path are
  // checked independently before this function runs.
  const fetchSite = String(request.headers['sec-fetch-site'] || '').toLowerCase()
  return fetchSite === 'same-origin'
    && (origin === 'null' || isLoopbackOriginEquivalent(origin, session.origin))
}

export class SecureInteractionManager {
  constructor({ clientFactory, openImpl = openLocalPage, ttlMs = DEFAULT_TTL_MS, now = () => Date.now() } = {}) {
    if (typeof clientFactory !== 'function') throw new TypeError('clientFactory is required')
    this.clientFactory = clientFactory
    this.openImpl = openImpl
    this.ttlMs = ttlMs
    this.now = now
    this.sessions = new Map()
  }

  cleanup() {
    const now = this.now()
    for (const [id, session] of this.sessions) {
      if (session.expiresAtMs <= now) {
        session.server?.unref?.()
        session.server?.close()
        session.server?.closeAllConnections?.()
        this.sessions.delete(id)
      }
    }
  }

  close() {
    for (const session of this.sessions.values()) {
      session.server?.unref?.()
      session.server?.close()
      session.server?.closeAllConnections?.()
    }
    this.sessions.clear()
  }

  async beginLogin(method = 'sms') {
    if (!['sms', 'password'].includes(method)) throw new YhtError('Login method must be sms or password', { code: 'INPUT_INVALID' })
    return this.begin('auth_login', method === 'sms' ? 'phone' : 'password')
  }

  async beginSmsLogin() {
    return this.beginLogin('sms')
  }

  async beginPasswordChange() {
    const challenge = await this.clientFactory().authCreateDefaultPasswordChangeChallenge()
    return this.begin('password_change', 'new_password', {
      passwordChallengeId: challenge.challengeId,
      temporaryCode: challenge.temporaryCode,
      challengeExpiresInSeconds: challenge.expiresInSeconds,
    })
  }

  async beginIndividualIdentity() {
    return this.begin('individual_identity', 'identity')
  }

  async beginFileUpload() {
    return this.begin('file_upload', 'select')
  }

  async beginParticipant(input) {
    return this.begin('participant', 'details', { participantInput: { ...input } })
  }

  async beginDraftField(input) {
    return this.begin('draft_field', 'value', { fieldInput: { ...input } })
  }

  async beginQuotaRecovery() {
    const gates = await this.clientFactory().quotaShow()
    if (Number(gates?.contractQuota?.available || 0) > 0) {
      throw new YhtError('当前合同额度已可用，请直接重试发起签署。', { code: 'CONTRACT_QUOTA_AVAILABLE' })
    }
    return this.begin('quota_recovery', 'choose', { quotaRecovery: gates.quotaRecovery })
  }

  async begin(kind, stage, initial = {}) {
    this.cleanup()
    const id = randomUUID()
    const token = randomBytes(32).toString('hex')
    const session = {
      id,
      token,
      kind,
      stage,
      state: 'waiting_for_human',
      createdAtMs: this.now(),
      expiresAtMs: this.now() + this.ttlMs,
      result: null,
      error: null,
      server: null,
      origin: null,
      phone: null,
      question: null,
      busy: false,
      cspNonce: randomBytes(16).toString('base64'),
      ...initial,
    }
    const server = http.createServer((request, response) => {
      this.handle(session, request, response).catch((error) => this.respondError(session, response, error))
    })
    session.server = server
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const address = server.address()
    session.origin = `http://127.0.0.1:${address.port}`
    this.sessions.set(id, session)
    try {
      await this.openImpl(`${session.origin}/${token}`)
    } catch (error) {
      server.unref?.()
      server.close()
      server.closeAllConnections?.()
      this.sessions.delete(id)
      throw new YhtError('Unable to open the protected local interaction page', {
        code: 'SECURE_INTERACTION_OPEN_FAILED',
        details: [{ cause: error.message }],
      })
    }
    return this.safeStatus(session)
  }

  status(sessionId, expectedKind) {
    this.cleanup()
    const session = this.sessions.get(String(sessionId || ''))
    if (!session || (expectedKind && session.kind !== expectedKind)) {
      throw new YhtError('The protected interaction session does not exist or expired', { code: 'SECURE_INTERACTION_NOT_FOUND' })
    }
    return this.safeStatus(session)
  }

  safeStatus(session) {
    return {
      sessionId: session.id,
      kind: session.kind,
      state: session.state,
      stage: session.stage,
      expiresAt: new Date(session.expiresAtMs).toISOString(),
      ...(session.result ? { result: session.result } : {}),
      ...(session.error ? { error: session.error } : {}),
    }
  }

  headers(response, status = 200, session = null) {
    const scriptPolicy = session?.cspNonce ? `; script-src 'nonce-${session.cspNonce}'; connect-src 'self'` : ''
    response.writeHead(status, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      pragma: 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'${scriptPolicy}`,
    })
  }

  render(session, error) {
    const action = `/${session.token}`
    const errorBlock = error ? `<p class="error">${escapeHtml(error.message)}</p>` : ''
    if (session.state === 'complete') {
      const message = session.kind === 'auth_login'
        ? '登录成功，可以关闭此页面并返回 AI。'
        : session.kind === 'password_change'
          ? '密码已修改，旧登录已注销。请关闭此页面并让 AI 重新打开登录页。'
          : session.kind === 'participant'
              ? '签署方已保存。敏感信息没有返回给 AI。'
              : session.kind === 'file_upload'
                ? '合同文件已上传。文件内容和本机路径没有返回给 AI。'
              : session.kind === 'draft_field'
                ? '合同字段已保存。字段值没有返回给 AI。'
                : session.kind === 'quota_recovery'
                  ? '补充额度入口已打开。请完成补充后返回 AI 重试发起签署。'
        : session.stage === 'identity_outcome_unknown'
          ? '认证发起结果暂时不确定。请关闭此页面并让 AI 查询认证状态，不要重复提交。'
          : '实名认证页面已经打开。请在官方页面由本人完成认证，然后返回 AI。'
      return page('一合通安全操作', `<h1>操作已提交</h1><p>${message}</p>`)
    }
    if (session.kind === 'auth_login') {
      if (session.stage === 'password') {
        return page('一合通密码登录', `<h1>密码登录</h1><p>手机号和密码只发送给一合通登录接口，不会进入 AI 对话或 MCP 参数。</p>${errorBlock}${form(action, [
          { name: 'phone', label: '手机号', inputmode: 'numeric', autocomplete: 'tel', maxlength: 11 },
          { name: 'password', label: '密码', type: 'password', autocomplete: 'current-password', maxlength: 64 },
        ], '登录', '如果账号从未修改过初始密码，可使用手机号后六位；已修改过则使用现有密码。登录后如检测到初始密码，系统只提示风险，不会阻断合同流程。')}`)
      }
      if (session.stage === 'phone') {
        return page('一合通短信登录', `<h1>短信登录</h1><p>手机号只发送给一合通登录接口，不会进入 AI 对话。</p>${errorBlock}${form(action, [{ name: 'phone', label: '手机号', inputmode: 'numeric', autocomplete: 'tel', maxlength: 11 }], '下一步', '请勿在 AI 聊天中粘贴手机号或验证码。')}`)
      }
      if (session.stage === 'challenge') {
        return page('一合通安全校验', `<h1>安全校验</h1><p>${escapeHtml(session.question || '请完成登录安全校验')}</p>${errorBlock}${form(action, [{ name: 'answer', label: '答案', inputmode: 'numeric', maxlength: 16 }], '发送验证码', '答案只提交给一合通，不会返回给 AI。')}`)
      }
      return page('一合通短信登录', `<h1>输入短信验证码</h1><p>验证码已发送，请在这里输入。</p>${errorBlock}${form(action, [{ name: 'code', label: '短信验证码', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 8 }], '登录', '验证码不会进入 AI 对话或工具参数。')}`)
    }
    if (session.kind === 'password_change') {
      return page('一合通修改密码', `<h1>设置新密码</h1><p>下面的临时码由当前登录会话生成，不发送短信。新密码和临时码只提交给一合通，不会返回给 AI。</p><p><strong>临时码：${escapeHtml(session.temporaryCode)}</strong></p><p>新密码须为 8–64 位，至少包含字母和数字，不得是手机号后六位或包含完整手机号。</p>${errorBlock}${form(action, [
        { name: 'temporaryCode', label: '重新输入上方临时码', inputmode: 'numeric', autocomplete: 'off', maxlength: 8 },
        { name: 'password', label: '新密码', type: 'password', autocomplete: 'new-password', maxlength: 64 },
        { name: 'confirmPassword', label: '再次输入新密码', type: 'password', autocomplete: 'new-password', maxlength: 64 },
      ], '修改密码并退出登录', '临时码短时有效且只能使用一次；修改成功后需要重新登录。')}`)
    }
    if (session.kind === 'participant') {
      const company = session.participantInput?.type === 'company'
      return page('一合通签署方信息', `<h1>填写${company ? '企业' : '个人'}签署方</h1><p>姓名、手机号和经办人只保存在当前 MCP 进程内，不进入 AI 对话或配置文件。</p>${errorBlock}${form(action, [
        { name: 'name', label: company ? '企业名称' : '姓名', autocomplete: 'name', maxlength: 128 },
        ...(company ? [{ name: 'agentName', label: '经办人姓名', autocomplete: 'name', maxlength: 64 }] : []),
        { name: 'mobile', label: '手机号', inputmode: 'numeric', autocomplete: 'tel', maxlength: 11 },
      ], '保存签署方', '提交后只向 AI 返回脱敏摘要。')}`)
    }
    if (session.kind === 'file_upload') {
      return page('一合通选择合同文件', `<h1>选择合同原文件</h1><p>文件直接从这个本机页面流式上传，只驻留当前 MCP 进程内，不复制到插件数据目录。</p>${errorBlock}<label for="contract-file">合同文件</label><input id="contract-file" type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.bmp"><button id="upload" type="button">上传文件</button><p id="progress" class="note">最大 20 MiB。</p><script nonce="${session.cspNonce}">document.getElementById('upload').addEventListener('click',async()=>{const file=document.getElementById('contract-file').files[0];const progress=document.getElementById('progress');if(!file){progress.textContent='请先选择文件';return}if(file.size<=0||file.size>${MAX_FILE_BYTES}){progress.textContent='文件必须大于 0 且不超过 20 MiB';return}progress.textContent='正在上传，请勿关闭页面…';try{const response=await fetch('${action}',{method:'POST',headers:{'content-type':'application/octet-stream','x-file-name':encodeURIComponent(file.name),'x-file-type':file.type||'application/octet-stream'},body:file});const html=await response.text();document.open();document.write(html);document.close()}catch{progress.textContent='上传失败，请返回 AI 查看安全状态'}});</script>`)
    }
    if (session.kind === 'draft_field') {
      return page('一合通合同字段', `<h1>填写合同字段</h1><p>字段值只保存在当前 MCP 进程内，不进入 AI 对话或配置文件。</p>${errorBlock}${form(action, [
        { name: 'value', label: '字段值', maxlength: 4096 },
      ], '保存字段', '提交后只向 AI 返回字段摘要和哈希。')}`)
    }
    if (session.kind === 'quota_recovery') {
      const recovery = session.quotaRecovery || {}
      const choices = Array.isArray(recovery.options) ? recovery.options.map((option) => (
        `<form class="choice" method="post" action="${action}"><input type="hidden" name="option" value="${escapeHtml(option.id)}"><button type="submit">${escapeHtml(option.label)}</button></form>`
      )).join('') : ''
      const platformChoice = recovery.platform
        ? `<form class="choice" method="post" action="${action}"><input type="hidden" name="option" value="open_intelligent_platform"><button type="submit">前往${escapeHtml(recovery.platform.label || '开放智能平台')}</button></form>`
        : ''
      const empty = choices ? '' : '<p class="error">当前实例未配置可用的补充额度入口，请联系管理员。</p>'
      return page('一合通合同额度', `<h1>合同额度不足</h1><p>${escapeHtml(recovery.message || '当前可用合同数量不足，请补充额度后重试。')}</p>${errorBlock}${choices}${empty}${platformChoice}<p class="note">只显示当前实例已配置且通过连接 Profile 白名单校验的入口。</p>`)
    }
    return page('一合通实名认证', `<h1>个人实名认证</h1><p>姓名和身份证号只提交给一合通认证接口，不会进入 AI 对话。</p>${errorBlock}${form(action, [
      { name: 'nickname', label: '真实姓名', autocomplete: 'name', maxlength: 64 },
      { name: 'idNumber', label: '身份证号', maxlength: 32 },
      { name: 'reAuth', label: '放弃旧的未完成认证并重新发起', type: 'checkbox' },
    ], '打开官方认证页面', '证件照片和人脸只在随后打开的官方认证页面由本人完成。')}`)
  }

  async handle(session, request, response) {
    if (session.expiresAtMs <= this.now()) throw new YhtError('The protected interaction expired', { code: 'SECURE_INTERACTION_EXPIRED' })
    const expectedHost = new URL(session.origin).host
    if (request.headers.host !== expectedHost) {
      this.headers(response, 400, session)
      response.end(page('请求无效', '<h1>请求无效</h1>'))
      return
    }
    const url = new URL(request.url, session.origin)
    if (url.pathname !== `/${session.token}`) {
      this.headers(response, 404, session)
      response.end(page('页面不存在', '<h1>页面不存在</h1>'))
      return
    }
    if (request.method === 'GET') {
      this.headers(response, 200, session)
      response.end(this.render(session))
      return
    }
    if (request.method !== 'POST') {
      this.headers(response, 405, session)
      response.end(page('请求无效', '<h1>只允许表单提交</h1>'))
      return
    }
    if (!isTrustedPostSource(request, session)) {
      this.headers(response, 403, session)
      response.end(page('请求被拒绝', '<h1>请求来源不可信</h1>'))
      return
    }
    const fields = session.kind === 'file_upload' ? null : await readForm(request)
    if (session.busy) {
      this.headers(response, 409, session)
      response.end(this.render(session, { message: '操作正在处理中，请勿重复提交' }))
      return
    }
    session.busy = true
    session.error = null
    try {
      if (session.kind === 'auth_login') await this.handleLogin(session, fields)
      else if (session.kind === 'password_change') await this.handlePasswordChange(session, fields)
      else if (session.kind === 'file_upload') await this.handleFileUpload(session, request)
      else if (session.kind === 'participant') await this.handleParticipant(session, fields)
      else if (session.kind === 'draft_field') await this.handleDraftField(session, fields)
      else if (session.kind === 'quota_recovery') await this.handleQuotaRecovery(session, fields)
      else await this.handleIdentity(session, fields)
      this.headers(response, 200, session)
      response.end(this.render(session))
      if (session.state === 'complete') setTimeout(() => {
        session.server?.unref?.()
        session.server?.close()
        session.server?.closeAllConnections?.()
      }, 250)
    } catch (error) {
      session.error = safeError(error)
      this.headers(response, 400, session)
      response.end(this.render(session, session.error))
    } finally {
      session.busy = false
    }
  }

  async handleLogin(session, fields) {
    const client = this.clientFactory()
    if (session.stage === 'password') {
      const phone = String(fields.get('phone') || '').trim()
      const password = String(fields.get('password') || '')
      if (!/^1\d{10}$/.test(phone)) throw new YhtError('请输入正确的手机号', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
      if (!password || password.length > 64) throw new YhtError('请输入密码', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
      session.result = await client.authLogin({ phone, secret: password, method: 'password' })
      session.state = 'complete'
      session.stage = 'logged_in'
      return
    }
    if (session.stage === 'phone') {
      const phone = String(fields.get('phone') || '').trim()
      if (!/^1\d{10}$/.test(phone)) throw new YhtError('请输入正确的手机号', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
      const challenge = await client.authChallenge({ phone })
      session.phone = phone
      session.question = challenge.question
      session.stage = 'challenge'
      return
    }
    if (session.stage === 'challenge') {
      const answer = String(fields.get('answer') || '').trim()
      if (!answer || answer.length > 16) throw new YhtError('请输入安全校验答案', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
      try {
        await client.authSendCode({ phone: session.phone, challengeAnswer: answer })
      } catch (error) {
        if (error?.code === 'WRITE_OUTCOME_UNKNOWN') session.stage = 'code'
        throw error
      }
      session.stage = 'code'
      return
    }
    const code = String(fields.get('code') || '').trim()
    if (!/^\d{4,8}$/.test(code)) throw new YhtError('请输入正确的短信验证码', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    session.result = await client.authLogin({ phone: session.phone, secret: code, method: 'sms' })
    session.phone = null
    session.question = null
    session.state = 'complete'
    session.stage = 'logged_in'
  }

  async handlePasswordChange(session, fields) {
    const client = this.clientFactory()
    const temporaryCode = String(fields.get('temporaryCode') || '').trim()
    const password = String(fields.get('password') || '')
    const confirmPassword = String(fields.get('confirmPassword') || '')
    if (!/^\d{8}$/.test(temporaryCode)) throw new YhtError('请输入页面显示的八位临时码', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    if (password !== confirmPassword) throw new YhtError('两次输入的新密码不一致', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    session.result = await client.authChangePassword({
      challengeId: session.passwordChallengeId,
      temporaryCode,
      password,
      confirmPassword,
    })
    session.passwordChallengeId = null
    session.temporaryCode = null
    session.state = 'complete'
    session.stage = 'password_changed'
  }

  async handleParticipant(session, fields) {
    const input = session.participantInput || {}
    const name = String(fields.get('name') || '').trim()
    const mobile = String(fields.get('mobile') || '').trim()
    const agentName = String(fields.get('agentName') || '').trim()
    if (!name || name.length > 128) throw new YhtError('请输入正确的签署方名称', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    if (!/^1\d{10}$/.test(mobile)) throw new YhtError('请输入正确的手机号', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    if (input.type === 'company' && (!agentName || agentName.length > 64)) {
      throw new YhtError('请输入正确的经办人姓名', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    }
    session.result = await this.clientFactory().participantSet({ ...input, name, mobile, agentName: input.type === 'company' ? agentName : undefined })
    session.participantInput = null
    session.state = 'complete'
    session.stage = 'saved'
  }

  async handleFileUpload(session, request) {
    let name
    try {
      name = decodeURIComponent(String(request.headers['x-file-name'] || ''))
    } catch {
      throw new YhtError('文件名无效', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    }
    if (!name || name.length > 255) throw new YhtError('文件名无效', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    const bytes = await readBinary(request)
    session.result = await this.clientFactory().fileUploadBuffer({
      name,
      bytes,
      mimeType: String(request.headers['x-file-type'] || 'application/octet-stream').slice(0, 128),
    })
    session.state = 'complete'
    session.stage = 'uploaded'
  }

  async handleDraftField(session, fields) {
    const value = String(fields.get('value') || '')
    if (value.length > 4096) throw new YhtError('字段值过长', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    session.result = await this.clientFactory().draftFieldSet({ ...(session.fieldInput || {}), value })
    session.fieldInput = null
    session.state = 'complete'
    session.stage = 'saved'
  }

  async handleQuotaRecovery(session, fields) {
    const option = String(fields.get('option') || '').trim()
    const available = new Set((session.quotaRecovery?.options || []).map((entry) => entry.id))
    if (session.quotaRecovery?.platform) available.add('open_intelligent_platform')
    if (!available.has(option)) {
      throw new YhtError('请选择当前页面上可用的补充额度入口', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    }
    session.result = await this.clientFactory().quotaRecoveryOpen({ option })
    session.quotaRecovery = null
    session.state = 'complete'
    session.stage = 'entry_opened'
  }

  async handleIdentity(session, fields) {
    const nickname = String(fields.get('nickname') || '').trim()
    const idNumber = String(fields.get('idNumber') || '').trim()
    if (!nickname || nickname.length > 64) throw new YhtError('请输入真实姓名', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    if (!/^[0-9Xx]{15,18}$/.test(idNumber)) throw new YhtError('请输入正确的身份证号', { code: 'SECURE_INTERACTION_INPUT_INVALID' })
    try {
      session.result = await this.clientFactory().identityStart({ nickname, idNumber, reAuth: fields.get('reAuth') === 'true' })
    } catch (error) {
      if (error?.code !== 'WRITE_OUTCOME_UNKNOWN') throw error
      session.result = { outcome: 'unknown', next: 'query_identity_status' }
      session.state = 'complete'
      session.stage = 'identity_outcome_unknown'
      return
    }
    session.state = 'complete'
    session.stage = 'official_page_opened'
  }

  respondError(session, response, error) {
    session.error = safeError(error)
    if (!response.headersSent) this.headers(response, 500, session)
    if (!response.writableEnded) response.end(page('操作失败', `<h1>操作失败</h1><p class="error">${escapeHtml(session.error.message)}</p>`))
  }
}
