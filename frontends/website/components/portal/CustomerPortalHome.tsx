'use client'

import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Image from 'next/image'
import { ArrowUp, ArrowUpRight, BadgeCheck, FileLock2, Phone, Plus, ScanFace } from 'lucide-react'
import type { SiteConfig } from '@/lib/site-config'
import { ContractPaper, CapabilityStudio, getCapabilities } from './SigningStudio'
import { Lifecycle, Governance, Compliance, IntegrationFlow } from './ContractFlow'
import { Industries, Terminals } from './PortalShowcase'
import {
  PortalIconAdmin, PortalIconApi, PortalIconDesktop, PortalIconMobile,
  PortalIconMoon, PortalIconSeal, PortalIconSun,
} from './PortalIcons'

const safeguards = [
  [ScanFace, '实名核验'], [BadgeCheck, '数字证书'], [FileLock2, '防篡改归档'],
] as const

const questions = [
  ['电子合同和纸质盖章原件有同等法律效力吗？', '在适用《电子签名法》的情形下，可靠的电子签名与手写签名或盖章具有同等法律效力。'],
  ['收到签署短信后，需要下载软件吗？', '无需下载。点开短信链接，核实合同内容和身份后，即可手写签名或加盖授权印章。'],
  ['企业首次认证要准备哪些材料？', '准备营业执照和法定代表人或授权经办人的实名信息，按提示完成对公核验或人脸认证。'],
  ['多页合同如何防止抽页或换页？', '两页及以上可加盖骑缝章。签署时锁定全文摘要，替换或删减页面后验签会提示改动。'],
  ['发出后发现填错了金额，或对方迟迟未签怎么办？', '各方签齐前，发起人可撤回合同，改好后重发。临近截止日期可在合同台账发送短信提醒。'],
  ['签完后怎么下载合同、核验印章？', '从手机签署页或电脑工作台下载归档 PDF，用支持验签的阅读器查验证书、时间戳和原文。'],
]

function external(href: string) {
  return /^https?:/i.test(href) ? { target: '_blank', rel: 'noopener noreferrer' } : {}
}

function getContacts(config: SiteConfig) {
  const phone = config.telphone
  const email = config.websiteContactEmail
  return [
    { label: '客服电话', value: phone, href: /^[+\d][\d\s()+-]{4,29}$/.test(phone) ? `tel:${phone.replace(/\s+/g, '')}` : undefined },
    { label: '客服微信', value: config.weixin },
    { label: '客服 QQ', value: config.qq },
    { label: '联系邮箱', value: email, href: `mailto:${email}` },
    { label: '联系地址', value: config.address },
  ].filter((item) => item.value)
}

function getEntries(config: SiteConfig) {
  return [
    { title: '电脑签约工作台', hint: '起草、审批与归档', href: config.websiteUserUrl, Icon: PortalIconDesktop },
    { title: '手机网页免装签署', hint: '实名核验与手写签名', href: config.websiteH5Url, Icon: PortalIconMobile },
    { title: '运营管理后台', hint: '成员、权限与印章', href: config.websiteManageUrl, Icon: PortalIconAdmin },
    { title: '开放接口门户', hint: '查阅业务对接文档', href: config.websiteOpenPlatformEnabled ? config.websiteOpenPlatformUrl : '', Icon: PortalIconApi },
  ].filter((item) => item.href)
}

function Horizon({ name }: { name: string }) {
  return (
    <div className="cp-horizon v2-spot" aria-hidden="true"
      onPointerMove={({ currentTarget, pointerType, nativeEvent }) => {
        if (pointerType !== 'mouse' || document.documentElement.dataset.reducedMotion === 'true' ||
          !window.matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return
        currentTarget.style.setProperty('--sx', `${nativeEvent.offsetX}px`)
        currentTarget.style.setProperty('--sy', `${nativeEvent.offsetY}px`)
        currentTarget.dataset.spot = 'true'
      }}
      onPointerLeave={({ currentTarget }) => { delete currentTarget.dataset.spot }}>
      <strong>{name}</strong>
    </div>
  )
}

const themeKey = 'yht-portal-theme'

function subscribeToTheme(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener(themeKey, notify)
  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener(themeKey, notify)
  }
}

export default function CustomerPortalHome({ config }: { config: SiteConfig }) {
  const dark = useSyncExternalStore(subscribeToTheme, () => localStorage.getItem(themeKey) === 'dark', () => false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])
  useEffect(() => {
    if (!menuOpen) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuButton.current?.focus()
      }
    }
    const wide = window.matchMedia('(min-width: 1101px)')
    const close = () => setMenuOpen(false)
    wide.addEventListener('change', close)
    window.addEventListener('keydown', onEscape)
    return () => {
      wide.removeEventListener('change', close)
      window.removeEventListener('keydown', onEscape)
    }
  }, [menuOpen])

  function toggleTheme() {
    localStorage.setItem(themeKey, dark ? 'light' : 'dark')
    window.dispatchEvent(new Event(themeKey))
  }

  const capabilities = getCapabilities(config)
  const entries = getEntries(config)
  const contacts = getContacts(config)
  const hasEntriesSection = entries.length > 0 || Boolean(config.websiteMiniProgramQrCode)
  const hasContactSection = contacts.length > 0 || Boolean(config.customerServiceQrCode)
  const logo = dark && config.logoWhite ? config.logoWhite : config.logo
  const { personalRegisterGiftContractCount: personal, enterpriseRegisterGiftContractCount: enterprise } = config.modules
  const giftSummary = [
    personal && `个人新注册赠 ${personal} 份合同`,
    enterprise && `企业认证赠 ${enterprise} 份合同`,
  ].filter(Boolean).join(' · ')
  const target = config.websiteCtaLink || config.websiteUserUrl || config.websiteH5Url || '#platform-access'
  const missingTarget = (target === '#cta' && !hasContactSection) || (target === '#platform-access' && !hasEntriesSection)
  const primaryHref = missingTarget ? config.websiteUserUrl || config.websiteH5Url || (capabilities.length ? '#capabilities' : '#lifecycle') : target
  const primaryLabel = missingTarget ? (primaryHref === '#capabilities' ? '查看核心能力' : primaryHref === '#lifecycle' ? '签署流程' : '进入签约台') : config.websiteCtaText
  const signActions = (
    <div className="cp-actions">
      <a className="cp-btn v2-pressable" href={primaryHref} {...external(primaryHref)}>{primaryLabel}<ArrowUpRight size={17} aria-hidden="true" /></a>
      {config.websiteH5Url && config.websiteH5Url !== primaryHref ? (
        <a className="cp-secondary" href={config.websiteH5Url} {...external(config.websiteH5Url)}><PortalIconMobile size={18} />手机端签署</a>
      ) : config.websiteMiniProgramQrCode ? (
        <a className="cp-secondary" href="#mini-program">小程序扫码</a>
      ) : null}
    </div>
  )
  const chapters = [
    ...(capabilities.length ? [['capabilities', '核心能力']] : []),
    ['lifecycle', '签署流程'], ['governance', '印章分权'],
    ['compliance', '法律存证'], ['industries', '行业场景'], ['faq', '常见问答'],
  ]
  const nav = [
    ...(hasEntriesSection ? [['platform-access', '签约入口']] : []),
    ...chapters,
    ...(hasContactSection ? [['contact', '客服支持']] : []),
  ]
  const identity = <>
    {logo ? <Image unoptimized width={32} height={32} src={logo} alt="" /> : <span className="cp-mark"><PortalIconSeal size={24} /></span>}
    <strong>{config.projectName}</strong>
  </>
  const copyright = config.copyrightText || `© ${new Date().getFullYear()} ${config.projectName}`

  return (
    <div className="cp-portal" style={{ '--letters': Array.from(config.projectName).length } as CSSProperties}>
      <a className="skip-link" href="#main-content">跳至正文内容</a>
      <header className="cp-topbar">
        <div className="cp-wrap cp-bar">
          <a href="#top" className="cp-brand" aria-label={`${config.projectName}首页`}>{identity}</a>
          <nav aria-label="主导航" id="cp-nav" className="cp-nav" data-open={menuOpen}>
            {nav.map(([id, label]) => (
              <a key={id} className={id === 'platform-access' || id === 'governance' ? 'cp-menu-entry' : undefined} href={`#${id}`} onClick={() => setMenuOpen(false)}>{label}</a>
            ))}
          </nav>
          <div className="cp-actions">
            <button type="button" className="cp-theme" onClick={toggleTheme} aria-pressed={dark} aria-label="切换明暗外观">
              {dark ? <PortalIconSun /> : <PortalIconMoon />}{dark ? '浅色' : '深色'}
            </button>
            <a className="cp-btn" href={primaryHref} {...external(primaryHref)}>{primaryLabel}</a>
            <button ref={menuButton} className="cp-menu" type="button" aria-expanded={menuOpen} aria-controls="cp-nav"
              onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? '关闭' : '菜单'}</button>
          </div>
        </div>
        {menuOpen && <div className="cp-scrim" aria-hidden="true" onClick={() => setMenuOpen(false)} />}
      </header>
      <main id="main-content" inert={menuOpen}>
        <section id="top" className="cp-hero drafting-canvas">
          <div className="cp-wrap cp-spread">
            <div className="cp-guides" aria-hidden="true" />
            <div className="cp-intro">
              <h1>{config.projectName}</h1>
              <p>{config.subtitle}</p>
              {signActions}
              <ul className="cp-trust" aria-label="签署保障">
                {safeguards.map(([Icon, label]) => (
                  <li key={label}><Icon size={18} strokeWidth={1.6} aria-hidden="true" />{label}</li>
                ))}
              </ul>
              {giftSummary && <span className="cp-gift font-data">{giftSummary}</span>}
            </div>
            <ContractPaper company={config.projectName} />
          </div>
          {hasEntriesSection && (
            <nav id="platform-access" className="cp-access" aria-label="多端签约与管理入口">
              <div className="cp-wrap cp-dock">
                {entries.map(({ title, hint, href, Icon }) => (
                  <a key={title} href={href} {...external(href)}>
                    <span className="cp-dock-icon"><Icon size={26} /></span>
                    <span><strong>{title}</strong><small>{hint}</small></span><ArrowUpRight size={17} />
                  </a>
                ))}
                {config.websiteMiniProgramQrCode && (
                  <div id="mini-program"><Image unoptimized width={64} height={64} src={config.websiteMiniProgramQrCode} alt={`${config.projectName}微信小程序码`} />微信扫码签署</div>
                )}
              </div>
            </nav>
          )}
        </section>

        <CapabilityStudio items={capabilities} href={primaryHref} label={primaryLabel} />
        <div className="cp-stone">
          <Lifecycle />
          <Governance />
        </div>
        <Compliance />
        <Industries content={config.websiteContent} modules={config.modules} />
        <div className="cp-stone"><Terminals config={config} /></div>

        <section id="integration" className="cp-section cp-wrap">
          <header className="cp-heading">
            <h2>业务系统自动发签与归档对接</h2>
            {config.websiteOpenPlatformEnabled && config.websiteOpenPlatformUrl && (
              <a className="cp-secondary" href={config.websiteOpenPlatformUrl} {...external(config.websiteOpenPlatformUrl)}>打开接口门户<ArrowUpRight size={16} /></a>
            )}
          </header>
          <IntegrationFlow />
        </section>
        <section id="faq" className="cp-section cp-wrap cp-faq">
          <h2>签署与核验常见问题解答</h2>
          <div>
            {questions.map(([question, answer], i) => (
              <details key={question} name="signer-faq" open={i === 0}>
                <summary>{question}<Plus aria-hidden="true" size={18} /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="cp-wrap cp-closing" aria-labelledby="closing-title">
          <div className="cp-sign">
            <h2 id="closing-title">在线发起电子签署，全程留痕可查</h2>
            {signActions}
          </div>
          {hasContactSection && (
            <section id="contact" className="cp-contact" aria-labelledby="cta">
              <div>
                <h3 id="cta">联系客服与支持</h3>
                {contacts.length > 0 && <dl>{contacts.map(({ label, value, href }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="font-data">{href ? (
                      <a href={href}>{href.startsWith('tel:') && <Phone size={18} aria-hidden="true" />}{value}</a>
                    ) : value}</dd>
                  </div>
                ))}</dl>}
              </div>
              {config.customerServiceQrCode && (
                <figure>
                  <Image unoptimized width={96} height={96} src={config.customerServiceQrCode} alt={`${config.projectName}客服二维码`} />
                  <figcaption>扫码联系客服</figcaption>
                </figure>
              )}
            </section>
          )}
        </section>
      </main>
      <footer inert={menuOpen} className="cp-footer">
        <div className="cp-wrap">
          <div className="cp-directory">
            <div className="cp-identity">
              <div className="cp-brand">{identity}</div>
              {config.subtitle && <p>{config.subtitle}</p>}
            </div>
            <nav aria-label="页面导航">
              <h3>页面导航</h3>
              <div className="cp-index">{chapters.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</div>
            </nav>
            {entries.length > 0 && (
              <nav aria-label="多端直达">
                <h3>多端直达</h3>
                {entries.map(({ title, href }) => (
                  <a key={title} href={href} {...external(href)}>{title}<ArrowUpRight size={16} aria-hidden="true" /></a>
                ))}
              </nav>
            )}
          </div>
          <Horizon name={config.projectName} />
          <div className="cp-legal">
            <div className="font-data"><span>{copyright}</span>{config.icpNo && <span>{config.icpNo}</span>}</div>
            <a className="v2-pressable" href="#top">返回顶部<ArrowUp size={17} aria-hidden="true" /></a>
          </div>
        </div>
      </footer>
    </div>
  )
}
