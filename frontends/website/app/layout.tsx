import type { Metadata, Viewport } from 'next'
import './globals.css'
import { getSiteConfig } from '@/lib/site-config'
import type { SiteConfig } from '@/lib/site-config'

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

function resolveMetadataBase(domain: string) {
  const fallback = 'https://localhost'
  const raw = domain || fallback
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  try {
    return new URL(withScheme)
  } catch {
    return new URL(fallback)
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const config = await getSiteConfig()
  const keywords = config.websiteSeoKeywords
    .split(',')
    .map((keyword) => keyword.trim())
    .filter(Boolean)

  return {
    metadataBase: resolveMetadataBase(config.websiteDomain),
    title: config.websiteSeoTitle,
    description: config.websiteSeoDescription,
    keywords,
    authors: [{ name: config.projectName }],
    robots: config.websiteEnabled ? undefined : { index: false, follow: false },
    icons: config.logoIcon || config.logo ? {
      icon: config.logoIcon || config.logo,
      shortcut: config.logoIcon || config.logo,
    } : undefined,
    openGraph: {
      title: config.websiteSeoTitle,
      description: config.websiteSeoDescription,
      type: 'website',
      images: config.shareImage ? [config.shareImage] : undefined,
    },
  }
}

function buildEnabledFeatureList(config: SiteConfig) {
  const configured = (config.websiteContent.features || [])
    .map((item) => item.title)
    .filter(Boolean)
  if (configured.length > 0) return configured

  const list = ['合同模板与签署前审批', '电脑与手机多端签约协同']
  if (config.modules.startContractEnabled) list.unshift('合同起草与多方电子签署')
  if (config.modules.aiContractEnabled || config.modules.contractAuditEnabled) list.push('智能起草与条款风险审查')
  if (config.modules.contractCompareEnabled) list.push('双版本合同文本比对')
  if (config.modules.videoRecordingEnabled) list.push('视频签署意愿存证')
  return list
}

function createJsonLd(config: SiteConfig) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: config.projectName,
    description: config.websiteSeoDescription,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    provider: {
      '@type': 'Organization',
      name: config.projectName,
    },
    featureList: buildEnabledFeatureList(config),
  }
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const siteConfig = await getSiteConfig()

  return (
    <html lang="zh-CN" data-brand="neutral" data-context="presentation">
      <body>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(createJsonLd(siteConfig)) }}
        />
        {children}
      </body>
    </html>
  )
}
