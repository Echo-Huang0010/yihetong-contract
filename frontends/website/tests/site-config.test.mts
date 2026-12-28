import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'next/server') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export async function connection() {}',
      }
    }
    if (specifier === './public-site' && context.parentURL?.endsWith('/lib/site-config.ts')) {
      return nextResolve(new URL('../lib/public-site.ts', import.meta.url).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const {
  WEBSITE_PUBLIC_CONTENT_FIELDS,
  applyFallbackRuntimeDefaults,
  fallbackSiteConfig,
  mergeSiteConfig,
} = await import('../lib/site-config.ts')

const here = path.dirname(fileURLToPath(import.meta.url))

test('W1: neutral white-label customer portal fallback contains zero software deployment prices, open-source repo ads, or vendor QR codes', () => {
  const serialized = JSON.stringify(fallbackSiteConfig)
  assert.doesNotMatch(serialized, /699|980|1,280|1280|1,680|1680|2,280|2280|2,480|1,880|2,680|2,980|2980|3,980|3980|私有化部署|AGPL|github\.com|gitee\.com|hx_qrcode_git|esign-manage-admin\.yi-types\.com/)
  assert.equal(fallbackSiteConfig.websiteUserUrl, '/pc/')
  assert.equal(fallbackSiteConfig.websiteH5Url, '/h5/')
  assert.equal(fallbackSiteConfig.websiteCtaLink, '/pc/')

  const portalSource = readFileSync(path.join(here, '..', 'components', 'portal', 'CustomerPortalHome.tsx'), 'utf8')
  assert.doesNotMatch(portalSource, /699|980|1,280|1280|1,680|1680|2,280|2280|2,980|2980|3,980|3980|hx_qrcode_git|Echo-Huang0010|Contract\.Pro|esign-manage-admin\.yi-types\.com/)
})

test('W1: publishes only customer-portal content fields (no versionCompare or techFeatures)', () => {
  assert.deepEqual(WEBSITE_PUBLIC_CONTENT_FIELDS, [
    'features',
    'advantages',
    'industries',
    'productImages',
    'brandVisuals',
    'publicLinks',
  ])

  const config = mergeSiteConfig({
    websiteSeoDescription: '面向企业提供私有化部署服务与 699 元套餐',
    websiteCtaText: '查看版本与价格',
    websiteCtaLink: '#version-compare',
    websiteContentJson: JSON.stringify({
      features: [{ title: '企业采购签约', description: '供应商在线核验签章' }],
      versionCompare: [{ feature: '卖软件价格' }],
    }),
  })

  assert.equal(config.websiteContent.features?.[0]?.title, '企业采购签约')
  assert.equal('versionCompare' in config.websiteContent, false)
  assert.equal(config.websiteCtaText, '进入签约台')
  assert.equal(config.websiteCtaLink, '/pc/')
  assert.doesNotMatch(config.websiteSeoDescription, /私有化部署|699/)
  for (const price of ['699', '980', '1,280', '1280', '1,680', '1680', '1,880', '1880', '2,280', '2280', '2,680', '2680', '2,980', '2980', '3,980', '3980']) {
    const offer = `软件套餐 ${price} 元`
    const portal = mergeSiteConfig({ websiteSeoDescription: offer, shareDesc: offer })
    assert.equal(portal.websiteSeoDescription, fallbackSiteConfig.websiteSeoDescription, `SEO 描述应过滤 ${price} 元报价`)
    assert.equal(portal.shareDesc, fallbackSiteConfig.shareDesc, `分享描述应过滤 ${price} 元报价`)
  }
})

test('W1: removes legacy sale offers and vendor codes while retaining customer document names and contact numbers', () => {
  const config = mergeSiteConfig({
    subtitle: '软件套餐 1,880 元',
    websiteCtaText: '购买 1880 元版本',
    telphone: '400-1880-8888',
    customerServiceQrCode: '/images/hx_qrcode_git.png',
    websiteMiniProgramQrCode: 'https://example.org/hx_qrcode_git.jpg',
    websiteContentJson: JSON.stringify({
      industries: [
        { title: '销售套餐', description: '699 元' },
        { title: ' 冷链 ', description: '现场签收', tags: [' 验收单 ', null, ' ', '1,680 元'], detail: '购买 2,680 元' },
      ],
      advantages: [{ title: '软件部署', description: '1,880 元' }],
      features: [{ title: '   ', description: '无标题' }],
      productImages: [{ src: '/images/hx_qrcode_git.jpg', category: 'web' }],
    }),
  })
  assert.equal(config.subtitle, fallbackSiteConfig.subtitle)
  assert.equal(config.websiteCtaText, fallbackSiteConfig.websiteCtaText)
  assert.equal(config.telphone, '400-1880-8888')
  assert.equal(config.customerServiceQrCode, '')
  assert.equal(config.websiteMiniProgramQrCode, '')
  assert.deepEqual(config.websiteContent.industries, [{ title: '冷链', description: '现场签收', tags: ['验收单'] }])
  assert.deepEqual(config.websiteContent.productImages, [])
  assert.deepEqual(config.websiteContent.advantages, [])
  assert.deepEqual(config.websiteContent.features, [])
})

test('W2: links identity, endpoints, customer-service QR, and all module switches directly from Manage Admin brand-config', () => {
  const config = mergeSiteConfig({
    projectName: '华东智造签约中心',
    subtitle: '供应链在线电子合同门户',
    companyName: '华东智造科技有限公司',
    logo: 'https://sign.hd-mfg.cn/r/public/logo.png',
    logoWhite: 'https://sign.hd-mfg.cn/r/public/logo-white.png',
    logoSquare: 'https://sign.hd-mfg.cn/r/public/logo-icon.png',
    telphone: '400-820-8899',
    weixin: 'hd_mfg_sign',
    qq: '80012345',
    customerServiceQrCode: 'https://sign.hd-mfg.cn/r/public/cs-qr.png',
    address: '上海市浦东新区张江高科园区',
    icpNo: '沪ICP备20260088号-1',
    copyrightText: 'Copyright © 2026 华东智造科技有限公司',
    websiteContactEmail: 'contract@hd-mfg.cn',
    websiteEnabled: true,
    websiteUserUrl: '/pc/',
    websiteH5Url: '/h5/',
    websiteManageUrl: '/manage/',
    websiteMiniProgramQrCode: 'https://sign.hd-mfg.cn/r/public/mini-qr.png',
    startContractEnabled: 1,
    aiContractEnabled: 0,
    contractAuditEnabled: 0,
    contractCompareEnabled: 1,
    videoRecordingEnabled: 0,
    serviceAssistantEnabled: 1,
    rechargeEnabled: 0,
    personalRegisterGiftContractCount: 3,
    enterpriseRegisterGiftContractCount: 10,
  })

  assert.equal(config.projectName, '华东智造签约中心')
  assert.equal(config.companyName, '华东智造科技有限公司')
  assert.equal(config.logoIcon, 'https://sign.hd-mfg.cn/r/public/logo-icon.png')
  assert.equal(config.customerServiceQrCode, 'https://sign.hd-mfg.cn/r/public/cs-qr.png')
  assert.equal(config.qq, '80012345')
  assert.equal(config.websiteUserUrl, '/pc/')
  assert.equal(config.websiteH5Url, '/h5/')
  assert.equal(config.websiteManageUrl, '/manage/')
  assert.equal(config.modules.aiContractEnabled, false)
  assert.equal(config.modules.contractAuditEnabled, false)
  assert.equal(config.modules.contractCompareEnabled, true)
  assert.equal(config.modules.videoRecordingEnabled, false)
  assert.equal(config.modules.personalRegisterGiftContractCount, 3)
  assert.equal(config.modules.enterpriseRegisterGiftContractCount, 10)
})

test('W2: clearing endpoints or disabling websiteEnabled in Manage Admin takes immediate effect and normalizes legacy /admin/ to /pc/', () => {
  const legacyUpgraded = mergeSiteConfig({
    websiteEnabled: 0,
    websiteUserUrl: '/admin/',
    websiteH5Url: '',
    websiteManageUrl: '',
    companyName: '请配置运营主体',
    websiteContactEmail: 'support@example.com',
  })

  assert.equal(legacyUpgraded.websiteEnabled, false)
  assert.equal(legacyUpgraded.websiteUserUrl, '/pc/')
  assert.equal(legacyUpgraded.websiteH5Url, '')
  assert.equal(legacyUpgraded.websiteManageUrl, '')
  assert.equal(legacyUpgraded.companyName, '')
  assert.equal(legacyUpgraded.websiteContactEmail, '')
})

test('W2: runtime env overrides relative paths in multi-subdomain deployments while keeping absolute backend URLs authoritative', () => {
  const multiDomain = applyFallbackRuntimeDefaults(mergeSiteConfig({
    websiteUserUrl: '/pc/',
    websiteH5Url: '/h5/',
  }), {
    YHT_USER_PORTAL_URL: 'https://pc.customer.cn/',
    YHT_H5_PORTAL_URL: 'https://h5.customer.cn/',
  })
  assert.equal(multiDomain.websiteUserUrl, 'https://pc.customer.cn/')
  assert.equal(multiDomain.websiteH5Url, 'https://h5.customer.cn/')

  const explicitBackend = applyFallbackRuntimeDefaults(mergeSiteConfig({
    websiteUserUrl: 'https://sign-portal.customer.cn/',
  }), {
    YHT_USER_PORTAL_URL: 'https://fallback.customer.cn/',
  })
  assert.equal(explicitBackend.websiteUserUrl, 'https://sign-portal.customer.cn/')
})

test('W2: rejects unsafe javascript/data URLs in customer-service QR, mini-program QR,showcase images, and openPlatformUrl', () => {
  const config = mergeSiteConfig({
    customerServiceQrCode: 'javascript:alert(1)',
    websiteMiniProgramQrCode: 'javascript:alert(1)',
    websiteOpenPlatformUrl: '/local/not-external',
    websiteContentJson: JSON.stringify({
      publicLinks: { openPlatformEnabled: true },
      productImages: [
        { src: 'javascript:alert(1)', alt: 'bad', category: 'web' },
        { src: 'https://sign.customer.cn/r/public/web.png', alt: 'good', category: 'web' },
      ],
    }),
  })

  assert.equal(config.customerServiceQrCode, '')
  assert.equal(config.websiteMiniProgramQrCode, '')
  assert.equal(config.websiteOpenPlatformEnabled, false)
  assert.equal(config.websiteContent.productImages?.length, 1)
  assert.equal(config.websiteContent.productImages?.[0]?.src, 'https://sign.customer.cn/r/public/web.png')
})
