import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readJson, readYaml, sha256Object, YhtError } from './common.mjs'
import { createConfigurationWorkspace } from './config-init.mjs'
import { redactDisplayText } from './human-format.mjs'
import {
  appendInstallerEvent,
  installerSessionDefaults,
  loadInstallerSecrets,
  publicInstallerSession,
  readInstallerSession,
  updateInstallerSession,
} from './installer-session.mjs'
import { doctorChecks, readOsRelease, resolveCommand } from './system.mjs'

const ACTIONS = new Set(['check', 'configure', 'install', 'verify', 'status', 'stop', 'repair', 'backup', 'rollback', 'uninstall'])
const DEFAULT_ADMIN_NAME = '系统管理员'

function bootstrapEnvironment({ enabled, name, phone, password }) {
  const normalizedEnabled = String(enabled || '').trim().toLowerCase()
  const normalizedName = String(name || DEFAULT_ADMIN_NAME).trim()
  const normalizedPhone = String(phone || '').trim()
  const secret = password == null ? '' : String(password)
  if (normalizedEnabled !== 'true') return {}
  if (!normalizedPhone || !secret) {
    throw new YhtError('Initial administrator phone and password must be provided together', { code: 'INSTALLER_BOOTSTRAP_ADMIN_INCOMPLETE' })
  }
  if (!normalizedName) {
    throw new YhtError('Initial administrator name must not be empty', { code: 'INSTALLER_BOOTSTRAP_ADMIN_NAME_INVALID' })
  }
  return {
    BOOTSTRAP_ADMIN_ENABLED: 'true',
    BOOTSTRAP_ADMIN_NAME: normalizedName,
    BOOTSTRAP_ADMIN_PHONE: normalizedPhone,
    BOOTSTRAP_ADMIN_PASSWORD: secret,
  }
}

export function bootstrapEnvironmentForSession(session, secrets) {
  if (session.mode !== 'custom') return {}
  const phone = String(session.config.firstAdminPhone || '').trim()
  const password = Object.hasOwn(secrets, 'first-admin.password') ? String(secrets['first-admin.password']) : ''
  if (!phone && !password) return {}
  return bootstrapEnvironment({
    enabled: 'true',
    name: session.config.firstAdminName,
    phone,
    password,
  })
}

export function bootstrapEnvironmentFromProcess(environment = process.env) {
  const enabled = String(environment.BOOTSTRAP_ADMIN_ENABLED || '').trim().toLowerCase()
  if (enabled !== 'true') return {}
  return bootstrapEnvironment({
    enabled,
    name: environment.BOOTSTRAP_ADMIN_NAME,
    phone: environment.BOOTSTRAP_ADMIN_PHONE,
    password: environment.BOOTSTRAP_ADMIN_PASSWORD,
  })
}

export function decodeProcessOutput(chunk) {
  if (chunk === undefined || chunk === null) return ''
  let text
  if (Buffer.isBuffer(chunk)) {
    let evenNulls = 0
    let oddNulls = 0
    for (let i = 0; i < chunk.length; i++) {
      if (chunk[i] === 0) {
        if (i % 2 === 0) evenNulls++
        else oddNulls++
      }
    }
    const isBomUtf16Le = chunk.length >= 2 && chunk[0] === 0xff && chunk[1] === 0xfe
    const isInterleavedUtf16Le = chunk.length >= 4 && chunk.length % 2 === 0 && oddNulls >= 2 && oddNulls > evenNulls * 2
    text = (isBomUtf16Le || isInterleavedUtf16Le) ? chunk.toString('utf16le') : chunk.toString('utf8')
  } else {
    text = String(chunk)
  }
  return text.replace(/\uFEFF/g, '').replace(/\u0000/g, '')
}

function redactLine(value) {
  return decodeProcessOutput(value)
    .replace(/((?:password|passphrase|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)\s*[=:]\s*)\S+/ig, '$1<redacted>')
    .slice(0, 2000)
}

function toWslPath(value) {
  const normalized = path.resolve(value).replaceAll('\\', '/')
  const match = /^([A-Za-z]):\/(.*)$/.exec(normalized)
  return match ? `/mnt/${match[1].toLowerCase()}/${match[2]}` : normalized
}

function communityInvocation(packageRoot, script, args = []) {
  const scriptPath = path.join(packageRoot, 'deploy', 'community', script)
  if (!existsSync(scriptPath)) throw new YhtError(`Community action is missing: ${script}`, { code: 'INSTALLER_ACTION_MISSING' })
  if (process.platform === 'win32') return { command: 'wsl.exe', args: [...wslDistroArgs(), '--', 'sh', toWslPath(scriptPath), ...args], cwd: packageRoot }
  return { command: 'sh', args: [scriptPath, ...args], cwd: packageRoot }
}

function wslDistroArgs() {
  const distro = String(process.env.YHT_INSTALLER_WSL_DISTRO || '').trim()
  return distro ? ['--distribution', distro] : []
}

function readPackageVersionInfo(packageRoot) {
  const versionPath = packageRoot ? path.join(path.resolve(packageRoot), 'VERSION.json') : ''
  if (!versionPath || !existsSync(versionPath)) {
    return { packageEdition: 'source', packageVersion: null }
  }
  try {
    const info = readJson(versionPath)
    const edition = ['community', 'commercial', 'source'].includes(info?.edition) ? info.edition : 'source'
    const version = info?.version ? String(info.version) : null
    return { packageEdition: edition, packageVersion: version }
  } catch {
    return { packageEdition: 'source', packageVersion: null }
  }
}

function runQuickProbe(command, args, timeout = 4000) {
  try {
    const result = spawnSync(command, args, {
      env: { WSL_UTF8: '1', ...process.env },
      timeout,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return {
      ok: !result.error && result.status === 0,
      status: result.status,
      error: result.error || null,
      stdout: decodeProcessOutput(result.stdout),
      stderr: decodeProcessOutput(result.stderr),
    }
  } catch (error) {
    return { ok: false, status: null, error, stdout: '', stderr: '' }
  }
}

function buildLinuxHostChecks() {
  let report = null
  try {
    report = doctorChecks()
  } catch {
    report = null
  }
  const byId = new Map((report?.checks || []).map((item) => [item.id, item]))
  const osRelease = report?.osRelease || readOsRelease()
  const osId = String(osRelease.id || osRelease.ID || '').toLowerCase()
  const osVersion = String(osRelease.versionId || osRelease.VERSION_ID || '')
  const isUbuntuLts = osId === 'ubuntu' && ['22.04', '24.04'].includes(osVersion)

  const dockerCmd = resolveCommand('docker')
  const dockerProbe = dockerCmd ? runQuickProbe(dockerCmd, ['info', '--format', '{{.ServerVersion}}'], 3000) : { ok: false, stdout: '' }
  const mysqlOk = byId.has('version:mysql') ? byId.get('version:mysql').ok : Boolean(resolveCommand('mysql'))
  const redisOk = byId.has('version:redis') ? byId.get('version:redis').ok : Boolean(resolveCommand('redis-cli'))
  const nginxOk = byId.has('version:nginx') ? byId.get('version:nginx').ok : Boolean(resolveCommand('nginx'))
  const javaOk = byId.has('version:java') ? byId.get('version:java').ok : Boolean(resolveCommand('java'))
  const isRoot = byId.has('root') ? byId.get('root').ok : (typeof process.getuid !== 'function' || process.getuid() === 0)

  const checks = [
    {
      id: 'os',
      label: 'Linux 发行版',
      scope: 'common',
      status: isUbuntuLts ? 'pass' : 'warn',
      summary: isUbuntuLts
        ? `已检测到 Ubuntu ${osVersion}（官方推荐版本）。`
        : `当前为 ${osId || 'linux'} ${osVersion || ''}（正式部署建议 Ubuntu 22.04/24.04 LTS）。`,
      fixHint: isUbuntuLts ? '' : '建议使用 Ubuntu 22.04 或 24.04 LTS 目标服务器以获得最佳脚本兼容性。',
    },
    {
      id: 'arch',
      label: 'CPU 架构',
      scope: 'common',
      status: os.arch() === 'x64' ? 'pass' : 'warn',
      summary: `当前架构为 ${os.arch()}。`,
      fixHint: os.arch() === 'x64' ? '' : '正式安装建议使用 x86_64 (x64) 架构服务器。',
    },
    {
      id: 'docker',
      label: 'Docker Engine 与 Compose',
      scope: 'quick',
      status: dockerProbe.ok ? 'pass' : 'fail',
      summary: dockerProbe.ok
        ? `Docker Engine 运行正常${dockerProbe.stdout.trim() ? `（${dockerProbe.stdout.trim()}）` : ''}。`
        : (dockerCmd ? '已检测到 docker 命令，但当前用户无法连接 Docker Engine。' : '未检测到 Docker Engine。'),
      fixHint: dockerProbe.ok ? '' : '请安装并启动 Docker Engine，并确保当前用户拥有 docker 访问权限（或使用 root）。',
    },
    {
      id: 'root',
      label: '系统管理员权限',
      scope: 'custom',
      status: isRoot ? 'pass' : 'warn',
      summary: isRoot ? '当前具备 root 管理员权限。' : '当前为非 root 用户（生成配置无需 root；正式服务器安装需 root/sudo）。',
      fixHint: isRoot ? '' : '正式执行 install 时请使用 sudo 或 root 账号运行。',
    },
    {
      id: 'mysql',
      label: 'MySQL 8 数据库环境',
      scope: 'custom',
      status: mysqlOk ? 'pass' : 'fail',
      summary: mysqlOk ? 'MySQL 8 环境检测通过。' : '未检测到满足要求的 MySQL 8 客户端/版本。',
      fixHint: mysqlOk ? '' : '正式部署前请安装 MySQL 8.x 及 mysql/mysqldump 客户端工具。',
    },
    {
      id: 'redis',
      label: 'Redis 6+ 缓存环境',
      scope: 'custom',
      status: redisOk ? 'pass' : 'fail',
      summary: redisOk ? 'Redis 6+ 环境检测通过。' : '未检测到满足要求的 Redis 6+ 或 redis-cli。',
      fixHint: redisOk ? '' : '正式部署前请安装并启动 Redis 6+ 及 redis-cli。',
    },
    {
      id: 'nginx',
      label: 'Nginx 反向代理',
      scope: 'custom',
      status: nginxOk ? 'pass' : 'fail',
      summary: nginxOk ? 'Nginx 已安装。' : '未检测到 Nginx。',
      fixHint: nginxOk ? '' : '正式部署前请安装 Nginx（apt install nginx）。',
    },
    {
      id: 'java',
      label: 'Java 8 运行时',
      scope: 'custom',
      status: javaOk ? 'pass' : 'fail',
      summary: javaOk ? 'Java 8 (1.8) 环境检测通过。' : '未检测到 Java 8 (1.8) 运行时。',
      fixHint: javaOk ? '' : '正式部署前请安装 OpenJDK 8（openjdk-8-jre-headless 或同等 JDK 8）。',
    },
  ]

  return { checks, dockerReady: dockerProbe.ok }
}

export function probeInstallerHost({ packageRoot } = {}) {
  const { packageEdition, packageVersion } = readPackageVersionInfo(packageRoot)
  const checks = []
  let recommendedMode = 'custom'

  try {
    const nodeMajor = Number(String(process.versions.node || '0').split('.')[0] || 0)
    const nodeOk = Number.isFinite(nodeMajor) && nodeMajor >= 20
    checks.push({
      id: 'node',
      label: 'Node.js 运行时',
      scope: 'common',
      status: nodeOk ? 'pass' : 'fail',
      summary: nodeOk
        ? `已检测到 Node.js ${process.version}（满足 >= 20 要求）。`
        : `当前 Node.js ${process.version} 版本过低（需 >= 20）。`,
      fixHint: nodeOk ? '' : '请安装 Node.js 20 LTS 或更高版本后重新启动安装向导。',
    })

    if (process.platform === 'win32') {
      const wslStatus = runQuickProbe('wsl.exe', ['--status'], 4000)
      const wslSummaryLine = redactDisplayText(`${wslStatus.stdout}\n${wslStatus.stderr}`)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 2)
        .join('；')
      checks.push({
        id: 'wsl',
        label: 'WSL2 子系统状态',
        scope: 'quick',
        status: wslStatus.ok ? 'pass' : 'fail',
        summary: wslStatus.ok
          ? `WSL2 服务状态正常${wslSummaryLine ? `（${wslSummaryLine}）` : ''}。`
          : `WSL2 尚未就绪或未启用${wslSummaryLine ? `（${wslSummaryLine}）` : ''}。`,
        fixHint: wslStatus.ok
          ? ''
          : '请以管理员身份运行 wsl --install，或在“启用或关闭 Windows 功能”中开启适用于 Linux 的 Windows 子系统与虚拟机平台并重启电脑。',
      })

      const wslList = runQuickProbe('wsl.exe', ['--list', '--quiet'], 4000)
      const distros = wslList.ok
        ? wslList.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
        : []
      const nonDockerDistros = distros.filter((name) => !/docker/i.test(name))
      const ubuntuDistro = nonDockerDistros.find((name) => /ubuntu/i.test(name))
      let ubuntuStatus = 'fail'
      let ubuntuSummary = '尚未检测到可用的 WSL Ubuntu 发行版。'
      let ubuntuFixHint = '请在 PowerShell 中执行 wsl --install -d Ubuntu-22.04 并完成初始用户名设置。'
      if (ubuntuDistro) {
        ubuntuStatus = 'pass'
        ubuntuSummary = `已检测到可用的 WSL Ubuntu 发行版：${ubuntuDistro}。`
        ubuntuFixHint = ''
      } else if (nonDockerDistros.length > 0) {
        ubuntuStatus = 'warn'
        ubuntuSummary = `未检测到 Ubuntu 发行版（当前已安装：${nonDockerDistros.join('、')}），本机快速体验在 Ubuntu 22.04/24.04 下兼容性最佳。`
        ubuntuFixHint = '建议运行 wsl --install -d Ubuntu-22.04 安装 Ubuntu 发行版，或通过环境变量 YHT_INSTALLER_WSL_DISTRO 指定现有发行版。'
      } else if (distros.length > 0) {
        ubuntuSummary = `仅检测到 Docker 内部发行版（${distros.join('、')}），缺少用于运行快速体验的 WSL Ubuntu 发行版。`
      }
      checks.push({
        id: 'ubuntu',
        label: 'WSL Ubuntu 发行版',
        scope: 'quick',
        status: ubuntuStatus,
        summary: ubuntuSummary,
        fixHint: ubuntuFixHint,
      })

      const programFilesDirs = [
        process.env.ProgramFiles,
        process.env.ProgramW6432,
        'C:\\Program Files',
      ].filter(Boolean)
      const dockerDesktopExists = programFilesDirs.some((dir) => existsSync(path.join(dir, 'Docker', 'Docker', 'Docker Desktop.exe')))
      checks.push({
        id: 'docker-desktop',
        label: 'Docker Desktop 桌面端',
        scope: 'quick',
        status: dockerDesktopExists ? 'pass' : 'fail',
        summary: dockerDesktopExists
          ? '已检测到 Docker Desktop 可执行程序（开始安装前请确认 Docker Desktop 已启动并开启 WSL 2 集成）。'
          : '未在默认目录检测到 Docker Desktop。',
        fixHint: dockerDesktopExists
          ? ''
          : '请安装并启动 Docker Desktop for Windows，并在 Settings -> Resources -> WSL Integration 中勾选启用 Ubuntu。',
      })

      checks.push({
        id: 'windows-target-advisory',
        label: '正式服务器安装目标提示',
        scope: 'custom',
        status: 'warn',
        summary: 'Windows 本机安装器可生成与校验正式配置工作区和交接清单，而正式服务器安装（install）建议在 Ubuntu 22.04/24.04 目标机执行。',
        fixHint: '可先在本机完成 5 步配置生成与校验，再将配置工作区与安装包上传至 Ubuntu 22.04/24.04 服务器执行正式部署。',
      })

      const quickReady = wslStatus.ok && ubuntuStatus === 'pass' && dockerDesktopExists
      recommendedMode = (quickReady || packageEdition === 'community') ? 'quick' : 'custom'
    } else if (process.platform === 'linux') {
      const linux = buildLinuxHostChecks()
      checks.push(...linux.checks)
      recommendedMode = (packageEdition === 'community' || (linux.dockerReady && packageEdition !== 'commercial')) ? 'quick' : 'custom'
    } else {
      checks.push({
        id: 'platform-advisory',
        label: '当前宿主机平台提示',
        scope: 'custom',
        status: 'warn',
        summary: `当前操作系统为 ${process.platform}，可在本机生成与校验正式配置工作区，正式服务器安装请在 Ubuntu Linux 目标机执行。`,
        fixHint: '完成配置生成与清单核验后，请在 Ubuntu 22.04/24.04 目标服务器执行正式部署。',
      })
      recommendedMode = 'custom'
    }
  } catch {
    recommendedMode = packageEdition === 'community' ? 'quick' : 'custom'
  }

  return {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    packageEdition,
    packageVersion,
    recommendedMode,
    checks,
  }
}

function yhtctlInvocation(session, command, extra = []) {
  const bin = path.join(session.packageRoot, 'tools', 'yhtctl', 'bin', 'yhtctl.mjs')
  if (!existsSync(bin)) throw new YhtError('Packaged yhtctl entry was not found', { code: 'YHTCTL_ENTRY_MISSING' })
  if (command === 'check' && !session.config.workspaceRoot) {
    return { command: process.execPath, args: [bin, 'doctor', '--json', ...extra], cwd: session.packageRoot }
  }
  const workspace = path.resolve(session.config.workspaceRoot || path.join(installerSessionDefaults.stateRoot(), 'workspaces', session.id))
  const common = [
    '--profile', path.join(workspace, 'customer-profile.yaml'),
    '--secrets', path.join(workspace, 'secrets.refs.yaml'),
  ]
  const commandArgs = {
    check: ['doctor', ...common],
    install: ['install', ...common, '--package-root', session.packageRoot, '--yes'],
    verify: ['verify', ...common],
    status: ['status', ...common],
    backup: ['backup', ...common, '--reason', 'installer-session'],
    rollback: ['rollback', ...common, '--receipt', session.config.rollbackReceipt || '', '--yes'],
    repair: ['config', 'update', ...common, '--package-root', session.packageRoot, '--yes'],
  }
  if (!commandArgs[command]) throw new YhtError(`Custom mode does not implement ${command}`, { code: 'INSTALLER_ACTION_UNSUPPORTED' })
  if (command === 'rollback' && !session.config.rollbackReceipt) throw new YhtError('Select a rollback receipt before rollback', { code: 'ROLLBACK_RECEIPT_REQUIRED' })
  if (session.config.activationDir && ['install', 'verify', 'status'].includes(command)) {
    commandArgs[command].push('--activation-dir', path.resolve(session.config.activationDir))
  }
  if (session.config.rootPrefix) commandArgs[command].push('--root-prefix', path.resolve(session.config.rootPrefix))
  return { command: process.execPath, args: [bin, ...commandArgs[command], ...extra], cwd: session.packageRoot }
}

function environmentForSession(root, session) {
  const secrets = loadInstallerSecrets({ root, id: session.id })
  const env = { ...process.env }
  const workspace = session.config.workspaceRoot
  if (workspace && existsSync(path.join(workspace, 'secrets.refs.yaml'))) {
    const refs = readYaml(path.join(workspace, 'secrets.refs.yaml'))
    for (const [id, descriptor] of Object.entries(refs.refs || {})) {
      if (descriptor.provider === 'env' && descriptor.key && Object.hasOwn(secrets, id)) env[descriptor.key] = String(secrets[id])
    }
  }
  Object.assign(env, bootstrapEnvironmentForSession(session, secrets))
  return env
}

export function completionEntriesForSession(session) {
  if (session.mode !== 'custom') return [
    { id: 'pc', label: '用户端', url: 'http://localhost:18080' },
    { id: 'admin', label: '管理端', url: 'http://localhost:18081' },
    { id: 'h5', label: 'H5', url: 'http://localhost:18082' },
    { id: 'website', label: '官网', url: 'http://localhost:13001' },
    { id: 'api', label: 'API', url: 'http://localhost:18763' },
  ]
  const workspace = path.resolve(session.config.workspaceRoot || '')
  const profilePath = path.join(workspace, 'customer-profile.yaml')
  if (!existsSync(profilePath)) throw new YhtError('Custom installer profile is missing', { code: 'INSTALLER_PROFILE_MISSING' })
  const endpoints = readYaml(profilePath).deployment?.endpoints || {}
  const entries = [
    { id: 'pc', label: '用户端', url: endpoints.userBaseUrl },
    { id: 'admin', label: '管理端', url: endpoints.manageBaseUrl },
    { id: 'h5', label: 'H5', url: endpoints.h5BaseUrl },
    { id: 'website', label: '官网', url: endpoints.websiteBaseUrl },
    { id: 'api', label: 'API', url: endpoints.apiBaseUrl },
  ]
  if (entries.some((entry) => !entry.url)) {
    throw new YhtError('Custom installer profile endpoints are incomplete', { code: 'INSTALLER_PROFILE_ENDPOINTS_INCOMPLETE' })
  }
  return entries
}

function runStreaming(invocation, { env, onLine }) {
  const spawnEnv = invocation.command === 'wsl.exe' ? { WSL_UTF8: '1', ...env } : env
  return new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.args, {
      cwd: invocation.cwd,
      env: spawnEnv,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    const collect = (stream, target) => {
      stream.on('data', (chunk) => {
        const text = decodeProcessOutput(chunk)
        if (target === 'stdout') stdout += text
        else stderr += text
        for (const line of text.split(/\r?\n/).filter(Boolean)) onLine(redactLine(line), target)
      })
    }
    collect(child.stdout, 'stdout')
    collect(child.stderr, 'stderr')
    child.once('error', reject)
    child.once('close', (code) => resolve({ code, stdout: redactLine(stdout), stderr: redactLine(stderr) }))
  })
}

function buildConfigurationAnswers(session) {
  const { packageEdition } = readPackageVersionInfo(session.packageRoot)
  const config = session.config || {}
  const defaultInstallProfile = packageEdition === 'commercial' ? 'commercial' : 'community'
  return {
    environment: config.environment || 'staging',
    installProfile: config.installProfile || defaultInstallProfile,
    controlPlaneUrl: config.controlPlaneUrl || 'https://smart.yi-types.com',
    customerCode: config.customerCode || 'yihetong-local',
    projectName: config.projectName || '一合通',
    companyName: config.companyName || '一合通',
    owner: config.owner || 'local-operator',
    baseDomain: config.baseDomain || 'localhost',
    domainMode: config.domainMode || 'single',
    storageMode: config.storageMode || 'local',
    tlsCertFile: config.tlsCertFile || '',
    commercialInstanceId: config.commercialInstanceId || '',
    firstAdminPhone: config.firstAdminPhone || '',
    firstAdminName: config.firstAdminName || '',
    provider: config.provider || 'generic-linux',
    region: config.region,
    instanceId: config.instanceId,
    targetId: config.targetId,
    workbenchProfile: config.workbenchProfile,
    databaseHost: config.databaseHost,
    databasePort: config.databasePort,
    databaseName: config.databaseName,
    databaseUsername: config.databaseUsername,
    databaseMigrationUsername: config.databaseMigrationUsername,
    databaseBackupUsername: config.databaseBackupUsername,
    databaseTlsMode: config.databaseTlsMode,
    redisHost: config.redisHost,
    redisPort: config.redisPort,
    redisUserDatabase: config.redisUserDatabase,
    redisDefaultDatabase: config.redisDefaultDatabase,
    storageCredentialMode: config.storageCredentialMode || undefined,
    storageRegion: config.storageRegion,
    privateBucket: config.privateBucket,
    assetsBucket: config.assetsBucket,
    ramRoleName: config.ramRoleName,
    miniProgramEnabled: config.miniProgramEnabled,
    miniAppId: config.miniAppId,
    ...(config.profileRevision !== undefined ? { profileRevision: config.profileRevision } : {}),
  }
}

function uniqueAutoWorkspaceDir(root, session) {
  const baseRoot = path.resolve(root || installerSessionDefaults.stateRoot())
  const workspacesDir = path.join(baseRoot, 'workspaces')
  const stamp = Date.now()
  let candidate = path.join(workspacesDir, `${session.id}-${stamp}`)
  let suffix = 1
  while (existsSync(candidate)) {
    candidate = path.join(workspacesDir, `${session.id}-${stamp}-${suffix}`)
    suffix += 1
  }
  return candidate
}

function configureSession(root, session) {
  const answers = buildConfigurationAnswers(session)
  const configHash = sha256Object(answers)
  const existingRoot = session.config?.workspaceRoot ? path.resolve(String(session.config.workspaceRoot)) : ''
  const existingExists = Boolean(existingRoot && existsSync(existingRoot))
  const templateCandidate = path.join(session.packageRoot, 'deploy', 'customer-profile', 'template')
  const templateRoot = existsSync(path.join(templateCandidate, 'customer-profile.yaml')) ? templateCandidate : undefined

  let workspaceRoot = existingRoot
  let workspaceAutoGenerated = Boolean(session.config?.workspaceAutoGenerated)
  let shouldGenerate = false

  if (!existingRoot) {
    workspaceRoot = uniqueAutoWorkspaceDir(root, session)
    workspaceAutoGenerated = true
    shouldGenerate = true
  } else if (!existingExists) {
    shouldGenerate = true
  } else {
    const hasProfile = existsSync(path.join(existingRoot, 'customer-profile.yaml'))
    if (workspaceAutoGenerated) {
      if (!hasProfile || session.config?.workspaceConfigHash !== configHash) {
        workspaceRoot = uniqueAutoWorkspaceDir(root, session)
        shouldGenerate = true
      }
    } else if (!hasProfile || (session.config?.workspaceConfigHash && session.config.workspaceConfigHash !== configHash)) {
      workspaceRoot = uniqueAutoWorkspaceDir(root, session)
      workspaceAutoGenerated = true
      shouldGenerate = true
    }
  }

  if (shouldGenerate) {
    createConfigurationWorkspace({
      outputDir: workspaceRoot,
      packageRoot: session.packageRoot,
      ...(templateRoot ? { templateRoot } : {}),
      answers,
    })
  }

  const hasChecklist = existsSync(path.join(workspaceRoot, 'REQUIRED_CONFIGURATION_CHECKLIST.md'))
  const hasHandoff = existsSync(path.join(workspaceRoot, 'generated', 'CUSTOMER_ONBOARDING_HANDOFF.md'))

  updateInstallerSession({
    root,
    id: session.id,
    patch: {
      phase: 'confirmation',
      status: 'configured',
      lastError: null,
      config: {
        ...session.config,
        workspaceRoot,
        workspaceAutoGenerated,
        workspaceConfigHash: configHash,
        hasChecklist,
        hasHandoff,
      },
    },
  })
  appendInstallerEvent({ root, id: session.id, stage: 'configure', status: 'pass', message: '非秘密配置工作区已生成并进入确认阶段。' })
  return publicInstallerSession({ root, id: session.id })
}

function invocationFor(session, action) {
  if (session.mode === 'custom') return yhtctlInvocation(session, action)
  const commands = {
    check: ['runtime-guard.sh'],
    install: ['start.sh'],
    verify: ['verify.sh'],
    status: ['verify.sh'],
    stop: ['stop.sh'],
    repair: ['start.sh'],
    backup: ['backup.sh'],
    rollback: ['rollback.sh', session.config.communityBackup ? [session.config.communityBackup, '--yes'] : []],
    uninstall: ['uninstall.sh', ['--yes']],
  }
  const selected = commands[action]
  if (!selected) throw new YhtError(`Quick mode does not implement ${action}`, { code: 'INSTALLER_ACTION_UNSUPPORTED' })
  const [script, args = []] = selected
  if (action === 'rollback' && !session.config.communityBackup) throw new YhtError('Select a community backup before rollback', { code: 'ROLLBACK_BACKUP_REQUIRED' })
  if (action === 'check') {
    const guard = path.join(session.packageRoot, 'deploy', 'community', 'runtime-guard.sh')
    const source = process.platform === 'win32' ? toWslPath(guard) : guard
    if (process.platform === 'win32') return { command: 'wsl.exe', args: [...wslDistroArgs(), '--', 'sh', '-c', `. '${source}'; require_supported_runtime`], cwd: session.packageRoot }
    return { command: 'sh', args: ['-c', `. '${source}'; require_supported_runtime`], cwd: session.packageRoot }
  }
  return communityInvocation(session.packageRoot, script, args)
}

export async function runInstallerAction({ root, id, action, dryRun = false }) {
  if (!ACTIONS.has(action)) throw new YhtError('Unknown installer action', { code: 'INSTALLER_ACTION_INVALID' })
  let session = readInstallerSession({ root, id })
  if (action === 'configure') return configureSession(root, session)
  const needsAutoConfigure = session.mode === 'custom' && action === 'install' && (
    !session.config.workspaceRoot
    || (Boolean(session.config.workspaceConfigHash) && session.config.workspaceConfigHash !== sha256Object(buildConfigurationAnswers(session)))
  )
  if (needsAutoConfigure) {
    configureSession(root, session)
    session = readInstallerSession({ root, id })
  }
  if (session.mode === 'custom' && !session.config.workspaceRoot && action !== 'check') {
    throw new YhtError('Run configure before custom installation actions', { code: 'INSTALLER_CONFIG_REQUIRED' })
  }
  const invocation = invocationFor(session, action)
  appendInstallerEvent({ root, id, stage: action, status: 'running', message: `正在执行：${action}` })
  updateInstallerSession({ root, id, patch: { status: 'running', phase: action, lastAction: action, lastError: null } })
  if (dryRun) {
    appendInstallerEvent({ root, id, stage: action, status: 'pass', message: '结构化演练完成；未改变运行环境。', details: { command: invocation.command, argumentCount: invocation.args.length } })
    updateInstallerSession({ root, id, patch: { status: 'dry_run_pass' } })
    return publicInstallerSession({ root, id })
  }
  let streamedLines = 0
  const result = await runStreaming(invocation, {
    env: environmentForSession(root, session),
    onLine: (line, channel) => {
      streamedLines += 1
      appendInstallerEvent({ root, id, stage: action, status: 'progress', message: line, details: { channel } })
    },
  })
  if (result.code !== 0) {
    const error = { code: 'INSTALLER_ACTION_FAILED', action, exitCode: result.code, message: result.stderr || result.stdout || `${action} failed` }
    const failEventMessage = streamedLines > 0
      ? `${action} 执行未通过（退出码 ${result.code}），请查看错误提示或逐行日志。`
      : error.message
    appendInstallerEvent({ root, id, stage: action, status: 'fail', message: failEventMessage, code: error.code })
    updateInstallerSession({ root, id, patch: { status: 'failed', lastError: error } })
    throw new YhtError(error.message, { code: error.code, details: [{ action, exitCode: result.code }] })
  }
  let maintenancePatch = {}
  if (action === 'backup') {
    if (session.mode === 'quick') {
      const backup = /directory=([^\r\n]+)/.exec(result.stdout)?.[1]?.trim()
      if (backup) maintenancePatch = { config: { ...session.config, communityBackup: backup } }
    } else {
      try {
        const backup = JSON.parse(result.stdout)
        if (backup.receiptPath) maintenancePatch = { config: { ...session.config, rollbackReceipt: backup.receiptPath } }
      } catch { /* the backup command already passed; absence of structured output only disables one-click rollback */ }
    }
  }
  const entries = action === 'install' || action === 'verify' ? completionEntriesForSession(session) : session.entries
  appendInstallerEvent({ root, id, stage: action, status: 'pass', message: `${action} 已完成。` })
  updateInstallerSession({ root, id, patch: { status: 'pass', entries, lastError: null, phase: action === 'install' || action === 'verify' ? 'complete' : action, ...maintenancePatch } })
  return publicInstallerSession({ root, id })
}

export const installerActions = [...ACTIONS]
