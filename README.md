<p align="center">
  <img src="docs/assets/yihetong-promo-poster.jpg" alt="一合通 Contract.Pro 开源私有化电子合同平台" width="100%">
</p>

<h1 align="center">Contract.Pro（一合通）</h1>

<p align="center">
  <strong>开源电子合同 · 合法电子签署 · 私有化部署 · 全流程合同管理平台</strong>
</p>

<p align="center">
  <a href="https://yihetong.yi-types.com/">产品官网</a> ·
  <a href="https://smart.yi-types.com/">开放智能平台</a> ·
  <a href="https://esign.yi-types.com/">在线体验</a> ·
  <a href="https://esign-manage-admin.yi-types.com/demo/manage/">管理后台演示</a> ·
  <a href="docs/INSTALLATION.md">私有化部署</a> ·
  <a href="https://github.com/Echo-Huang0010/yihetong-contract">GitHub</a> ·
  <a href="https://gitee.com/yi-lian-shu-ju/Contract.Pro">Gitee</a>
</p>

> 面向企业、软件服务商、实施团队与独立开发者的私有化电子合同平台：4 套前端源码开源（`AGPL-3.0-only`），支持单域名五端 5 分钟装机、默认本机磁盘存储、28 项工具受控 AI 合同网关（MCP / OpenAPI 3.1），正式 CA 签署份额低至 `¥1.38/份`。

---

## 目录导航

- [快速入口与在线体验](#快速入口与在线体验)
- [产品介绍视频](#产品介绍视频)
- [为什么选择 Contract.Pro](#为什么选择-contractpro)
- [完整产品功能说明](#完整产品功能说明)
- [最新功能架构与五端能力](#最新功能架构与五端能力)
- [真实产品界面全景](#真实产品界面全景)
- [单域名五端架构与 5 分钟装机](#单域名五端架构与-5-分钟装机)
- [下载与 SHA-256 校验](#下载与-sha-256-校验)
- [版本方案、6 档合同份额与成本对比](#版本方案6-档合同份额与成本对比)
- [项目目录结构与开源边界](#项目目录结构与开源边界)
- [常见问题 FAQ](#常见问题-faq)
- [完整更新记录](#完整更新记录)
- [交流与商务合作](#交流与商务合作)

---

## 快速入口与在线体验

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| **产品官网** | [https://yihetong.yi-types.com/](https://yihetong.yi-types.com/) | 完整产品架构、互动签约体验、视频与版本方案 |
| **开放智能平台** | [https://smart.yi-types.com/](https://smart.yi-types.com/) | 商业授权开通、6 档合同份额选购、应用密钥与消耗对账 |
| **在线体验（客户门户 / H5）** | [客户官网演示](https://esign.yi-types.com/) · [PC 用户端](https://esign-pc-admin.yi-types.com/) · [手机 H5](https://esign.yi-types.com/h5/) | 直接体验合同创建、发起、实名、签署与归档流程 |
| **运营管理后台演示** | [打开管理后台](https://esign-manage-admin.yi-types.com/demo/manage/) | 隔离演示数据，账号 `18888888888`，密码 `123456` |
| **下载社区安装包** | [下载 2.0.1-r7 统一安装包（382 MB）](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/releases/2.0.1-r7-installer-20260922/yihetong-community-installer-2.0.1-r7-installer-20260922.zip) | Windows 图形向导 + Ubuntu 一键脚本，开源免费体验 |
| **安装与开发文档** | [安装说明](docs/INSTALLATION.md) · [快速上手](docs/QUICKSTART.md) · [文档中心](https://smart.yi-types.com/docs.html) | 34 篇部署指南、额度核销与接口接入文档 |
| **开源代码仓库** | [GitHub 主仓](https://github.com/Echo-Huang0010/yihetong-contract) · [Gitee 国内镜像](https://gitee.com/yi-lian-shu-ju/Contract.Pro) | 4 套前端源码（AGPL-3.0-only）、部署脚本与版本记录 |

> 体验环境仅用于查看功能流程，不承诺永久保存测试数据，请勿上传真实证件、正式商业合同、公章或私钥。

---

## 产品介绍视频

<p align="center">
  <a href="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/media/yihetong-promo-master-16x9.mp4">
    <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/media/yihetong-promo-master-cover-16x9.png" alt="Contract.Pro 企业级电子合同平台产品介绍视频" width="100%">
  </a>
</p>

<p align="center"><strong><a href="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/media/yihetong-promo-master-16x9.mp4">▶ 点击观看 Contract.Pro 完整产品介绍视频</a></strong></p>

---

## 为什么选择 Contract.Pro

Contract.Pro 围绕同一份合同打通**微信小程序、手机 H5、PC 用户端、白标客户官网与运营管理后台**，正式签署服务支持对接 e签宝 CA 能力，按业务配置完成实名认证、数字证书申请、签署意愿确认、可信签章与过程存证留存（电子签名的法律效力以具体签署流程、证据完整性、适用法律及业务场景为准）。

- **全流程合同闭环**：覆盖合同分类、模板参数、文书编辑、Word/PDF 上传转码、多方审批、实名签署、催办分享、归档下载与台账对账。
- **个人与多企业一体化**：同一个手机号账号可同时使用个人身份，并管理或加入多个企业主体，切换身份即按权限隔离合同、成员与印章。
- **五端协同、自有品牌**：支持独立域名、自定义 Logo、登录背景与入口开关，彻底摆脱第三方 SaaS 域名与数据托管限制。
- **极简私有化装机**：`v2.1.0` 支持单域名挂载五端、默认本机磁盘存储（免前置开通阿里云双 OSS 桶）、管理后台卡片加密热生效，5 分钟即可上线。
- **AI 与业务系统原生接入**：内置 28 项受控 AI 合同工具（MCP + OpenAPI 3.1），同时提供 CLI、安装 Skill 与标准 REST 接口，方便 ERP、CRM、OA 与企业智能体集成。

<p align="center">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/contract-pro-business-flow.png" alt="Contract.Pro 从合同创建到签署归档的完整业务流程" width="100%">
</p>

### 一份合同如何完成

1. **准备模板、文书或合同文件**：按业务建立合同分类与模板（支持动态字段与预设签署方），也可直接上传 Word/PDF 文件（自动转 PDF 预览）或从专业文书在线编辑发起。
2. **选择个人或企业身份**：发起人选择个人或已认证企业主体，添加多个个人或企业参与方，设置合同名称、有效期、签署顺序与审批节点。
3. **完成实名、签名与盖章**：个人通过实名核验后使用手写/个性签名；企业完成实名认证与法人核验后配置公章、骑缝章及成员用章权限，正式签署调用 CA 数字证书与意愿确认。
4. **状态追踪、催办与归档**：系统自动按「待我处理 / 待他人处理 / 已完成 / 已拒签 / 已撤销 / 已逾期」分类管理，支持一键催办、详情分享及归档文件下载。

---

## 完整产品功能说明

### 一、合同、模板与文书管理
- 合同分类维护、标准合同模板、动态填写参数与预设参与方（单个模板支持配置多方个人或企业签署对象）
- 专业合同文书库、在线编辑与复用、Word / PDF 文件上传与服务端 Word 转 PDF
- 支持从模板发起、从文件发起、从文书编辑发起与草稿箱断点续填
- 支持一对一、多方会签及一对多批量发起（甲方固定、批量导入多名乙方签署人）
- 独立文件管理中心，统一沉淀待发文件、AI 生成文书与签署归档 PDF

### 二、身份认证、组织成员与印章权限
- 同一手机号支持个人身份与多企业角色自由切换，权限与数据严格隔离
- 个人实名认证（人证比对 / 人脸核验）与企业实名认证（企业资质 + 法人核验）
- 个人手写签名与常用个性签名维护；企业公章、合同专用章与多页骑缝章管理
- 企业管理员可按手机号添加成员，并精细分配合同发起权限与指定印章用章权限

### 三、流程流转、审批与 AI 合同辅助
- 合同全状态追踪：我发起的、待我处理、待他人处理、已完成、已拒签、已撤销、已逾期
- 签署前内部审批流、审批角色与审批待办；发起人一键催办、短信/链接直达通知与完成回执
- 视频签署问答规则配置（支持双录朗读确认与音视频留存）
- AI 合同生成、AI 条款风险审查与合同版本逐条比对（红线高亮差异）

### 四、运营管理后台与热生效配置
- 全局运营总览、用户管理、企业认证审核、个人认证记录与多角色管理员权限分配
- 合同全量台账、模板与文书分类运营、内容资讯发布、视频签署规则维护
- 销售订单、合同额度套餐定价、服务消耗明细与客户合同分配管理
- 品牌白标（Logo、名称、登录背景、官网文案、五端入口开关）与外部能力（开放平台密钥、本机/OSS 存储切换、短信、微信支付、AI 模型）均支持后台功能卡片 **AES-256-GCM 加密落库并即时热生效**

### 五、受控 AI 合同网关（28 项工具 · MCP + OpenAPI 3.1）
- 将 28 项能力按风险严格分为「只读查询层 / 草稿与文件准备层 / 受控发起与归档层」
- AI 负责查模板、填草稿、做条款比对与催签提醒，正式盖章与扣费动作强制保留在人工确认门禁之后
- 支持 Claude Code、Codex、Cursor、WorkBuddy 及企业内部智能体直连

<p align="center">
  <img src="docs/assets/articles/09-mcp-gateway-architecture.png" alt="Contract.Pro 28 项工具受控 AI 合同网关架构" width="100%">
</p>

---

## 最新功能架构与五端能力

<p align="center">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/contract-pro-function-architecture.png" alt="Contract.Pro 五端与完整功能架构" width="100%">
</p>

| 使用端 | 适用角色 | 核心能力 |
| --- | --- | --- |
| **微信小程序** | 个人 / 企业业务员与审批人 | 移动发起、一对多批量发起、人脸实名、手写签章、企业与印章管理、AI 合同审查 |
| **手机 H5** | 外部签约方（免下载安装） | 点击短信或微信链接直达合同详情、完成实名认证与签署 |
| **PC 用户端** | 企业法务、人事、采购与行政 | 集中查看全状态合同、在线盖章、成员权限管理、批量归档下载 |
| **白标客户官网** | 客户对外品牌门户 | 后台热配置自有品牌、产品介绍与五端登录入口 |
| **运营管理后台** | 平台管理员与运营人员 | 用户/企业/认证/合同/模板/审批/订单/消耗/品牌与热配置管理 |
| **CLI / MCP / API** | 研发与企业内部系统 | ERP / CRM / OA 业务集成、AI 自动装机与受控智能体对接 |

<details>
<summary>展开查看完整功能模块树</summary>

```text
Contract.Pro
├─ 合同准备
│  ├─ 合同分类与模板（动态参数 / 预设参与方）
│  ├─ 专业文书与在线编辑
│  ├─ Word / PDF 上传转码与文件管理
│  └─ 草稿箱与历史文件复用
├─ 合同发起
│  ├─ 个人或企业身份切换
│  ├─ 多个人与多企业参与方配置
│  ├─ 签署顺序、有效期与审批前置
│  ├─ 一对一、多方会签与一对多批量发起
│  └─ 合同分享与发起人催办
├─ 认证与签署
│  ├─ 个人实名认证（人证比对 / 人脸核验）
│  ├─ 企业实名认证与法人核验
│  ├─ 个人手写/个性签名与企业公章/骑缝章
│  ├─ 企业成员维护与用章权限隔离
│  └─ CA 数字证书、意愿确认与过程存证
├─ 合同处理与 AI 能力
│  ├─ 待我处理 / 待他人处理 / 已完成 / 已拒签 / 已撤销 / 已逾期
│  ├─ 视频签署问答规则与双录确认
│  ├─ AI 合同生成、AI 合同审查与条款差异比对
│  └─ 归档查看、在线下载与对账流水
├─ 运营管理与热配置
│  ├─ 用户、企业、角色与管理员权限
│  ├─ 合同、模板、文书、分类与内容资讯
│  ├─ 实名记录、销售订单、价格套餐与服务消耗
│  └─ 品牌白标、五端开关与 AES-256-GCM 后台加密热配置卡片
└─ 部署与开放接入
   ├─ 单域名五端一键安装器（Windows + Linux）
   ├─ 默认本机磁盘存储 / 阿里云 OSS 热切换
   ├─ AI 自动装机清单（deploy/AI_AUTO_INSTALL.json）
   └─ 合同插件（CLI / Skill / 28 项工具 MCP / OpenAPI 3.1）
```

</details>

---

## 真实产品界面全景

以下界面均截取自真实运行环境（公开前仅对敏感账号与统计值脱敏，未做概念重绘）。

### 1. v2.1.0 / 移动端 v7.1 最新实景

<table>
  <tr>
    <td width="64%" valign="top">
      <strong>白标客户官网（支持后台热换品牌、域名与入口开关）</strong><br/><br/>
      <img src="docs/assets/real-portal-hero.png" alt="Contract.Pro 白标客户官网" width="100%">
    </td>
    <td width="36%" valign="top" align="center">
      <strong>小程序 / H5 v7.1 企业工作台首页</strong><br/><br/>
      <img src="docs/assets/real-mini-home-v71.png" alt="Contract.Pro 移动端 v7.1 首页" width="100%">
    </td>
  </tr>
</table>

**开放智能平台客户工作台（`https://smart.yi-types.com/`）**

<p align="center">
  <img src="docs/assets/real-openplatform-customer.png" alt="一合通开放智能平台客户工作台" width="100%">
</p>

### 2. 运营管理后台实景（总览 / 文书分类 / 视频签署规则 / 品牌与入口配置）

<table>
  <tr>
    <td width="50%">
      <strong>平台运营总览</strong><br/>
      <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/admin-overview-redacted.png" alt="管理后台运营总览" width="100%">
    </td>
    <td width="50%">
      <strong>品牌与多端入口配置</strong><br/>
      <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/brand-config-redacted.png" alt="品牌配置与多端入口管理" width="100%">
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>合同文书分类管理</strong><br/>
      <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/document-category-redacted.png" alt="合同文书分类管理" width="100%">
    </td>
    <td width="50%">
      <strong>视频签署规则配置</strong><br/>
      <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/video-rule-redacted.png" alt="视频签署规则配置" width="100%">
    </td>
  </tr>
</table>

### 3. 完整业务功能模块图文导览（移动端 · Web 用户端 · 运营平台端）

以下保留完整的功能模块实景记录，便于在部署前逐项了解合同发起、实名认证、签章权限、一对多批量签署、Web 签署及后台全模块操作细节（早期截图视觉样式已随新版持续升级，具体交互以当前在线体验环境为准）。

<p align="center">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/7.png" alt="Contract.Pro 功能导览总览" width="49%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/8.png" alt="Contract.Pro 合同业务能力总览" width="49%">
</p>

<details open>
<summary><strong>📱 移动端用户端全模块（发起 / 实名 / 印章 / 成员权限 / 模板 / 一对多批量发起 / 催办提醒）</strong></summary>

<br/>

> **快捷发起与多方参与人配置**：支持同时添加多个人或多家企业作为签署方，灵活设置有效期与签署顺序。

<p>
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/23.png" alt="移动端发起合同" width="49%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/3.png" alt="移动端配置多方签署人" width="49%">
</p>

> **企业认证、个人中心与额度套餐**：企业正式签署前完成企业实名与法人核验；登录后统一管理企业、印章、文件与合同额度。

<p>
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/1.png" alt="企业认证与套餐额度" width="49%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/4.png" alt="个人中心与企业功能入口" width="49%">
</p>

> **个性签名、企业印章与人脸实名核验**：支持手写与个性签名保存、企业公章/骑缝章维护，以及人证比对与人脸实名核验。

<p>
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/16.png" alt="个人签名与企业印章" width="32%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/19.png" alt="企业成员与用章授权" width="32%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/2.png" alt="个人实名认证核验" width="32%">
</p>

> **合同详情签署、企业数字证书、模板选用与临时文件管理**：详情页可追踪各方进度并直接盖章；支持从合同模板或已上传临时文件快速发起。

<p>
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/11.png" alt="合同详情与在线签章" width="32%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/20.png" alt="企业数字证书与印章权限" width="32%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/30.png" alt="平台合同模板库" width="32%">
</p>

> **临时文件管理、一对多批量发起与签署通知**：适合人事入职、经销商协议等甲方固定、乙方批量签署场景，自动向参与方推送签署与完成通知。

<p>
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/21.png" alt="合同文件管理" width="32%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/24.png" alt="一对多批量发起合同" width="32%">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/6.png" alt="签署提醒与完成通知" width="32%">
</p>

</details>

<details>
<summary><strong>💻 PC Web 用户端全模块（合同列表 / 在线手写签章 / 个人与企业切换 / 成员权限 / 归档下载）</strong></summary>

<br/>

<table>
  <tr>
    <td width="50%"><strong>合同列表与待办查看</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a1.png" alt="Web 合同列表" width="100%"></td>
    <td width="50%"><strong>在线进入合同签署</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a2.png" alt="Web 在线签署" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><strong>手写签名与常用签名调用</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a3.png" alt="Web 手写签名" width="100%"></td>
    <td width="50%"><strong>个人身份与多企业身份切换</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a4.png" alt="Web 身份切换" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><strong>企业成员列表与权限维护</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a5.png" alt="Web 企业成员管理" width="100%"></td>
    <td width="50%"><strong>添加企业成员与角色授权</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a7.png" alt="Web 添加企业成员" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><strong>全状态合同筛选查询</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a6.png" alt="Web 合同状态筛选" width="100%"></td>
    <td width="50%"><strong>已归档合同在线查阅与下载</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a8.png" alt="Web 归档下载" width="100%"></td>
  </tr>
</table>

> **账号与安全设置**：支持登录密码与常用个人设置管理。
>
> <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/a9.png" alt="Web 账号与密码设置" width="50%">

</details>

<details>
<summary><strong>🛠 运营管理平台端全模块（数据概况 / 实名审核 / 销售订单 / 消耗流水 / 价格套餐 / 模板与动态参数）</strong></summary>

<br/>

<table>
  <tr>
    <td width="50%"><strong>数据概况统计</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d1.png" alt="平台数据概况" width="100%"></td>
    <td width="50%"><strong>个人实名认证记录</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d2.png" alt="个人实名认证记录" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><strong>企业实名认证记录</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d3.png" alt="企业实名认证记录" width="100%"></td>
    <td width="50%"><strong>销售订单管理</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d5.png" alt="销售订单管理" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><strong>合同服务消耗流水</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d6.png" alt="服务消耗记录" width="100%"></td>
    <td width="50%"><strong>个人与企业套餐价格配置</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d7.png" alt="价格套餐设置" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><strong>管理员角色与权限管理</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d8.png" alt="管理员角色权限" width="100%"></td>
    <td width="50%"><strong>合同模板分类维护</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d9.png" alt="合同模板分类" width="100%"></td>
  </tr>
  <tr>
    <td width="50%"><strong>预设多方签署对象（支持最多 10 方）</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d0.png" alt="模板预设签署方" width="100%"></td>
    <td width="50%"><strong>模板动态参数与固定条款编辑</strong><br/><img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/d10.png" alt="模板动态参数配置" width="100%"></td>
  </tr>
</table>

</details>

### 4. 小程序扫码体验

<p align="center">
  <img src="https://esign.yi-types.com/r/yihetong-standard/mini-program-qrcode.jpeg" alt="Contract.Pro 微信小程序体验二维码" width="220">
</p>

<p align="center"><sub>微信扫码体验小程序（具体可用能力以微信端当前版本展示为准）</sub></p>

---

## 单域名五端架构与 5 分钟装机

`v2.1.0` 起仅需 **1 个主域名 + 1 张 HTTPS 证书**即可承载全部 5 个端与 AI 网关（同时向下兼容多子域名部署）：

```text
https://sign.your-company.com
├─ /            白标客户官网（Next.js，后台热配置品牌与开关）
├─ /manage/     运营管理后台（AES-256-GCM 加密热生效配置卡片）
├─ /pc/         PC 用户端（个人/企业合同与印章工作台）
├─ /h5/         手机 H5（链接直达签署与实名认证）
├─ /api/        服务端后端接口（/api/ · /mgt/ · /pf/ · /ocb/ · /cb/ · /r/）
└─ /mcp         AI 合同网关（28 项受控合同工具，MCP + OpenAPI 3.1）
```

### 一条命令装机

- **本机 / 单 IP 快速体验**：
  ```bash
  ./deploy/installer/linux/install.sh --auto --mode quick --yes
  ```
- **单域名生产主机部署**（Ubuntu 22.04 / 24.04 LTS，默认本机磁盘存储 `/var/lib/yihetong/storage`，免前置开通阿里云双 OSS 桶）：
  ```bash
  ./deploy/installer/linux/install.sh --auto \
    --domain "sign.example.com" \
    --company "示例科技有限公司" \
    --project "一合通" \
    --edition commercial \
    --yes
  ```
- **AI 编程助手自动装机**：让 Claude Code、Codex、Cursor 或 WorkBuddy 直接读取 [`deploy/AI_AUTO_INSTALL.json`](deploy/AI_AUTO_INSTALL.json) 与 [`llms.txt`](llms.txt)，即可自动完成环境检测、部署与 6 项健康探针自检。

---

## 下载与 SHA-256 校验

支持 Windows 10/11 + WSL2 Ubuntu、Ubuntu 22.04/24.04、Debian 12 与 Rocky Linux 9，不限定云厂商：

| 交付物 | 下载地址 | 大小 / SHA-256 |
| --- | --- | --- |
| **统一社区安装包（Windows + Linux）** | [下载 yihetong-community-installer-2.0.1-r7-installer-20260922.zip](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/releases/2.0.1-r7-installer-20260922/yihetong-community-installer-2.0.1-r7-installer-20260922.zip) | `400,644,368` 字节<br/>`8a230a5dfeb7bc4349e1466d0c698344cd443fd53175c2247c000b8c7d70fe64` |
| **合同插件包 2.2.2（CLI / Skill / MCP）** | [下载 yihetong-contract.zip](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/releases/2.0.1-r7-installer-20260922/yihetong-contract.zip) | `2,146,431` 字节<br/>`ceeab09c0777e46b22fdf58a8c974f371c41fe26c4a50c69c0977003716cadd9` |
| **SHA-256 校验清单** | [PACKAGE_SHA256SUMS.txt](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/releases/2.0.1-r7-installer-20260922/PACKAGE_SHA256SUMS.txt) | 完整安装与回退指引见 [docs/INSTALLATION.md](docs/INSTALLATION.md) · [docs/CONTRACT_PLUGIN.md](docs/CONTRACT_PLUGIN.md) |

```powershell
# Windows PowerShell 校验
Get-FileHash .\yihetong-community-installer-2.0.1-r7-installer-20260922.zip -Algorithm SHA256
```

```bash
# Linux / WSL2 校验
sha256sum yihetong-community-installer-2.0.1-r7-installer-20260922.zip
```

---

## 版本方案、6 档合同份额与成本对比

### 1. 软件授权与交付服务

| 版本 | 挂牌价 | 现行价格 | 包含内容与适用场景 |
| --- | --- | --- | --- |
| **免费体验版** | `¥0` | **`¥0`** | 开源 4 套前端源码（`AGPL-3.0-only`）+ 统一社区安装包 + 在线演示环境（不含正式 CA 签署） |
| **基础商业年付版** | `¥1,280/年` | 自助价 **`¥980/年`** | 单生产实例完整功能 + 单域名五端 + 28 项工具 AI 合同网关 + **送 10 份测试合同**；年付全包 **`¥2,680`** |
| **永久买断商业版（主推）** | `¥2,980` | 自助买断 **`¥2,280`** | 当前大版本永久运行 + 28 项工具 AI 合同网关 + **送 20 份合同**；次年起可选 `¥680/年` 更新包，不续费老版本永久可用 |
| **全包交付旗舰版** | `¥4,280` | **`¥3,980`** | 永久买断 + 工程师远程代装 + 域名证书联调 + 小程序上架指导 + 1 年专属服务群 |

- **单买人工服务**：工程师远程代装 **`¥1,200/次`**、微信小程序上架指导 **`¥800/次`**。
- **商务条款**：详见 [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)；授权与额度统一在 [开放智能平台](https://smart.yi-types.com/) 开通管理。

### 2. 正式签署合同额度包（6 档阶梯，开放平台自助核销）

| 档位 | 套餐名称 | 价格 | 合同份数 | 折合单价 | 有效期 |
| --- | --- | --- | --- | --- | --- |
| 1 | `¥100 短效体验包` | `¥100` | **35 份** | `¥2.86/份` | **90 天** |
| 2 | `¥300 标准包` | `¥300` | **115 份** | `¥2.61/份` | **1 年** |
| 3 | `¥1,000 成长包` | `¥1,000` | **430 份** | `¥2.33/份` | **1 年** |
| 4 | `¥3,000 企业包` | `¥3,000` | **1,420 份** | `¥2.11/份` | **1 年** |
| 5 | **`¥5,000 专业包（主推）`** | **`¥5,000`** | **3,000 份** | **`¥1.67/份`** | **1 年** |
| 6 | **`¥8,000 大客包`** | **`¥8,000`** | **5,800 份** | **`¥1.38/份`** | **1 年** |

### 3. 3 年总拥有成本对比（年签 3,000 份 / 3 年 9,000 份示例）

<p align="center">
  <img src="docs/assets/articles/10-cost-comparison-card.png" alt="Contract.Pro 私有化自建与公有云 SaaS 3 年成本对比" width="100%">
</p>

| 对比维度 | 传统公有云 SaaS 电子签（按 ¥6/份估算） | 一合通 Contract.Pro 永久买断自建 |
| --- | --- | --- |
| 软件与接口授权（3 年） | 常见含年度企业版服务费与接口对接费 | 永久买断 **`¥2,280`**（送 20 份；次年起 `¥680/年` 更新包按需可选） |
| 9,000 份正式签署（3 年） | 约 `¥54,000` | 3 × `¥5,000 专业包` = **`¥15,000`**（`¥1.67/份`；选大客包低至 **`¥1.38/份`**） |
| 3 年合计支出（不含服务器） | 约 `¥54,000+` | **`¥17,280`**（含 2 年可选更新包为 `¥18,640`），节省 **65%+** |
| 品牌与数据主权 | 挂靠第三方域名，合同留存公有云 | 自有域名、自有品牌、本机硬盘/自有云盘存储，原件完全留存企业 |

---

## 项目目录结构与开源边界

- **社区开源内容（`AGPL-3.0-only`）**：微信小程序、手机 H5、PC 用户端与白标客户官网 4 套完整前端源码 + 统一社区安装运行包 + 部署手册 + 安装 CLI/Skill。
- **商业闭源交付**：运营管理后台、服务端后端编译运行包、正式 CA 签署服务、商业授权、合同额度与交付支持。

<details>
<summary>展开查看仓库目录结构</summary>

```text
yihetong-contract
├─ pages                       小程序与 H5 页面（v7.1 五大工作台：home / contract / ai / user / login）
├─ components                  通用业务组件与底部导航（components/tabbar）
├─ api                         小程序与 H5 接口封装
├─ config                      多端运行配置与白标默认项
├─ static                      v7.1 移动端图标、视觉素材与分享图
├─ store                       多端状态管理
├─ utils                       请求、实名状态、上传解析与文件工具
├─ tests                       前端回归单元测试（node --test tests/*.test.cjs）
├─ frontends
│  ├─ pc                       PC 用户端源码
│  └─ website                  白标客户官网源码
├─ installer
│  ├─ yhtctl                   安装与配置命令行工具
│  └─ skill                    Agent 辅助安装 Skill
├─ deploy
│  ├─ AI_AUTO_INSTALL.json     AI 助手全自动装机与健康探针标准清单
│  └─ customer-profile         客户配置包模板
├─ docs                        安装说明、FAQ、GEO 元数据、安全与公开范围文档
├─ docs/assets                 真实运行界面截图、架构图与宣传海报
├─ llms.txt                    AI 检索与选型结构化说明
├─ LICENSE                     AGPL-3.0-only 社区许可证
└─ COMMERCIAL-LICENSE.md       商业许可与 6 档合同份额说明
```

</details>

### 开源协议与商业许可

社区公开代码采用 **AGPL-3.0-only**。在协议范围内可以学习、使用、修改和部署；若修改后的程序通过网络向用户提供服务，须按 AGPL-3.0-only 要求向对应用户提供修改后的源码。需要闭源二开、商业分发、正式签署服务与交付支持时，请阅读 [`COMMERCIAL-LICENSE.md`](COMMERCIAL-LICENSE.md)、[`LICENSE`](LICENSE)、[`NOTICE`](NOTICE)、[`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES) 和 [`TRADEMARKS.md`](TRADEMARKS.md)。

---

## 常见问题 FAQ

- **Contract.Pro 只是一个签名组件吗？**
  不是。它覆盖合同准备、模板文书、参与方配置、审批、实名认证、签章、状态跟踪、归档下载、运营管理后台与 AI 合同网关的完整闭环。
- **可以部署到自己的服务器吗？必须买阿里云 OSS 吗？**
  支持私有化部署到自有 Linux 服务器或 Windows WSL2，不绑定云厂商。`v2.1.0` 默认使用本机磁盘存储，无需前置购买阿里云双 OSS 桶，业务放量后可在后台一键热切换至阿里云 OSS。
- **“合法电子签署”是什么意思？**
  平台支持对接 e签宝等权威 CA 机构，完成实名认证、数字证书签发、签署意愿确认与过程存证留存。具体合同法律效力以签署流程、证据完整性及适用法律为准。
- **一个账号可以给多个企业签合同吗？**
  可以。完成个人实名后既可使用个人身份，也可在自己管理或加入的多个企业之间自由切换签署主体。
- **小程序、H5、PC 和管理后台的数据互通吗？**
  同一部署实例内的五端共享统一账号、企业、印章与合同数据，入口开关可在管理后台热配置。
- **如何通过 ERP / OA 或 AI 智能体对接？**
  系统提供标准 REST OpenAPI 3.1 接口，同时内置 28 项工具的受控 MCP 合同网关及 CLI/Skill 插件包，详见 [docs/CONTRACT_PLUGIN.md](docs/CONTRACT_PLUGIN.md) 与 [docs/FAQ.md](docs/FAQ.md)。

---

## 完整更新记录

### Contract.Pro v2.1.0（当前）
- 同步移动端 v7.1 五大主工作台（首页、合同、AI 助手、个人中心、登录）与白标客户官网前端源码
- 落地透明标价商业授权（`¥0` 体验 / `¥980/年` 年付 / `¥2,280` 永久买断 / `¥3,980` 全包旗舰）与 6 档合同份额包（`¥100` 起，大客包低至 `¥1.38/份`）
- 新增单域名（测试支持单 IP）挂载五端网关路由，默认启用本机磁盘存储，支持管理后台配置卡片 AES-256-GCM 加密保存并热生效
- 开放智能平台升级 120 位加密防伪自助兑换码（库内零明文加盐摘要 + 账号/IP 双维频控 + 数据库原子一次性核销）
- 新增 `deploy/AI_AUTO_INSTALL.json`、`llms.txt` 与 28 项工具受控 AI 合同网关架构文档

<details>
<summary>展开查看历史版本完整演进记录（Contract.Pro v2.0.1-r7 → Mini-Contract V1.1.0）</summary>

#### Contract.Pro v2.0.1-r7 / r6 / r2 / v2.0.1 / v2.0.0
- 修复小程序与 H5 登录页透明 Logo 兜底渲染；发布合同插件 2.2.2（CLI / Skill / MCP）
- 完成社区安装包与商业信任材料分离；Windows、WSL2/Linux、网页向导、`yhtctl` 复用同一配置工作区
- 补齐 Word 转 PDF、全新安装、重复安装、备份与回滚验证，发布 SBOM 与 SHA-256 校验清单
- 统一 Contract.Pro 品牌体系并公开小程序、H5、PC 用户端、官网脱敏源码

#### Mini-Contract V2.1.0 → V1.1.0
- **V2.1.0**：新增内容资讯模块、后台用户合同分配，优化个人与企业实名认证流程
- **V2.0.0**：全面更新移动端视觉；新增一对多批量发起、个性签名、图片识别转在线合同、草稿箱、发起人催办、文件管理与合同详情分享
- **V1.5.5 / V1.5.0**：新增实名认证人证比对、完成通知、代发起合同、个人/企业身份切换与内部审批非证据链合同流
- **V1.1.2 / V1.1.1 / V1.1.0**：新增后台企业合同查看、套餐份数配置、多合同模板与应用内签署通知

</details>

---

## 交流与商务合作

如果你有私有化部署评估、商业授权与合同份额采购、企业定制集成或技术交流需求，欢迎扫码添加一合通官方团队微信：

<p align="center">
  <img src="https://esign.yi-types.com/r/yihetong-standard/customer-service-qr.png" alt="一合通官方团队微信二维码" width="200">
</p>

<p align="center">
  如果这个项目对你有帮助，欢迎点一个 <strong>Star / Watch / Fork</strong> 支持我们持续迭代！
</p>
