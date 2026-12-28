import { connection } from 'next/server'
import { resolvePublicHref } from './public-site'

export interface BrandConfig {
  projectName?: string
  companyName?: string
  logo?: string
  logoWhite?: string
  logoIcon?: string
  squareLogo?: string
  logoSquare?: string
  loginLogo?: string
  subtitle?: string
  shareImage?: string
  shareTitle?: string
  shareDesc?: string
  telphone?: string
  qq?: string
  weixin?: string
  customerServiceQrCode?: string
  address?: string
  icpNo?: string
  copyrightText?: string
  privacySubject?: string
  serviceAgreementSubject?: string
  inviteEnabled?: boolean | number
  serviceAssistantEnabled?: boolean | number
  startContractEnabled?: boolean | number
  aiContractEnabled?: boolean | number
  contractAuditEnabled?: boolean | number
  contractCompareEnabled?: boolean | number
  rechargeEnabled?: boolean | number
  videoRecordingEnabled?: boolean | number
  personalRegisterGiftContractCount?: number | null
  enterpriseRegisterGiftContractCount?: number | null
  websiteEnabled?: boolean | number
  websiteDomain?: string
  websiteSeoTitle?: string
  websiteSeoDescription?: string
  websiteSeoKeywords?: string
  websiteCtaText?: string
  websiteCtaLink?: string
  websiteSourceUrl?: string
  websiteDemoUrl?: string
  websiteUserUrl?: string
  websiteManageUrl?: string
  websiteH5Url?: string
  websiteMiniProgramQrCode?: string
  websiteOpenPlatformUrl?: string
  websiteContactEmail?: string
  websiteStatCompanyCount?: number
  websiteStatSignCount?: number
  websiteLowestUnitPrice?: number
  websiteContentJson?: string
}

export interface WebsiteFeature {
  icon?: string
  title: string
  status?: string
  statusType?: 'active' | 'beta'
  description: string
  tags?: string[]
  link?: string
  linkLabel?: string
  variant?: 'default' | 'emphasized'
}

export interface WebsiteTextCard {
  icon?: string
  title: string
  description: string
  detail?: string
  stats?: string
  tags?: string[]
}

export interface WebsiteShowcaseImage {
  src: string
  alt: string
  category: 'mobile' | 'web' | 'admin'
  span?: 'tall' | 'wide'
}

export interface WebsiteBrandVisual {
  key: 'lifecycle' | 'operations'
  src: string
  alt: string
  caption?: string
}

export interface WebsitePublicLinks {
  openPlatformEnabled?: boolean
}

export interface WebsiteContentConfig {
  features?: WebsiteFeature[]
  advantages?: WebsiteTextCard[]
  industries?: WebsiteTextCard[]
  productImages?: WebsiteShowcaseImage[]
  brandVisuals?: WebsiteBrandVisual[]
  publicLinks?: WebsitePublicLinks
}

export interface CustomerModuleSwitches {
  startContractEnabled: boolean
  aiContractEnabled: boolean
  contractAuditEnabled: boolean
  contractCompareEnabled: boolean
  videoRecordingEnabled: boolean
  serviceAssistantEnabled: boolean
  rechargeEnabled: boolean
  inviteEnabled: boolean
  personalRegisterGiftContractCount: number | null
  enterpriseRegisterGiftContractCount: number | null
}

export const WEBSITE_PUBLIC_CONTENT_FIELDS = [
  'features',
  'advantages',
  'industries',
  'productImages',
  'brandVisuals',
  'publicLinks',
] as const

export interface SiteConfig {
  projectName: string
  companyName: string
  logo: string
  logoWhite: string
  logoIcon: string
  subtitle: string
  shareImage: string
  shareTitle: string
  shareDesc: string
  telphone: string
  qq: string
  weixin: string
  customerServiceQrCode: string
  address: string
  icpNo: string
  copyrightText: string
  privacySubject: string
  serviceAgreementSubject: string
  websiteEnabled: boolean
  websiteDomain: string
  websiteSeoTitle: string
  websiteSeoDescription: string
  websiteSeoKeywords: string
  websiteCtaText: string
  websiteCtaLink: string
  websiteDemoUrl: string
  websiteUserUrl: string
  websiteManageUrl: string
  websiteH5Url: string
  websiteMiniProgramQrCode: string
  websiteOpenPlatformEnabled: boolean
  websiteOpenPlatformUrl: string
  websiteContactEmail: string
  modules: CustomerModuleSwitches
  websiteContent: WebsiteContentConfig
}

const defaultModules: CustomerModuleSwitches = {
  startContractEnabled: true,
  aiContractEnabled: true,
  contractAuditEnabled: true,
  contractCompareEnabled: true,
  videoRecordingEnabled: true,
  serviceAssistantEnabled: true,
  rechargeEnabled: true,
  inviteEnabled: true,
  personalRegisterGiftContractCount: null,
  enterpriseRegisterGiftContractCount: null,
}

export const fallbackSiteConfig: SiteConfig = {
  projectName: '企业电子签约平台',
  companyName: '',
  logo: '',
  logoWhite: '',
  logoIcon: '',
  subtitle: '在线电子合同签署与归档工作台',
  shareImage: '',
  shareTitle: '企业电子合同在线签约平台',
  shareDesc: '提供合同模板、内部审批、实名核验、电子签章与归档下载服务。',
  telphone: '',
  qq: '',
  weixin: '',
  customerServiceQrCode: '',
  address: '',
  icpNo: '',
  copyrightText: '',
  privacySubject: '',
  serviceAgreementSubject: '',
  websiteEnabled: true,
  websiteDomain: '',
  websiteSeoTitle: '企业电子合同在线签约平台',
  websiteSeoDescription: '支持模板起草、身份核验、电子签章与合同归档，电脑和手机都能随时处理。',
  websiteSeoKeywords: '电子合同,在线签约,合同审批,合同模板,电子签名,电子签章,合同归档',
  websiteCtaText: '进入签约台',
  websiteCtaLink: '/pc/',
  websiteDemoUrl: '',
  websiteUserUrl: '/pc/',
  websiteManageUrl: '',
  websiteH5Url: '/h5/',
  websiteMiniProgramQrCode: '',
  websiteOpenPlatformEnabled: false,
  websiteOpenPlatformUrl: '',
  websiteContactEmail: '',
  modules: defaultModules,
  websiteContent: {},
}

function clean(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function cleanFlag(value: unknown, fallback = true) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  return fallback
}

function cleanOptionalCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  return Math.trunc(value)
}

const placeholderCompanyNames = new Set([
  '请配置运营主体',
  '一合通',
  '一合通服务',
  '一合通云签',
  '历史品牌',
  '历史品牌服务',
])

const placeholderEmailDomains = new Set([
  'example.com',
  'localhost',
  'yeeco.cn',
])

function normalizeIdentity(value: string) {
  return value.replace(/[\s\u3000]+/g, '').toLowerCase()
}

function cleanPublicCompanyName(value: unknown, projectName: string) {
  const candidate = clean(value, '')
  if (!candidate) return ''
  const normalized = normalizeIdentity(candidate)
  if (
    placeholderCompanyNames.has(normalized) ||
    normalized === normalizeIdentity(projectName) ||
    normalized === `${normalizeIdentity(projectName)}服务`
  ) {
    return ''
  }
  return candidate
}

function cleanPublicContactEmail(value: unknown) {
  const candidate = clean(value, '')
  if (!candidate) return ''
  const match = candidate.match(/^[^\s@]+@([^\s@]+)$/)
  if (!match || placeholderEmailDomains.has(match[1].toLowerCase())) {
    return ''
  }
  return candidate
}

function normalizeCtaLink(value: unknown, fallback: string) {
  const href = clean(value, fallback)
  if (href === '#contact') return '#cta'
  if (href === '#version-compare' || href === '/admin/') return '/pc/'
  return href
}

function normalizeUserPortalPath(value: unknown) {
  if (typeof value !== 'string') return fallbackSiteConfig.websiteUserUrl
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (trimmed === '/admin' || trimmed === '/admin/') return '/pc/'
  return resolvePublicHref(trimmed, '')
}

function normalizeOptionalEndpoint(value: unknown, defaultVal = '') {
  if (value === undefined) return defaultVal
  if (typeof value !== 'string' || !value.trim()) return ''
  return resolvePublicHref(value.trim(), '')
}

function resolveExternalHttpHref(value: unknown) {
  const href = resolvePublicHref(typeof value === 'string' ? value : '', '')
  return /^https?:\/\//i.test(href) ? href : ''
}

function sanitizeShowcaseImages(items: WebsiteShowcaseImage[] | undefined): WebsiteShowcaseImage[] | undefined {
  if (!Array.isArray(items)) return undefined
  return items
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const src = resolvePublicHref(item.src, '')
      if (!src || src.startsWith('#') || /^(mailto:|tel:)/i.test(src)) return null
      const category = item.category === 'mobile' || item.category === 'web' || item.category === 'admin'
        ? item.category
        : 'web'
      return {
        src,
        alt: sanitizeCustomerDescription(item.alt, '系统界面预览'),
        category,
      }
    })
    .filter((item): item is WebsiteShowcaseImage => Boolean(item))
}

export function applyFallbackRuntimeDefaults(
  config: SiteConfig,
  env: Readonly<Record<string, string | undefined>> = process.env,
): SiteConfig {
  const resolveEndpoint = (configured: string, ...fallbacks: Array<string | undefined>) => {
    if (/^https?:\/\//i.test(configured)) return configured
    const envFallback = fallbacks.find((value) => typeof value === 'string' && value.trim())
    if (envFallback) return resolvePublicHref(envFallback, configured)
    return configured
  }

  return {
    ...config,
    websiteUserUrl: resolveEndpoint(
      config.websiteUserUrl,
      env.YHT_USER_PORTAL_URL,
      env.NEXT_PUBLIC_USER_PORTAL_URL,
    ),
    websiteManageUrl: resolveEndpoint(
      config.websiteManageUrl,
      env.YHT_MANAGE_PORTAL_URL,
      env.NEXT_PUBLIC_MANAGE_PORTAL_URL,
    ),
    websiteH5Url: resolveEndpoint(
      config.websiteH5Url,
      env.YHT_H5_PORTAL_URL,
      env.NEXT_PUBLIC_H5_PORTAL_URL,
    ),
    websiteMiniProgramQrCode: resolvePublicHref(
      clean(
        env.YHT_MINI_PROGRAM_QR_CODE_URL || env.NEXT_PUBLIC_MINI_PROGRAM_QR_CODE_URL,
        config.websiteMiniProgramQrCode,
      ),
      config.websiteMiniProgramQrCode,
    ),
  }
}

function pickArray<T>(value: Record<string, unknown>, key: string) {
  return Array.isArray(value[key]) ? (value[key] as T[]) : undefined
}

function parseWebsiteContent(value: unknown): WebsiteContentConfig {
  if (typeof value !== 'string' || !value.trim()) {
    return {}
  }
  try {
    const parsed = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return sanitizeWebsiteContent(parsed as Record<string, unknown>)
  } catch {
    return {}
  }
}

function sanitizeCards(items: (WebsiteTextCard & WebsiteFeature)[] | undefined) {
  return items?.flatMap((item) => {
    const title = sanitizeCustomerDescription(item?.title, '')
    const description = sanitizeCustomerDescription(item?.description, '')
    if (!title || !description) return []
    const card: WebsiteTextCard & WebsiteFeature = { title, description }
    if (item.statusType === 'active' || item.statusType === 'beta') card.statusType = item.statusType
    if (item.variant === 'default' || item.variant === 'emphasized') card.variant = item.variant
    for (const key of ['icon', 'stats', 'detail', 'status', 'linkLabel', 'link'] as const) {
      const text = sanitizeCustomerDescription(item[key], '')
      if (text) card[key] = text
    }
    if (Array.isArray(item.tags)) {
      card.tags = item.tags.map((tag) => sanitizeCustomerDescription(tag, '')).filter(Boolean)
    }
    return [card]
  })
}

function sanitizeWebsiteContent(value: Record<string, unknown>): WebsiteContentConfig {
  const content: WebsiteContentConfig = {}
  content.features = sanitizeCards(pickArray<WebsiteFeature>(value, 'features'))
  content.advantages = sanitizeCards(pickArray<WebsiteTextCard>(value, 'advantages'))
  content.industries = sanitizeCards(pickArray<WebsiteTextCard>(value, 'industries'))
  content.productImages = sanitizeShowcaseImages(pickArray<WebsiteShowcaseImage>(value, 'productImages'))
  content.brandVisuals = pickArray<WebsiteBrandVisual>(value, 'brandVisuals')
  const publicLinks = value.publicLinks
  if (publicLinks && typeof publicLinks === 'object' && !Array.isArray(publicLinks)) {
    const links = publicLinks as Record<string, unknown>
    content.publicLinks = {
      openPlatformEnabled: links.openPlatformEnabled === true,
    }
  }
  return content
}

function resolveBrandConfigUrl() {
  const explicit = process.env.NEXT_PUBLIC_BRAND_CONFIG_URL || process.env.BRAND_CONFIG_URL
  if (explicit && /\/brand-config\/active$/i.test(explicit)) {
    return explicit
  }
  if (explicit) {
    return `${explicit.replace(/\/+$/, '')}/api/v1/brand-config/active`
  }
  const apiBase = process.env.NEXT_PUBLIC_API_BASE || process.env.YHT_API_BASE
  if (!apiBase) {
    return ''
  }
  return `${apiBase.replace(/\/+$/, '')}/api/v1/brand-config/active`
}

async function fetchBrandConfig(url: string) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 3000)
  try {
    return await fetch(url, {
      headers: { reload: '0', 'Cache-Control': 'no-cache' },
      cache: 'no-store',
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timeout)
  }
}

function unwrapPayload(payload: unknown): BrandConfig | null {
  if (!payload || typeof payload !== 'object') {
    return null
  }
  const data = (payload as { data?: unknown }).data
  if (data && typeof data === 'object') {
    return data as BrandConfig
  }
  return payload as BrandConfig
}

function sanitizeCustomerDescription(raw: unknown, fallback: string) {
  const candidate = clean(raw, '')
  if (!candidate) return fallback
  if (/私有化部署|开源前端|hx_qrcode_git|(?:^|\D)(?:699|980|1[,，]?280|1[,，]?680|1[,，]?880|2[,，]?280|2[,，]?680|2[,，]?980|3[,，]?980)(?!\d)/i.test(candidate)) {
    return fallback
  }
  return candidate
}

function sanitizeCustomerCtaText(raw: unknown, fallback: string) {
  const candidate = sanitizeCustomerDescription(raw, '')
  if (!candidate || /版本与价格|预约演示/.test(candidate)) {
    return fallback
  }
  return candidate
}

export function mergeSiteConfig(config?: BrandConfig | null): SiteConfig {
  if (!config) {
    return fallbackSiteConfig
  }
  const projectName = clean(config.projectName, fallbackSiteConfig.projectName)
  const companyName = cleanPublicCompanyName(config.companyName, projectName)
  const websiteContent = parseWebsiteContent(config.websiteContentJson)
  const publicLinks = websiteContent.publicLinks || {}
  const websiteOpenPlatformUrl = resolveExternalHttpHref(config.websiteOpenPlatformUrl)
  const squareAsset = clean(config.squareLogo || config.logoSquare || config.logoIcon, '')
  const mainLogo = clean(config.logo, fallbackSiteConfig.logo)

  const websiteUserUrl = config.websiteUserUrl === undefined
    ? fallbackSiteConfig.websiteUserUrl
    : normalizeUserPortalPath(config.websiteUserUrl)
  const websiteH5Url = normalizeOptionalEndpoint(config.websiteH5Url, fallbackSiteConfig.websiteH5Url)
  const websiteManageUrl = normalizeOptionalEndpoint(config.websiteManageUrl, '')
  const defaultCtaTarget = websiteUserUrl || websiteH5Url || '#platform-access'

  return {
    ...fallbackSiteConfig,
    projectName,
    companyName,
    logo: mainLogo,
    logoWhite: clean(config.logoWhite, fallbackSiteConfig.logoWhite),
    logoIcon: squareAsset || mainLogo,
    subtitle: sanitizeCustomerDescription(config.subtitle, fallbackSiteConfig.subtitle),
    shareImage: resolvePublicHref(config.shareImage, ''),
    shareTitle: sanitizeCustomerDescription(config.shareTitle, `${projectName} - ${fallbackSiteConfig.subtitle}`),
    shareDesc: sanitizeCustomerDescription(config.shareDesc, fallbackSiteConfig.shareDesc),
    telphone: clean(config.telphone, ''),
    qq: clean(config.qq, ''),
    weixin: clean(config.weixin, ''),
    customerServiceQrCode: resolvePublicHref(config.customerServiceQrCode, ''),
    address: clean(config.address, ''),
    icpNo: clean(config.icpNo, ''),
    copyrightText: clean(config.copyrightText, ''),
    privacySubject: cleanPublicCompanyName(config.privacySubject, projectName) || companyName,
    serviceAgreementSubject: cleanPublicCompanyName(config.serviceAgreementSubject, projectName) || companyName,
    websiteEnabled: cleanFlag(config.websiteEnabled, true),
    websiteDomain: clean(config.websiteDomain, ''),
    websiteSeoTitle: sanitizeCustomerDescription(config.websiteSeoTitle, `${projectName} - 在线电子签约平台`),
    websiteSeoDescription: sanitizeCustomerDescription(
      config.websiteSeoDescription,
      fallbackSiteConfig.websiteSeoDescription,
    ),
    websiteSeoKeywords: sanitizeCustomerDescription(config.websiteSeoKeywords, fallbackSiteConfig.websiteSeoKeywords),
    websiteCtaText: sanitizeCustomerCtaText(config.websiteCtaText, fallbackSiteConfig.websiteCtaText),
    websiteCtaLink: resolvePublicHref(
      normalizeCtaLink(config.websiteCtaLink, defaultCtaTarget),
      defaultCtaTarget,
    ),
    websiteDemoUrl: normalizeOptionalEndpoint(config.websiteDemoUrl, ''),
    websiteUserUrl,
    websiteManageUrl,
    websiteH5Url,
    websiteMiniProgramQrCode: resolvePublicHref(config.websiteMiniProgramQrCode, ''),
    websiteOpenPlatformEnabled: publicLinks.openPlatformEnabled === true && Boolean(websiteOpenPlatformUrl),
    websiteOpenPlatformUrl,
    websiteContactEmail: cleanPublicContactEmail(config.websiteContactEmail),
    modules: {
      startContractEnabled: cleanFlag(config.startContractEnabled, true),
      aiContractEnabled: cleanFlag(config.aiContractEnabled, true),
      contractAuditEnabled: cleanFlag(config.contractAuditEnabled, true),
      contractCompareEnabled: cleanFlag(config.contractCompareEnabled, true),
      videoRecordingEnabled: cleanFlag(config.videoRecordingEnabled, true),
      serviceAssistantEnabled: cleanFlag(config.serviceAssistantEnabled, true),
      rechargeEnabled: cleanFlag(config.rechargeEnabled, true),
      inviteEnabled: cleanFlag(config.inviteEnabled, true),
      personalRegisterGiftContractCount: cleanOptionalCount(config.personalRegisterGiftContractCount),
      enterpriseRegisterGiftContractCount: cleanOptionalCount(config.enterpriseRegisterGiftContractCount),
    },
    websiteContent,
  }
}

export async function getSiteConfig(): Promise<SiteConfig> {
  await connection()
  try {
    const brandConfigUrl = resolveBrandConfigUrl()
    if (!brandConfigUrl) {
      return applyFallbackRuntimeDefaults(fallbackSiteConfig)
    }
    const response = await fetchBrandConfig(brandConfigUrl)
    if (!response.ok) {
      return applyFallbackRuntimeDefaults(fallbackSiteConfig)
    }
    return applyFallbackRuntimeDefaults(mergeSiteConfig(unwrapPayload(await response.json())))
  } catch {
    return applyFallbackRuntimeDefaults(fallbackSiteConfig)
  }
}
