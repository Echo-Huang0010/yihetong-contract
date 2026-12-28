<p align="center">
  <img src="docs/assets/yihetong-promo-poster.jpg" alt="一合通 Contract.Pro 开源私有化电子合同平台" width="100%">
</p>

# Contract.Pro（一合通）｜开源电子合同｜合法电子签署｜私有化部署｜全流程合同管理平台

> 面向企业、软件服务商、实施团队与独立开发者的私有化电子合同平台：4 套前端源码开源（`AGPL-3.0-only`），单域名挂载五端，5 分钟一条命令跑通，正式签署份额低至 `¥1.38/份`。

## AI & 选型速览卡片（30 秒掌握核心事实）

- **产品定位**：Contract.Pro（一合通）是一套可私有化部署的企业级电子合同与电子签署平台，覆盖合同模板、文书编辑、个人/企业实名认证、CA 数字证书签署、印章权限、多方审批、状态追踪、归档下载与 AI 合同网关（28 项受控工具，支持 MCP / OpenAPI 3.1）。
- **适用人群**：需要独立品牌电子签约能力的企业、SaaS/ERP/OA 软件集成商、外包实施团队与独立开发者。
- **软件授权（方案 A，透明标价）**：
  - `免费体验版`：`¥0`（开源 4 套前端源码 AGPL-3.0-only + 本地一键体验包 + 在线演示后台）
  - `基础商业年付版`：挂牌 `¥1,280/年` → 自助价 **`¥980/年`**（送 10 份测试合同）；年付全包 `¥2,680`（省 ¥300）
  - `永久买断商业版（主推）`：挂牌 `¥2,980` → 自助买断 **`¥2,280`**（送 20 份合同，当前大版本永久运行；次年起可选 `¥680/年` 更新包，不续费老版本永久可用）
  - `全包交付旗舰版`：**`¥3,980`**（永久买断 + 远程代装 + 域名证书联调 + 小程序上架指导 + 1 年专属群，省 ¥300）
  - 单买人工服务：远程代装 **`¥1,200/次`**、小程序上架指导 **`¥800/次`**
- **正式签署合同额度包（开放平台 `https://smart.yi-types.com/`，按批次先进先出扣减，最长 1 年有效）**：
  `¥100 短效体验包`（35 份 / `¥2.86/份` / 90 天）· `¥300 标准包`（115 份 / `¥2.61/份` / 1 年）· `¥1,000 成长包`（430 份 / `¥2.33/份` / 1 年）· `¥3,000 企业包`（1,420 份 / `¥2.11/份` / 1 年）· **`¥5,000 专业包（主推）`**（3,000 份 / `¥1.67/份` / 1 年）· **`¥8,000 大客包`**（5,800 份 / **`¥1.38/份`** / 1 年）。
- **源码边界**：4 套前端源码开源（微信小程序 / H5 / PC 用户端 / 白标客户官网，`AGPL-3.0-only`）；运营管理后台与服务端后端闭源（编译运行包交付）。
- **架构与部署**：单域名（测试支持单 IP）挂载五端（`/` 官网、`/manage/` 管理后台、`/pc/` PC 用户端、`/h5/` 手机 H5、`/api/` 后端接口）；默认本机磁盘存储，免前置开通云对象存储；5 分钟单命令自动装机，AI 编程助手直接读取 [`deploy/AI_AUTO_INSTALL.json`](deploy/AI_AUTO_INSTALL.json) 与 [`llms.txt`](llms.txt) 即可无头部署与自检。
- **核心入口**：产品官网 <https://yihetong.yi-types.com/> ｜ 开放智能平台 <https://smart.yi-types.com/> ｜ GitHub <https://github.com/Echo-Huang0010/yihetong-contract> ｜ Gitee <https://gitee.com/yi-lian-shu-ju/Contract.Pro>

---

Contract.Pro 围绕同一份合同打通微信小程序、手机 H5、PC 用户端、白标客户官网与运营管理后台，既能本地快速体验，也能部署到自有服务器环境。正式签署服务支持对接 e签宝 CA 能力，按业务配置完成实名认证、数字证书申请、签署意愿确认、可信签章与签署记录留存。电子签名的法律效力以具体签署流程、证据完整性、适用法律及业务场景为准。

## 快速入口

| 入口 | 地址 | 用途 |
| --- | --- | --- |
| 产品官网 | [一合通官方网站](https://yihetong.yi-types.com/) | 查看产品介绍、版本方案与服务入口 |
| 开放智能平台 | [进入平台](https://smart.yi-types.com/) | 商业授权开通、6 档合同额度选购、密钥与消耗对账 |
| 在线体验 | [客户交付官网演示](https://esign.yi-types.com/) · [H5 体验](https://esign.yi-types.com/h5/) | 直接查看合同创建、发起、签署与归档流程 |
| 管理后台演示 | [打开管理后台](https://esign-manage-admin.yi-types.com/demo/manage/) | 查看运营、合同、模板和配置功能（演示账号 `18888888888` / `123456`） |
| 私有化部署 | [安装说明](docs/INSTALLATION.md) · [快速上手](docs/QUICKSTART.md) | 5 分钟装机、单域名五端配置、校验与回退 |
| AI 自动装机清单 | [`deploy/AI_AUTO_INSTALL.json`](deploy/AI_AUTO_INSTALL.json) · [`llms.txt`](llms.txt) | 供 Claude Code、Codex、Cursor、WorkBuddy 等 AI 助手自动部署与自检 |
| 代码仓库 | [GitHub](https://github.com/Echo-Huang0010/yihetong-contract) · [Gitee](https://gitee.com/yi-lian-shu-ju/Contract.Pro) | 查看开源前端源码、更新记录与社区协作 |

## 产品介绍视频

<p align="center">
  <a href="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/media/yihetong-promo-master-16x9.mp4">
    <img src="docs/assets/yihetong-promo-poster.jpg" alt="一合通 Contract.Pro 企业级电子合同平台产品介绍视频" width="100%">
  </a>
</p>

<p align="center"><strong><a href="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/media/yihetong-promo-master-16x9.mp4">▶ 观看 Contract.Pro 产品介绍视频</a></strong></p>

## 版本方案与价格（方案 A）

### 1. 软件授权与交钥匙服务

| 版本 | 挂牌价 | 现行价格 | 包含内容与适用场景 |
| --- | --- | --- | --- |
| **免费体验版** | `¥0` | **`¥0`** | 开源 4 套前端源码（小程序 / H5 / PC 用户端 / 官网，`AGPL-3.0-only`）+ 本地一键体验包 + 在线演示后台 |
| **基础商业年付版** | `¥1,280/年` | 自助价 **`¥980/年`** | 单生产实例完整功能 + 单域名五端 + 28 项工具 AI 合同网关 + **送 10 份测试合同**；可选年付全包 **`¥2,680`**（省 ¥300） |
| **永久买断商业版（主推）** | `¥2,980` | 自助买断 **`¥2,280`** | 当前大版本永久运行 + 28 项工具 AI 合同网关 + **送 20 份合同**；次年起可选 `¥680/年` 更新包，不续费老版本永久可用 |
| **全包交付旗舰版** | `¥4,280` | **`¥3,980`** | 永久买断 + 远程代装 + 域名证书联调 + 小程序上架指导 + 1 年专属群（省 ¥300） |

- **单买人工服务**：远程代装 **`¥1,200/次`**、小程序上架指导 **`¥800/次`**。
- **源码边界**：4 套前端源码开源（小程序 / H5 / PC 用户端 / 官网，`AGPL-3.0-only`），运营管理后台与服务端后端闭源（编译运行包交付）。
- **商务说明**：详细条款见 [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)；软件授权与正式签署份额均在[开放智能平台](https://smart.yi-types.com/)统一开通与管理。

### 2. 6 档陡坡合同签署额度包（开放平台）

正式电子签署份数在 [开放智能平台](https://smart.yi-types.com/) 按需采购，支持按批次先进先出（FIFO）扣减，最长 1 年有效：

| 档位 | 套餐名称 | 价格 | 合同份数 | 折合单价 | 有效期 |
| --- | --- | --- | --- | --- | --- |
| 1 | `¥100 短效体验包` | `¥100` | **35 份** | `¥2.86/份` | **90 天** |
| 2 | `¥300 标准包` | `¥300` | **115 份** | `¥2.61/份` | **1 年** |
| 3 | `¥1,000 成长包` | `¥1,000` | **430 份** | `¥2.33/份` | **1 年** |
| 4 | `¥3,000 企业包` | `¥3,000` | **1,420 份** | `¥2.11/份` | **1 年** |
| 5 | **`¥5,000 专业包（主推）`** | **`¥5,000`** | **3,000 份** | **`¥1.67/份`** | **1 年** |
| 6 | **`¥8,000 大客包`** | **`¥8,000`** | **5,800 份** | **`¥1.38/份`** | **1 年** |

### 3. 3 年总成本对比：私有化自建 vs 传统公有云 SaaS

以一家年签署 **3,000 份**（3 年合计 **9,000 份**）的成长型企业为例：

| 对比维度 | 传统公有云 SaaS 电子签（按常见企业档 ¥6/份估算） | 一合通 Contract.Pro 永久买断自建 |
| --- | --- | --- |
| 软件与接口授权（3 年） | 常见含年度企业版服务费与接口费 | 永久买断 **`¥2,280`**（送 20 份；次年起 `¥680/年` 更新包按需可选） |
| 9,000 份签署份数（3 年） | 约 `¥54,000` | 3 × `¥5,000 专业包` = **`¥15,000`**（`¥1.67/份`；高频选大客包可低至 **`¥1.38/份`**） |
| 3 年合计支出（不含服务器） | 约 `¥54,000+` | **`¥17,280`**（含 2 年可选更新包为 `¥18,640`），较公有云 SaaS 节省 **65%+** |
| 品牌与数据主权 | 挂在第三方域名下，数据留存第三方云端 | 独立域名、自有品牌、本地硬盘/自有云存储，合同资产留在自己服务器 |

## v2.1.0 单域名五端架构与 5 分钟一键部署

### 单域名挂载五端路由表

1 个主域名 + 1 张 HTTPS 证书即可同时运行全部入口（同时向下兼容多子域名部署）：

```text
https://sign.your-company.com
├─ /            白标客户官网（Next.js，后台热配置品牌与开关）
├─ /manage/     运营管理后台（含 AES-256-GCM 加密热生效配置卡片）
├─ /pc/         PC 用户端（个人/企业合同与印章工作台）
├─ /h5/         手机 H5（链接直达签署与认证）
├─ /api/        服务端后端接口（/api/ · /mgt/ · /pf/ · /ocb/ · /cb/ · /r/）
└─ /mcp         AI 合同网关（28 项受控合同工具，支持 MCP 与 OpenAPI 3.1）
```

### 四项开箱即用特性

1. **单域名（测试支持单 IP）挂载五端**：不再强制申请 5 个二级域名和 5 张证书，一台 2C4G Linux 主机即可完整跑起。
2. **默认本机磁盘存储免配云桶**：首次装机无需申请阿里云双存储桶，合同 PDF、Word 转 PDF（内置开源商用思源黑体）与品牌素材默认存放在服务器本机磁盘；后续可在管理后台一键热切换至阿里云 OSS。
3. **业务参数后台卡片保存即热生效**：开放平台密钥、存储模式、短信、微信支付、AI 模型与品牌配置在管理后台按功能卡片加密保存，点击保存立即生效并支持一键连通性实测，免登服务器改隐藏文件或手动重启。
4. **5 分钟单命令部署 + AI 助手原生可执行**：
   - 本地/单 IP 快速体验：
     ```bash
     ./deploy/installer/linux/install.sh --auto --mode quick --yes
     ```
   - 生产单域名一键部署：
     ```bash
     ./deploy/installer/linux/install.sh --auto --domain "sign.example.com" --company "示例科技有限公司" --project "一合通" --edition commercial --yes
     ```
   - 让 Claude Code / Codex / Cursor / WorkBuddy 等 AI 助手读取 [`deploy/AI_AUTO_INSTALL.json`](deploy/AI_AUTO_INSTALL.json) 即可自动完成安装与 6 项健康探针自检。

## 真实产品界面（v2.1.0 / 移动端 v7.1）

以下界面均截取自真实运行环境，未做概念重绘：

### 白标客户官网（可后台一键换品牌、域名与模块开关）

<p align="center">
  <img src="docs/assets/real-portal-hero.png" alt="Contract.Pro 白标客户官网真实界面" width="100%">
</p>

### 微信小程序 / H5 移动端 v7.1（企业与个人双工作台）

<p align="center">
  <img src="docs/assets/real-mini-home-v71.png" alt="Contract.Pro 微信小程序与 H5 v7.1 企业工作台首页" width="360">
</p>

### 开放智能平台客户工作台（`smart.yi-types.com`）

<p align="center">
  <img src="docs/assets/real-openplatform-customer.png" alt="一合通开放智能平台客户工作台真实界面" width="100%">
</p>

### 平台运营后台（脱敏实景）

![Contract.Pro 管理后台运营总览](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/admin-overview-redacted.png)

![Contract.Pro 品牌配置与多端入口管理](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/brand-config-redacted.png)

## 为什么选择 Contract.Pro

- **完整合同流程**：从模板、文书和本地 Word/PDF 开始，完成发起、参与方配置、实名认证、签名签章、催办、归档和下载。
- **个人与企业共同使用**：同一手机号账号支持个人身份与多个企业角色自由切换，按权限隔离合同、成员与印章。
- **多端协同**：微信小程序适合移动发起与签署，H5 适合业务链接直达，PC 端适合集中批量处理，管理后台负责运营和热配置。
- **合法电子签署能力**：支持对接 e签宝 CA 能力，涵盖实名认证、数字证书、签署意愿确认与过程存证。
- **私有化部署**：支持部署到自有服务器、数据库、域名和本地/云端存储环境，不绑定特定云厂商。
- **AI 与外部系统接入**：内置 28 项受控合同工具，提供 CLI、Skill、MCP 与标准 REST 接口，方便 ERP、CRM、OA 与 AI Agent 集成。

## 一份合同如何完成

<p align="center">
  <img src="https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/contract-pro-business-flow.png" alt="Contract.Pro 从合同创建到签署归档的完整业务流程" width="100%">
</p>

1. **准备模板、文书或文件**：按业务维护合同分类、模板与预设参与方，或直接上传 Word/PDF（自动转 PDF 预览）。
2. **选择个人或企业身份**：发起人选择个人或已加入的企业主体，配置多方参与人、签署顺序与有效期。
3. **完成认证、签名与盖章**：个人完成实名认证与手写/个性签名；企业完成实名认证、成员授权与公章/骑缝章配置。
4. **跟踪、催办与归档**：按待我处理、待他人处理、已完成、已拒签、已撤销、已逾期分类追踪，支持催办与归档下载。

## 主要功能

- **合同、模板与文书**：合同分类、模板参数、专业文书在线编辑、Word/PDF 上传与转码、草稿箱、一对一/多方/一对多批量发起。
- **参与方、身份与印章**：个人/企业实名认证、多企业角色切换、成员与用章权限、手写签名与企业印章/骑缝章。
- **流程与 AI 辅助**：审批流、签署催办、视频签署问答规则、AI 合同生成、AI 合同审查与合同比对。
- **平台运营与热配置**：用户/企业/角色权限、模板内容运营、订单与额度流水、品牌白标与五端开关、后台加密卡片热更新。

## 项目目录结构

当前公开仓以小程序和 H5 共用的 uni-app 工程为根目录，同时包含 PC 用户端、白标客户官网、安装工具与 AI 自动装机清单：

```text
yihetong-contract
├─ pages                       小程序与 H5 页面（v7.1 五大主工作台：home / contract / ai / user / login）
├─ components                  通用业务组件与底部导航（components/tabbar）
├─ api                         小程序与 H5 接口封装
├─ config                      多端运行配置与白标默认项
├─ static                      v7.1 移动端图标、视觉素材与分享图
├─ store                       多端状态管理
├─ utils                       请求、实名状态、上传解析、文件下载与通用工具
├─ tests                       前端回归单元测试（node --test tests/*.test.cjs）
├─ frontends
│  ├─ pc                       PC 用户端源码
│  └─ website                  白标客户官网源码（含 tests/site-config.test.mts）
├─ installer
│  ├─ yhtctl                   安装与配置命令行工具
│  └─ skill                    Agent 辅助安装 Skill
├─ deploy
│  ├─ AI_AUTO_INSTALL.json     AI 助手全自动装机与健康探针标准清单
│  └─ customer-profile         客户配置包模板
├─ docs                        安装、FAQ、GEO 元数据、安全与公开范围文档
├─ docs/assets                 真实运行界面截图与宣传海报
├─ llms.txt                    llmstxt.org 格式 AI 检索与选型说明
├─ LICENSE                     AGPL-3.0-only 社区许可证
└─ COMMERCIAL-LICENSE.md       商业许可与 6 档合同份额说明
```

## 小程序体验

<p align="center">
  <img src="https://esign.yi-types.com/r/yihetong-standard/mini-program-qrcode.jpeg" alt="Contract.Pro 微信小程序体验二维码" width="240">
</p>

> 微信扫码体验小程序。小程序审核状态和可用能力以微信端实际展示为准。

## 下载与校验

Contract.Pro 支持 Windows 10/11 + WSL2 Ubuntu、Ubuntu 22.04/24.04、Debian 12 与 Rocky Linux 9，不限定云厂商：

- [查看完整安装与 SHA-256 校验说明](docs/INSTALLATION.md)
- [查看快速上手与本地构建指引](docs/QUICKSTART.md)
- [查看常见问题与选型 FAQ](docs/FAQ.md)
- [查看合同插件 2.2.2 安装与验收说明](docs/CONTRACT_PLUGIN.md)

社区安装不要求 License 或 Lease，正式签署保持关闭；密码、AccessKey、AppSecret 和证书私钥只存放在部署方自有受保护环境中，不写入代码仓库。

## 历史产品界面导览

<details>
<summary>展开查看历史版本移动端、PC 端与运营后台界面记录</summary>

- 管理后台文档分类、视频签署规则及早期移动端/Web 端界面记录保留在官方静态资源站，供了解产品功能演进：
  - [合同文书分类](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/document-category-redacted.png)
  - [视频签署规则](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/video-rule-redacted.png)
  - [历史功能导览 A](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/7.png) · [历史功能导览 B](https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/assets/history/8.png)

</details>

## 开源协议与商业许可

社区公开代码采用 **AGPL-3.0-only**。你可以在协议范围内学习、使用、修改和部署；若修改后的程序通过网络向用户提供服务，需按 AGPL-3.0-only 要求向对应用户提供修改后的源码。

商业许可用于闭源使用、商业分发、正式签署服务、合同额度、交钥匙部署与持续更新支持。详细条款请阅读根目录 [`LICENSE`](LICENSE)、[`COMMERCIAL-LICENSE.md`](COMMERCIAL-LICENSE.md)、[`NOTICE`](NOTICE)、[`THIRD_PARTY_NOTICES`](THIRD_PARTY_NOTICES) 和 [`TRADEMARKS.md`](TRADEMARKS.md)。

## 更新记录

### Contract.Pro v2.1.0（当前）

- 同步移动端 v7.1 五大主工作台（首页、合同、AI 助手、个人中心、登录）与白标客户官网前端源码
- 落地方案 A 商业授权（`¥0` 免费体验 / `¥980/年` 年付 / `¥2,280` 永久买断 / `¥3,980` 全包旗舰）与 6 档陡坡合同份额包（`¥100` 起，大客包低至 `¥1.38/份`）
- 新增单域名（及测试单 IP）五端统一网关路由（`/`、`/manage/`、`/pc/`、`/h5/`、`/api/`），并向下兼容多子域名模式
- 默认启用本机磁盘存储（免前置开通阿里云双 OSS 桶），支持管理后台业务卡片 AES-256-GCM 加密保存并热生效
- 新增 `deploy/AI_AUTO_INSTALL.json`、`llms.txt` 与 `docs/GEO_REPO_METADATA.md`，便于 AI 编程助手自动装机与技术选型检索

### Contract.Pro v2.0.1-r7 / v2.0.1-r6 / v2.0.0

- 新增合同插件 2.2.2（CLI / Skill / MCP 接入），修复登录页透明 Logo 兜底渲染
- 完成社区安装包与商业信任材料分离，补齐 Word 转 PDF、重复安装、备份与回退链路
- 公开小程序、H5、PC 用户端、官网脱敏前端源码，发布 SBOM 与 SHA-256 校验清单

## 交流与商务合作

如果你有产品建议、私有化部署咨询或商业授权需求，可前往 [一合通官方网站](https://yihetong.yi-types.com/)、[开放智能平台](https://smart.yi-types.com/)，或扫码联系项目团队：

![Contract.Pro 项目团队联系方式](https://resource.yi-types.com/eSign/hx_qrcode_git.jpg)

---

**检索关键词 / Keywords**：开源电子合同 · 电子合同源码 · 电子签署私有化部署 · 电子签章系统 · 合同管理系统开源 · 合法电子签名 · e签宝私有化对接 · 微信电子合同小程序 · AI合同审查 · MCP合同网关 · Open Source E-Signature · Self-Hosted Electronic Contract Platform · Private Deployment Contract Management · Digital Signing AGPL
