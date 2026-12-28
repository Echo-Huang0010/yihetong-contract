import Image from 'next/image'
import { useState } from 'react'
import {
  Building2, ChevronRight, Factory, FileStack, FileText, Folder, FolderLock, HardHat, Inbox, LayoutTemplate,
  type LucideIcon, MonitorCog, ShieldCheck, Smartphone, Stamp, Truck, UserRoundCheck, UsersRound,
} from 'lucide-react'
import type { SiteConfig, WebsiteContentConfig, WebsiteTextCard } from '@/lib/site-config'
import { PortalHandwriteSvg, PortalIconAdmin, PortalIconDesktop, PortalIconMobile, PortalIconSeal, PortalVermilionSealSvg } from './PortalIcons'

type IllustratedCard = WebsiteTextCard & { Icon?: LucideIcon }

function defaultIndustries(modules: SiteConfig['modules']): IllustratedCard[] {
  return [
    { Icon: Factory, title: '采购与供应链制造', stats: '多页防抽换', description: '供应商在线核价会签，技术附件自动加盖骑缝章。', tags: ['采购订单', '年度供货框架', '质量保证协议', '月度对账结算单'] },
    { Icon: UsersRound, title: '人事入职与企业用工', stats: '批量发签', description: '按入职名单批量发出短信，异地员工用手机签约。', tags: ['劳动合同', '保密与竞业协议', '岗位调动确认单', '离职交接单'] },
    { Icon: Truck, title: '商贸经销与仓储物流', stats: '现场签收', description: '手机确认收货，承运方和仓库可随时查阅回单。', tags: ['区域经销授权书', '货物承运合同', '入库验收单', '返利确认函'] },
    { Icon: HardHat, title: '工程建设与劳务分包', stats: '分权用印', description: '项目部逐级审批，按授权范围加盖工程用章。', tags: ['专业分包合同', '机械设备租赁单', '安全生产责任书', '工程签证单'] },
    { Icon: MonitorCog, title: '技术开发与企业服务', stats: '变更留痕', description: modules.contractCompareEnabled ? '逐字比对需求变更条款，分阶段确认交付与验收。' : '记录需求变更条款，分阶段确认交付与验收。', tags: ['技术服务合同', '委托开发协议', '保密承诺函', '阶段交付验收书'] },
    { Icon: Building2, title: '商业物业与设备租赁', stats: '到期提醒', description: modules.videoRecordingEnabled ? '重点租约保留双录凭证，租期将满时提醒续签。' : '双方在线确认租赁条款，租期将满时提醒续签。', tags: ['商铺办公租赁合同', '物业管理协议', '设备融资租赁单', '押金确认单'] },
  ]
}

const advantages: IllustratedCard[] = [
  { Icon: Stamp, title: '印章分权严防私盖', description: '根据角色和审批结果授权，每次盖章都可追溯。' },
  { Icon: Smartphone, title: '手机免装签署', description: '合作方点开短信链接即可核对身份、签名或盖章。' },
  { Icon: LayoutTemplate, title: '锁定标准条款', description: '固定模板正文，业务人员只需填写开放字段。' },
  { Icon: FolderLock, title: '加密归档与查验', description: '按主体或编号查找合同，下载原件并核验签章。' },
]

function cards(custom: WebsiteTextCard[] | undefined, fallback: IllustratedCard[]): IllustratedCard[] {
  const valid = custom?.filter((item) => item?.title && item.description)
  return valid?.length ? valid : fallback
}

function documentList(item: WebsiteTextCard) {
  const documents = item.detail?.match(/^\s*常用文书\s*[：:]\s*([\s\S]+)$/)?.[1]
  const names = documents?.split(/[、，,；;\n]/).map((name) => name.trim()).filter(Boolean) ?? []
  const labels = [...new Set([...names, ...(item.tags || [])])]
  return { labels, detail: documents ? undefined : item.detail }
}

function Documents({ item }: { item: WebsiteTextCard }) {
  const { labels, detail } = documentList(item)
  return (
    <>
      {detail && <p>{detail}</p>}
      {labels.length > 0 && <ul className="cp-documents" aria-label="常用文书">{labels.map((name) => <li key={name} className="cp-chip">{name}</li>)}</ul>}
    </>
  )
}

// Match custom industries by subject, independent of their order in the admin list.
const scenes = [
  [/人事|用工|劳动|入职|员工/, 'scene-hr-mobile-sign'],
  [/物流|运输|仓储|冷链|货运|配送/, 'neutral-archive-showcase'],
  [/租赁|物业|双录|见证/, 'scene-video-witness'],
  [/开发|技术|审查|比对|法务/, 'scene-ai-clause-diff'],
  [/采购|供应链|制造|供货/, 'scene-procurement-straddle'],
] as const

function DocumentStage({ item }: { item: WebsiteTextCard }) {
  const scene = /手机现场|手机签|移动签|手写/.test(item.description) ? 'scene-hr-mobile-sign'
    : scenes.find(([subject]) => subject.test(item.title))?.[1] ?? 'neutral-contract-hero'
  const [selected, setSelected] = useState(0)
  const { labels, detail } = documentList(item)
  const sample = labels[selected] || labels[0] || item.title
  return (
    <article className="cp-industry" id="cp-industry">
      <div className="cp-sample-stage" aria-hidden="true">
        <Image unoptimized loading="eager" src={`/nano-visuals/${scene}.jpg`} data-scene={scene} width={1344} height={756} alt="" />
        <div className="cp-sample light" data-brand="neutral" data-theme="light" key={sample}>
          <div><strong>{sample}</strong><PortalHandwriteSvg /></div>
          <PortalVermilionSealSvg label="签章样本" />
        </div>
      </div>
      <div className="cp-industry-copy">
        <h3>{item.title}</h3>
        {item.stats && <small><ShieldCheck size={17} />{item.stats}</small>}
        <p>{item.description}</p>
        {detail && <p>{detail}</p>}
        {labels.length > 0 && (
          <div className="cp-documents" role="group" aria-label="常用文书">
            {labels.map((name, i) => labels.length === 1 ? <span className="cp-chip" key={name}>{name}</span> : (
              <button type="button" key={name} aria-pressed={sample === name} onClick={() => setSelected(i)}>
                <FileText size={16} />{name}
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}

export function Industries({ content, modules }: { content: WebsiteContentConfig; modules: SiteConfig['modules'] }) {
  const [selected, setSelected] = useState(0)
  const items = cards(content.industries, defaultIndustries(modules))
  const active = items[selected] ?? items[0]
  return (
    <section id="industries" className="cp-section cp-wrap">
      <header className="cp-heading"><h2>行业签约场景与常用文书</h2></header>
      {items.length > 1 && (
        <div className="cp-industry-tabs" role="group" aria-label="选择行业">
          {items.map((item, i) => {
            const Icon = item.Icon ?? FileStack
            return (
              <button type="button" key={i} aria-pressed={item === active} aria-controls="cp-industry" onClick={() => setSelected(i)}>
                <Icon size={19} strokeWidth={1.6} />{item.title}
              </button>
            )
          })}
        </div>
      )}
      <div aria-live="polite"><DocumentStage item={active} key={`${selected}-${active.title}`} /></div>
    </section>
  )
}

const terminals = [
  {
    key: 'web', label: '电脑端', Icon: PortalIconDesktop,
    views: [
      { title: '待我处理', Icon: Inbox, rows: [
        ['年度物资采购框架协议', '内部审批已通过', '待我盖章'],
        ['技术开发保密补充协议', '合作方已签章', '待我复核'],
        ['供应商月度结算单', '已收到签署通知', '待我确认'],
      ] },
      { title: '合同台账', Icon: Folder, rows: [
        ['年度技术服务采购合同', '双方已完成实名核验', '已归档'],
        ['渠道合作框架协议', '按顺序签署', '待对方签署'],
        ['员工入职保密协议', '手机签署完成', '已归档'],
      ] },
      { title: '常用模板', Icon: LayoutTemplate, rows: [
        ['标准采购订单合同模板', '开放金额与交期', '正文锁定'],
        ['人事劳动与保密模板', '支持批量导入名单', '正文锁定'],
      ] },
    ],
  },
  {
    key: 'mobile', label: '移动端', Icon: PortalIconMobile,
    views: [
      { title: '待我签署', Icon: Inbox, rows: [
        ['设备租赁确认单', '实名核验通过', '待我签章'],
        ['供应商月度结算单', '手机签署通知', '待我确认'],
      ] },
      { title: '已完成合同', Icon: Folder, rows: [
        ['季度仓储服务协议', '双方企业印章有效', '已归档'],
        ['项目交付验收确认书', '个人实名签名', '已归档'],
      ] },
    ],
  },
  {
    key: 'admin', label: '管理端', Icon: PortalIconAdmin,
    views: [
      { title: '签署前审批', Icon: UserRoundCheck, rows: [
        ['大额采购合同审批流', '业务主管、法务与负责人依次审批', '审批中'],
        ['外发补充协议审批单', '可发送签署链接', '已通过'],
      ] },
      { title: '印章与成员', Icon: Stamp, rows: [
        ['企业电子合同专用章', '仅采购部与法务部可用', '审批后可用'],
        ['人事专用电子印章', '仅限标准入职与保密模板', '已授权'],
      ] },
    ],
  },
] as const

export function Terminals({ config }: { config: SiteConfig }) {
  const [tab, setTab] = useState(0)
  const [viewIndex, setViewIndex] = useState(0)
  const highlights = cards(config.websiteContent.advantages, advantages)
  const terminal = terminals[tab]
  const view = terminal.views[viewIndex] ?? terminal.views[0]
  const image = config.websiteContent.productImages?.find((img) => img.category === terminal.key)
  return (
    <section id="terminals" className="cp-section cp-wrap">
      <h2 id="showcase">印章管控与三端工作台</h2>
      <div className="cp-terminals">
        <div className="cp-advantages">
          {highlights.map((item, i) => {
            const Icon = item.Icon ?? ShieldCheck
            return (
              <article key={`${i}-${item.title}`}>
                <Icon size={22} strokeWidth={1.5} />
                <div>
                  <h3>{item.title}</h3>{item.stats && <small>{item.stats}</small>}
                  <p>{item.description}</p><Documents item={item} />
                </div>
              </article>
            )
          })}
        </div>
        <div className="cp-app crop-frame" data-context="product">
          <div className="cp-tabs" role="group" aria-label="切换终端画面">
            {terminals.map(({ key, label, Icon }, i) => (
              <button className="v2-pressable" key={key} type="button" aria-pressed={tab === i} onClick={() => { setTab(i); setViewIndex(0) }}><Icon size={18} />{label}</button>
            ))}
          </div>
          {image ? <Image width={1280} height={720} unoptimized className="cp-upload" src={image.src} alt={image.alt} /> : (
            <div className="cp-window" key={terminal.key} aria-label={`${terminal.label}工作台预览`}>
              <aside>
                <strong><PortalIconSeal size={22} />签约中心</strong>
                {terminal.views.map(({ title, Icon }, i) => (
                  <button type="button" key={title} aria-pressed={viewIndex === i} onClick={() => setViewIndex(i)}>
                    <Icon size={16} />{title}
                  </button>
                ))}
              </aside>
              <div className="cp-files">
                <header><span>{config.projectName}</span><ChevronRight size={14} /><strong>{view.title}</strong></header>
                {view.rows.map(([title, meta, status]) => (
                  <div key={title}>
                    <FileText size={22} strokeWidth={1.5} />
                    <span><strong>{title}</strong><small>{meta}</small></span>
                    <span className={status.startsWith('待') ? 'cp-wait' : 'cp-verified'}>{status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
