# 一合通 AI 合同插件（`yht-mcp-baseline/v1`）

本插件遵循一合通唯一外部业务 MCP 基线 `yht-mcp-baseline/v1`（服务端 `yihetong-mcp-gateway` Streamable HTTP `https://<domain>/mcp`）。插件内置的 `runtime/mcp/server.mjs` 已统一为轻量 `stdio-bridge` 转发壳，不再依赖桌面回环弹窗；同时附带只读配置示例 `remote-mcp.example.json`，供原生支持 Streamable HTTP 的宿主直连。

把本包解压后的 `yihetong-contract` 文件夹交给 WorkBuddy/CodeBuddy、Codex、Claude Code 或 ZCode，告诉 Agent：“安装并检查一合通合同插件。”人不需要手写 JSON 或运行命令行。

## 安装

1. 解压 `yihetong-contract.zip`，将解压后的 `yihetong-contract` 文件夹交给 Agent（或按宿主本地导入插件目录）。
2. Agent 自动识别宿主并加载对应清单（`.codebuddy-plugin` / `.claude-plugin` / `.codex-plugin` / `.zcode-plugin` / `.mcp.json`）。人只处理宿主弹出的插件/MCP 信任确认。
3. WorkBuddy 若需人工导入验证，按 [WORKBUDDY_UAT.md](WORKBUDDY_UAT.md) 操作。
4. 对 Agent 说：“检查一合通合同插件是否可用。”成功标志是 `setup_status` 返回 `ready=true` 且 `baselineVersion=yht-mcp-baseline/v1`；这仅代表连接基线就绪，不代表已授权或已发起合同。

## 发起合同

1. 直接说：“帮我发起一份合同。”
2. Agent 调用 `context_bootstrap`。若未授权（`AUTH_REQUIRED`），宿主引导通过 OAuth 2.1 + PKCE (`S256`) 浏览器页面完成登录授权（或在 S2S 宿主下打开一次性 HTTPS 绑定页）；严禁在聊天中发送手机号原文、密码、验证码或 Token。
3. Agent 展示脱敏账号、实名状态、个人/企业主体列表以及三项独立就绪闸门（产品授权、签署应用就绪度、当前主体合同份数）。人明确选择本次签署主体（`personal` 或 `company:<id>`），请求级隔离不串主体。
4. 人选择合同文件（经 `file_ingest` 获取隔离 `fileToken`）或合同模板（`template_list` / `template_get`），配合常用签署人 `signer_contacts_list` 与企业印章 `company_seal_list`，通过 `draft_upsert` 维护草稿。
5. 原文可读后，Agent 必问：“是否先审查合同风险并提炼要点？”人选择审查时由当前 Agent 分析，并通过 `draft_upsert({ draftId, reviewDecision: "reviewed" | "skipped" })` 记录。
6. Agent 调用 `draft_prepare` 生成确定性 `previewHash` 与托管 HTTPS 核对链接 `/ai-confirm/:token`。人在托管确认页核对要素并点击“确认执行”后，Agent 才携带 `confirmationToken`、`previewHash` 与 `idempotencyKey` 调用 `contract_commit`。
7. 若模板配置了内部审批，系统自动分流至内部审批并通过 `approval_list` / `approval_continue` 推进；正式合同发起后，人需要本人签署时通过 `contract_signing_link` 打开白名单签署入口，签署始终由本人完成。

## 查询、催签、撤回与归档下载

- 查询列表与实时状态：`contract_list`、`contract_status(sync=true)`。
- 催签与撤回：`contract_urge`、`contract_revoke` 均须先经过托管 HTTPS 核对页 `/ai-confirm/:token`（或企业审批卡）明确批准。
- 归档下载：已完成合同通过 `contract_archive_fetch` 签发 5 分钟一次性归档下载链接（`/ai-gw/v1/files/:downloadToken`）与 SHA-256，下载一次即失效，不暴露原始存储 URL。

## 失败怎么办

- `AUTH_REQUIRED`：按 `oauthDiscoveryUrl` 完成 OAuth 2.1 + PKCE 浏览器授权（或检查受保护令牌），不要在聊天中粘贴密码或验证码。
- `CONNECTION_PROFILE_REQUIRED`：私有模式未配置客户 HTTPS `apiBaseUrl` / `mcpUrl` 或非秘密 Profile，请交付方补齐配置后重启 MCP。
- `PREVIEW_HASH_MISMATCH` / `CONFIRMATION_REQUIRED`：草稿已变更或尚未确认，重新执行 `draft_prepare` 并在新托管确认页确认后再提交。
- 额度或签署应用异常：产品授权或签署应用问题联系管理员前往开放智能平台处理；仅当前主体合同份数为 0 时通过 `auth_handoff_link({ purpose: "quota_recovery" })` 补充额度，补充后重查 `context_bootstrap`。
- `WRITE_OUTCOME_UNKNOWN`：停止写入，仅通过 `contract_list` / `approval_list` 只读对账，绝不自动重试。

真实支持范围见 [SUPPORT_MATRIX.md](SUPPORT_MATRIX.md)。

## 最小宿主验证

插件启用后，AI 调用 `setup_status` 应看到：`baselineVersion=yht-mcp-baseline/v1`、`mode=official`、`gatewayUrl=https://esign.yi-types.com/mcp`、`toolCount=20`、`manualShellRequired=false`、`manualJsonRequired=false`。结构化响应只证明插件与桥接链路可运行，不等于真实合同已发起或已签署。
