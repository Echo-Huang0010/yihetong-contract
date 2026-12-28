import { useState } from 'react'
import { ArrowRight, Check, ChevronRight, FileCheck2, LockKeyhole, Stamp } from 'lucide-react'
import { resolvePublicHref } from '@/lib/public-site'
import type { SiteConfig, WebsiteFeature } from '@/lib/site-config'
import {
  PortalHandwriteSvg, PortalIconAudit, PortalIconCheck, PortalIconDiff, PortalIconSeal,
  PortalIconShield, PortalIconTemplate, PortalIconUsers, PortalIconVideo,
  PortalStraddleSealSvg, PortalVermilionSealSvg,
} from './PortalIcons'

const modes = [
  ['企业公章', '双方完成企业实名核验并加盖合同专用章后，本协议生效。', '双方签章有效', '重盖印章'],
  ['多页骑缝章', '采购规格与结算清单共三页，任一页被替换都可在验签时发现。', '三页骑缝已锁定', '重盖骑缝章'],
  ['手写个人签', '签约代表已通过手机实名核验，手写签名确认本协议。', '签署意愿已确认', '重新签名'],
  ['验签证书', '甲乙双方的签名证书有效，签署后文档内容未发生改动。', '验签通过', '重新核验'],
]

export function ContractPaper({ company }: { company: string }) {
  const [mode, setMode] = useState(0)
  const [impression, setImpression] = useState(0)
  const [, clause, result, action] = modes[mode]
  const personal = mode === 2
  return (
    <div className="cp-desk" role="group" aria-label="签章与验签预览">
      <div className="cp-tabs v2-seg">
        <span className="v2-seg-indicator" aria-hidden="true" />
        {modes.map(([label], index) => (
          <button className="v2-pressable" key={label} type="button" aria-pressed={mode === index} onClick={() => {
            setMode(index)
            setImpression(0)
          }}>{label}</button>
        ))}
      </div>
      <div className="cp-paper-stack crop-frame">
        <article className="cp-sheet light" data-brand="neutral" data-theme="light">
          <div className={`cp-contract-paper${mode === 1 ? ' has-straddle' : ''}`}>
            <header className="cp-doc-id"><span>合同样本</span><span className="font-data">SN-2026-0412</span></header>
            <h3>年度物资采购与服务协议</h3>
            <p>{clause}</p>
            {mode === 3 ? (
              <dl className="cp-certificate" key={impression}>
                <div><dt>电子认证证书链</dt><dd>双方证书有效</dd></div>
                <div><dt>可信时间戳</dt><dd className="font-data">2026-12-27 14:30:08</dd></div>
                <div><dt>原文防篡改校验</dt><dd>摘要一致</dd></div>
              </dl>
            ) : (
              <div className="cp-parties">
                <div className="cp-sign-slot">
                  <span>甲方</span><strong>{company}</strong>
                  <div className="cp-imprint"><PortalVermilionSealSvg label="电子合同章" /></div>
                </div>
                <div className={`cp-sign-slot${personal ? ' cp-hand' : ''}`}>
                  <span>乙方</span><strong>{personal ? '合作方签约代表' : '合作签约企业'}</strong>
                  <div key={`${mode}-${impression}`} className="cp-imprint cp-press">
                    {personal ? <PortalHandwriteSvg /> : <PortalVermilionSealSvg label="合同专用章" />}
                  </div>
                </div>
              </div>
            )}
            {mode === 1 && <div key={impression} className="cp-edge"><PortalStraddleSealSvg /></div>}
          </div>
          <footer>
            <span className="cp-verified" role="status"><PortalIconCheck />{result}{impression > 0 && <span className="sr-only">，已{action} {impression} 次</span>}</span>
            <button type="button" className="cp-ink v2-pressable" onClick={() => setImpression((i) => i + 1)}>
              {mode === 3 ? <PortalIconShield size={17} /> : <PortalIconSeal size={17} />}{action}
            </button>
          </footer>
        </article>
      </div>
    </div>
  )
}

export function getCapabilities(config: SiteConfig): (WebsiteFeature & { key: string; Icon: typeof PortalIconSeal })[] {
  const m = config.modules
  const defaults = [
    { key: 'sign', title: '合同起草与多方签署', description: '设置各方签署顺序，为多页合同加盖骑缝章。', enabled: m.startContractEnabled, Icon: PortalIconSeal },
    { key: 'template', title: '标准锁定合同模板', description: '锁定标准条款，只填写合同金额和交付日期。', enabled: true, Icon: PortalIconTemplate },
    { key: 'approval', title: '签署前多级内部审批', description: '逐级审批通过后，经办人才能盖章并对外发签。', enabled: true, Icon: PortalIconAudit },
    { key: 'sealGov', title: '企业印章分权管控', description: '按部门授予用印权限，每次调用都记入台账。', enabled: true, Icon: PortalIconUsers },
    { key: 'ai', title: '智能起草与风险审查', description: '检查合同初稿的违约责任，逐条采纳修订建议。', enabled: m.aiContractEnabled || m.contractAuditEnabled, Icon: PortalIconAudit },
    { key: 'compare', title: '双版本合同逐字比对', description: '标出回传稿的增删内容，核对账期等关键条款。', enabled: m.contractCompareEnabled, Icon: PortalIconDiff },
    { key: 'video', title: '视频签署意愿双录', description: '本人朗读并确认签署意愿，音视频随合同封存。', enabled: m.videoRecordingEnabled, Icon: PortalIconVideo },
    { key: 'service', title: '份额管理与归档服务', description: '查看可用合同份额，按签署状态检索归档件。', enabled: m.rechargeEnabled || m.serviceAssistantEnabled, Icon: PortalIconShield },
  ]
  const custom = config.websiteContent.features?.filter((item) => item?.title && item.description)
  if (!custom?.length) return defaults.filter((item) => item.enabled)
  // Custom entries have no module ID. Only an exact built-in title can inherit its switch and preview.
  return custom.flatMap((feature, i) => {
    const match = defaults.find((item) => item.title === feature.title)
    if (match && !match.enabled) return []
    return [{ ...feature, key: match?.key ?? `custom-${i}`, Icon: match?.Icon ?? PortalIconTemplate }]
  })
}

function SigningOrder() {
  const [parallel, setParallel] = useState(false)
  const [sealed, setSealed] = useState(true)
  return (
    <>
      <div className="cp-toolbar"><strong>年度采购协议</strong>
        <div className="cp-switches">
          <button type="button" aria-pressed={!parallel} onClick={() => setParallel(false)}>顺序会签</button>
          <button type="button" aria-pressed={parallel} onClick={() => setParallel(true)}>并行会签</button>
        </div>
      </div>
      <div className="cp-folios" role="img" aria-label={`三页合同${sealed ? '已加盖骑缝章' : '待盖章'}`}>
        {['采购条款', '规格清单', '结算约定'].map((title, i) => (
          <div className="cp-folio light" data-brand="neutral" data-theme="light" key={title}>
            <strong>{title}</strong><i /><i /><i /><i /><i /><i /><span className="font-data">0{i + 1} / 03</span>
            {sealed && <div className="cp-edge"><PortalStraddleSealSvg /></div>}
          </div>
        ))}
      </div>
      <div className="cp-queue" role="status">
        <PortalIconUsers />{parallel ? '采购方与供货方同时收到签署通知' : <>采购方先签<ArrowRight size={16} />供货方后签</>}
      </div>
      <div className="cp-toolbar cp-bottom"><span>{sealed ? '三页已加盖骑缝章' : '三页待盖章'}</span>
        <button type="button" className="cp-btn" onClick={() => setSealed(!sealed)}>{sealed ? '撤下骑缝章' : '加盖骑缝章'}</button>
      </div>
    </>
  )
}

function TemplateFields() {
  const [amount, setAmount] = useState('12000')
  const [date, setDate] = useState('2026-12-31')
  return (
    <>
      <div className="cp-fields">
        <label>合同金额（元）<input inputMode="numeric" className="font-data" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 9))} /></label>
        <label>交付日期<input type="date" className="font-data" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      <div className="cp-clause" aria-live="polite"><strong><LockKeyhole size={17} />正文已锁定</strong>
        <p>本批货物总价为 <b className="font-data">{amount || '待填写'}</b> 元。供货方应于 <b className="font-data">{date || '待填写'}</b> 前交付。</p>
      </div>
    </>
  )
}

function Approval() {
  const [done, setDone] = useState(0)
  const steps = ['业务主管核实金额', '法务复核合同条款', '负责人批准用印']
  const released = done === steps.length
  return (
    <>
      <ol className="cp-ledger">{steps.map((step, i) => (
        <li key={step}><span><b className="font-data">0{i + 1}</b>{step}</span>
          <span className={i < done ? 'cp-verified' : ''}>{i < done ? '已通过' : i === done ? '待审批' : '等待上级'}</span>
        </li>
      ))}</ol>
      <div className="cp-toolbar cp-bottom"><span role="status">{released ? '审批通过，可盖章外发' : '暂不可盖章外发'}</span>
        <button type="button" className="cp-btn" onClick={() => setDone(released ? 0 : done + 1)}>{released ? '重新审批' : '模拟签批通过'}</button>
      </div>
    </>
  )
}

function SealGrants() {
  const [grants, setGrants] = useState([true, true, false])
  return (
    <>
      <strong className="cp-queue"><Stamp size={18} />采购合同专用章</strong>
      <ul className="cp-ledger">{['采购部', '法务部', '人事部'].map((name, i) => (
        <li key={name}>{name}<button type="button" className="cp-grant" role="switch" aria-checked={grants[i]} aria-label={`${name}用印授权`}
          onClick={() => setGrants(grants.map((value, j) => i === j ? !value : value))}>
          {grants[i] ? '审批后可用' : '未授权'}<i />
        </button></li>
      ))}</ul>
    </>
  )
}

function ClauseReview() {
  const [adopted, setAdopted] = useState(false)
  return (
    <>
      <div className="cp-clause"><strong>第八条　违约责任</strong>
        <p>{adopted ? '任一方逾期履约，均应按约定向对方支付违约金。' : '供货方逾期交付，应按约定向采购方支付违约金。'}</p>
      </div>
      <p role="status">{adopted ? '已补充采购方逾期付款责任。' : '双方责任不对等，建议补充采购方逾期付款责任。'}</p>
      <div className="cp-bottom"><button type="button" className="cp-btn" onClick={() => setAdopted(!adopted)}>{adopted ? '恢复原条款' : '采纳修订'}</button></div>
    </>
  )
}

function CompareVersions() {
  const [onlyChanges, setOnlyChanges] = useState(false)
  return (
    <>
      <div className="cp-toolbar"><strong>结算条款</strong>
        <button type="button" className="cp-grant" role="switch" aria-checked={onlyChanges} onClick={() => setOnlyChanges(!onlyChanges)}>只看差异<i /></button>
      </div>
      {!onlyChanges && <p>双方应在到货后共同清点并确认数量。</p>}
      <p className="cp-diff"><b>基准稿</b>验收后 <del className="font-data">15</del> 个工作日内付清。</p>
      <p className="cp-diff"><b>回传稿</b>验收后 <ins className="font-data">60</ins> 个工作日内付清。</p>
      {!onlyChanges && <p>款项汇入供货方指定账户。</p>}
    </>
  )
}

function Recording() {
  const [step, setStep] = useState(0)
  return (
    <>
      <div className="cp-queue"><PortalIconVideo />双录演示 · 不调用摄像头或麦克风</div>
      <div className="cp-wave" aria-hidden="true">{[1, 2, 4, 2, 6, 4, 2, 1, 3, 5, 7, 3, 4, 2, 1, 2, 4, 3, 1].map((n, i) => (
        <i key={i} style={{ height: `calc(var(--ds-space-2) * ${step ? n : 1})` }} />
      ))}</div>
      <p role="status">{['核对签约人身份，再由本人朗读确认。', '请朗读“我已阅读合同全文，自愿签署本协议。”', '核身回执与本人朗读音视频已随样本封存。'][step]}</p>
      <div className="cp-bottom"><button type="button" className="cp-btn" onClick={() => setStep((step + 1) % 3)}>{['模拟本人核身', '确认朗读并封存', '重新演示'][step]}</button></div>
    </>
  )
}

function Archive() {
  const [archived, setArchived] = useState(false)
  return (
    <>
      <div className="cp-toolbar"><strong>示例台账</strong><span className="font-data">剩余合同 8 份</span></div>
      <ul className="cp-ledger">
        {!archived && <li>采购补充协议<span>待签署</span></li>}
        <li>年度物资采购协议<span className="cp-verified"><FileCheck2 size={16} />已归档</span></li>
        <li>交付验收单<span className="cp-verified"><FileCheck2 size={16} />已归档</span></li>
      </ul>
      <div className="cp-bottom"><button type="button" className="cp-btn" onClick={() => setArchived(!archived)}>{archived ? '查看全部' : '仅看已归档'}</button></div>
    </>
  )
}

const previews: Record<string, React.ComponentType> = {
  sign: SigningOrder, template: TemplateFields, approval: Approval, sealGov: SealGrants,
  ai: ClauseReview, compare: CompareVersions, video: Recording, service: Archive,
}

export function CapabilityStudio({ items, href, label }: { items: ReturnType<typeof getCapabilities>; href: string; label: string }) {
  const [index, setIndex] = useState(0)
  const active = items[index] ?? items[0]
  if (!active) return null
  const Preview = previews[active.key]
  const link = resolvePublicHref(active.link, href)
  return (
    <section className="cp-section cp-wrap" id="capabilities">
      <header id="features" className="cp-heading">
        <h2>签约与风控工具</h2>
        <p>选择一项功能，试用合同样本。</p>
      </header>
      <div className="cp-studio">
        <div className="cp-catalog" role="group" aria-label="核心能力目录">
          {items.map((item, i) => (
            <div key={`${item.key}-${i}`}>
              <button type="button" aria-pressed={item === active} aria-controls="cp-workbench" onClick={() => setIndex(i)}>
                <span className="cp-tool-icon"><item.Icon size={22} /></span>{item.title}
                {item === active ? <ArrowRight aria-hidden="true" size={18} /> : <ChevronRight aria-hidden="true" size={16} />}
              </button>
              {item === active && <p>{item.description}</p>}
            </div>
          ))}
        </div>
        <div id="cp-workbench" className="cp-workbench crop-frame" data-context="product">
          <header><active.Icon /><h3 aria-live="polite">{active.title}</h3><small>{active.status || '操作预览'}</small></header>
          <div className="cp-preview" key={index}>
            <p className={Preview ? 'cp-mobile-desc' : 'cp-custom-desc'}>{active.description}</p>
            {Preview ? <Preview /> : <>
              {active.tags?.map((tag) => <span key={tag} className="cp-queue"><Check size={16} />{tag}</span>)}
              <div className="cp-bottom"><a className="cp-btn" href={link}>{active.linkLabel || label}</a></div>
            </>}
          </div>
        </div>
      </div>
    </section>
  )
}
