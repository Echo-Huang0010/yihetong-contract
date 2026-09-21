# 一合通合同插件安装与验收

适用版本：`yihetong-contract` 2.2.2

## 交付内容

合同插件独立交付时，客户接收以下四项，文件名和 SHA-256 以同目录 `SHA256SUMS.txt` 为准：

- `yihetong-contract.zip`：合同插件；
- `DELIVERY_MANIFEST.json`：版本、连接与安装边界；
- `PACKAGE_MANIFEST.json`：包内逐文件大小和 SHA-256；
- `SHA256SUMS.txt`：前三项校验值。

该插件不是第二套一合通安装器。它只负责普通用户合同查询、准备、确认发起、状态和下载；一键安装包将 ZIP 作为独立插件原样嵌入，并保持安装器与合同插件的 Skill、MCP、状态和凭据隔离。

随一键安装包交付时，插件位于 `plugins/yihetong-contract.zip`，其 SHA-256 记录在安装包根目录的 `PACKAGE_SHA256SUMS.txt` 及包内清单中。

## 安装

1. 先校验 `SHA256SUMS.txt`，再解压 `yihetong-contract.zip`。
2. 把解压后的 `yihetong-contract` 根目录交给 WorkBuddy/CodeBuddy、Codex、Claude Code 或 ZCode 的 Agent，并说“安装并检查一合通合同插件”。
3. 人只确认宿主显示的插件/MCP 信任；不要手工编辑 JSON，不要在对话中提供手机号、密码、验证码、Token、身份证号、合同正文或签署链接。
4. 对 Agent 说“检查一合通合同插件是否可用”。`setup_status` 返回就绪只代表插件能启动，不代表已登录或已发起合同。

## 连接规则

- 默认连接官方入口 `https://esign.yi-types.com`，包内不含账号或凭据。
- 客户私有实例必须使用交付方提供的非秘密连接 Profile，并显式选择 Profile ID；不得让 Agent 猜测地址或复用官方状态。
- 私有模式缺少客户 API 域名、Profile 文件或 ID 时，MCP 必须仍可初始化，但只提供 `setup_status`；返回 `ready=false` / `CONNECTION_PROFILE_REQUIRED`，明确提示交付方配置客户自己的 HTTPS `apiBaseUrl` 后重启。不要求客户配置统一开放平台域名，该域名由客户后端管理。

## 最小验收

- Agent 发现 `yihetong-contract` 和 `yihetong-contract-review` 两个 Skill；
- MCP 可启动并返回 `mode=official`、`manualShellRequired=false`、`manualJsonRequired=false`；
- 客户模式未配置域名时，MCP 可启动为仅配置状态，不暴露登录或合同工具；
- 登录、文件、参与方和字段资料只进入 `127.0.0.1` 本机一次性页面；
- 模板/能力和合同状态可以查询；
- `quota_show` 可以单独返回当前所选主体的合同份数；份数为 0 并发起时，必须提示“当前可用合同数量不足，请补充额度后重试。”，同时自动打开本机补充页；
- 产品未授权、签署应用未配置或鉴权不可用时，返回当前实例的配置化开放智能平台地址，停止发起且不弹充值页；
- 补充页按实际配置显示“合同兑换码 / 小程序充值 / H5 充值 / 用户端充值 / 开放智能平台”；小程序二维码未配置时不显示小程序选项，所有地址均使用当前实例返回的公开配置；
- 合同正文完成后才询问审查或明确跳过；
- 未得到人的“确认发起”前不得创建合同；
- 发起结果未知时只读对账，不自动重复发起；
- 包内和普通输出中没有秘密、完整手机号、合同正文或签署链接。

WorkBuddy 的真实 UI 导入/信任若需要登录，由客户人员完成这一项即可。真实账号、短信送达、正式额度、本人签署和客户环境联调仍是独立业务验收，不由本地技术检查代替。
