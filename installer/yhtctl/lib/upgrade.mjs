import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  defaultAuthorityMapPath,
  defaultSchemaPath,
  readJson,
  resolveInside,
  YhtError,
} from './common.mjs'
import { driftPlan, materializeAuthority } from './authority.mjs'
import { translateYhtError, redactDisplayText } from './human-format.mjs'
import { createBackup, getStatePaths, install, queryInstalledDeployRows } from './installation.mjs'
import { installationAuthorizationContext } from './installation-authorization.mjs'
import { bootstrapEnvironmentFromProcess } from './installer-session-runner.mjs'
import { verifyPackage } from './package.mjs'
import { validateProfileDocuments } from './profile.mjs'
import { renderConfiguration } from './render.mjs'
import { assertSchema } from './schema.mjs'
import { collectSecretUris, resolveSecrets, secretId, validateSecretReferences } from './secrets.mjs'
import { doctorChecks, readOsRelease } from './system.mjs'

const ENDPOINT_KEYS = ['apiBaseUrl', 'manageBaseUrl', 'userBaseUrl', 'h5BaseUrl', 'websiteBaseUrl']
const REQUIRED_HOST_COMMANDS = [
  'bash',
  'curl',
  'find',
  'gzip',
  'java',
  'mysql',
  'mysqldump',
  'nginx',
  'node',
  'python3',
  'redis-cli',
  'sha256sum',
  'ss',
  'systemctl',
]

function formatCliToken(value) {
  const text = String(value || '')
  if (!text) return '""'
  return /\s/.test(text) ? `"${text}"` : text
}

/**
 * Build the copyable one-click rollback command for an upgrade backup receipt.
 */
export function buildRollbackCommand({ profilePath, secretsPath, receiptPath }) {
  return `yhtctl rollback --profile ${formatCliToken(profilePath)} --secrets ${formatCliToken(secretsPath)} --receipt ${formatCliToken(receiptPath)} --yes`
}

function resolveCommandFast(command) {
  const pathEnv = String(process.env.PATH || '')
  if (!pathEnv) return null
  const dirs = pathEnv.split(path.delimiter).filter(Boolean)
  const extensions = process.platform === 'win32'
    ? String(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : ['']
  const hasExtension = process.platform === 'win32' && /\.[A-Za-z0-9]+$/.test(command)
  for (const dir of dirs) {
    const candidates = hasExtension ? [command] : extensions.map((ext) => `${command}${ext.toLowerCase()}`)
    for (const candidate of candidates) {
      const full = path.join(dir, candidate)
      if (!existsSync(full)) continue
      try {
        const stat = statSync(full)
        if (!stat.isFile()) continue
        if (process.platform !== 'win32') accessSync(full, constants.X_OK)
        return full
      } catch {
        // Ignore unexecutable entries and keep scanning PATH.
      }
    }
  }
  return null
}

function probeVersionOutput(resolvedPath, args) {
  if (!resolvedPath) return { ok: false, output: '' }
  const result = spawnSync(resolvedPath, args, { encoding: 'utf8', windowsHide: true, timeout: 3000 })
  if (result.error) return { ok: false, output: '' }
  return { ok: result.status === 0, output: `${result.stdout || ''}\n${result.stderr || ''}`.trim() }
}

/**
 * Run host checks via `doctorChecks`, falling back gracefully if a binary like `mysql` is missing on PATH.
 */
export function safeDoctorChecks(profile, doctorImpl = doctorChecks) {
  if (doctorImpl !== doctorChecks) {
    return doctorImpl(profile)
  }
  if (process.platform === 'linux') {
    try {
      return doctorImpl(profile)
    } catch (error) {
      if (error?.code !== 'COMMAND_FAILED') throw error
    }
  }

  const checks = []
  checks.push({ id: 'os', ok: process.platform === 'linux', actual: process.platform, expected: 'linux' })
  checks.push({ id: 'arch', ok: os.arch() === 'x64', actual: os.arch(), expected: 'x64' })
  checks.push({
    id: 'root',
    ok: typeof process.getuid !== 'function' || process.getuid() === 0,
    actual: typeof process.getuid === 'function' ? process.getuid() : 'unknown',
    expected: 0,
  })
  const resolvedMap = new Map()
  for (const command of REQUIRED_HOST_COMMANDS) {
    const resolved = resolveCommandFast(command)
    resolvedMap.set(command, resolved)
    checks.push({ id: `command:${command}`, ok: Boolean(resolved), actual: resolved || 'missing', expected: 'executable path' })
  }
  const mysqlProbe = probeVersionOutput(resolvedMap.get('mysql'), ['--version'])
  const redisProbe = probeVersionOutput(resolveCommandFast('redis-server'), ['--version'])
  const javaProbe = probeVersionOutput(resolvedMap.get('java'), ['-version'])
  const nodeProbe = probeVersionOutput(resolvedMap.get('node'), ['--version'])
  const pythonProbe = probeVersionOutput(resolvedMap.get('python3'), ['--version'])
  const nginxProbe = probeVersionOutput(resolvedMap.get('nginx'), ['-v'])
  const redisMajor = Number.parseInt((/v=(\d+)/.exec(redisProbe.output) || [])[1] || '0', 10)
  const nodeMajor = Number.parseInt((/^v(\d+)/.exec(nodeProbe.output) || [])[1] || '0', 10)
  const pythonMatch = /Python\s+(\d+)\.(\d+)/.exec(pythonProbe.output)
  checks.push({ id: 'version:mysql', ok: /(?:Ver|Distrib)\s+8\./i.test(mysqlProbe.output), actual: mysqlProbe.output || 'missing', expected: 'MySQL 8' })
  checks.push({ id: 'version:redis', ok: redisMajor >= 6, actual: redisProbe.output || 'missing', expected: 'Redis >=6' })
  checks.push({ id: 'version:java', ok: /version\s+"1\.8\./.test(javaProbe.output), actual: (javaProbe.output.split(/\r?\n/)[0]) || 'missing', expected: 'Java 8' })
  checks.push({ id: 'version:node', ok: nodeMajor >= 20, actual: nodeProbe.output || 'missing', expected: 'Node.js >=20' })
  checks.push({
    id: 'version:python',
    ok: Number(pythonMatch?.[1] || 0) > 3 || (Number(pythonMatch?.[1] || 0) === 3 && Number(pythonMatch?.[2] || 0) >= 10),
    actual: pythonProbe.output || 'missing',
    expected: 'Python >=3.10',
  })
  checks.push({ id: 'version:nginx', ok: /nginx\/\d+\./.test(nginxProbe.output), actual: nginxProbe.output || 'missing', expected: 'Nginx' })
  if (profile?.deployment?.ports && profile?.storage) {
    const ports = [profile.deployment.ports.api, profile.deployment.ports.website]
    checks.push({ id: 'port-uniqueness', ok: new Set(ports).size === ports.length, actual: ports, expected: 'unique' })
    checks.push({ id: 'provider-scope', ok: ['aliyun-oss', 'local'].includes(profile.storage.provider), actual: profile.storage.provider, expected: 'aliyun-oss|local' })
  }
  const osRelease = readOsRelease()
  return {
    status: checks.every((item) => item.ok) ? 'pass' : 'fail',
    checkedAt: new Date().toISOString(),
    platform: process.platform,
    architecture: os.arch(),
    osRelease: { id: osRelease.ID, versionId: osRelease.VERSION_ID, name: osRelease.NAME },
    checks,
  }
}

function readCertificateTextIfPresent(profileRoot, reference) {
  if (!profileRoot || typeof reference !== 'string' || !reference.startsWith('file://certificates/')) {
    return { exists: false, content: null, resolvedPath: null }
  }
  try {
    const resolvedPath = resolveInside(profileRoot, reference.replace(/^file:\/\//, ''), 'certificate')
    if (!existsSync(resolvedPath)) return { exists: false, content: null, resolvedPath }
    return { exists: true, content: readFileSync(resolvedPath, 'utf8'), resolvedPath }
  } catch {
    return { exists: false, content: null, resolvedPath: null }
  }
}

/**
 * Evaluate multi-end foolproofing rules:
 * 1. All 5 endpoints must not carry an `/api` trailing suffix or subpath.
 * 2. OSS privateBucket/assetsBucket and privateDomain/assetsDomain must be isolated.
 * 3. Mini-program AppID and external action bindings must be coherent.
 * 4. WeChat Pay public-key fields must be both present or both absent, and must not mistake apiclient_cert for the public key.
 */
export function evaluateProfileFoolproofing(profile = {}, profileRoot = null) {
  const findings = []
  const add = (item) => findings.push(item)

  const endpoints = profile.deployment?.endpoints || {}
  const singleDomainAllowedPaths = {
    manageBaseUrl: '/manage',
    userBaseUrl: '/pc',
    h5BaseUrl: '/h5',
  }
  const isSingleDomain = profile.deployment?.domainMode === 'single'
  for (const key of ENDPOINT_KEYS) {
    const raw = endpoints[key]
    if (typeof raw !== 'string' || !raw.trim()) continue
    try {
      const parsed = new URL(raw.trim())
      const normalizedPath = parsed.pathname.replace(/\/+$/, '')
      const allowedSubpath = isSingleDomain ? singleDomainAllowedPaths[key] : null
      if (/\/api$/i.test(normalizedPath)) {
        add({
          id: `endpoint:${key}`,
          category: 'endpoints',
          severity: 'blocked',
          code: 'ENDPOINT_API_SUFFIX_FORBIDDEN',
          path: `/deployment/endpoints/${key}`,
          message: `访问地址 ${key}（${raw}）末尾包含 /api，会导致多端请求路径拼出 /api/api/v1 报错。`,
        })
      } else if (normalizedPath !== '' && normalizedPath !== allowedSubpath) {
        add({
          id: `endpoint:${key}`,
          category: 'endpoints',
          severity: 'blocked',
          code: 'ENDPOINT_PATH_NOT_ROOT',
          path: `/deployment/endpoints/${key}`,
          message: `访问地址 ${key}（${raw}）只能填写根域名origin，不能附带子路径 ${parsed.pathname}。`,
        })
      }
    } catch {
      add({
        id: `endpoint:${key}`,
        category: 'endpoints',
        severity: 'blocked',
        code: 'ENDPOINT_URL_INVALID',
        path: `/deployment/endpoints/${key}`,
        message: `访问地址 ${key} 不是合法的 HTTPS URL。`,
      })
    }
  }

  const storage = profile.storage || {}
  if (storage.privateBucket && storage.assetsBucket
      && String(storage.privateBucket).trim().toLowerCase() === String(storage.assetsBucket).trim().toLowerCase()) {
    add({
      id: 'storage:bucket-isolation',
      category: 'storage',
      severity: 'blocked',
      code: 'OSS_BUCKET_CONFLICT',
      path: '/storage',
      message: `OSS 私有合同桶（${storage.privateBucket}）与公开素材桶（${storage.assetsBucket}）不能使用同一个 Bucket。`,
    })
  }
  if (storage.privateDomain && storage.assetsDomain) {
    try {
      const priv = new URL(String(storage.privateDomain).trim())
      const pub = new URL(String(storage.assetsDomain).trim())
      if (priv.origin.toLowerCase() === pub.origin.toLowerCase() || priv.hostname.toLowerCase() === pub.hostname.toLowerCase()) {
        add({
          id: 'storage:domain-isolation',
          category: 'storage',
          severity: 'blocked',
          code: 'OSS_DOMAIN_CONFLICT',
          path: '/storage',
          message: `OSS 私有域名（${storage.privateDomain}）与公开素材域名（${storage.assetsDomain}）不能混用同一域名。`,
        })
      }
    } catch {
      // Schema validation covers malformed URL syntax.
    }
  }

  const miniProgram = profile.miniProgram || {}
  const actionIds = new Set((profile.externalActions || []).map((item) => item.id))
  if (miniProgram.enabled) {
    if (!Array.isArray(miniProgram.platformActionIds) || miniProgram.platformActionIds.length === 0) {
      add({
        id: 'mini-program:actions',
        category: 'miniProgram',
        severity: 'blocked',
        code: 'MINI_PROGRAM_EXTERNAL_ACTION_MISSING',
        path: '/miniProgram/platformActionIds',
        message: '已启用微信小程序，但未绑定对应的微信白名单与审核待办（platformActionIds）。',
      })
    } else {
      for (const actionId of miniProgram.platformActionIds) {
        if (!actionIds.has(actionId)) {
          add({
            id: `mini-program:action:${actionId}`,
            category: 'miniProgram',
            severity: 'blocked',
            code: 'EXTERNAL_ACTION_NOT_FOUND',
            path: '/miniProgram/platformActionIds',
            message: `小程序关联的外部待办 ${actionId} 未在 externalActions 中定义。`,
          })
        }
      }
    }
  }

  const payment = profile.capabilities?.payment || {}
  if (payment.enabled) {
    if (!miniProgram.enabled) {
      add({
        id: 'payment:mini-program-dependency',
        category: 'payment',
        severity: 'blocked',
        code: 'PAYMENT_DEPENDS_ON_MINI_PROGRAM',
        path: '/capabilities/payment',
        message: '开启微信支付能力前必须先启用微信小程序（miniProgram.enabled=true）。',
      })
    }
    const mode = payment.verificationMode
    const publicKeyId = typeof payment.publicKeyId === 'string' ? payment.publicKeyId.trim() : ''
    const publicKeyRef = typeof payment.publicKeyRef === 'string' ? payment.publicKeyRef.trim() : ''
    const hasPublicKeyId = Boolean(publicKeyId)
    const hasPublicKeyRef = Boolean(publicKeyRef)

    if (hasPublicKeyId !== hasPublicKeyRef) {
      add({
        id: 'payment:public-key-pair',
        category: 'payment',
        severity: 'blocked',
        code: 'PAYMENT_PUBLIC_KEY_PARTIAL',
        path: '/capabilities/payment',
        message: '微信支付公钥配置不完整：publicKeyId 与 publicKeyRef 必须两项全填或两项全空，当前只填了一半。',
      })
    } else if (mode === 'wechat-public-key' && (!hasPublicKeyId || !hasPublicKeyRef)) {
      add({
        id: 'payment:public-key-required',
        category: 'payment',
        severity: 'blocked',
        code: 'PAYMENT_PUBLIC_KEY_REQUIRED',
        path: '/capabilities/payment',
        message: '支付验签模式为 wechat-public-key 时，必须同时填写 publicKeyId 与 publicKeyRef。',
      })
    } else if (mode === 'platform-certificate' && hasPublicKeyId && hasPublicKeyRef) {
      add({
        id: 'payment:public-key-mode-mismatch',
        category: 'payment',
        severity: 'blocked',
        code: 'PAYMENT_PUBLIC_KEY_MODE_MISMATCH',
        path: '/capabilities/payment/verificationMode',
        message: '支付验签模式为 platform-certificate 时应将 publicKeyId 与 publicKeyRef 两项全空；若要使用微信支付公钥，请将 verificationMode 改为 wechat-public-key。',
      })
    }

    if (hasPublicKeyRef) {
      if ((payment.certificateRef && publicKeyRef === String(payment.certificateRef).trim()) || /apiclient_cert/i.test(publicKeyRef)) {
        add({
          id: 'payment:public-key-cert-confusion',
          category: 'payment',
          severity: 'blocked',
          code: 'PAYMENT_PUBLIC_KEY_CONFUSED_WITH_MERCHANT_CERT',
          path: '/capabilities/payment/publicKeyRef',
          message: `不能把商户 API 证书（${publicKeyRef}）当成微信支付公钥（publicKeyRef）！请填写从微信商户平台下载的微信支付公钥文件（如 pub_key.pem）。`,
        })
      } else {
        const publicKeyFile = readCertificateTextIfPresent(profileRoot, publicKeyRef)
        if (publicKeyFile.exists && /-----BEGIN CERTIFICATE-----/.test(publicKeyFile.content)) {
          add({
            id: 'payment:public-key-x509-cert',
            category: 'payment',
            severity: 'blocked',
            code: 'PAYMENT_PUBLIC_KEY_CONFUSED_WITH_MERCHANT_CERT',
            path: '/capabilities/payment/publicKeyRef',
            message: `publicKeyRef（${publicKeyRef}）文件内容为 X.509 证书（BEGIN CERTIFICATE），疑似误配了商户证书 apiclient_cert，请替换为微信支付公钥（BEGIN PUBLIC KEY）。`,
          })
        } else if (publicKeyFile.exists && /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(publicKeyFile.content)) {
          add({
            id: 'payment:public-key-private-leak',
            category: 'payment',
            severity: 'blocked',
            code: 'PAYMENT_PUBLIC_KEY_CONTAINS_PRIVATE_KEY',
            path: '/capabilities/payment/publicKeyRef',
            message: `publicKeyRef（${publicKeyRef}）中误放入了私钥内容，请只放置微信支付公钥（PUBLIC KEY）。`,
          })
        }
      }
    }

    if (hasPublicKeyId) {
      if (payment.certificateSerialNumber && publicKeyId === String(payment.certificateSerialNumber).trim()) {
        add({
          id: 'payment:public-key-id-equals-serial',
          category: 'payment',
          severity: 'blocked',
          code: 'PAYMENT_PUBLIC_KEY_ID_EQUALS_CERT_SERIAL',
          path: '/capabilities/payment/publicKeyId',
          message: 'publicKeyId 不能直接填写商户证书序列号（certificateSerialNumber），请填写以 PUB_KEY_ID_ 开头的微信支付公钥 ID。',
        })
      } else if (!/^PUB_KEY_ID_[A-Za-z0-9_-]+$/.test(publicKeyId)) {
        add({
          id: 'payment:public-key-id-format',
          category: 'payment',
          severity: 'blocked',
          code: 'PAYMENT_PUBLIC_KEY_ID_INVALID',
          path: '/capabilities/payment/publicKeyId',
          message: '微信支付公钥 ID 格式须以 PUB_KEY_ID_ 开头。',
        })
      }
    }

    if (miniProgram.enabled && payment.appId && miniProgram.appId && payment.appId !== miniProgram.appId) {
      add({
        id: 'payment:appid-differs',
        category: 'payment',
        severity: 'pending',
        code: 'PAYMENT_APP_ID_DIFFERS_FROM_MINI_PROGRAM',
        path: '/capabilities/payment/appId',
        message: `支付配置 appId（${payment.appId}）与小程序 appId（${miniProgram.appId}）不一致，请确认是否为故意关联的独立服务号/应用。`,
      })
    }
  }

  const blockingFindings = findings.filter((item) => item.severity === 'blocked')
  const pendingFindings = findings.filter((item) => item.severity !== 'blocked')
  return {
    status: blockingFindings.length > 0 ? 'blocked' : (pendingFindings.length > 0 ? 'action_required' : 'pass'),
    blockingCount: blockingFindings.length,
    pendingCount: pendingFindings.length,
    blockingFindings,
    pendingFindings,
    findings,
  }
}

/**
 * Inspect secret references and certificate files for existence and format WITHOUT ever reading or returning secret values.
 */
export function inspectSecretReferences(refs, profile, profileRoot) {
  const refErrors = refs ? validateSecretReferences(refs, profile) : []
  const declared = refs?.refs && typeof refs.refs === 'object' ? refs.refs : {}
  const missingRefs = []
  const invalidRefs = []
  const missingFiles = []
  const unsetEnvKeys = []
  const presentEnvKeys = []

  for (const err of refErrors) {
    if (String(err.message || '').startsWith('missing reference for ')) {
      const id = String(err.path || '').replace(/^\/refs\//, '')
      missingRefs.push({ id, uri: `secret://${id}`, message: err.message })
    } else {
      invalidRefs.push({ id: String(err.path || '/'), path: err.path, message: err.message })
    }
  }

  if (profile) {
    for (const uri of collectSecretUris(profile)) {
      const id = secretId(uri)
      if (!declared[id] && !missingRefs.some((item) => item.id === id)) {
        missingRefs.push({ id, uri, message: `missing reference for ${uri}` })
      }
    }
  }

  for (const [id, descriptor] of Object.entries(declared)) {
    if (!descriptor || typeof descriptor !== 'object') continue
    if (descriptor.provider === 'env' && descriptor.key) {
      const isSet = typeof process.env[descriptor.key] === 'string' && process.env[descriptor.key].length > 0
      if (isSet) presentEnvKeys.push({ id, key: descriptor.key, required: descriptor.required !== false })
      else unsetEnvKeys.push({ id, key: descriptor.key, required: descriptor.required !== false })
    } else if (descriptor.provider === 'file' && descriptor.path && profileRoot) {
      try {
        const target = resolveInside(profileRoot, descriptor.path, `refs.${id}.path`)
        if (!existsSync(target) && descriptor.required !== false) {
          missingFiles.push({ id, path: descriptor.path, message: `引用密钥文件不存在: ${descriptor.path}` })
        }
      } catch (err) {
        invalidRefs.push({ id, path: `/refs/${id}/path`, message: err.message })
      }
    }
  }

  const certificateChecks = []
  const certEntries = [
    ['tls.certificateRef', profile?.tls?.mode === 'existing-files' ? profile?.tls?.certificateRef : null, 'certificate'],
    ['capabilities.payment.certificateRef', profile?.capabilities?.payment?.enabled ? profile?.capabilities?.payment?.certificateRef : null, 'certificate'],
    ['capabilities.payment.publicKeyRef', profile?.capabilities?.payment?.enabled ? profile?.capabilities?.payment?.publicKeyRef : null, 'public-key'],
  ]
  for (const [field, refUri, expectedKind] of certEntries) {
    if (!refUri || !profileRoot) continue
    const cert = readCertificateTextIfPresent(profileRoot, refUri)
    if (!cert.exists) {
      certificateChecks.push({ field, ref: refUri, ok: false, message: `找不到声明的文件 ${refUri}` })
      continue
    }
    if (/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(cert.content)) {
      certificateChecks.push({ field, ref: refUri, ok: false, message: `${refUri} 包含私钥内容，不得放入公开证书/公钥目录` })
      continue
    }
    if (expectedKind === 'public-key' && /-----BEGIN CERTIFICATE-----/.test(cert.content)) {
      certificateChecks.push({ field, ref: refUri, ok: false, message: `${refUri} 是 X.509 证书而非微信支付公钥` })
      continue
    }
    certificateChecks.push({ field, ref: refUri, ok: true, message: '文件存在且格式检查通过' })
  }

  const blockingCount = missingRefs.length + invalidRefs.length + missingFiles.length + certificateChecks.filter((item) => !item.ok).length
  return {
    status: blockingCount > 0 ? 'fail' : (unsetEnvKeys.length > 0 ? 'pending_env' : 'pass'),
    secretValuesIncluded: false,
    totalDeclared: Object.keys(declared).length,
    missingRefs,
    invalidRefs,
    missingFiles,
    presentEnvKeys,
    unsetEnvKeys,
    certificateChecks,
  }
}

/**
 * Summarize third-party manual actions (e.g. WeChat mini-program domain whitelist & review, edge TLS).
 */
export function summarizeExternalActions(profile = {}) {
  const items = Array.isArray(profile.externalActions) ? profile.externalActions : []
  const normalized = items.map((item) => ({
    id: item.id,
    platform: item.platform,
    owner: item.owner,
    state: item.state,
    action: item.action,
    verification: item.verification,
  }))
  const completed = normalized.filter((item) => item.state === 'completed').length
  const notApplicable = normalized.filter((item) => item.state === 'not-applicable').length
  const pendingItems = normalized.filter((item) => item.state !== 'completed' && item.state !== 'not-applicable')
  const wechatActions = normalized.filter((item) => item.platform === 'wechat-mini-program' || String(item.id || '').startsWith('wechat-'))
  const incompleteWechatActions = wechatActions.filter((item) => item.state !== 'completed' && item.state !== 'not-applicable')
  return {
    status: pendingItems.length > 0 ? 'action_required' : 'ready',
    total: normalized.length,
    completed,
    notApplicable,
    pendingCount: pendingItems.length,
    pendingItems,
    wechatActions,
    hasIncompleteWechatActions: incompleteWechatActions.length > 0,
    items: normalized,
  }
}

/**
 * Run unified 4-category precheck (`yhtctl check`) across host, profile/foolproofing/secrets/externalActions, and package integrity.
 */
export function runDeploymentCheck({
  profilePath = null,
  secretsPath = null,
  packageRoot = null,
  schemaPath = defaultSchemaPath,
  skipHost = false,
  strictHost = false,
  doctorImpl = doctorChecks,
  verifyPackageImpl = verifyPackage,
} = {}) {
  const hasProfile = Boolean(profilePath)
  const hasSecrets = Boolean(secretsPath)
  if (hasProfile !== hasSecrets) {
    throw new YhtError(`Missing required option: --${hasProfile ? 'secrets' : 'profile'}`, {
      code: 'OPTION_REQUIRED',
    })
  }

  let profileValidation = null
  let profileReport = null
  let foolproofing = null
  let secretRefs = null
  let externalActions = null

  if (hasProfile && hasSecrets) {
    profileValidation = validateProfileDocuments({
      profilePath: path.resolve(String(profilePath)),
      secretsPath: path.resolve(String(secretsPath)),
      schemaPath: schemaPath || defaultSchemaPath,
    })
    const profileObj = profileValidation.profile
    const profileRoot = path.dirname(profileValidation.profilePath)
    profileReport = {
      valid: profileValidation.valid,
      profilePath: profileValidation.profilePath,
      secretsPath: profileValidation.secretsPath,
      profileFingerprint: profileValidation.profileFingerprint,
      customerCode: profileObj?.metadata?.customerCode || null,
      environment: profileObj?.metadata?.environment || null,
      installProfile: profileObj?.installProfile || null,
      errors: profileValidation.errors,
    }
    foolproofing = evaluateProfileFoolproofing(profileObj, profileRoot)
    secretRefs = inspectSecretReferences(profileValidation.refs, profileObj, profileRoot)
    externalActions = summarizeExternalActions(profileObj)
  }

  let packageReport = null
  if (packageRoot) {
    const resolvedPkg = path.resolve(String(packageRoot))
    try {
      packageReport = {
        packageRoot: resolvedPkg,
        ...verifyPackageImpl(resolvedPkg),
      }
    } catch (error) {
      packageReport = {
        status: 'fail',
        packageRoot: resolvedPkg,
        code: error?.code || 'PACKAGE_INTEGRITY_FAILED',
        message: redactDisplayText(error?.message || 'Package verification failed'),
        details: error?.details || [],
      }
    }
  }

  let hostReport
  if (skipHost) {
    hostReport = {
      status: 'skipped',
      mode: 'skipped',
      blocking: false,
      checkedAt: new Date().toISOString(),
      platform: process.platform,
      architecture: os.arch(),
      checks: [],
    }
  } else {
    const rawHost = safeDoctorChecks(profileValidation?.profile, doctorImpl)
    const deferredOnWorkstation = process.platform !== 'linux' && (hasProfile || Boolean(packageRoot)) && !strictHost
    const hostMode = deferredOnWorkstation ? 'workstation-deferred' : 'strict'
    const hostBlocking = hostMode === 'strict' && rawHost.status !== 'pass'
    hostReport = {
      ...rawHost,
      mode: hostMode,
      blocking: hostBlocking,
    }
  }

  const blockingErrors = []
  if (hostReport.blocking) {
    for (const item of (hostReport.checks || []).filter((check) => !check.ok)) {
      blockingErrors.push({ category: 'host', id: item.id, code: 'HOST_CHECK_FAILED', actual: item.actual, expected: item.expected })
    }
  }
  if (packageReport && packageReport.status !== 'pass') {
    blockingErrors.push({ category: 'package', code: packageReport.code, message: packageReport.message, details: packageReport.details })
  }
  if (profileReport && !profileReport.valid) {
    for (const err of profileReport.errors) {
      blockingErrors.push({ category: 'profile', ...err })
    }
  }
  if (foolproofing) {
    for (const item of foolproofing.blockingFindings) {
      blockingErrors.push({ category: 'foolproofing', ...item })
    }
  }
  if (secretRefs) {
    for (const item of [...secretRefs.missingRefs, ...secretRefs.invalidRefs, ...secretRefs.missingFiles]) {
      blockingErrors.push({ category: 'secrets', ...item })
    }
  }

  const pendingItems = []
  if (externalActions) {
    for (const action of externalActions.pendingItems) {
      pendingItems.push({ category: 'external_action', ...action })
    }
  }
  if (foolproofing) {
    for (const item of foolproofing.pendingFindings) {
      pendingItems.push({ category: 'foolproofing_pending', ...item })
    }
  }

  const nextCommands = []
  const profileCli = profileReport ? formatCliToken(profileReport.profilePath) : '<配置文件>'
  const secretsCli = profileReport ? formatCliToken(profileReport.secretsPath) : '<密钥引用文件>'
  const pkgCli = packageReport ? formatCliToken(packageReport.packageRoot) : '<安装包目录>'
  if (blockingErrors.length > 0) {
    nextCommands.push({
      label: '修复以上 [阻断] 项后重新执行总检',
      command: `yhtctl check${profileReport ? ` --profile ${profileCli} --secrets ${secretsCli}` : ''}${packageReport ? ` --package-root ${pkgCli}` : ''} --human`,
    })
  } else if (profileReport) {
    nextCommands.push({
      label: '预览安装或升级计划（不修改任何文件）',
      command: `yhtctl upgrade --profile ${profileCli} --secrets ${secretsCli} --package-root ${pkgCli} --dry-run --human`,
    })
  }

  return {
    apiVersion: 'yht.io/v1',
    kind: 'DeploymentCheckReport',
    status: blockingErrors.length > 0 ? 'fail' : 'pass',
    readinessStatus: blockingErrors.length > 0 ? 'blocked' : (pendingItems.length > 0 ? 'action_required' : 'ready'),
    blockingCount: blockingErrors.length,
    pendingCount: pendingItems.length,
    checkedAt: new Date().toISOString(),
    host: hostReport,
    package: packageReport,
    profile: profileReport,
    foolproofing,
    secretRefs,
    externalActions,
    blockingErrors,
    pendingItems,
    nextCommands,
  }
}

function buildLegacyV2Safeguards() {
  return {
    preserveBusinessDatabase: true,
    preserveUserMealQuota: true,
    preservePermanentAuthorization: true,
    preUpgradeSqlBaselineChecklist: [
      '升级前强制执行 yhtctl backup 保留完整库备份，并留档记录以下只读核查基线：',
      'SELECT COUNT(*) AS user_cnt FROM user_info WHERE is_deleted=0;',
      'SELECT COUNT(*) AS contract_cnt FROM contract WHERE is_deleted=0;',
      'SELECT id, user_id, company_id, meal_id, share, surplus_share, state, expire_time FROM user_meal WHERE is_deleted=0 ORDER BY id LIMIT 100;',
      'SELECT id, config_key, config_value FROM system_deploy_config WHERE is_deleted=0; -- 若旧库尚未建该表可先确认 SHOW TABLES LIKE \'system_deploy_config\'',
    ],
    postUpgradeVerificationChecklist: [
      '核对系统运行授权：授权类型=permanent、expiresAt=null（严禁被重置为有期限或受限状态）',
      '核对客户原有合同份数/套餐剩余次数（share/surplus_share）与套餐期限（expire_time）零变动（与升级前 SQL 基线完全一致）',
      '核对原历史用户登录、存量合同预览及下载功能正常',
    ],
  }
}

function prepareUpgradeContext({
  profilePath,
  secretsPath,
  packageRoot,
  legacyV2Adopt = false,
  rootPrefix = '/',
  verifyPackageImpl = verifyPackage,
  schemaPath = defaultSchemaPath,
}) {
  if (!profilePath) throw new YhtError('Missing required option: --profile', { code: 'OPTION_REQUIRED' })
  if (!secretsPath) throw new YhtError('Missing required option: --secrets', { code: 'OPTION_REQUIRED' })
  if (!packageRoot) throw new YhtError('Missing installer root; use --package-root or YHT_INSTALLER_ROOT', { code: 'PACKAGE_ROOT_REQUIRED' })

  const resolvedProfile = path.resolve(String(profilePath))
  const resolvedSecrets = path.resolve(String(secretsPath))
  const resolvedPackageRoot = path.resolve(String(packageRoot))
  const resolvedRootPrefix = path.resolve(String(rootPrefix || '/'))

  const packageCheck = verifyPackageImpl(resolvedPackageRoot)
  const validation = validateProfileDocuments({
    profilePath: resolvedProfile,
    secretsPath: resolvedSecrets,
    schemaPath: schemaPath || defaultSchemaPath,
  })
  const profileObj = validation.profile
  const profileRoot = path.dirname(validation.profilePath)
  const foolproofing = evaluateProfileFoolproofing(profileObj, profileRoot)
  const secretRefs = inspectSecretReferences(validation.refs, profileObj, profileRoot)
  const externalActions = summarizeExternalActions(profileObj)

  const secretBlocking = [...secretRefs.missingRefs, ...secretRefs.invalidRefs, ...secretRefs.missingFiles]
  const certFailures = secretRefs.certificateChecks.filter((item) => !item.ok)
  if (!validation.valid || foolproofing.blockingCount > 0 || secretBlocking.length > 0 || certFailures.length > 0) {
    throw new YhtError('Profile validation or multi-end foolproofing failed; upgrade aborted before making changes', {
      code: 'PROFILE_VALIDATION_FAILED',
      details: [
        ...validation.errors,
        ...foolproofing.blockingFindings,
        ...secretBlocking,
        ...certFailures,
      ],
    })
  }
  assertSchema(profileObj, schemaPath || defaultSchemaPath)

  const paths = getStatePaths(profileObj, resolvedRootPrefix)
  const existingState = existsSync(paths.stateFile) ? readJson(paths.stateFile) : null
  const impactedItems = [
    '强制生成升级前数据库与运行状态备份回执（yhtctl backup / RollbackSnapshot）',
    '收敛运行配置文件与受限密钥目录（runtime.env / application.yml / nginx / systemd）',
    '执行增量数据库脚本 upgrade.sql（仅做结构增量升级，绝不清空或覆盖现有业务数据）',
    '发布新版本后端 JAR 与管理端/PC端/H5/官网静态产物并完成健康检查读回',
  ]
  if (legacyV2Adopt) {
    impactedItems.push('旧版 v2 永久授权与用户套餐份数/期限原地保留校验（不覆盖存量业务库与套餐额度）')
  }

  const plan = {
    apiVersion: 'yht.io/v1',
    kind: 'UpgradePlan',
    status: 'pass',
    dryRun: true,
    legacyV2Adopt: Boolean(legacyV2Adopt),
    package: {
      status: packageCheck.status || 'pass',
      packageRoot: resolvedPackageRoot,
      version: packageCheck.version,
      sourceVersion: packageCheck.sourceVersion ?? null,
      manifestFingerprint: packageCheck.manifestFingerprint,
      checkedFiles: packageCheck.checkedFiles ?? null,
    },
    profile: {
      profilePath: validation.profilePath,
      secretsPath: validation.secretsPath,
      profileFingerprint: validation.profileFingerprint,
      customerCode: profileObj.metadata.customerCode,
      environment: profileObj.metadata.environment,
      installProfile: profileObj.installProfile,
      databaseName: profileObj.database.name,
    },
    existingInstallation: {
      installed: Boolean(existingState),
      stateFile: paths.stateFile,
      currentVersion: existingState?.version || null,
      currentProfileFingerprint: existingState?.profileFingerprint || null,
    },
    foolproofing,
    secretRefs,
    externalActions,
    impactedItems,
    rollbackPreview: {
      note: '正式执行升级前会强制先创建备份回执；若升级中遇到异常可复制执行一键回退命令：',
      command: buildRollbackCommand({
        profilePath: validation.profilePath,
        secretsPath: validation.secretsPath,
        receiptPath: '<升级前强制生成的备份回执路径>',
      }),
    },
    ...(legacyV2Adopt ? { legacyV2Safeguards: buildLegacyV2Safeguards() } : {}),
  }

  return {
    plan,
    profileObj,
    profileResult: validation,
    packageCheck,
    paths,
    resolvedRootPrefix,
  }
}

/**
 * Inspect package, profile, multi-end foolproofing, and impact items for an in-place upgrade without mutating files or services.
 */
export function planUpgrade(options = {}) {
  return prepareUpgradeContext(options).plan
}

async function defaultInstallUpdate({
  profile,
  profilePath,
  secretsPath,
  profileFingerprint,
  secrets,
  packageRoot,
  packageCheck,
  rootPrefix,
  skipRuntime = false,
}) {
  const installAuthorization = installationAuthorizationContext({
    profile,
    profileFingerprint,
    version: packageCheck.version,
    installerManifestFingerprint: packageCheck.manifestFingerprint,
    activationDir: null,
    installedActivationDir: path.join(rootPrefix, profile.deployment.paths.configRoot, 'commercial'),
  })
  const authority = materializeAuthority({
    profile,
    secrets,
    mapPath: defaultAuthorityMapPath,
    profileRoot: path.dirname(profilePath),
  })
  const deployRows = queryInstalledDeployRows({ profile, rootPrefix })
  if (deployRows.length) {
    const checked = driftPlan({
      deployRows,
      authority,
      compatibilityMode: profile.security.sensitiveDbCompatibilityMode,
    })
    if (checked.status === 'blocked') {
      throw new YhtError('Upgrade is blocked by sensitive deployment database drift', {
        code: 'CONFIG_DRIFT_BLOCKED',
        details: checked.findings,
      })
    }
  }
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'yhtctl-upgrade-render-'))
  try {
    const resolvedSecretsFile = secretsPath || path.join(path.dirname(profilePath), 'secrets.refs.yaml')
    renderConfiguration({
      profile,
      authority,
      outputDir: tempDir,
      sourceRoot: packageRoot,
      drift: deployRows.length
        ? driftPlan({ deployRows, authority, compatibilityMode: profile.security.sensitiveDbCompatibilityMode })
        : null,
      authorizationFiles: {
        ...installAuthorization.files,
        'customer-profile.yaml': { content: readFileSync(profilePath, 'utf8'), mode: 0o640, sensitive: false },
        'secrets.refs.yaml': { content: readFileSync(resolvedSecretsFile, 'utf8'), mode: 0o640, sensitive: false },
      },
      additionalEnvironment: {
        WX_PAY_ENABLED: String(profile.capabilities.payment.enabled),
        ...bootstrapEnvironmentFromProcess(process.env),
        ...installAuthorization.environment,
      },
    })
    return await install({
      profile,
      profilePath,
      profileFingerprint,
      secrets,
      authority,
      renderDir: tempDir,
      packageRoot,
      rootPrefix,
      allowUpdate: true,
      skipRuntime,
    })
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

/**
 * Execute an upgrade (or preview it with `dryRun: true`).
 * Real upgrades require `yes: true`, force a pre-upgrade backup via `createBackup` before modifying anything,
 * and on any update failure attach the exact copyable rollback command to both `details` and `humanHint.nextStep`.
 */
export async function executeUpgrade({
  profilePath,
  secretsPath,
  packageRoot,
  legacyV2Adopt = false,
  dryRun = false,
  yes = false,
  reason,
  rootPrefix = '/',
  installImpl,
  backupImpl,
  verifyPackageImpl = verifyPackage,
  resolveSecretsImpl,
  secrets,
  secretsBundlePath = null,
  passphrase = process.env.YHT_SECRETS_PASSPHRASE,
  allowPrompt = false,
  skipRuntime = false,
  schemaPath = defaultSchemaPath,
} = {}) {
  const context = prepareUpgradeContext({
    profilePath,
    secretsPath,
    packageRoot,
    legacyV2Adopt,
    rootPrefix,
    verifyPackageImpl,
    schemaPath,
  })
  const { plan, profileObj, profileResult, packageCheck, resolvedRootPrefix } = context

  if (dryRun) {
    return {
      ...plan,
      dryRun: true,
      executed: false,
    }
  }

  if (!yes) {
    const confirmCmd = `yhtctl upgrade --profile ${formatCliToken(plan.profile.profilePath)} --secrets ${formatCliToken(plan.profile.secretsPath)} --package-root ${formatCliToken(plan.package.packageRoot)}${legacyV2Adopt ? ' --legacy-v2-adopt' : ''} --yes`
    throw new YhtError('Upgrade requires --yes confirmation after reviewing the dry-run upgrade plan', {
      code: 'UPGRADE_CONFIRMATION_REQUIRED',
      details: [{ command: confirmCmd }],
    })
  }

  const usingCustomBackup = typeof backupImpl === 'function'
  const usingCustomInstall = typeof installImpl === 'function'
  let resolvedSecrets = secrets || null
  if (!resolvedSecrets) {
    if (typeof resolveSecretsImpl === 'function') {
      resolvedSecrets = (await resolveSecretsImpl({
        refsPath: plan.profile.secretsPath,
        profile: profileObj,
        bundlePath: secretsBundlePath,
        passphrase,
        allowPrompt,
      })).values
    } else if (usingCustomBackup && usingCustomInstall) {
      try {
        resolvedSecrets = (await resolveSecrets({
          refsPath: plan.profile.secretsPath,
          profile: profileObj,
          bundlePath: secretsBundlePath,
          passphrase,
          allowPrompt,
        })).values
      } catch (err) {
        if (err?.code === 'SECRET_UNAVAILABLE' || err?.code === 'SECRET_PROMPT_UNAVAILABLE') {
          resolvedSecrets = {}
        } else {
          throw err
        }
      }
    } else {
      resolvedSecrets = (await resolveSecrets({
        refsPath: plan.profile.secretsPath,
        profile: profileObj,
        bundlePath: secretsBundlePath,
        passphrase,
        allowPrompt,
      })).values
    }
  }

  const activeBackupImpl = backupImpl || createBackup
  const backupResult = await activeBackupImpl({
    profile: profileObj,
    secrets: resolvedSecrets,
    rootPrefix: resolvedRootPrefix,
    reason: reason || (legacyV2Adopt ? 'pre-legacy-v2-upgrade' : 'pre-upgrade'),
    profilePath: plan.profile.profilePath,
    secretsPath: plan.profile.secretsPath,
  })
  const backupReceiptPath = backupResult?.receiptPath || backupResult?.rollbackReceipt || null
  if (!backupResult || backupResult.status !== 'pass' || !backupReceiptPath) {
    throw new YhtError('Pre-upgrade backup did not return a valid backupReceiptPath', {
      code: 'UPGRADE_BACKUP_FAILED',
      details: [{ backupStatus: backupResult?.status || 'missing' }],
    })
  }

  const rollbackCommand = buildRollbackCommand({
    profilePath: plan.profile.profilePath,
    secretsPath: plan.profile.secretsPath,
    receiptPath: backupReceiptPath,
  })

  const activeInstallImpl = installImpl || ((opts) => defaultInstallUpdate({
    ...opts,
    packageCheck,
  }))

  try {
    const installResult = await activeInstallImpl(
      {
        profile: profileObj,
        profilePath: profileResult.profilePath,
        secretsPath: profileResult.secretsPath,
        profileFingerprint: profileResult.profileFingerprint,
        secrets: resolvedSecrets,
        packageRoot: plan.package.packageRoot,
        rootPrefix: resolvedRootPrefix,
        allowUpdate: true,
        update: true,
        skipRuntime: Boolean(skipRuntime),
        legacyV2Adopt: Boolean(legacyV2Adopt),
      },
      { update: true },
    )

    return {
      apiVersion: 'yht.io/v1',
      kind: 'UpgradeExecutionReceipt',
      status: 'pass',
      dryRun: false,
      executed: true,
      legacyV2Adopt: Boolean(legacyV2Adopt),
      package: plan.package,
      profile: plan.profile,
      backupReceiptPath,
      backupManifestPath: backupResult.manifestPath || null,
      rollbackCommand,
      foolproofing: plan.foolproofing,
      secretRefs: plan.secretRefs,
      externalActions: plan.externalActions,
      installResult: {
        status: installResult?.status || 'pass',
        receiptPath: installResult?.receiptPath || null,
        version: installResult?.state?.version || plan.package.version,
        rollbackReceipt: installResult?.state?.rollbackReceipt || null,
        controlledUpdate: installResult?.receipt?.controlledUpdate ?? true,
      },
      ...(plan.legacyV2Safeguards ? { legacyV2Safeguards: plan.legacyV2Safeguards } : {}),
    }
  } catch (error) {
    const causeHint = translateYhtError(error)
    const failureDetail = {
      backupReceiptPath,
      backupManifestPath: backupResult.manifestPath || null,
      rollbackCommand,
      causeCode: error?.code || 'UPGRADE_FAILED',
      causeMessage: redactDisplayText(error?.message || 'Upgrade execution failed'),
    }
    const humanHint = {
      title: '升级过程中断，已强制保留升级前备份回执',
      plainMessage: `${causeHint.plainMessage}（升级前已生成完整备份回执，未丢弃回退点）`,
      nextStep: `请保留备份文件不要删除，排查原因或直接复制执行一键回退命令：${rollbackCommand}`,
    }

    if (error instanceof YhtError) {
      error.details = [...(Array.isArray(error.details) ? error.details : []), failureDetail]
      error.backupReceiptPath = backupReceiptPath
      error.rollbackCommand = rollbackCommand
      error.humanHint = humanHint
      throw error
    }

    const wrapped = new YhtError(`Upgrade failed after pre-upgrade backup: ${redactDisplayText(error?.message || String(error))}`, {
      code: 'UPGRADE_FAILED',
      details: [failureDetail],
      exitCode: 3,
    })
    wrapped.backupReceiptPath = backupReceiptPath
    wrapped.rollbackCommand = rollbackCommand
    wrapped.humanHint = humanHint
    throw wrapped
  }
}
