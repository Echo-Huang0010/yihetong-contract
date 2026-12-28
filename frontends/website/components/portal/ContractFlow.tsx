import Image from 'next/image'
import { useState } from 'react'
import {
  ArrowRight, BadgeCheck, BellRing, BookLock, BriefcaseBusiness, Building2, ChevronRight, CircleCheck, FileCheck2, FilePenLine,
  FileStack, FileText, Fingerprint, FolderLock, History, LockKeyhole, MessageSquareText, ShieldBan,
  ScanFace, ScrollText, ShieldCheck, Stamp, Timer, UserRoundCheck, UsersRound,
} from 'lucide-react'

const steps = [
  {
    title: '准备锁定模板', action: '选择标准模板，填好签约主体、金额和交付日期。',
    check: '锁定标准条款，只开放指定的填写位置。', output: '待签合同与待填项目',
    flow: [[BookLock, '标准模板'], [FilePenLine, '填写要素'], [FileText, '待签文件']],
  },
  {
    title: '签署前多级内审', action: '按合同类型与金额，依次提交主管、法务和负责人审批。',
    check: '审批未通过时，禁止盖章或发送签署链接。', output: '内部签批单与审批时间',
    flow: [[BriefcaseBusiness, '业务复核'], [ScrollText, '法务审查'], [UserRoundCheck, '批准用印']],
  },
  {
    title: '参与方与骑缝设置', action: '指定各方的签署顺序，为多页合同设置骑缝章。',
    check: '逐页分配骑缝章位置，防止附件被抽换。', output: '签署顺序与通知链接',
    flow: [[UsersRound, '添加签署方'], [FileStack, '排列页序'], [Stamp, '设置骑缝章']],
  },
  {
    title: '核实身份与签署意愿', action: '签署人核对全文，确认身份和意愿后签名或盖章。',
    check: '核实个人身份或企业授权，保留本人确认记录。', output: '实名回执与意愿凭证',
    flow: [[ScanFace, '实名核验'], [Fingerprint, '确认意愿'], [FilePenLine, '本人签署']],
  },
  {
    title: '进度追踪催办与撤回', action: '查看已读、待签或拒签状态，临近截止时提醒对方。',
    check: '记录各方操作，未签齐前撤回可释放合同额度。', output: '签署进度与操作台账',
    flow: [[History, '查看进度'], [BellRing, '发送提醒'], [MessageSquareText, '查收反馈']],
  },
  {
    title: '数字证书封存归档', action: '各方签齐后，写入数字签名证书和可信时间戳。',
    check: '比对全文摘要，核验归档后有无改动。', output: '归档合同与证据报告',
    flow: [[FileCheck2, '各方签齐'], [ShieldCheck, '核验证书'], [FolderLock, '加密归档']],
  },
] as const

const stepLabels = ['模板', '内审', '会签', '核身', '催办', '归档']

export function Lifecycle() {
  const [current, setCurrent] = useState(2)
  const step = steps[current]
  return (
    <section id="lifecycle" className="cp-wrap cp-section">
      <header id="workflow" className="cp-heading">
        <h2>合同全生命周期六步闭环</h2>
        <p>从锁定模板起草、内部审批到证书封存归档，每一步留痕可查。</p>
      </header>
      <ol className="cp-track" aria-label="合同签署步骤">
        {steps.map(({ title }, i) => (
          <li key={title} data-passed={i < current}>
            <button type="button" aria-current={i === current ? 'step' : undefined} aria-label={title}
              aria-controls="cp-step" onClick={() => setCurrent(i)}>
              <span className="font-data">0{i + 1}</span><strong>{title}</strong><small>{stepLabels[i]}</small>
            </button>
          </li>
        ))}
      </ol>
      <div id="cp-step" className="cp-step" aria-live="polite">
        <div key={step.title} className="cp-step-flow">
          <h3>{step.title}</h3><p>{step.action}</p>
          <ol>{step.flow.map(([Icon, label], i) => (
            <li key={label}>
              {i > 0 && <ArrowRight size={18} aria-hidden="true" />}
              <span><Icon size={26} strokeWidth={1.5} />{label}</span>
            </li>
          ))}</ol>
        </div>
        <dl>
          <div><dt><ShieldCheck size={18} />核验内容</dt><dd>{step.check}</dd></div>
          <div><dt><FileCheck2 size={18} />完成后可查</dt><dd><span className="cp-chip">{step.output}</span></dd></div>
        </dl>
      </div>
    </section>
  )
}

const roles = [
  {
    label: '业务经办人', Icon: BriefcaseBusiness, duty: '填写合同，申请用印并跟进签署', boundary: '审批通过后才能盖章',
    actions: [[FilePenLine, '填写模板并提交用印申请'], [Stamp, '未经审批直接盖章'], [FileCheck2, '经办合同的签署进度与归档记录']],
  },
  {
    label: '法务与审批主管', Icon: ScrollText, duty: '维护标准条款，审查用印申请', boundary: '审批权与盖章权分离',
    actions: [[BookLock, '锁定模板，批准或驳回申请'], [Stamp, '仅凭审批权限盖章'], [ScrollText, '条款修订与审批意见']],
  },
  {
    label: '企业印章管理员', Icon: Building2, duty: '管理企业印章，按部门分配权限', boundary: '保管印章不能代替审批',
    actions: [[UsersRound, '按部门授权、限期或停用印章'], [UserRoundCheck, '以保管人身份代批用印'], [FileText, '印章调用明细与经办人']],
  },
  {
    label: '外部合作签署方', Icon: UserRoundCheck, duty: '核对合同，实名确认签署意愿', boundary: '仅可使用本人或获授权的印章',
    actions: [[Fingerprint, '核验身份后签署本人参与的合同'], [Stamp, '使用未经授权的企业印章'], [FolderLock, '本方合同与签署凭证']],
  },
] as const

const permissions = [
  { kind: 'allow', label: '允许', Icon: CircleCheck },
  { kind: 'block', label: '拦截', Icon: ShieldBan },
  { kind: 'audit', label: '留痕', Icon: History },
] as const

export function Governance() {
  const [selected, setSelected] = useState(0)
  const role = roles[selected]
  return (
    <section id="governance" className="cp-section cp-wrap">
      <h2 id="roles">四类角色协同与印章分权治理</h2>
      <div className="cp-roles cp-tabs" role="group" aria-label="切换用印角色">
        {roles.map(({ label, Icon }, i) => (
          <button className="v2-pressable" key={label} type="button" aria-controls="cp-permissions" aria-pressed={selected === i} onClick={() => setSelected(i)}>
            <Icon size={18} />{label}
          </button>
        ))}
      </div>
      <div id="cp-permissions" aria-live="polite">
        <div className="cp-permissions" key={role.label}>
          <div className="cp-credential">
            <h3><role.Icon size={28} strokeWidth={1.5} />{role.label}</h3>
            <p>{role.duty}</p>
            <span className="cp-boundary"><LockKeyhole size={16} />{role.boundary}</span>
          </div>
          <ul aria-label="操作权限与记录">
            {role.actions.map(([Action, action], i) => {
              const { kind, label, Icon } = permissions[i]
              return (
                <li key={kind} data-kind={kind}>
                  <span className="cp-grant-node"><Action size={20} strokeWidth={1.6} /></span>
                  <span>{action}</span><i aria-hidden="true" />
                  <strong><Icon size={17} />{label}</strong>
                </li>
              )
            })}
          </ul>
        </div>
      </div>
    </section>
  )
}

const pillars = [
  [ScanFace, '核实身份', '核对个人实名信息或企业授权。'],
  [Fingerprint, '确认意愿', '保留短信或人脸核验记录。'],
  [BadgeCheck, '查验证书', '用数字证书查验签名真伪。'],
  [Timer, '固定签署时间', '保存可信时间戳与文件摘要。'],
] as const

export function Compliance() {
  return (
    <section id="compliance" className="cp-compliance dark" data-brand="neutral" data-theme="dark">
      <div className="cp-wrap">
        <header>
          <div><h2>司法合规与四重安全存证体系</h2>
            <p>依据《电子签名法》，查验签署人身份、本人意愿、签署时间与文件完整性。</p>
          </div>
          <Image unoptimized src="/nano-visuals/neutral-archive-showcase.jpg" alt="合同归档柜与电脑、手机查验终端" width={1344} height={756} />
        </header>
        <ol className="cp-evidence">{pillars.map(([Icon, title, desc], i) => (
          <li key={title}>
            <span className="cp-evidence-mark"><Icon size={28} strokeWidth={1.4} /></span>
            <h3><span className="font-data">0{i + 1}</span>{title}</h3><p>{desc}</p>
          </li>
        ))}</ol>
      </div>
    </section>
  )
}

const integration = [
  ['传入订单信息', '业务系统提交订单号、签约双方和金额。',
    <g key="order"><rect x="7" y="10" width="62" height="44" rx="4" /><path d="M7 21h62M14 16h1m5 0h1m-6 14h10m6 0h18M15 38h10m6 0h12M15 46h10m6 0h7" />
      <g className="cp-diagram-mark"><rect x="50" y="32" width="29" height="26" rx="5" /><path d="M57 45h15m-6-6 6 6-6 6" /></g></g>],
  ['套用锁定模板', '自动填入订单信息，标出双方签章位置。',
    <g key="template"><path d="M14 48H9V8h37M20 14h31l9 9v35H20zM50 14v10h10M27 26h13m-13 7h23m-23 7h13" /><rect x="27" y="46" width="14" height="6" rx="1" strokeDasharray="3 3" />
      <g className="cp-diagram-mark"><path d="M55 39v-5a8 8 0 0 1 16 0v5" /><rect x="50" y="39" width="26" height="19" rx="4" /><path d="M63 46v5" /></g></g>],
  ['短信通知签署', '签署人点开短信链接，实名核验后签署。',
    <g key="sms"><rect x="20" y="5" width="32" height="54" rx="5" /><path d="M31 11h10m-9 42h8M7 30h6M4 38h9" />
      <g className="cp-diagram-mark"><path d="M40 18h32q4 0 4 4v16q0 4-4 4H53l-9 7v-7h-4q-4 0-4-4V22q0-4 4-4Z" /><path d="m49 30 5 5 10-11" /></g></g>],
  ['回传归档文件', '签齐后回传归档 PDF 和签署状态。',
    <g key="archive"><path d="M16 26V6h29l9 9v11M44 6v10h10M23 17h13m-13 7h23M11 38v20h48V38" /><rect x="7" y="30" width="56" height="9" rx="2" /><path d="M28 47h14" />
      <g className="cp-diagram-mark"><circle cx="64" cy="43" r="15" /><path d="M56 42h10q5 0 5 6m-10-11-5 5 5 5" /></g></g>],
] as const

export function IntegrationFlow() {
  return (
    <ol className="cp-pipeline">
      {integration.map(([title, desc, drawing], i) => (
        <li key={title}>
          <div className="cp-system" aria-hidden="true">
            <svg viewBox="0 0 84 64" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">{drawing}</svg>
            {i < integration.length - 1 && <ChevronRight size={16} />}
          </div>
          <h3><span className="font-data">0{i + 1}</span>{title}</h3><p>{desc}</p>
        </li>
      ))}
    </ol>
  )
}
