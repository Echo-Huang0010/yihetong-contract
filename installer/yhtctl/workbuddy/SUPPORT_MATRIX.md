# 真实支持范围（`yht-mcp-baseline/v1`）

本插件运行在唯一外部业务合同 MCP 基线 `yht-mcp-baseline/v1` 上（服务端 `yihetong-mcp-gateway` Streamable HTTP `https://<domain>/mcp`，桌面插件 `runtime/mcp/server.mjs` 作为 `stdio-bridge` 转发壳），与装机运维 MCP `yihetong-installer` 物理与授权完全隔离。

| 能力 | 对应标准工具 | 当前支持 | 人需要做什么 |
| --- | --- | --- | --- |
| 基线与连接就绪检查 | `setup_status` | 支持（官方零配置） | 无 |
| 私有模式缺少域名/Profile | `setup_status`（仅配置态） | 安全阻断，不暴露业务写工具 | 交付方配置客户 HTTPS `apiBaseUrl` / `mcpUrl` 与 Profile 后重启 |
| OAuth 2.1 + PKCE 授权与 S2S 多用户绑定 | `context_bootstrap`、`auth_handoff_link` | 支持（零桌面弹窗） | 在浏览器完成 OAuth 2.1 授权或一次性 HTTPS 网页绑定 |
| 个人/企业实名状态与认证入口 | `context_bootstrap`、`auth_handoff_link` | 支持延后准备 | 按需通过白名单官方认证入口本人完成认证 |
| 请求级个人/企业主体隔离 | 全工具 `subject` / `X-Yht-Subject` | 支持（并发零串态） | 选择本次签署主体（`personal` 或 `company:<id>`） |
| 三闸门独立校验与额度恢复入口 | `context_bootstrap`、`auth_handoff_link` | 支持分开展示 | 授权/应用问题去开放智能平台；仅份数为 0 时按配置化入口补充 |
| 模板查询、控件能力与内部审批探测 | `template_list`、`template_get` | 支持 | 选择模板并确认是否需内部审批 |
| 常用签署人与企业印章查询 | `signer_contacts_list`、`company_seal_list` | 支持（手机号脱敏） | 确认签署方与印章选择 |
| 合同文件上传与草稿维护 | `file_ingest`、`draft_upsert` | 支持（隔离 `fileToken`） | 提供合同文件/要素并确认草稿内容 |
| Agent 原生风险审查结论记录 | `draft_upsert(reviewDecision)` | 支持（变更自动失效） | 正文可读后明确选择审查或跳过 |
| 两段式指纹预览与托管 HTTPS 确认 | `draft_prepare` → `contract_commit` | 支持（强校验 `previewHash` + `idempotencyKey`） | 在 `/ai-confirm/:token` 核对批准（或 S2S 审批卡批准） |
| 内部合同审批自动分流与继续发起 | `contract_commit`、`approval_list`、`approval_continue` | 支持 | 关注企业内部审批，审批通过后继续转正式签署 |
| 本人单份 / 批量签署入口 | `contract_signing_link` | 支持（白名单校验） | 本人打开链接完成签署（AI 永不代签） |
| 受门禁催签与撤回 | `contract_urge`、`contract_revoke` | 支持（强制确认门禁） | 在托管页或审批卡明确确认后执行 |
| 合同列表、实时状态同步 | `contract_list`、`contract_status` | 支持 | 无 |
| 一次性归档 PDF 下载 | `contract_archive_fetch` | 支持（5 分钟一次性令牌 + SHA-256） | 通过一次性链接保存归档 PDF |
| AI 合同差异比对 | `contract_ai_compare` | 支持 | 指定需对比的两份合同来源 |

本表中的“支持”表示插件与网关已实现对应协议与接口编排，不代表正式账号授权、业务额度、本人签署或客户生产环境已验收；客户交付需按实际环境单独验收。
