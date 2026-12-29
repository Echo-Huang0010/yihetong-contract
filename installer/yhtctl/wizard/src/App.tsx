import { useEffect, useMemo, useState, type ComponentType } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Database,
  ExternalLink,
  FileText,
  KeyRound,
  LoaderCircle,
  MonitorCog,
  Network,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Wrench,
  X,
} from 'lucide-react'
import { Button } from './components/ui/button'
import { Field } from './components/ui/field'
import { Input } from './components/ui/input'
import { Select } from './components/ui/select'

type InstallMode = 'quick' | 'custom'
type EnvironmentKind = 'staging' | 'production'
type InstallProfileKind = 'community' | 'commercial'
type StorageCredentialMode = 'disabled' | 'secret-ref' | 'ram-role'
type HostProvider = 'generic-linux' | 'aliyun-ecs'

type HumanHint = {
  title?: string
  plainMessage?: string
  nextStep?: string
}

type UiError = {
  message: string
  code?: string
  humanHint?: HumanHint
}

type PreflightCheck = {
  id: string
  label: string
  scope: 'common' | 'quick' | 'custom'
  status: 'pass' | 'warn' | 'fail'
  summary: string
  fixHint?: string
}

type RecentSessionSummary = {
  id: string
  mode: InstallMode
  status: string
  phase: string
  createdAt: string
  updatedAt: string
  projectName?: string
  companyName?: string
  baseDomain?: string
  environment?: string
  installProfile?: string
  hasBackup?: boolean
  entries?: Array<{ id: string; label: string; url: string }>
}

type PreflightResponse = {
  status: string
  platform: string
  arch: string
  nodeVersion: string
  packageEdition: string
  packageVersion: string
  recommendedMode: InstallMode
  checks: PreflightCheck[]
  recentSessions: RecentSessionSummary[]
}

type ChecklistResponse = {
  workspaceRoot: string
  checklistMarkdown: string
  handoffMarkdown?: string
}

type InstallerEvent = {
  sequence: number
  at: string
  stage: string
  status: string
  message: string
  code?: string
}

type WizardConfig = {
  environment: EnvironmentKind
  installProfile: InstallProfileKind
  customerCode: string
  projectName: string
  companyName: string
  owner: string
  baseDomain: string
  provider: HostProvider
  region: string
  instanceId: string
  targetId: string
  controlPlaneUrl: string
  databaseHost: string
  databasePort: string
  databaseName: string
  databaseUsername: string
  redisHost: string
  redisPort: string
  storageCredentialMode: StorageCredentialMode
  storageRegion: string
  privateBucket: string
  assetsBucket: string
  ramRoleName: string
  firstAdminPhone: string
  thirdPartyEnabled: boolean
  miniProgramEnabled: boolean
  miniAppId: string
}

type InstallerSession = {
  id: string
  status: string
  phase: string
  mode: InstallMode
  sessionFingerprint: string
  secretState: { configured: boolean; names: string[] }
  entries: Array<{ id: string; label: string; url: string }>
  config?: Partial<WizardConfig> & {
    communityBackup?: string
    rollbackReceipt?: string
    workspaceRoot?: string
    hasChecklist?: boolean
    hasHandoff?: boolean
  }
  events: InstallerEvent[]
  lastError?: { message: string } | null
}

type SecretsFormState = {
  'first-admin.password': string
  'database.password': string
  'database.migration-password': string
  'database.backup-password': string
  'redis.user.password': string
  'redis.default.password': string
  'storage.access-key-id': string
  'storage.access-key-secret': string
  'mini-program.app-secret': string
}

type StepId =
  | 'preflight'
  | 'quick-entries'
  | 'quick-execute'
  | 'identity'
  | 'infra'
  | 'secrets'
  | 'confirm'

type StepDefinition = {
  id: StepId
  label: string
  icon: ComponentType<{ 'aria-hidden'?: boolean | 'true' | 'false' }>
}

type ConfigBlocker = {
  id: string
  stepId: StepId
  stepIndex: number
  stepLabel: string
  message: string
}

class WizardRequestError extends Error {
  code?: string
  humanHint?: HumanHint

  constructor(message: string, options?: { code?: string; humanHint?: HumanHint }) {
    super(message)
    this.name = 'WizardRequestError'
    this.code = options?.code
    this.humanHint = options?.humanHint
  }
}

const QUICK_STEPS: StepDefinition[] = [
  { id: 'preflight', label: '场景与环境自检', icon: MonitorCog },
  { id: 'quick-entries', label: '确认本地体验入口', icon: Network },
  { id: 'quick-execute', label: '一键安装与验证', icon: ShieldCheck },
]

const CUSTOM_STEPS: StepDefinition[] = [
  { id: 'preflight', label: '场景与环境自检', icon: MonitorCog },
  { id: 'identity', label: '域名、主机与品牌主体', icon: Network },
  { id: 'infra', label: '数据库、Redis 与对象存储', icon: Database },
  { id: 'secrets', label: '初始管理员与受保护凭据', icon: KeyRound },
  { id: 'confirm', label: '核对配置与执行部署', icon: ShieldCheck },
]

const QUICK_ENTRIES = [
  { id: 'pc', label: '用户端', url: 'http://localhost:18080' },
  { id: 'admin', label: '管理端', url: 'http://localhost:18081' },
  { id: 'h5', label: 'H5 移动端', url: 'http://localhost:18082' },
  { id: 'website', label: '品牌官网', url: 'http://localhost:13001' },
  { id: 'api', label: '后端 API', url: 'http://localhost:18763' },
]

const initialConfig: WizardConfig = {
  environment: 'staging',
  installProfile: 'community',
  customerCode: 'yihetong-local',
  projectName: '一合通',
  companyName: '一合通',
  owner: 'local-operator',
  baseDomain: 'localhost',
  provider: 'generic-linux',
  region: '',
  instanceId: '',
  targetId: '',
  controlPlaneUrl: 'https://smart.yi-types.com',
  databaseHost: '127.0.0.1',
  databasePort: '3306',
  databaseName: 'esign',
  databaseUsername: 'esign',
  redisHost: '127.0.0.1',
  redisPort: '6379',
  storageCredentialMode: 'disabled',
  storageRegion: '',
  privateBucket: '',
  assetsBucket: '',
  ramRoleName: '',
  firstAdminPhone: '',
  thirdPartyEnabled: false,
  miniProgramEnabled: false,
  miniAppId: '',
}

const initialSecrets: SecretsFormState = {
  'first-admin.password': '',
  'database.password': '',
  'database.migration-password': '',
  'database.backup-password': '',
  'redis.user.password': '',
  'redis.default.password': '',
  'storage.access-key-id': '',
  'storage.access-key-secret': '',
  'mini-program.app-secret': '',
}

const CUSTOMER_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{2,31}$/
const MINI_APP_ID_PATTERN = /^wx[A-Za-z0-9]{16}$/

function tokenFromLocation() {
  return new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') || ''
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      'x-yht-installer-token': tokenFromLocation(),
      ...(init.headers || {}),
    },
  })
  let body: (T & { message?: string; code?: string; humanHint?: HumanHint }) | null = null
  try {
    body = await response.json()
  } catch {
    if (!response.ok) throw new WizardRequestError(`请求失败（HTTP ${response.status}）`)
    throw new WizardRequestError('安装器返回了无法解析的响应')
  }
  if (!response.ok) {
    throw new WizardRequestError(body?.message || body?.code || '请求失败', {
      code: typeof body?.code === 'string' ? body.code : undefined,
      humanHint: body?.humanHint && typeof body.humanHint === 'object' ? body.humanHint : undefined,
    })
  }
  return body as T
}

function stepsForMode(mode: InstallMode): StepDefinition[] {
  return mode === 'quick' ? QUICK_STEPS : CUSTOM_STEPS
}

function hasInvalidBaseDomain(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  return trimmed.includes('://') || trimmed.includes('/') || /\/api$/i.test(trimmed) || /\s/.test(trimmed)
}

function isValidPort(value: string): boolean {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) return false
  const port = Number(trimmed)
  return Number.isInteger(port) && port >= 1 && port <= 65535
}

function normalizeErrorText(text?: string): string {
  return (text || '').trim().replace(/\s+/g, ' ')
}

function formatSessionStatus(status?: string): string {
  if (status === 'pass') return '已通过'
  if (status === 'failed') return '需处理'
  if (status === 'configured') return '已生成配置'
  if (status === 'running') return '执行中'
  if (status === 'dry_run_pass') return '演练通过'
  if (status === 'created') return '已创建'
  return status || '待开始'
}

function formatEdition(edition?: string): string {
  if (edition === 'commercial') return '商业版'
  if (edition === 'community') return '社区版'
  if (edition === 'source') return '源码环境'
  return ''
}

function formatPlatform(platform?: string, arch?: string): string {
  const osLabel = platform === 'win32' ? 'Windows' : platform === 'linux' ? 'Linux' : platform || '本机'
  return arch ? `${osLabel} / ${arch}` : osLabel
}

function configFromSession(loadedCfg: InstallerSession['config']): WizardConfig {
  const cfg = loadedCfg || {}
  const str = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback)
  return {
    environment: cfg.environment === 'production' ? 'production' : 'staging',
    installProfile: cfg.installProfile === 'commercial' ? 'commercial' : 'community',
    customerCode: str(cfg.customerCode, initialConfig.customerCode),
    projectName: str(cfg.projectName, initialConfig.projectName),
    companyName: str(cfg.companyName, initialConfig.companyName),
    owner: str(cfg.owner, initialConfig.owner),
    baseDomain: str(cfg.baseDomain, initialConfig.baseDomain),
    provider: cfg.provider === 'aliyun-ecs' ? 'aliyun-ecs' : 'generic-linux',
    region: str(cfg.region, ''),
    instanceId: str(cfg.instanceId, ''),
    targetId: str(cfg.targetId, ''),
    controlPlaneUrl: str(cfg.controlPlaneUrl, initialConfig.controlPlaneUrl),
    databaseHost: str(cfg.databaseHost, initialConfig.databaseHost),
    databasePort: String(cfg.databasePort || initialConfig.databasePort),
    databaseName: str(cfg.databaseName, initialConfig.databaseName),
    databaseUsername: str(cfg.databaseUsername, initialConfig.databaseUsername),
    redisHost: str(cfg.redisHost, initialConfig.redisHost),
    redisPort: String(cfg.redisPort || initialConfig.redisPort),
    storageCredentialMode:
      cfg.storageCredentialMode === 'secret-ref' || cfg.storageCredentialMode === 'ram-role'
        ? cfg.storageCredentialMode
        : 'disabled',
    storageRegion: str(cfg.storageRegion, ''),
    privateBucket: str(cfg.privateBucket, ''),
    assetsBucket: str(cfg.assetsBucket, ''),
    ramRoleName: str(cfg.ramRoleName, ''),
    firstAdminPhone: str(cfg.firstAdminPhone, ''),
    thirdPartyEnabled: Boolean(cfg.thirdPartyEnabled),
    miniProgramEnabled: Boolean(cfg.miniProgramEnabled),
    miniAppId: str(cfg.miniAppId, ''),
  }
}

function buildSessionConfigPayload(mode: InstallMode, config: WizardConfig) {
  if (mode === 'quick') {
    return {
      ...config,
      environment: 'staging' as const,
      installProfile: 'community' as const,
      baseDomain: 'localhost',
      miniProgramEnabled: false,
    }
  }
  return {
    ...config,
    customerCode: config.customerCode.trim(),
    projectName: config.projectName.trim(),
    companyName: config.companyName.trim(),
    owner: config.owner.trim(),
    baseDomain: config.baseDomain.trim(),
    region: config.region.trim(),
    instanceId: config.instanceId.trim(),
    targetId: config.targetId.trim(),
    controlPlaneUrl: config.controlPlaneUrl.trim(),
    databaseHost: config.databaseHost.trim(),
    databasePort: config.databasePort.trim(),
    databaseName: config.databaseName.trim(),
    databaseUsername: config.databaseUsername.trim(),
    redisHost: config.redisHost.trim(),
    redisPort: config.redisPort.trim(),
    storageRegion: config.storageRegion.trim(),
    privateBucket: config.privateBucket.trim(),
    assetsBucket: config.assetsBucket.trim(),
    ramRoleName: config.ramRoleName.trim(),
    firstAdminPhone: config.firstAdminPhone.trim(),
    miniProgramEnabled: Boolean(config.thirdPartyEnabled && config.miniProgramEnabled),
    miniAppId: config.miniAppId.trim(),
  }
}

function validateCustomConfig(
  config: WizardConfig,
  secrets: SecretsFormState,
  session: InstallerSession | null,
): ConfigBlocker[] {
  const blockers: ConfigBlocker[] = []
  const add = (id: string, stepId: StepId, message: string) => {
    const stepIndex = CUSTOM_STEPS.findIndex((item) => item.id === stepId)
    const stepLabel = CUSTOM_STEPS[stepIndex]?.label || ''
    blockers.push({ id, stepId, stepIndex, stepLabel, message })
  }

  const domain = config.baseDomain.trim()
  if (!domain) {
    add('baseDomain-empty', 'identity', '请填写基础域名（例如 example.com）。')
  } else if (hasInvalidBaseDomain(domain)) {
    add('baseDomain-format', 'identity', '基础域名只能填纯域名（如 example.com），不能包含 https://、http://、斜杠或 /api。')
  }

  if (!CUSTOMER_CODE_PATTERN.test(config.customerCode.trim())) {
    add('customerCode', 'identity', '客户代码须为 3~32 位小写字母、数字或连字符，且以字母或数字开头。')
  }
  if (!config.companyName.trim()) {
    add('companyName', 'identity', '请填写运营主体名称。')
  }
  if (!config.projectName.trim()) {
    add('projectName', 'identity', '请填写项目 / 产品名称。')
  }
  if (!config.owner.trim()) {
    add('owner', 'identity', '请填写配置负责人。')
  }

  if (config.environment === 'production') {
    if (!config.region.trim()) {
      add('region', 'identity', '正式生产环境请填写部署地域（如 cn-hangzhou）。')
    }
    if (!config.instanceId.trim()) {
      add('instanceId', 'identity', '正式生产环境请填写生产主机实例 ID。')
    }
    if (!config.targetId.trim()) {
      add('targetId', 'identity', '正式生产环境请填写目标环境标识。')
    }
  }

  if (config.installProfile === 'commercial') {
    const cp = config.controlPlaneUrl.trim()
    if (!cp || !/^https?:\/\//i.test(cp)) {
      add('controlPlaneUrl', 'identity', '商业正式版请填写有效的商业授权控制面地址（需以 https:// 或 http:// 开头）。')
    }
  }

  if (!config.databaseHost.trim()) {
    add('databaseHost', 'infra', '请填写 MySQL 地址。')
  }
  if (!isValidPort(config.databasePort)) {
    add('databasePort', 'infra', 'MySQL 端口须为 1~65535 的整数。')
  }
  if (!config.databaseName.trim()) {
    add('databaseName', 'infra', '请填写数据库名称。')
  }
  if (!config.databaseUsername.trim()) {
    add('databaseUsername', 'infra', '请填写业务数据库账号。')
  }
  if (!config.redisHost.trim()) {
    add('redisHost', 'infra', '请填写 Redis 地址。')
  }
  if (!isValidPort(config.redisPort)) {
    add('redisPort', 'infra', 'Redis 端口须为 1~65535 的整数。')
  }

  if (config.environment === 'production') {
    if (!config.storageRegion.trim()) {
      add('storageRegion', 'infra', '正式生产环境请填写 OSS 地域（如 oss-cn-hangzhou）。')
    }
    if (!config.privateBucket.trim()) {
      add('privateBucket', 'infra', '正式生产环境请填写合同私有桶名称。')
    }
    if (!config.assetsBucket.trim()) {
      add('assetsBucket', 'infra', '正式生产环境请填写公开素材桶名称。')
    }
  }

  if (
    (config.storageCredentialMode !== 'disabled' || config.environment === 'production') &&
    config.privateBucket.trim() &&
    config.assetsBucket.trim() &&
    config.privateBucket.trim() === config.assetsBucket.trim()
  ) {
    add('bucket-conflict', 'infra', '合同私有桶与公开素材桶不能使用同一个存储桶名称，请分别指定。')
  }

  if (config.storageCredentialMode === 'ram-role' && !config.ramRoleName.trim()) {
    add('ramRoleName', 'infra', '已选择阿里云 ECS 实例 RAM 角色授权，请填写 RAM 角色名称。')
  }

  if (config.thirdPartyEnabled && config.miniProgramEnabled && !MINI_APP_ID_PATTERN.test(config.miniAppId.trim())) {
    add('miniAppId', 'secrets', '已启用微信小程序入口，请填写 18 位 wx 开头的小程序 AppID。')
  }

  const hasPhone = config.firstAdminPhone.trim().length > 0
  const hasSavedAdminPwd = Boolean(session?.secretState?.names?.includes('first-admin.password'))
  const hasTypedAdminPwd = secrets['first-admin.password'].length > 0
  if (hasPhone && !hasTypedAdminPwd && !hasSavedAdminPwd) {
    add('admin-pair-pwd', 'secrets', '已填写初始管理员手机号，请同步设置管理员初始密码（或清空手机号稍后创建）。')
  }
  if (!hasPhone && hasTypedAdminPwd) {
    add('admin-pair-phone', 'secrets', '已填写管理员初始密码，请同步填写初始管理员手机号。')
  }

  return blockers
}

function ProgressStatus({ event, active = false }: { event: InstallerEvent; active?: boolean }) {
  if (event.status === 'pass') return <Check aria-hidden="true" />
  if (event.status === 'fail') return <AlertCircle aria-hidden="true" />
  if (active && (event.status === 'running' || event.status === 'progress')) {
    return <LoaderCircle className="spin" aria-hidden="true" />
  }
  return <Circle aria-hidden="true" />
}

function PreflightStatusBadge({ status }: { status: PreflightCheck['status'] }) {
  if (status === 'pass') {
    return (
      <span className="check-pill check-pass">
        <i className="status-dot" aria-hidden="true" />
        就绪
      </span>
    )
  }
  if (status === 'warn') {
    return (
      <span className="check-pill check-warn">
        <i className="status-dot" aria-hidden="true" />
        提示
      </span>
    )
  }
  return (
    <span className="check-pill check-fail">
      <i className="status-dot" aria-hidden="true" />
      待处理
    </span>
  )
}

export default function App() {
  const [step, setStep] = useState(0)
  const [mode, setMode] = useState<InstallMode>('quick')
  const [modeTouched, setModeTouched] = useState(false)
  const [profileTouched, setProfileTouched] = useState(false)
  const [visitedSteps, setVisitedSteps] = useState<Set<StepId>>(() => new Set(['preflight']))
  const [config, setConfig] = useState<WizardConfig>(initialConfig)
  const [secrets, setSecrets] = useState<SecretsFormState>(initialSecrets)
  const [useSameDbPassword, setUseSameDbPassword] = useState(true)
  const [useSameRedisPassword, setUseSameRedisPassword] = useState(true)
  const [showSecrets, setShowSecrets] = useState(false)

  const [preflight, setPreflight] = useState<PreflightResponse | null>(null)
  const [preflightLoading, setPreflightLoading] = useState(true)
  const [selectedResumeId, setSelectedResumeId] = useState('')
  const [resumeDismissed, setResumeDismissed] = useState(false)

  const [session, setSession] = useState<InstallerSession | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<UiError | null>(null)

  const [checklist, setChecklist] = useState<ChecklistResponse | null>(null)
  const [checklistLoading, setChecklistLoading] = useState(false)
  const [checklistTab, setChecklistTab] = useState<'checklist' | 'handoff'>('checklist')
  const [checklistExpanded, setChecklistExpanded] = useState(false)
  const [copiedChecklist, setCopiedChecklist] = useState(false)
  const [showAllEvents, setShowAllEvents] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const steps = useMemo(() => stepsForMode(mode), [mode])
  const currentStep = steps[step] || steps[0]

  const update = <K extends keyof WizardConfig>(name: K, value: WizardConfig[K]) => {
    if (name === 'installProfile') setProfileTouched(true)
    setConfig((current) => ({ ...current, [name]: value }))
  }

  const trimmedBaseDomain = config.baseDomain.trim()
  const baseDomainInvalid = hasInvalidBaseDomain(config.baseDomain)
  const bucketConflict =
    (config.storageCredentialMode !== 'disabled' || config.environment === 'production') &&
    config.privateBucket.trim().length > 0 &&
    config.assetsBucket.trim().length > 0 &&
    config.privateBucket.trim() === config.assetsBucket.trim()

  const customBlockers = useMemo(
    () => (mode === 'custom' ? validateCustomConfig(config, secrets, session) : []),
    [mode, config, secrets, session],
  )

  const blockersByStepId = useMemo(() => {
    const map = new Map<StepId, ConfigBlocker[]>()
    for (const blocker of customBlockers) {
      const list = map.get(blocker.stepId) || []
      list.push(blocker)
      map.set(blocker.stepId, list)
    }
    return map
  }, [customBlockers])

  const visibleChecks = useMemo(() => {
    if (!preflight?.checks) return []
    return preflight.checks.filter((item) => item.scope === 'common' || item.scope === mode)
  }, [preflight, mode])

  const hasChecklistAvailable = Boolean(
    session && (session.mode === 'custom' || session.config?.workspaceRoot || session.config?.hasChecklist),
  )

  async function loadPreflight() {
    setPreflightLoading(true)
    try {
      const data = await request<PreflightResponse>('/api/preflight')
      setPreflight(data)
      if (!modeTouched && (data.recommendedMode === 'quick' || data.recommendedMode === 'custom')) {
        setMode(data.recommendedMode)
      }
      if (!profileTouched && (data.packageEdition === 'commercial' || data.packageEdition === 'community')) {
        setConfig((current) => ({
          ...current,
          installProfile: data.packageEdition === 'commercial' ? 'commercial' : 'community',
        }))
      }
      if (data.recentSessions?.length > 0) {
        setSelectedResumeId((prev) =>
          prev && data.recentSessions.some((s) => s.id === prev) ? prev : data.recentSessions[0].id,
        )
      }
    } catch {
      // Do not display a red error banner automatically on page load
    } finally {
      setPreflightLoading(false)
    }
  }

  useEffect(() => {
    void loadPreflight()
  }, [])

  useEffect(() => {
    if (!session || !busy) return
    let cancelled = false
    const timer = window.setInterval(async () => {
      try {
        const latest = await request<InstallerSession>(`/api/sessions/${session.id}`)
        if (!cancelled) setSession(latest)
      } catch {
        /* action request reports the useful error */
      }
    }, 900)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [session?.id, busy])

  useEffect(() => {
    if (!drawerOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen])

  function goToStep(nextIndex: number) {
    const clamped = Math.max(0, Math.min(steps.length - 1, nextIndex))
    const targetDef = steps[clamped]
    setStep(clamped)
    setError(null)
    if (targetDef) {
      setVisitedSteps((prev) => {
        const next = new Set(prev)
        next.add(targetDef.id)
        return next
      })
    }
  }

  function changeMode(nextMode: InstallMode) {
    setModeTouched(true)
    setError(null)
    if (nextMode === mode) return
    setMode(nextMode)
    setStep(0)
    setVisitedSteps(new Set(['preflight']))
  }

  function handleCaughtError(caught: unknown) {
    if (caught instanceof WizardRequestError) {
      setError({ message: caught.message, code: caught.code, humanHint: caught.humanHint })
    } else {
      setError({ message: caught instanceof Error ? caught.message : '操作失败' })
    }
  }

  async function fetchChecklist(sessionId: string, silent = false) {
    setChecklistLoading(true)
    if (!silent) setError(null)
    try {
      const data = await request<ChecklistResponse>(`/api/sessions/${sessionId}/checklist`)
      setChecklist(data)
      setChecklistExpanded(true)
      if (!data.handoffMarkdown && checklistTab === 'handoff') {
        setChecklistTab('checklist')
      }
    } catch (caught) {
      if (!silent) handleCaughtError(caught)
    } finally {
      setChecklistLoading(false)
    }
  }

  async function resumeSession(sessionId: string) {
    if (!sessionId) return
    setBusy(true)
    setError(null)
    try {
      const loaded = await request<InstallerSession>(`/api/sessions/${sessionId}`)
      const nextMode: InstallMode = loaded.mode === 'custom' ? 'custom' : 'quick'
      setModeTouched(true)
      setProfileTouched(true)
      setMode(nextMode)
      setConfig(configFromSession(loaded.config))
      setSession(loaded)
      const targetSteps = stepsForMode(nextMode)
      const resumeStepIndex = loaded.status === 'created' ? 0 : targetSteps.length - 1
      setVisitedSteps(
        new Set(
          targetSteps
            .slice(0, resumeStepIndex + 1)
            .map((item) => item.id),
        ),
      )
      setStep(resumeStepIndex)
      setResumeDismissed(true)
      if (loaded.config?.workspaceRoot || loaded.config?.hasChecklist) {
        void fetchChecklist(loaded.id, true)
      }
    } catch (caught) {
      handleCaughtError(caught)
    } finally {
      setBusy(false)
    }
  }

  function resetToNewWizard() {
    setSession(null)
    setChecklist(null)
    setChecklistExpanded(false)
    setDrawerOpen(false)
    setError(null)
    setStep(0)
    setVisitedSteps(new Set(['preflight']))
    setSecrets(initialSecrets)
  }

  async function syncSession(): Promise<InstallerSession> {
    const payloadConfig = buildSessionConfigPayload(mode, config)
    if (!session) {
      const created = await request<InstallerSession>('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({ mode, config: payloadConfig }),
      })
      setSession(created)
      return created
    }
    const updated = await request<InstallerSession>(`/api/sessions/${session.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ mode, config: payloadConfig }),
    })
    setSession(updated)
    return updated
  }

  async function saveSecrets(target: InstallerSession) {
    const supplied: Record<string, string> = {}
    if (secrets['first-admin.password'].length > 0) {
      supplied['first-admin.password'] = secrets['first-admin.password']
    }
    if (mode === 'custom') {
      if (secrets['database.password'].length > 0) {
        supplied['database.password'] = secrets['database.password']
        if (useSameDbPassword) {
          supplied['database.migration-password'] = secrets['database.password']
          supplied['database.backup-password'] = secrets['database.password']
        }
      }
      if (!useSameDbPassword) {
        if (secrets['database.migration-password'].length > 0) {
          supplied['database.migration-password'] = secrets['database.migration-password']
        }
        if (secrets['database.backup-password'].length > 0) {
          supplied['database.backup-password'] = secrets['database.backup-password']
        }
      }
      if (secrets['redis.user.password'].length > 0) {
        supplied['redis.user.password'] = secrets['redis.user.password']
        if (useSameRedisPassword) {
          supplied['redis.default.password'] = secrets['redis.user.password']
        }
      }
      if (!useSameRedisPassword && secrets['redis.default.password'].length > 0) {
        supplied['redis.default.password'] = secrets['redis.default.password']
      }
      if (config.storageCredentialMode === 'secret-ref') {
        if (secrets['storage.access-key-id'].length > 0) {
          supplied['storage.access-key-id'] = secrets['storage.access-key-id']
        }
        if (secrets['storage.access-key-secret'].length > 0) {
          supplied['storage.access-key-secret'] = secrets['storage.access-key-secret']
        }
      }
      if (config.thirdPartyEnabled && config.miniProgramEnabled && secrets['mini-program.app-secret'].length > 0) {
        supplied['mini-program.app-secret'] = secrets['mini-program.app-secret']
      }
    }
    if (!Object.keys(supplied).length) return
    await request(`/api/sessions/${target.id}/secrets`, {
      method: 'POST',
      body: JSON.stringify({ secrets: supplied }),
    })
    setSecrets(initialSecrets)
  }

  async function runAction(action: string) {
    if (
      (action === 'rollback' || action === 'uninstall') &&
      !window.confirm(
        action === 'rollback'
          ? '确认回退到当前会话最近一次备份？'
          : '确认卸载当前会话管理的专用容器、网络、数据卷和本地凭据？此操作不可撤销。',
      )
    ) {
      return
    }
    setBusy(true)
    setError(null)
    let activeSessionId = session?.id || ''
    try {
      const target =
        action === 'configure' || action === 'install' || action === 'check' || action === 'repair' || !session
          ? await syncSession()
          : session
      activeSessionId = target.id
      if (action === 'configure' || action === 'install') {
        await saveSecrets(target)
      }
      const next = await request<InstallerSession>(`/api/sessions/${target.id}/actions/${action}`, {
        method: 'POST',
        body: '{}',
      })
      setSession(next)
      if (
        (action === 'configure' || action === 'install') &&
        (next.mode === 'custom' || next.config?.workspaceRoot || next.config?.hasChecklist)
      ) {
        void fetchChecklist(next.id, true)
      }
    } catch (caught) {
      handleCaughtError(caught)
      if (activeSessionId) {
        try {
          setSession(await request<InstallerSession>(`/api/sessions/${activeSessionId}`))
        } catch {
          /* keep primary error */
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function copyChecklistMarkdown() {
    if (!checklist) return
    const text = checklistTab === 'handoff' && checklist.handoffMarkdown
      ? checklist.handoffMarkdown
      : checklist.checklistMarkdown
    try {
      await navigator.clipboard.writeText(text)
      setCopiedChecklist(true)
      window.setTimeout(() => setCopiedChecklist(false), 1800)
    } catch {
      /* clipboard may be restricted */
    }
  }

  const recentSessions = preflight?.recentSessions || []
  const selectedResume = recentSessions.find((item) => item.id === selectedResumeId) || recentSessions[0]

  const renderExecutionPanel = (inDrawer = false) => {
    const events = session?.events || []
    const orderedEvents = showAllEvents ? [...events].reverse() : events.slice(-12).reverse()
    const entries = session?.entries || []

    return (
      <div className={inDrawer ? 'drawer-session-body' : 'execution-inline-panel'}>
        <div className="execution-head">
          <div>
            <strong>{session ? `会话 ${session.id.slice(0, 8)}` : '尚未创建安装会话'}</strong>
            <small>
              {session
                ? session.mode !== mode
                  ? `核对码：${session.sessionFingerprint.slice(0, 16)}… · 当前界面：${mode === 'quick' ? '快速体验' : '正式部署'}（待执行同步）`
                  : `核对码：${session.sessionFingerprint.slice(0, 16)}… · ${session.mode === 'quick' ? '快速体验' : '正式部署'}`
                : '点击上方操作按钮后，将在此记录实时执行进度、访问入口与维护工具。'}
            </small>
          </div>
          <span className={`state-badge state-${session?.status || 'idle'}`}>
            {busy ? '执行中' : formatSessionStatus(session?.status)}
          </span>
        </div>

        {session && entries.length > 0 && (
          <div className="entry-block">
            <div className="subblock-head">
              <h3>可用入口</h3>
              <span>部署就绪后可直接打开验证</span>
            </div>
            <div className="entry-list">
              {entries.map((entry) => (
                <a key={entry.id} href={entry.url} target="_blank" rel="noreferrer">
                  <span>
                    <strong>{entry.label}</strong>
                    <small>{entry.url}</small>
                  </span>
                  <ExternalLink aria-hidden="true" />
                </a>
              ))}
            </div>
          </div>
        )}

        {hasChecklistAvailable && session && (
          <div className="checklist-block">
            <div className="subblock-head">
              <div>
                <h3>配置准备清单</h3>
                {checklist?.workspaceRoot && (
                  <small className="workspace-path">工作区：{checklist.workspaceRoot}</small>
                )}
              </div>
              {session.config?.workspaceRoot || session.config?.hasChecklist ? (
                <div className="checklist-btn-group">
                  {!checklist ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void fetchChecklist(session.id)}
                      disabled={checklistLoading || busy}
                      icon={<FileText aria-hidden="true" />}
                    >
                      {checklistLoading ? '读取中…' : '查看配置准备清单'}
                    </Button>
                  ) : inDrawer ? (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void fetchChecklist(session.id)}
                      disabled={checklistLoading || busy}
                      icon={<RefreshCw className={checklistLoading ? 'spin' : undefined} aria-hidden="true" />}
                    >
                      {checklistLoading ? '刷新中…' : '刷新清单'}
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setChecklistExpanded((v) => !v)}
                        disabled={checklistLoading || busy}
                        icon={<FileText aria-hidden="true" />}
                      >
                        {checklistExpanded ? '收起清单' : '展开清单'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => void fetchChecklist(session.id)}
                        disabled={checklistLoading || busy}
                        icon={<RefreshCw className={checklistLoading ? 'spin' : undefined} aria-hidden="true" />}
                      >
                        {checklistLoading ? '刷新中…' : '刷新清单'}
                      </Button>
                    </>
                  )}
                </div>
              ) : (
                <span>生成配置工作区后可在此预览</span>
              )}
            </div>

            {checklist && (inDrawer || checklistExpanded) && (
              <div className="checklist-viewer">
                <div className="checklist-toolbar">
                  <div className="checklist-tabs" role="tablist" aria-label="清单文档">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={checklistTab === 'checklist'}
                      className={checklistTab === 'checklist' ? 'is-active' : ''}
                      onClick={() => setChecklistTab('checklist')}
                    >
                      必要配置清单
                    </button>
                    {checklist.handoffMarkdown && (
                      <button
                        type="button"
                        role="tab"
                        aria-selected={checklistTab === 'handoff'}
                        className={checklistTab === 'handoff' ? 'is-active' : ''}
                        onClick={() => setChecklistTab('handoff')}
                      >
                        客户交接单
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="copy-link-btn"
                    onClick={() => void copyChecklistMarkdown()}
                  >
                    <Copy aria-hidden="true" />
                    <span>{copiedChecklist ? '已复制' : '复制全文'}</span>
                  </button>
                </div>
                <pre className="checklist-pre">
                  {checklistTab === 'handoff' && checklist.handoffMarkdown
                    ? checklist.handoffMarkdown
                    : checklist.checklistMarkdown}
                </pre>
              </div>
            )}
          </div>
        )}

        {session && (
          <div className="events-block">
            <div className="subblock-head">
              <h3>执行记录</h3>
              {events.length > 12 && (
                <button
                  type="button"
                  className="text-action-btn"
                  onClick={() => setShowAllEvents((v) => !v)}
                >
                  {showAllEvents ? '仅看最近 12 条' : `查看全部 ${events.length} 条`}
                </button>
              )}
            </div>
            {orderedEvents.length === 0 ? (
              <p className="quiet-empty">尚无执行事件。</p>
            ) : (
              <ol className="event-list">
                {orderedEvents.map((event, index) => (
                  <li key={event.sequence} className={`event-${event.status}`}>
                    <span className="event-icon">
                      <ProgressStatus
                        event={event}
                        active={index === 0 && (busy || session?.status === 'running')}
                      />
                    </span>
                    <span className="event-copy">
                      <strong>{event.message}</strong>
                      <small>
                        {new Date(event.at).toLocaleTimeString('zh-CN', { hour12: false })} · {event.stage}
                      </small>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}

        {session && (
          <div className="recovery-block">
            <div className="subblock-head">
              <h3>运行验证与维护</h3>
              <span>均作用于当前会话环境</span>
            </div>
            <div className="recovery-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void runAction('verify')}
                disabled={busy}
                icon={<ShieldCheck aria-hidden="true" />}
              >
                验证
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void runAction('repair')}
                disabled={busy}
                icon={<RotateCcw aria-hidden="true" />}
              >
                修复
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void runAction('backup')}
                disabled={busy}
              >
                备份
              </Button>
              {(session.config?.communityBackup || session.config?.rollbackReceipt) && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void runAction('rollback')}
                  disabled={busy}
                >
                  回退
                </Button>
              )}
              {session.mode === 'quick' && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void runAction('stop')}
                  disabled={busy}
                >
                  停止
                </Button>
              )}
              {session.mode === 'quick' && (
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => void runAction('uninstall')}
                  disabled={busy}
                >
                  卸载
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    )
  }

  const renderErrorBanner = () => {
    if (!error) return null
    const title = error.humanHint?.title || '操作暂未完成，请按提示核对'
    const rawPlain = error.humanHint?.plainMessage || error.message
    const detailSuffixMatch = /^(.*?)（(?:具体输出|详细信息)：([\s\S]*)）$/.exec(rawPlain.trim())
    const plain = detailSuffixMatch ? detailSuffixMatch[1].trim() : rawPlain
    const extractedDetail = detailSuffixMatch ? detailSuffixMatch[2].trim() : ''
    const nextStep = error.humanHint?.nextStep
    const normPlain = normalizeErrorText(plain)
    const normRaw = normalizeErrorText(error.message)
    const hasDistinctRawDetails = Boolean(
      normRaw && normRaw !== normPlain && !normPlain.includes(normRaw),
    )
    const detailText = extractedDetail || (hasDistinctRawDetails ? error.message.trim() : '')

    return (
      <div className="error-banner" role="alert">
        <AlertCircle aria-hidden="true" />
        <div className="error-body">
          <strong>
            {title}
            {error.code ? `（${error.code}）` : ''}
          </strong>
          <p className="error-plain">{plain}</p>
          {nextStep && normalizeErrorText(nextStep) !== normPlain && (
            <p className="error-next">建议操作：{nextStep}</p>
          )}
          {detailText && (
            <details className="error-details">
              <summary>查看下方具体输出详情</summary>
              <pre>{detailText}</pre>
            </details>
          )}
          <p className="error-hint">
            已填写的参数会自动保留，无需重填。核对后可直接重试，或在终端执行 <code>yhtctl check --human</code> 排查。
          </p>
        </div>
      </div>
    )
  }

  const editionLabel = formatEdition(preflight?.packageEdition)

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-lockup">
            <span className="brand-mark">Y</span>
            <span className="brand-title">一合通安装器</span>
            {(editionLabel || preflight?.packageVersion) && (
              <span className="edition-tag">
                {[editionLabel, preflight?.packageVersion ? `v${preflight.packageVersion}` : '']
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
          </div>
          <div className="topbar-right">
            {session && (
              <button
                type="button"
                className="topbar-drawer-btn"
                onClick={() => setDrawerOpen(true)}
              >
                <Terminal aria-hidden="true" />
                <span>会话进度</span>
              </button>
            )}
            <div className="local-status">
              <ShieldCheck aria-hidden="true" />
              <span className="local-status-text">仅连接本机</span>
            </div>
          </div>
        </div>
      </header>

      <div className="workspace-wrap">
        <div className="workspace">
          <aside className="step-rail" aria-label="安装步骤">
            <div className="step-rail-top">
              <div className="step-intro">
                <h1>安装与部署向导</h1>
                <p>{mode === 'quick' ? '本机快速体验 · 共 3 步' : '服务器正式部署 · 共 5 步'}</p>
              </div>
              <ol>
                {steps.map((item, index) => {
                  const Icon = item.icon
                  const isActive = index === step
                  const isVisited = visitedSteps.has(item.id)
                  const stepBlockers = mode === 'custom' ? blockersByStepId.get(item.id) || [] : []
                  const hasIssue = isVisited && !isActive && stepBlockers.length > 0
                  const isDone = isVisited && !isActive && !hasIssue
                  const statusText = isActive ? '当前' : hasIssue ? '需核对' : isDone ? '已填写' : '待填写'
                  const cls = isActive ? 'active' : hasIssue ? 'warn' : isDone ? 'done' : ''

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={cls}
                        aria-current={isActive ? 'step' : undefined}
                        onClick={() => goToStep(index)}
                      >
                        <span className="step-icon">
                          {hasIssue ? (
                            <AlertTriangle aria-hidden="true" />
                          ) : isDone ? (
                            <Check aria-hidden="true" />
                          ) : (
                            <Icon aria-hidden="true" />
                          )}
                        </span>
                        <span className="step-copy">
                          <strong>{item.label}</strong>
                          <small>{statusText}</small>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>

            <div className="rail-footer">
              <div className="support-note">
                <Wrench aria-hidden="true" />
                <span>所有输入随会话保留；敏感凭据仅提交至 127.0.0.1 本机加密保存。</span>
              </div>
              {session && (
                <button
                  type="button"
                  className="rail-session-pill"
                  onClick={() => setDrawerOpen(true)}
                >
                  <span className={`pill-dot pill-${session.status}`} aria-hidden="true" />
                  <span className="pill-label">会话记录与运维</span>
                  <span className="pill-meta">{busy ? '执行中' : formatSessionStatus(session.status)}</span>
                </button>
              )}
            </div>
          </aside>

          <main className="main-panel">
            <div className="mobile-progress">
              <div className="mobile-progress-row">
                <span>
                  步骤 {step + 1} / {steps.length}
                </span>
                <strong>{currentStep.label}</strong>
              </div>
              <div className="mobile-bar">
                <i style={{ width: `${((step + 1) / steps.length) * 100}%` }} />
              </div>
            </div>

            {!session && !resumeDismissed && recentSessions.length > 0 && selectedResume && (
              <div className="resume-strip" role="region" aria-label="继续上次会话">
                <div className="resume-copy">
                  <strong>检测到未关闭的历史安装会话</strong>
                  <span>
                    {selectedResume.projectName || selectedResume.companyName || '未命名环境'} ·{' '}
                    {selectedResume.mode === 'quick' ? '快速体验' : '正式部署'} ·{' '}
                    {selectedResume.baseDomain || 'localhost'} · {formatSessionStatus(selectedResume.status)}
                  </span>
                </div>
                <div className="resume-actions">
                  {recentSessions.length > 1 && (
                    <Select
                      aria-label="选择历史会话"
                      value={selectedResume.id}
                      onChange={(e) => setSelectedResumeId(e.target.value)}
                    >
                      {recentSessions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {(item.projectName || item.companyName || item.id.slice(0, 8))} ·{' '}
                          {item.mode === 'quick' ? '快速' : '正式'} · {formatSessionStatus(item.status)}
                        </option>
                      ))}
                    </Select>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void resumeSession(selectedResume.id)}
                    disabled={busy}
                  >
                    继续上次会话
                  </Button>
                  <button
                    type="button"
                    className="text-action-btn"
                    onClick={() => setResumeDismissed(true)}
                  >
                    开始新配置
                  </button>
                </div>
              </div>
            )}

            {/* STEP 0: 场景与环境自检 */}
            {currentStep.id === 'preflight' && (
              <section>
                <h2>选择安装场景并确认运行环境</h2>
                <p className="lead">
                  根据目标机器条件选择“本机快速体验”或“服务器正式部署”。下方环境检查仅读取当前设备状态，不会改动全局系统配置。
                </p>

                <div className="choice-list" role="radiogroup" aria-label="安装场景">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'quick'}
                    className={mode === 'quick' ? 'selected' : ''}
                    onClick={() => changeMode('quick')}
                  >
                    <span className="choice-radio" />
                    <span>
                      <strong>
                        本机快速体验 · 3 步
                        {preflight?.recommendedMode === 'quick' && <span className="rec-badge">推荐</span>}
                      </strong>
                      <small>
                        使用本地容器一键体验社区版全套能力，支持一键停止、备份与彻底卸载。
                      </small>
                    </span>
                    <span className="tag">Windows / Ubuntu</span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={mode === 'custom'}
                    className={mode === 'custom' ? 'selected' : ''}
                    onClick={() => changeMode('custom')}
                  >
                    <span className="choice-radio" />
                    <span>
                      <strong>
                        服务器正式部署 · 5 步
                        {preflight?.recommendedMode === 'custom' && <span className="rec-badge">推荐</span>}
                      </strong>
                      <small>
                        连接自有 MySQL、Redis 与阿里云 OSS，生成标准配置工作区、交接清单并执行部署。
                      </small>
                    </span>
                    <span className="tag">Ubuntu / 生产配置</span>
                  </button>
                </div>

                {mode === 'custom' && (
                  <div className="subsection">
                    <div className="form-grid">
                      <Field label="环境类型" hint="正式上线请选择 production；预发或测试验证请选择 staging">
                        <Select
                          value={config.environment}
                          onChange={(e) => update('environment', e.target.value as EnvironmentKind)}
                        >
                          <option value="staging">测试预发环境 (staging)</option>
                          <option value="production">正式生产环境 (production)</option>
                        </Select>
                      </Field>

                      <Field label="安装版本" hint="商业正式版在部署完成后需激活授权并联网同步额度">
                        <Select
                          value={config.installProfile}
                          onChange={(e) => update('installProfile', e.target.value as InstallProfileKind)}
                        >
                          <option value="community">社区体验版 (community)</option>
                          <option value="commercial">商业正式版 (commercial)</option>
                        </Select>
                      </Field>
                    </div>
                  </div>
                )}

                <div className="preflight-panel">
                  <div className="preflight-head">
                    <div>
                      <strong>本机运行环境检查</strong>
                      <small>
                        {preflight
                          ? `${formatPlatform(preflight.platform, preflight.arch)} · Node ${preflight.nodeVersion}`
                          : '读取本地安装环境'}
                      </small>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void loadPreflight()}
                      disabled={preflightLoading || busy}
                      icon={<RefreshCw className={preflightLoading ? 'spin' : undefined} aria-hidden="true" />}
                    >
                      {preflightLoading ? '检测中…' : '重新检测'}
                    </Button>
                  </div>

                  {preflightLoading && visibleChecks.length === 0 ? (
                    <div className="preflight-loading">正在检查当前设备运行条件…</div>
                  ) : visibleChecks.length === 0 ? (
                    <div className="preflight-loading">暂未获取到自动检查项，可直接进入下一步或点击“重新检测”。</div>
                  ) : (
                    <ul className="preflight-list">
                      {visibleChecks.map((check) => (
                        <li key={check.id} className={`preflight-row preflight-${check.status}`}>
                          <div className="preflight-row-main">
                            <span className="preflight-label">{check.label}</span>
                            <PreflightStatusBadge status={check.status} />
                          </div>
                          <p className="preflight-summary">{check.summary}</p>
                          {check.fixHint && (
                            <p className="preflight-hint">处理建议：{check.fixHint}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {/* QUICK STEP 1: 确认本地体验入口 */}
            {mode === 'quick' && currentStep.id === 'quick-entries' && (
              <section>
                <h2>确认本地体验入口</h2>
                <p className="lead">
                  快速体验模式全部使用固定本机端口，无需手工填写 MySQL、Redis 或对象存储地址。安装完成后可直接访问下列入口。
                </p>

                <div className="endpoint-table" role="table" aria-label="本地体验入口">
                  {QUICK_ENTRIES.map((entry) => (
                    <div role="row" key={entry.id}>
                      <span>{entry.label}</span>
                      <code>{entry.url}</code>
                    </div>
                  ))}
                </div>

                <div className="requirement-list">
                  <div>
                    <CheckCircle2 aria-hidden="true" />
                    <span>
                      <strong>独立本机容器与数据卷</strong>
                      <small>所有组件在专用容器网络中运行，不会修改宿主机已安装的数据库、Nginx 或系统环境变量。</small>
                    </span>
                  </div>
                  <div>
                    <ShieldCheck aria-hidden="true" />
                    <span>
                      <strong>体验模式安全边界</strong>
                      <small>默认关闭外部签署通道与正式商业域名绑定，适合内网功能演示与安装流程验证。</small>
                    </span>
                  </div>
                  <div>
                    <RotateCcw aria-hidden="true" />
                    <span>
                      <strong>支持一键停止、备份与彻底卸载</strong>
                      <small>体验结束后可在下一步直接停止容器、导出备份或彻底清理专用数据卷，不留残留。</small>
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* QUICK STEP 2: 一键安装与验证 */}
            {mode === 'quick' && currentStep.id === 'quick-execute' && (
              <section>
                <h2>一键安装与验证</h2>
                <p className="lead">
                  点击“开始快速安装”后，安装器会拉起本地容器、初始化数据库并验证所有页面入口是否可用。
                </p>

                <div className="action-row">
                  <Button
                    type="button"
                    onClick={() => void runAction('install')}
                    disabled={busy}
                    icon={busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
                  >
                    {busy ? '正在执行，请勿关闭' : '开始快速安装'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void runAction('check')}
                    disabled={busy}
                  >
                    检测运行环境
                  </Button>
                </div>

                {renderExecutionPanel(false)}
              </section>
            )}

            {/* CUSTOM STEP 1: 域名、主机与品牌主体 */}
            {mode === 'custom' && currentStep.id === 'identity' && (
              <section>
                <h2>域名、主机与品牌主体</h2>
                <p className="lead">
                  填写部署使用的基础域名与客户品牌身份。各端地址将自动按纯域名拼接，并同步写入配置文件与交付清单。
                </p>

                <div className="form-grid">
                  <Field
                    label="基础域名"
                    hint="仅填纯域名（例如 example.com）；测试环境可保持 localhost"
                  >
                    <Input
                      value={config.baseDomain}
                      placeholder="example.com"
                      onChange={(e) => update('baseDomain', e.target.value)}
                    />
                  </Field>

                  <Field label="客户代码" hint="3~32 位小写字母、数字与连字符（如 acme-prod）">
                    <Input
                      value={config.customerCode}
                      placeholder="yihetong-prod"
                      onChange={(e) => update('customerCode', e.target.value)}
                    />
                  </Field>

                  <Field label="项目 / 产品名称" hint="展示于登录页、导航栏与品牌官网">
                    <Input
                      value={config.projectName}
                      onChange={(e) => update('projectName', e.target.value)}
                    />
                  </Field>

                  <Field label="运营主体名称" hint="用于隐私协议、用户协议与版权声明">
                    <Input
                      value={config.companyName}
                      onChange={(e) => update('companyName', e.target.value)}
                    />
                  </Field>

                  <Field label="配置负责人" hint="记录于交接清单与第三方待办归属">
                    <Input
                      value={config.owner}
                      onChange={(e) => update('owner', e.target.value)}
                    />
                  </Field>
                </div>

                {baseDomainInvalid && (
                  <div className="inline-warning" role="status">
                    <AlertCircle aria-hidden="true" />
                    <span>
                      请只填写纯域名（例如 example.com），不要包含 https://、http://、斜杠或末尾的 /api，否则会导致各端访问地址拼接错误。
                    </span>
                  </div>
                )}

                {!baseDomainInvalid && config.environment === 'production' && trimmedBaseDomain === 'localhost' && (
                  <div className="inline-warning" role="status">
                    <AlertCircle aria-hidden="true" />
                    <span>
                      当前为正式生产环境，建议将基础域名修改为客户真实域名（而非 localhost）。
                    </span>
                  </div>
                )}

                {config.customerCode.trim().length > 0 && !CUSTOMER_CODE_PATTERN.test(config.customerCode.trim()) && (
                  <div className="inline-warning" role="status">
                    <AlertCircle aria-hidden="true" />
                    <span>
                      客户代码格式需为 3~32 位小写字母、数字或连字符，且必须以小写字母或数字开头。
                    </span>
                  </div>
                )}

                {config.environment === 'production' && (
                  <div className="subsection">
                    <div className="subsection-head">
                      <h3>生产主机标识</h3>
                      <span>正式生产环境必填，用于定位目标服务器与生成实例指纹</span>
                    </div>
                    <div className="form-grid">
                      <Field label="主机提供方">
                        <Select
                          value={config.provider}
                          onChange={(e) => update('provider', e.target.value as HostProvider)}
                        >
                          <option value="generic-linux">通用 Linux 服务器 (generic-linux)</option>
                          <option value="aliyun-ecs">阿里云 ECS (aliyun-ecs)</option>
                        </Select>
                      </Field>

                      <Field label="部署地域" hint="例如 cn-hangzhou 或 dc-shanghai">
                        <Input
                          value={config.region}
                          placeholder="cn-hangzhou"
                          onChange={(e) => update('region', e.target.value)}
                        />
                      </Field>

                      <Field label="实例 ID" hint="云主机实例 ID 或服务器主机编号">
                        <Input
                          value={config.instanceId}
                          placeholder="i-bp1prod001"
                          onChange={(e) => update('instanceId', e.target.value)}
                        />
                      </Field>

                      <Field label="目标环境标识" hint="例如 acme-production">
                        <Input
                          value={config.targetId}
                          placeholder={`${config.customerCode || 'customer'}-production`}
                          onChange={(e) => update('targetId', e.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                )}

                {config.installProfile === 'commercial' && (
                  <div className="subsection">
                    <div className="subsection-head">
                      <h3>商业授权服务</h3>
                      <span>商业正式版用于实例注册与授权状态同步</span>
                    </div>
                    <div className="form-grid">
                      <Field label="商业授权控制面地址" hint="默认 https://smart.yi-types.com">
                        <Input
                          value={config.controlPlaneUrl}
                          placeholder="https://smart.yi-types.com"
                          onChange={(e) => update('controlPlaneUrl', e.target.value)}
                        />
                      </Field>
                    </div>
                  </div>
                )}

                <div className="subsection">
                  <div className="subsection-head">
                    <h3>5 端访问入口预览</h3>
                    <span>DNS 解析与 TLS 证书仍由客户或运维在域名服务商处完成</span>
                  </div>
                  <div className="endpoint-table" role="table" aria-label="系统入口预览">
                    {[
                      ['用户端', 'user'],
                      ['管理端', 'manage'],
                      ['H5 移动端', 'h5'],
                      ['品牌官网', 'www'],
                      ['后端 API', 'api'],
                    ].map(([label, sub]) => (
                      <div role="row" key={sub}>
                        <span>{label}</span>
                        <code>{`https://${sub}.${trimmedBaseDomain || '<基础域名>'}`}</code>
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* CUSTOM STEP 2: 数据库、Redis 与对象存储 */}
            {mode === 'custom' && currentStep.id === 'infra' && (
              <section>
                <h2>数据库、Redis 与对象存储</h2>
                <p className="lead">
                  填写现有 MySQL 与 Redis 连接参数，并选择文件存储方式。密码与 AccessKey 密钥将在下一步加密提交，不会明文写入配置文件。
                </p>

                <div className="form-grid">
                  <Field label="MySQL 地址">
                    <Input
                      value={config.databaseHost}
                      placeholder="127.0.0.1"
                      onChange={(e) => update('databaseHost', e.target.value)}
                    />
                  </Field>

                  <Field label="MySQL 端口">
                    <Input
                      inputMode="numeric"
                      value={config.databasePort}
                      placeholder="3306"
                      onChange={(e) => update('databasePort', e.target.value)}
                    />
                  </Field>

                  <Field label="数据库名称">
                    <Input
                      value={config.databaseName}
                      placeholder="esign"
                      onChange={(e) => update('databaseName', e.target.value)}
                    />
                  </Field>

                  <Field label="业务数据库账号" hint="迁移与备份账号名按默认规范自动派生">
                    <Input
                      value={config.databaseUsername}
                      placeholder="esign"
                      onChange={(e) => update('databaseUsername', e.target.value)}
                    />
                  </Field>

                  <Field label="Redis 地址">
                    <Input
                      value={config.redisHost}
                      placeholder="127.0.0.1"
                      onChange={(e) => update('redisHost', e.target.value)}
                    />
                  </Field>

                  <Field label="Redis 端口">
                    <Input
                      inputMode="numeric"
                      value={config.redisPort}
                      placeholder="6379"
                      onChange={(e) => update('redisPort', e.target.value)}
                    />
                  </Field>
                </div>

                <div className="subsection">
                  <div className="subsection-head">
                    <h3>对象存储（阿里云 OSS）</h3>
                    <span>合同文件（私有）与官网/模板素材（公开）须分桶隔离</span>
                  </div>

                  <div className="form-grid">
                    <Field label="存储凭据方式">
                      <Select
                        value={config.storageCredentialMode}
                        onChange={(e) => update('storageCredentialMode', e.target.value as StorageCredentialMode)}
                      >
                        <option value="disabled">暂不启用对象存储（稍后配置）</option>
                        <option value="secret-ref">阿里云 OSS AccessKey（本机加密注入）</option>
                        <option value="ram-role">阿里云 ECS RAM 角色免密授权</option>
                      </Select>
                    </Field>

                    {config.storageCredentialMode === 'ram-role' && (
                      <Field label="ECS 实例 RAM 角色名称" hint="请填写已绑定到目标 ECS 的 RAM Role 名称">
                        <Input
                          value={config.ramRoleName}
                          placeholder="yht-prod-oss-role"
                          onChange={(e) => update('ramRoleName', e.target.value)}
                        />
                      </Field>
                    )}
                  </div>

                  {(config.storageCredentialMode !== 'disabled' || config.environment === 'production') && (
                    <div className="form-grid subsection-grid">
                      <Field label="OSS 地域" hint="只填地域编码，例如 oss-cn-hangzhou（勿带 .aliyuncs.com）">
                        <Input
                          value={config.storageRegion}
                          placeholder="oss-cn-hangzhou"
                          onChange={(e) => update('storageRegion', e.target.value)}
                        />
                      </Field>

                      <Field label="合同私有桶" hint="存放合同 PDF 与签章原件，务必保持私有权限">
                        <Input
                          value={config.privateBucket}
                          placeholder={`${config.customerCode || 'customer'}-contract-private`}
                          onChange={(e) => update('privateBucket', e.target.value)}
                        />
                      </Field>

                      <Field label="公开素材桶" hint="存放官网图片与公开模板，须与合同私有桶分开">
                        <Input
                          value={config.assetsBucket}
                          placeholder={`${config.customerCode || 'customer'}-public-assets`}
                          onChange={(e) => update('assetsBucket', e.target.value)}
                        />
                      </Field>
                    </div>
                  )}

                  {bucketConflict && (
                    <div className="inline-warning" role="status">
                      <AlertCircle aria-hidden="true" />
                      <span>
                        合同私有桶与公开素材桶名称不能相同，请使用两个独立存储桶，防止合同原件被公网访问。
                      </span>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* CUSTOM STEP 3: 初始管理员与受保护凭据 */}
            {mode === 'custom' && currentStep.id === 'secrets' && (
              <section>
                <h2>初始管理员与受保护凭据</h2>
                <p className="lead">
                  所有密码与 AccessKey 仅提交至 127.0.0.1 本机安装器进程并在本地加密保存，不会写入配置文件、清单、日志或任何明文文件。
                </p>

                {session?.secretState?.configured && session.secretState.names.length > 0 && (
                  <div className="security-note" role="status">
                    <ShieldCheck aria-hidden="true" />
                    <span>
                      当前会话已在本机加密保存 {session.secretState.names.length} 项受保护凭据；若需重新提交或修改，请一并填写本次需要生效的各项密码与密钥后再点击生成或部署。
                    </span>
                  </div>
                )}

                <div className="subsection">
                  <div className="subsection-head">
                    <h3>初始管理员账号（可选）</h3>
                    <span>若填写手机号，请同时设置管理员初始密码</span>
                  </div>
                  <div className="form-grid">
                    <Field label="管理员手机号">
                      <Input
                        inputMode="tel"
                        placeholder="13800138000"
                        value={config.firstAdminPhone}
                        onChange={(e) => update('firstAdminPhone', e.target.value)}
                      />
                    </Field>
                    <Field label="管理员初始密码">
                      <Input
                        type={showSecrets ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={secrets['first-admin.password']}
                        onChange={(e) =>
                          setSecrets((current) => ({ ...current, 'first-admin.password': e.target.value }))
                        }
                      />
                    </Field>
                  </div>
                </div>

                <div className="subsection">
                  <div className="subsection-head">
                    <h3>数据库与 Redis 密码</h3>
                    <span>生产环境建议分别配置最小权限专用密码</span>
                  </div>

                  <label className="checkbox checkbox-inline">
                    <input
                      type="checkbox"
                      checked={useSameDbPassword}
                      onChange={(e) => setUseSameDbPassword(e.target.checked)}
                    />
                    <span>业务 / 迁移 / 备份先共用同一数据库密码</span>
                  </label>

                  <div className="form-grid subsection-grid">
                    <Field label="业务数据库密码">
                      <Input
                        type={showSecrets ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={secrets['database.password']}
                        onChange={(e) =>
                          setSecrets((current) => ({ ...current, 'database.password': e.target.value }))
                        }
                      />
                    </Field>

                    {!useSameDbPassword && (
                      <>
                        <Field label="迁移数据库密码">
                          <Input
                            type={showSecrets ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={secrets['database.migration-password']}
                            onChange={(e) =>
                              setSecrets((current) => ({
                                ...current,
                                'database.migration-password': e.target.value,
                              }))
                            }
                          />
                        </Field>
                        <Field label="备份数据库密码">
                          <Input
                            type={showSecrets ? 'text' : 'password'}
                            autoComplete="new-password"
                            value={secrets['database.backup-password']}
                            onChange={(e) =>
                              setSecrets((current) => ({
                                ...current,
                                'database.backup-password': e.target.value,
                              }))
                            }
                          />
                        </Field>
                      </>
                    )}
                  </div>

                  <label className="checkbox checkbox-inline">
                    <input
                      type="checkbox"
                      checked={useSameRedisPassword}
                      onChange={(e) => setUseSameRedisPassword(e.target.checked)}
                    />
                    <span>用户与默认 Redis 共用同一密码</span>
                  </label>

                  <div className="form-grid subsection-grid">
                    <Field label="Redis 业务密码">
                      <Input
                        type={showSecrets ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={secrets['redis.user.password']}
                        onChange={(e) =>
                          setSecrets((current) => ({ ...current, 'redis.user.password': e.target.value }))
                        }
                      />
                    </Field>

                    {!useSameRedisPassword && (
                      <Field label="Redis 默认密码">
                        <Input
                          type={showSecrets ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={secrets['redis.default.password']}
                          onChange={(e) =>
                            setSecrets((current) => ({
                              ...current,
                              'redis.default.password': e.target.value,
                            }))
                          }
                        />
                      </Field>
                    )}
                  </div>
                </div>

                {config.storageCredentialMode === 'secret-ref' && (
                  <div className="subsection">
                    <div className="subsection-head">
                      <h3>阿里云 OSS 访问密钥</h3>
                      <span>建议使用仅授予对应两个存储桶权限的 RAM 子账号密钥</span>
                    </div>
                    <div className="form-grid">
                      <Field label="OSS AccessKey ID">
                        <Input
                          type={showSecrets ? 'text' : 'password'}
                          autoComplete="off"
                          value={secrets['storage.access-key-id']}
                          onChange={(e) =>
                            setSecrets((current) => ({ ...current, 'storage.access-key-id': e.target.value }))
                          }
                        />
                      </Field>
                      <Field label="OSS AccessKey Secret">
                        <Input
                          type={showSecrets ? 'text' : 'password'}
                          autoComplete="off"
                          value={secrets['storage.access-key-secret']}
                          onChange={(e) =>
                            setSecrets((current) => ({
                              ...current,
                              'storage.access-key-secret': e.target.value,
                            }))
                          }
                        />
                      </Field>
                    </div>
                  </div>
                )}

                <div className="checkbox-stack">
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={showSecrets}
                      onChange={(e) => setShowSecrets(e.target.checked)}
                    />
                    <span>临时显示当前输入</span>
                  </label>

                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={config.thirdPartyEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setConfig((current) => ({
                          ...current,
                          thirdPartyEnabled: checked,
                          miniProgramEnabled: checked ? current.miniProgramEnabled : false,
                        }))
                      }}
                    />
                    <span>本次需要配置微信 / 短信等可选第三方能力</span>
                  </label>
                </div>

                {config.thirdPartyEnabled && (
                  <div className="third-party-box">
                    <label className="checkbox checkbox-inline">
                      <input
                        type="checkbox"
                        checked={config.miniProgramEnabled}
                        onChange={(e) => update('miniProgramEnabled', e.target.checked)}
                      />
                      <span>同时启用微信小程序端（需填写 AppID）</span>
                    </label>

                    {config.miniProgramEnabled && (
                      <div className="form-grid subsection-grid">
                        <Field label="小程序 AppID" hint="18 位 wx 开头编码，例如 wx1234567890abcdef">
                          <Input
                            value={config.miniAppId}
                            placeholder="wx1234567890abcdef"
                            onChange={(e) => update('miniAppId', e.target.value)}
                          />
                        </Field>
                        <Field label="小程序 AppSecret（可选）" hint="暂未申请可留空，后续按配置清单补充">
                          <Input
                            type={showSecrets ? 'text' : 'password'}
                            autoComplete="off"
                            value={secrets['mini-program.app-secret']}
                            onChange={(e) =>
                              setSecrets((current) => ({
                                ...current,
                                'mini-program.app-secret': e.target.value,
                              }))
                            }
                          />
                        </Field>
                      </div>
                    )}

                    <p className="third-party-note">
                      短信签名与模板、微信支付与小程序域名白名单等平台操作，会在配置生成后自动写入《配置准备清单》与客户交接单。
                    </p>
                  </div>
                )}
              </section>
            )}

            {/* CUSTOM STEP 4: 核对配置与执行部署 */}
            {mode === 'custom' && currentStep.id === 'confirm' && (
              <section>
                <h2>核对配置与执行部署</h2>
                <p className="lead">
                  点击下方执行按钮前，向导会自动把您当前修改的所有参数同步到本机会话，再生成配置工作区、交接清单或执行部署。
                </p>

                {customBlockers.length > 0 && (
                  <div className="blocker-panel" role="region" aria-label="待修正项">
                    <div className="blocker-head">
                      <AlertTriangle aria-hidden="true" />
                      <strong>有 {customBlockers.length} 项配置待补充或修正，完成后即可生成与部署</strong>
                    </div>
                    <ul className="blocker-list">
                      {customBlockers.map((blocker) => (
                        <li key={blocker.id} className="blocker-item">
                          <div className="blocker-copy">
                            <span>{blocker.message}</span>
                            <small>所属步骤：{blocker.stepLabel}</small>
                          </div>
                          <button
                            type="button"
                            className="jump-fix-btn"
                            onClick={() => goToStep(blocker.stepIndex)}
                          >
                            去修改
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <dl className="review-grid">
                  <div>
                    <dt>部署场景与版本</dt>
                    <dd>
                      服务器正式部署 · {config.environment === 'production' ? '正式生产' : '测试预发'} ·{' '}
                      {config.installProfile === 'commercial' ? '商业正式版' : '社区体验版'}
                    </dd>
                  </div>
                  <div>
                    <dt>客户代码与主体</dt>
                    <dd>
                      {config.customerCode} · {config.projectName} · {config.companyName}
                    </dd>
                  </div>
                  <div>
                    <dt>基础域名与负责人</dt>
                    <dd>
                      {config.baseDomain} · 负责人 {config.owner}
                    </dd>
                  </div>
                  <div>
                    <dt>主机与授权</dt>
                    <dd>
                      {config.environment === 'production'
                        ? `${config.provider} / ${config.region || '未填'} / ${config.instanceId || '未填'}`
                        : '预发默认目标标识'}
                      {config.installProfile === 'commercial' ? ` · ${config.controlPlaneUrl}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt>MySQL 与 Redis</dt>
                    <dd>
                      MySQL {config.databaseHost}:{config.databasePort}/{config.databaseName} ({config.databaseUsername}) · Redis{' '}
                      {config.redisHost}:{config.redisPort}
                    </dd>
                  </div>
                  <div>
                    <dt>对象存储</dt>
                    <dd>
                      {config.storageCredentialMode === 'disabled'
                        ? '暂不启用'
                        : config.storageCredentialMode === 'secret-ref'
                          ? 'AccessKey 环境变量注入'
                          : `ECS RAM 角色 (${config.ramRoleName || '未填'})`}
                      {(config.storageCredentialMode !== 'disabled' || config.environment === 'production') &&
                        ` · ${config.storageRegion || '未填地域'} / 私有 ${config.privateBucket || '未填'} / 公开 ${config.assetsBucket || '未填'}`}
                    </dd>
                  </div>
                  <div>
                    <dt>初始管理员</dt>
                    <dd>
                      {config.firstAdminPhone.trim()
                        ? `${config.firstAdminPhone.trim()}（随本次操作安全创建）`
                        : '暂不创建（可部署后在后台初始化）'}
                    </dd>
                  </div>
                  <div>
                    <dt>第三方与受保护凭据</dt>
                    <dd>
                      {config.thirdPartyEnabled
                        ? config.miniProgramEnabled
                          ? `已启用小程序 (${config.miniAppId || '未填 AppID'})`
                          : '安装后按清单配置'
                        : '暂不启用'}
                      {session?.secretState?.configured
                        ? ` · 已本机加密 ${session.secretState.names.length} 项`
                        : ''}
                    </dd>
                  </div>
                </dl>

                <div className="action-row">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void runAction('configure')}
                    disabled={busy || customBlockers.length > 0}
                  >
                    仅生成配置文件与清单
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void runAction('install')}
                    disabled={busy || customBlockers.length > 0}
                    icon={busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Play aria-hidden="true" />}
                  >
                    {busy ? '正在执行，请勿关闭' : '开始部署并验证'}
                  </Button>
                </div>

                {renderExecutionPanel(false)}
              </section>
            )}

            {renderErrorBanner()}

            <footer className="panel-footer">
              <Button
                type="button"
                variant="secondary"
                onClick={() => goToStep(step - 1)}
                disabled={step === 0 || busy}
                icon={<ChevronLeft aria-hidden="true" />}
              >
                上一步
              </Button>
              {step < steps.length - 1 && (
                <Button
                  type="button"
                  onClick={() => goToStep(step + 1)}
                  disabled={busy}
                >
                  下一步
                  <ChevronRight aria-hidden="true" />
                </Button>
              )}
            </footer>
          </main>
        </div>
      </div>

      {drawerOpen && session && (
        <div
          className="session-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false)
          }}
        >
          <aside className="session-drawer" role="dialog" aria-modal="true" aria-label="会话记录与运维">
            <div className="drawer-header">
              <div>
                <strong>会话记录与运维</strong>
                <small>同步显示当前会话状态、入口与维护操作</small>
              </div>
              <div className="drawer-header-actions">
                {!busy && (
                  <button
                    type="button"
                    className="text-action-btn"
                    onClick={resetToNewWizard}
                  >
                    新建空白会话
                  </button>
                )}
                <button
                  type="button"
                  className="drawer-close-btn"
                  aria-label="关闭抽屉"
                  onClick={() => setDrawerOpen(false)}
                >
                  <X aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="drawer-scroll">{renderExecutionPanel(true)}</div>
          </aside>
        </div>
      )}
    </div>
  )
}
