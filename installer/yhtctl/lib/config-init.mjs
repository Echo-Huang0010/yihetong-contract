import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { stringify } from 'yaml'
import { atomicWrite, canonicalJson, readYaml, repoRoot, sha256, YhtError } from './common.mjs'

const productionBaseRequired = [
  'baseDomain', 'region', 'instanceId', 'targetId',
]
const productionOssRequired = [
  'storageRegion', 'privateBucket', 'assetsBucket',
]

function requiredText(value, name, pattern = null) {
  const text = String(value || '').trim()
  if (!text || (pattern && !pattern.test(text))) {
    throw new YhtError(`Invalid or missing non-secret answer: ${name}`, {
      code: 'CONFIG_INIT_ANSWER_REQUIRED',
      details: [{ field: name }],
    })
  }
  return text
}

function isInside(parent, child) {
  const relative = path.relative(parent, child)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

function resolveThroughExistingParent(target) {
  const missing = []
  let current = path.resolve(target)
  while (!existsSync(current)) {
    const parent = path.dirname(current)
    if (parent === current) break
    missing.unshift(path.basename(current))
    current = parent
  }
  const base = existsSync(current) ? realpathSync(current) : current
  return path.resolve(base, ...missing)
}

function assertFreshOutput(outputDir, protectedRoots) {
  const lexical = path.resolve(outputDir)
  const physical = resolveThroughExistingParent(lexical)
  for (const root of protectedRoots.filter(Boolean)) {
    const protectedLexical = path.resolve(root)
    const protectedPhysical = resolveThroughExistingParent(protectedLexical)
    if (isInside(protectedLexical, lexical) || isInside(protectedPhysical, physical)) {
      throw new YhtError('Configuration workspace output must be outside source and installer roots', {
        code: 'CONFIG_INIT_OUTPUT_PROTECTED',
        details: [{ output: lexical, protectedRoot: protectedLexical }],
      })
    }
  }
  if (existsSync(lexical)) {
    throw new YhtError('Configuration workspace output already exists; choose a new directory', {
      code: 'CONFIG_INIT_OUTPUT_EXISTS',
      details: [{ output: lexical }],
    })
  }
  return lexical
}

function normalizedAnswers(input = {}) {
  const answers = { ...input }
  answers.environment = String(answers.environment || 'staging')
  if (!['staging', 'production'].includes(answers.environment)) {
    throw new YhtError('environment must be staging or production', { code: 'CONFIG_INIT_ENVIRONMENT_INVALID' })
  }
  answers.installProfile = String(answers.installProfile || 'community')
  if (!['community', 'commercial'].includes(answers.installProfile)) {
    throw new YhtError('installProfile must be community or commercial', { code: 'CONFIG_INIT_INSTALL_PROFILE_INVALID' })
  }
  answers.customerCode = requiredText(answers.customerCode, 'customerCode', /^[a-z0-9][a-z0-9-]{2,31}$/)
  answers.projectName = requiredText(answers.projectName || '一合通', 'projectName')
  answers.companyName = requiredText(answers.companyName, 'companyName')
  answers.owner = requiredText(answers.owner || 'delivery-owner', 'owner')
  answers.domainMode = String(answers.domainMode || 'single').toLowerCase()
  if (!['single', 'multi'].includes(answers.domainMode)) {
    throw new YhtError('domainMode must be single or multi', { code: 'CONFIG_INIT_DOMAIN_MODE_INVALID' })
  }
  answers.storageMode = String(answers.storageMode || 'local').toLowerCase()
  if (!['local', 'oss', 'aliyun-oss'].includes(answers.storageMode)) {
    throw new YhtError('storageMode must be local or oss', { code: 'CONFIG_INIT_STORAGE_MODE_INVALID' })
  }
  if (answers.storageMode === 'aliyun-oss') answers.storageMode = 'oss'
  if (answers.environment === 'production') {
    for (const field of productionBaseRequired) requiredText(answers[field], field)
    if (answers.storageMode === 'oss') {
      for (const field of productionOssRequired) requiredText(answers[field], field)
    }
    if (answers.installProfile === 'commercial') requiredText(answers.controlPlaneUrl, 'controlPlaneUrl')
  }
  answers.baseDomain = String(answers.baseDomain || `${answers.customerCode}.example.invalid`).toLowerCase()
  answers.provider = String(answers.provider || 'generic-linux')
  answers.region = String(answers.region || 'local')
  answers.instanceId = String(answers.instanceId || `${answers.customerCode}-${answers.environment}`)
  answers.workbenchProfile = String(answers.workbenchProfile || '')
  answers.targetId = String(answers.targetId || `${answers.customerCode}-${answers.environment}`)
  answers.storageRegion = String(answers.storageRegion || (answers.storageMode === 'local' ? 'local-disk' : 'oss-cn-example'))
  answers.privateBucket = String(answers.privateBucket || `${answers.customerCode}-private`)
  answers.assetsBucket = String(answers.assetsBucket || `${answers.customerCode}-assets`)
  answers.storageCredentialMode = String(
    answers.storageCredentialMode ||
      (answers.storageMode === 'local' || answers.installProfile === 'community' ? 'disabled' : 'secret-ref'),
  )
  if (!['disabled', 'secret-ref', 'ram-role'].includes(answers.storageCredentialMode)) {
    throw new YhtError('storageCredentialMode must be disabled, secret-ref or ram-role', { code: 'CONFIG_INIT_STORAGE_CREDENTIAL_MODE_INVALID' })
  }
  if (answers.storageCredentialMode === 'ram-role') requiredText(answers.ramRoleName, 'ramRoleName')
  answers.controlPlaneUrl = String(answers.controlPlaneUrl || 'https://license.example.invalid')
  answers.databaseHost = String(answers.databaseHost || '127.0.0.1')
  answers.databasePort = Number(answers.databasePort || 3306)
  answers.databaseName = String(answers.databaseName || 'esign')
  answers.databaseUsername = String(answers.databaseUsername || 'esign')
  answers.databaseMigrationUsername = String(answers.databaseMigrationUsername || `${answers.databaseUsername}_migration`)
  answers.databaseBackupUsername = String(answers.databaseBackupUsername || `${answers.databaseUsername}_backup`)
  answers.databaseTlsMode = String(answers.databaseTlsMode || (answers.databaseHost === '127.0.0.1' || answers.databaseHost === 'localhost' ? 'disabled-loopback-only' : 'required'))
  answers.redisHost = String(answers.redisHost || '127.0.0.1')
  answers.redisPort = Number(answers.redisPort || 6379)
  answers.redisUserDatabase = Number(answers.redisUserDatabase ?? 0)
  answers.redisDefaultDatabase = Number(answers.redisDefaultDatabase ?? 1)
  if (!Number.isInteger(answers.databasePort) || answers.databasePort < 1 || answers.databasePort > 65535) {
    throw new YhtError('databasePort must be an integer from 1 to 65535', { code: 'CONFIG_INIT_DATABASE_PORT_INVALID' })
  }
  if (!Number.isInteger(answers.redisPort) || answers.redisPort < 1 || answers.redisPort > 65535) {
    throw new YhtError('redisPort must be an integer from 1 to 65535', { code: 'CONFIG_INIT_REDIS_PORT_INVALID' })
  }
  answers.miniProgramEnabled = answers.miniProgramEnabled === true || answers.miniProgramEnabled === 'true'
  if (answers.miniProgramEnabled) requiredText(answers.miniAppId, 'miniAppId', /^wx[A-Za-z0-9]{16}$/)
  answers.tlsCertFile = String(answers.tlsCertFile || '').trim()
  answers.commercialInstanceId = String(answers.commercialInstanceId || '').trim()
  if (answers.commercialInstanceId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(answers.commercialInstanceId)) {
    throw new YhtError('commercialInstanceId must be a version-4 UUID when provided', { code: 'CONFIG_INIT_COMMERCIAL_INSTANCE_ID_INVALID' })
  }
  answers.firstAdminPhone = String(answers.firstAdminPhone || '').trim()
  answers.firstAdminName = String(answers.firstAdminName || '系统管理员').trim()
  return answers
}

function profileFromTemplate(template, answers) {
  const profile = structuredClone(template)
  const base = answers.baseDomain
  profile.metadata.customerCode = answers.customerCode
  profile.installProfile = answers.installProfile
  profile.metadata.environment = answers.environment
  profile.metadata.profileRevision = Number(answers.profileRevision || 1)
  profile.deployment.identity = {
    targetId: answers.targetId,
    provider: answers.provider,
    region: answers.region,
    instanceId: answers.instanceId,
  }
  if (answers.workbenchProfile) profile.deployment.identity.workbenchProfile = answers.workbenchProfile
  profile.deployment.domainMode = answers.domainMode
  if (answers.domainMode === 'single') {
    profile.deployment.endpoints = {
      apiBaseUrl: `https://${base}`,
      manageBaseUrl: `https://${base}/manage`,
      userBaseUrl: `https://${base}/pc`,
      h5BaseUrl: `https://${base}/h5`,
      websiteBaseUrl: `https://${base}`,
    }
  } else {
    profile.deployment.endpoints = {
      apiBaseUrl: `https://api.${base}`,
      manageBaseUrl: `https://manage.${base}`,
      userBaseUrl: `https://user.${base}`,
      h5BaseUrl: `https://h5.${base}`,
      websiteBaseUrl: `https://www.${base}`,
    }
  }
  profile.storage.provider = answers.storageMode === 'local' ? 'local' : 'aliyun-oss'
  profile.storage.mode = answers.storageMode
  profile.storage.localRoot = `${profile.deployment.paths.dataRoot}/storage`
  profile.storage.region = answers.storageRegion
  profile.storage.privateBucket = answers.privateBucket
  profile.storage.assetsBucket = answers.assetsBucket
  profile.storage.internalEndpoint = answers.storageMode === 'local' ? base : `${answers.storageRegion}-internal.aliyuncs.com`
  profile.storage.externalEndpoint = answers.storageMode === 'local' ? base : `${answers.storageRegion}.aliyuncs.com`
  profile.storage.privateDomain = `https://private.${base}`
  profile.storage.assetsDomain = `https://assets.${base}`
  profile.storage.credentialMode = answers.storageCredentialMode
  profile.database.host = answers.databaseHost
  profile.database.port = answers.databasePort
  profile.database.name = answers.databaseName
  profile.database.username = answers.databaseUsername
  profile.database.migration.username = answers.databaseMigrationUsername
  profile.database.backup.username = answers.databaseBackupUsername
  profile.database.tlsMode = answers.databaseTlsMode
  profile.redis.user.host = answers.redisHost
  profile.redis.user.port = answers.redisPort
  profile.redis.user.database = answers.redisUserDatabase
  profile.redis.default.host = answers.redisHost
  profile.redis.default.port = answers.redisPort
  profile.redis.default.database = answers.redisDefaultDatabase
  delete profile.storage.ramRoleName
  delete profile.storage.accessKeyIdRef
  delete profile.storage.accessKeySecretRef
  if (answers.storageCredentialMode === 'ram-role') profile.storage.ramRoleName = answers.ramRoleName
  if (answers.storageCredentialMode === 'secret-ref') {
    profile.storage.accessKeyIdRef = 'secret://storage.access-key-id'
    profile.storage.accessKeySecretRef = 'secret://storage.access-key-secret'
  }
  profile.commercialAuthorization.instanceId = answers.commercialInstanceId || randomUUID()
  profile.commercialAuthorization.controlPlaneUrl = answers.controlPlaneUrl
  if (answers.installProfile === 'community') {
    profile.commercialAuthorization.enforcement = 'community'
    profile.commercialAuthorization.leaseRequired = false
  } else {
    profile.commercialAuthorization.enforcement = 'required'
    profile.commercialAuthorization.leaseRequired = true
  }
  profile.brand.projectName = answers.projectName
  profile.brand.companyName = answers.companyName
  profile.brand.privacySubject = answers.companyName
  profile.brand.serviceAgreementSubject = answers.companyName
  profile.brand.copyrightText = `Copyright (c) ${answers.companyName}`
  profile.brand.websiteDomain = answers.domainMode === 'single' ? base : `www.${base}`
  profile.brand.websiteUserUrl = answers.domainMode === 'single' ? `https://${base}/pc` : `https://user.${base}`
  profile.brand.websiteManageUrl = answers.domainMode === 'single' ? `https://${base}/manage` : `https://manage.${base}`
  profile.brand.websiteH5Url = answers.domainMode === 'single' ? `https://${base}/h5` : `https://h5.${base}`
  profile.brand.websiteContactEmail = base === 'localhost' || base.endsWith('.localhost')
    ? 'ops@localhost.local'
    : `ops@${base}`
  profile.externalActions = profile.externalActions.map((action) => ({ ...action, owner: answers.owner }))
  if (answers.tlsCertFile) {
    profile.tls = {
      mode: 'existing-files',
      certificateRef: 'file://certificates/tls-certificate.pem',
      privateKeySecretRef: 'secret://tls.private-key',
    }
    profile.externalActions = profile.externalActions.filter((action) => action.id !== 'tls-edge-termination')
    if (profile.externalActions.length === 0) {
      profile.externalActions.push({
        id: 'dns-domain-resolution',
        platform: 'dns-provider',
        action: '确认域名 DNS A/AAAA 记录已解析至当前服务器 IP 并放行 80/443 端口。',
        owner: answers.owner,
        state: 'pending',
        verification: `在客户端访问 https://${base}/ 返回 200 OK 且 HTTPS 证书有效。`,
      })
    }
  }
  if (answers.miniProgramEnabled) {
    profile.miniProgram = {
      enabled: true,
      appId: answers.miniAppId,
      appSecretRef: 'secret://mini-program.app-secret',
      platformActionIds: ['wechat-domain-registration', 'wechat-code-review'],
    }
    const existingActionIds = new Set(profile.externalActions.map((action) => action.id))
    const requiredWechatActions = [
      {
        id: 'wechat-domain-registration',
        platform: 'wechat-mini-program',
        action: '在微信公众平台配置小程序 request、uploadFile、downloadFile 及业务域名白名单。',
        owner: answers.owner,
        state: 'pending',
        verification: '在微信公众平台开发管理中确认域名白名单已保存生效，并在真机小程序实测接口与下载正常。',
      },
      {
        id: 'wechat-code-review',
        platform: 'wechat-mini-program',
        action: '在微信开发者工具上传已配置客户域名的小程序构建产物并提交微信审核发布。',
        owner: answers.owner,
        state: 'pending',
        verification: '在微信公众平台版本管理确认审核通过并发布上线，扫码验证核心登录与签署入口。',
      },
    ]
    for (const action of requiredWechatActions) {
      if (!existingActionIds.has(action.id)) {
        profile.externalActions.push(action)
        existingActionIds.add(action.id)
      }
    }
  } else {
    profile.miniProgram = {
      enabled: false,
      notApplicable: {
        reason: 'WeChat setup remains a separate customer-controlled action.',
        approvedBy: answers.owner,
      },
    }
    profile.externalActions = profile.externalActions.filter((action) => !action.id.startsWith('wechat-'))
  }
  return profile
}

function secretReferences(profile, answers = {}) {
  const refs = {
    'database.password': { provider: 'env', key: 'YHT_SECRET_DATABASE_PASSWORD', required: true },
    'database.migration-password': { provider: 'env', key: 'YHT_SECRET_DATABASE_MIGRATION_PASSWORD', required: true },
    'database.backup-password': { provider: 'env', key: 'YHT_SECRET_DATABASE_BACKUP_PASSWORD', required: true },
    'redis.user.password': { provider: 'env', key: 'YHT_SECRET_USER_REDIS_PASSWORD', required: true },
    'redis.default.password': { provider: 'env', key: 'YHT_SECRET_DEFAULT_REDIS_PASSWORD', required: true },
  }
  if (profile.storage.credentialMode === 'secret-ref') {
    refs['storage.access-key-id'] = { provider: 'env', key: 'YHT_SECRET_STORAGE_ACCESS_KEY_ID', required: true }
    refs['storage.access-key-secret'] = { provider: 'env', key: 'YHT_SECRET_STORAGE_ACCESS_KEY_SECRET', required: true }
  }
  if (profile.miniProgram.enabled) {
    refs['mini-program.app-secret'] = { provider: 'env', key: 'YHT_SECRET_MINI_PROGRAM_APP_SECRET', required: true }
  }
  if (profile.tls?.mode === 'existing-files') {
    refs['tls.private-key'] = { provider: 'env', key: 'YHT_SECRET_TLS_PRIVATE_KEY', required: true }
  }
  if (answers?.firstAdminPhone) {
    refs['first-admin.password'] = { provider: 'env', key: 'YHT_SECRET_FIRST_ADMIN_PASSWORD', required: true }
  }
  return { apiVersion: 'yht.io/v1', kind: 'SecretReferences', mode: 'recommended', refs }
}

function configurationOrder() {
  return `# 一合通配置生效顺序

1. **受保护秘密**：密码、Token、私钥等只在执行时从客户受保护环境或秘密管理服务读取，不写入本配置目录。
2. **客户基础配置**：\`customer-profile.yaml\` 保存本次部署的非秘密信息、客户身份和功能开关。
3. **部署配置**：系统成功连接数据库后，管理后台只可维护登记允许的非秘密运行参数；影响启动的字段由安装包监督器只恢复后端进程，并以新实例和目标值读回确认。
4. **品牌配置**：管理后台维护公开的产品名称、运营主体、入口和品牌素材信息；保存后立即读回当前生效值。
5. **需重新构建的配置**：客户端地址、端侧开关、小程序 AppID 和随包品牌素材需要重新构建对应客户端后生效。
6. **第三方操作**：DNS、TLS、微信、支付、服务商审批和正式商业授权由客户或对应平台完成，本地安装不会代办。

自动应用不会执行任意 Shell 命令或重启服务器，也不会代替数据库切换、Nginx、DNS/TLS、微信平台配置或客户端重新构建。

先阅读 \`REQUIRED_CONFIGURATION_CHECKLIST.md\`，再依次执行 \`yhtctl config validate\`、\`config plan\`、\`config render\` 和获准的安装或更新命令。
`
}

function actionChecklist(actions) {
  const lines = ['# 第三方操作清单', '', '| 编号 | 平台 | 负责人 | 状态 | 操作 | 验证方法 |', '| --- | --- | --- | --- | --- | --- |']
  const clean = (value) => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ')
  for (const action of actions) lines.push(`| ${clean(action.id)} | ${clean(action.platform)} | ${clean(action.owner)} | ${clean(action.state)} | ${clean(action.action)} | ${clean(action.verification)} |`)
  lines.push('', '启用对应功能前，由表中客户负责人或平台负责人完成操作并保存验证结果。', '')
  return lines.join('\n')
}

const checklistStatusLabels = {
  configured: '已配置',
  needs_confirmation: '需确认',
  needs_provisioning: '待安全注入',
  disabled: '当前关闭',
  external_action: '第三方操作',
  needs_input: '缺失',
}

function checklistValue(value) {
  if (Array.isArray(value)) return value.filter(Boolean).join('；')
  if (value === undefined || value === null || value === '') return '未填写'
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}=${item}`).join('；')
  return String(value)
}

function hasPlaceholder(value) {
  const text = checklistValue(value)
  return /(?:example\.invalid|oss-cn-example|license\.example\.invalid|请配置|未填写)/i.test(text)
}

function checklistRow({ category, item, requirement = '必填', status, value, owner, location, verification }) {
  return {
    category,
    item,
    requirement,
    status,
    statusLabel: checklistStatusLabels[status],
    value: checklistValue(value),
    owner,
    location,
    verification,
  }
}

function secretReferenceKeys(refs, ids) {
  return ids.map((id) => refs?.refs?.[id]?.key).filter(Boolean)
}

export function buildRequiredConfigurationChecklist(profile = {}, refs = {}, { validationErrors = [] } = {}) {
  const localCommunity = profile.installProfile === 'community'
    && profile.metadata?.environment !== 'production'
    && profile.deployment?.identity?.region === 'local'
  const endpoints = profile.deployment?.endpoints || {}
  const endpointValues = Object.values(endpoints)
  const endpointsConfigured = endpointValues.length >= 5
    && endpointValues.every((value) => !hasPlaceholder(value) || (localCommunity && String(value).includes('.localhost')))
  const rows = []
  const add = (row) => rows.push(checklistRow(row))

  add({
    category: '安装身份', item: '客户代码、产品名称和运营主体',
    status: [profile.metadata?.customerCode, profile.brand?.projectName, profile.brand?.companyName].every(Boolean) ? 'configured' : 'needs_input',
    value: [profile.metadata?.customerCode, profile.brand?.projectName, profile.brand?.companyName],
    owner: '客户项目负责人', location: 'customer-profile.yaml',
    verification: '核对登录页、管理后台和官网显示名称与本次交付一致',
  })
  add({
    category: '安装目标', item: '目标主机和运行方式',
    status: [profile.deployment?.target?.osFamily, profile.deployment?.identity?.targetId, profile.deployment?.identity?.instanceId].every(Boolean) ? 'needs_confirmation' : 'needs_input',
    value: {
      system: profile.deployment?.target?.osFamily,
      targetId: profile.deployment?.identity?.targetId,
      instanceId: profile.deployment?.identity?.instanceId,
      provider: profile.deployment?.identity?.provider,
    },
    owner: '客户运维负责人', location: 'customer-profile.yaml / deployment',
    verification: '在目标 Linux 或 WSL2 中执行 yhtctl doctor',
  })
  add({
    category: '目录', item: '安装、数据、配置和备份目录',
    status: Object.values(profile.deployment?.paths || {}).length >= 4 ? 'needs_confirmation' : 'needs_input',
    value: profile.deployment?.paths,
    owner: '客户运维负责人', location: 'customer-profile.yaml / deployment.paths',
    verification: '确认磁盘容量、目录权限和备份目录可写',
  })
  add({
    category: '端口', item: 'API 和官网端口',
    status: profile.deployment?.ports?.api && profile.deployment?.ports?.website ? 'needs_confirmation' : 'needs_input',
    value: profile.deployment?.ports,
    owner: '客户运维负责人', location: 'customer-profile.yaml / deployment.ports',
    verification: '安装前确认端口未占用；安装后访问健康检查和官网',
  })
  add({
    category: '访问地址', item: 'API、管理后台、PC 用户端、H5 和官网地址',
    status: endpointsConfigured ? 'configured' : 'needs_input', value: endpoints,
    owner: '客户运维负责人', location: 'customer-profile.yaml / deployment.endpoints',
    verification: localCommunity ? '安装后使用 localhost 入口逐项访问' : '核对 DNS、TLS 和反向代理后逐项访问',
  })
  add({
    category: '数据库', item: 'MySQL 地址、端口、库名和三个账号',
    status: [profile.database?.host, profile.database?.port, profile.database?.name, profile.database?.username, profile.database?.migration?.username, profile.database?.backup?.username].every(Boolean) ? 'needs_confirmation' : 'needs_input',
    value: {
      address: profile.database?.host && profile.database?.port ? `${profile.database.host}:${profile.database.port}` : '',
      database: profile.database?.name,
      runtimeUser: profile.database?.username,
      migrationUser: profile.database?.migration?.username,
      backupUser: profile.database?.backup?.username,
      tlsMode: profile.database?.tlsMode,
    },
    owner: '客户数据库负责人', location: 'customer-profile.yaml / database',
    verification: '分别验证业务连接、迁移权限和备份权限',
  })
  add({
    category: '数据库', item: 'MySQL 密码',
    status: secretReferenceKeys(refs, ['database.password', 'database.migration-password', 'database.backup-password']).length === 3 ? 'needs_provisioning' : 'needs_input',
    value: secretReferenceKeys(refs, ['database.password', 'database.migration-password', 'database.backup-password']),
    owner: '客户数据库负责人', location: '客户受保护环境变量或秘密管理服务',
    verification: '执行 config render；输出只显示引用状态，不显示密码',
  })
  add({
    category: 'Redis', item: '用户状态与通用缓存连接',
    status: [profile.redis?.user?.host, profile.redis?.user?.port, profile.redis?.default?.host, profile.redis?.default?.port].every(Boolean) ? 'needs_confirmation' : 'needs_input',
    value: {
      user: profile.redis?.user ? `${profile.redis.user.host}:${profile.redis.user.port}/${profile.redis.user.database}` : '',
      default: profile.redis?.default ? `${profile.redis.default.host}:${profile.redis.default.port}/${profile.redis.default.database}` : '',
    },
    owner: '客户运维负责人', location: 'customer-profile.yaml / redis',
    verification: '验证两套连接及 database 编号，生产环境确认认证和网络限制',
  })
  add({
    category: 'Redis', item: 'Redis 密码',
    status: secretReferenceKeys(refs, ['redis.user.password', 'redis.default.password']).length === 2 ? 'needs_provisioning' : 'needs_input',
    value: secretReferenceKeys(refs, ['redis.user.password', 'redis.default.password']),
    owner: '客户运维负责人', location: '客户受保护环境变量或秘密管理服务',
    verification: '执行 config render；输出只显示引用状态，不显示密码',
  })

  const storageMode = profile.storage?.credentialMode
  add({
    category: '对象存储', item: '合同文件和公开素材存储', requirement: '条件必填',
    status: storageMode === 'disabled' ? 'disabled' : (hasPlaceholder([profile.storage?.region, profile.storage?.privateBucket, profile.storage?.assetsBucket]) ? 'needs_input' : 'needs_confirmation'),
    value: storageMode === 'disabled' ? '本次安装未启用' : {
      provider: profile.storage?.provider,
      region: profile.storage?.region,
      privateBucket: profile.storage?.privateBucket,
      assetsBucket: profile.storage?.assetsBucket,
      credentialMode: storageMode,
    },
    owner: '客户存储负责人', location: 'customer-profile.yaml / storage',
    verification: storageMode === 'disabled' ? '保持关闭，无需云账号或 RAM' : '上传测试文件并验证私有下载与公开素材访问',
  })
  if (storageMode === 'secret-ref') add({
    category: '对象存储', item: '对象存储访问凭据', requirement: '条件必填',
    status: secretReferenceKeys(refs, ['storage.access-key-id', 'storage.access-key-secret']).length === 2 ? 'needs_provisioning' : 'needs_input',
    value: secretReferenceKeys(refs, ['storage.access-key-id', 'storage.access-key-secret']),
    owner: '客户存储负责人', location: '客户受保护环境变量或秘密管理服务',
    verification: '执行 config render 后进行一次授权上传和下载',
  })

  const optionalCapabilities = [
    ['miniProgram', '微信小程序', profile.miniProgram],
    ['openapi', '开放 API', profile.capabilities?.openapi],
    ['payment', '支付', profile.capabilities?.payment],
    ['sms', '短信', profile.capabilities?.sms],
    ['ai', '智能服务', profile.capabilities?.ai],
    ['ocr', 'OCR', profile.capabilities?.ocr],
  ]
  for (const [key, label, capability] of optionalCapabilities) {
    const enabled = capability?.enabled === true
    add({
      category: '可选能力', item: label, requirement: '条件必填',
      status: enabled ? 'external_action' : 'disabled',
      value: enabled ? '已启用，需完成账号、回调、凭据和平台侧配置' : '本次安装未启用',
      owner: '客户业务负责人及对应第三方平台',
      location: key === 'miniProgram' ? 'customer-profile.yaml / miniProgram' : `customer-profile.yaml / capabilities.${key}`,
      verification: enabled ? '使用获准的测试账号完成一次真实请求和回调' : '确认页面入口和服务调用保持关闭',
    })
  }
  add({
    category: '授权', item: '商业授权与合同额度', requirement: '条件必填',
    status: profile.installProfile === 'community' ? 'disabled' : 'external_action',
    value: profile.installProfile === 'community' ? 'community 模式无需 License；不代表商业平台绑定或正式额度' : '不影响基础系统安装；正式签署前另行开通授权与额度',
    owner: '客户合同负责人和授权服务方', location: '安装包外的受保护授权目录',
    verification: profile.installProfile === 'community' ? '执行 license status，确认 community 状态' : '执行 license activate、license refresh 和 license status',
  })
  for (const action of profile.externalActions || []) add({
    category: '外部操作', item: action.action || action.id, requirement: '条件必填',
    status: action.state === 'completed' ? 'configured' : 'external_action',
    value: `${action.platform || '第三方平台'}；状态=${action.state || 'pending'}`,
    owner: action.owner || '客户指定负责人', location: 'external-actions/THIRD_PARTY_ACTIONS.md',
    verification: action.verification || '由对应负责人完成并记录结果',
  })

  const counts = Object.fromEntries(Object.keys(checklistStatusLabels).map((status) => [status, rows.filter((row) => row.status === status).length]))
  const unresolved = counts.needs_input + counts.needs_confirmation + counts.needs_provisioning + counts.external_action
  return {
    apiVersion: 'yht.io/v1',
    kind: 'RequiredConfigurationChecklist',
    customerCode: profile.metadata?.customerCode || null,
    environment: profile.metadata?.environment || null,
    installProfile: profile.installProfile || null,
    status: validationErrors.length || counts.needs_input ? 'needs_input' : (unresolved ? 'action_required' : 'ready'),
    secretValuesIncluded: false,
    validationErrors,
    summary: { total: rows.length, ...counts },
    rows,
  }
}

function markdownCell(value) {
  return checklistValue(value).replaceAll('|', '\\|').replaceAll('\r', '').replaceAll('\n', '<br>')
}

export function renderRequiredConfigurationChecklist(checklist) {
  const lines = [
    '# 一合通必要配置清单', '',
    `安装模式：${markdownCell(checklist.installProfile)}　环境：${markdownCell(checklist.environment)}　客户代码：${markdownCell(checklist.customerCode)}`,
    '',
    '先处理“缺失”，再确认“需确认”和“待安全注入”。“条件必填”只在启用对应能力时填写；未使用的能力应保持“当前关闭”。本清单只记录配置项和秘密引用键名，不记录密码、密钥、证书私钥或正式 License 内容。', '',
    '| 类型 | 配置项 | 要求 | 当前状态 | 当前值或说明 | 由谁提供 | 保存位置 | 验证方法 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const row of checklist.rows) lines.push(`| ${markdownCell(row.category)} | ${markdownCell(row.item)} | ${markdownCell(row.requirement)} | ${markdownCell(row.statusLabel)} | ${markdownCell(row.value)} | ${markdownCell(row.owner)} | ${markdownCell(row.location)} | ${markdownCell(row.verification)} |`)
  lines.push('', '## 安装前确认顺序', '',
    '1. 客户项目负责人确认安装身份、产品名称和运营主体。',
    '2. 运维与数据库负责人确认目录、端口、访问地址、MySQL 和 Redis。',
    '3. 在客户受保护环境中注入清单列出的秘密引用，不把秘密值写入配置目录。',
    '4. 仅为本次启用的第三方能力完成账号、回调、白名单和平台侧操作。',
    '5. 依次执行 `config validate`、`config plan`、`config render` 和 `doctor`（或使用 `yhtctl check --profile customer-profile.yaml --secrets secrets.refs.yaml --human` 一键总检），通过后再安装。', '',
    '## 分角色准备与等待周期提示', '',
    '### 1. 客户方提前办理（建议提前 3-7 个工作日）',
    '- **域名解析与 HTTPS 证书**：完成系统 5 个访问域名及 OSS 公/私访问域名的 DNS 解析、TLS 证书与必要的备案审批（若涉及企业主体备案请额外预留审批周期）。',
    '- **微信小程序与微信支付（如启用）**：提前在微信公众平台 / 微信支付商户平台完成主体认证、小程序 AppID、商户号及微信支付公钥/证书下载（平台审核与商户审核通常需 1-3 个工作日）。',
    '- **品牌视觉素材与文案**：确认系统对外名称、运营主体名称及 `assets/` 目录下替换后的真实 Logo/背景素材。', '',
    '### 2. 运维与数据库负责人服务器准备（部署前 1 天内可就绪）',
    '- **宿主机基础软件**：准备目标 Linux（x86_64 + systemd + Nginx）服务器，安装 MySQL 8、Redis 6+、Java 8、Node.js >= 20、Python >= 3.10 及文档转换字体依赖（`yhtctl prepare`）。',
    '- **三个数据库账号与隔离规则**：提前创建运行、迁移、备份专用数据库账号；OSS 私桶（合同）与公桶（公开素材）及对应访问域名必须严格分开。',
    '- **安全注入秘密引用**：在目标服务器受保护环境变量或加密密钥包中注入 `secrets.refs.yaml` 列出的密钥引用键名（不要在任何 YAML 或 Markdown 文件中填写真实密钥值）。',
    '- **一键预检**：执行 `yhtctl check --profile customer-profile.yaml --secrets secrets.refs.yaml --package-root <安装包目录> --human` 一次性排查域名 `/api` 尾缀、OSS 冲突、支付公钥配置与缺失的引用键名。', '',
    '### 3. 第三方平台白名单与上线后核对（系统上线后立即核对）',
    '- **微信小程序白名单与代码审核**：在微信公众平台补充 `request`、`uploadFile`、`downloadFile` 与业务域名白名单（只填纯域名，不带 `/api`），再使用微信开发者工具上传打包产物并提交审核（微信审核一般需数小时至 1-2 个工作日）。',
    '- **公私存储与端侧入口实测**：分别验证官网公开素材可访问、私有合同预览需鉴权下载，且管理后台、PC 端、H5 端登录和签署流程正常。',
    '- **商业正式授权核验（如为商业版）**：完成 `license activate` 与 `license refresh` 后执行 `yhtctl verify --profile customer-profile.yaml --secrets secrets.refs.yaml`，确认授权与所有服务健康。', '',
    `统计：共 ${checklist.summary.total} 项；缺失 ${checklist.summary.needs_input} 项；需确认 ${checklist.summary.needs_confirmation} 项；待安全注入 ${checklist.summary.needs_provisioning} 项；第三方操作 ${checklist.summary.external_action} 项；当前关闭 ${checklist.summary.disabled} 项。`, '')
  return lines.join('\n')
}

function walkFiles(root, current = root, output = []) {
  for (const name of readdirSync(current)) {
    const full = path.join(current, name)
    const stat = lstatSync(full)
    if (stat.isDirectory()) walkFiles(root, full, output)
    else if (stat.isFile()) output.push(path.relative(root, full).split(path.sep).join('/'))
  }
  return output
}

export function createConfigurationWorkspace({ outputDir, answers: rawAnswers, templateRoot = path.join(repoRoot, 'deploy', 'customer-profile', 'template'), packageRoot = process.env.YHT_INSTALLER_ROOT }) {
  const answers = normalizedAnswers(rawAnswers)
  const output = assertFreshOutput(outputDir, [repoRoot, packageRoot, templateRoot])
  const template = readYaml(path.join(templateRoot, 'customer-profile.yaml'))
  const profile = profileFromTemplate(template, answers)
  const refs = secretReferences(profile, answers)
  mkdirSync(path.dirname(output), { recursive: true, mode: 0o750 })
  mkdirSync(output, { recursive: false, mode: 0o750 })
  cpSync(path.join(templateRoot, 'assets'), path.join(output, 'assets'), { recursive: true, errorOnExist: true })
  for (const directory of ['certificates', 'generated', 'receipts', 'external-actions']) mkdirSync(path.join(output, directory), { mode: 0o750 })
  if (answers.tlsCertFile) {
    const resolvedCert = path.resolve(answers.tlsCertFile)
    if (!existsSync(resolvedCert)) {
      throw new YhtError(`TLS certificate file was not found: ${resolvedCert}`, {
        code: 'CONFIG_INIT_TLS_CERT_MISSING',
        details: [{ tlsCertFile: resolvedCert }],
      })
    }
    atomicWrite(path.join(output, 'certificates', 'tls-certificate.pem'), readFileSync(resolvedCert, 'utf8'), 0o640)
  }
  atomicWrite(path.join(output, 'customer-profile.yaml'), stringify(profile, { lineWidth: 0 }), 0o640)
  atomicWrite(path.join(output, 'secrets.refs.yaml'), stringify(refs, { lineWidth: 0 }), 0o640)
  const requiredConfigurationChecklist = buildRequiredConfigurationChecklist(profile, refs)
  atomicWrite(path.join(output, 'REQUIRED_CONFIGURATION_CHECKLIST.json'), canonicalJson(requiredConfigurationChecklist), 0o640)
  atomicWrite(path.join(output, 'REQUIRED_CONFIGURATION_CHECKLIST.md'), renderRequiredConfigurationChecklist(requiredConfigurationChecklist), 0o640)
  atomicWrite(path.join(output, 'CONFIGURATION_ORDER.md'), configurationOrder(), 0o640)
  atomicWrite(path.join(output, 'external-actions', 'THIRD_PARTY_ACTIONS.md'), actionChecklist(profile.externalActions), 0o640)
  atomicWrite(path.join(output, 'assets', 'README.md'), '# 品牌素材\n\n请替换为客户确认的真实素材，并记录来源、用途、尺寸和 SHA-256。此目录不得存放密码、密钥、证书或私钥。\n', 0o640)
  atomicWrite(path.join(output, 'certificates', 'README.md'), '# 证书材料\n\n此目录只存放客户确认可随配置使用的公开证书材料。私钥必须通过受保护引用提供，配置生成器不会收集私钥。\n', 0o640)
  const files = walkFiles(output).sort().map((relative) => {
    const content = readFileSync(path.join(output, ...relative.split('/')))
    return { path: relative, bytes: content.length, sha256: sha256(content) }
  })
  const receipt = {
    apiVersion: 'yht.io/v1',
    kind: 'CustomerConfigurationWorkspace',
    customerCode: answers.customerCode,
    environment: answers.environment,
    installProfile: answers.installProfile,
    requiredConfigurationStatus: requiredConfigurationChecklist.status,
    requiredConfigurationSummary: requiredConfigurationChecklist.summary,
    secretValuesCollected: false,
    externalActionsCompleted: false,
    formalLicensePresent: false,
    files,
  }
  atomicWrite(path.join(output, 'CONFIG_WORKSPACE.json'), canonicalJson(receipt), 0o640)
  return { status: 'pass', outputDir: output, ...receipt }
}
