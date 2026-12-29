# WorkBuddy 导入与人工验收（`yht-mcp-baseline/v1`）

## 导入

1. 解压 `yihetong-contract.zip`，不要直接打开 ZIP 内的单个文件。
2. 在 WorkBuddy 的插件或扩展管理页选择本地导入，目标选择解压后的 `yihetong-contract` 文件夹（根目录内应直接看到 `.codebuddy-plugin`、`skills`、`runtime` 与 `remote-mcp.example.json`）。若当前版本无本地导入入口，请由管理员加载该目录；原生支持 Streamable HTTP 的宿主也可参考 `remote-mcp.example.json` 直连 `https://<domain>/mcp`。
3. WorkBuddy 显示插件或 MCP 信任提示时，核对名称为“一合通电子合同”，运行命令为本包内 `runtime/mcp/server.mjs` 后再确认。
4. 新建对话，直接说：“检查一合通合同插件是否可用。”不要手写 JSON，也不要在对话中粘贴手机号原文、密码、验证码或 Token。

## 最小验收清单

- AI 能同时发现 `yihetong-contract` 和 `yihetong-contract-review` 两个 Skill。
- AI 能启动 `yihetong-contract` MCP（`runtime/mcp/server.mjs` `stdio-bridge` 壳），并调用 `setup_status`。
- `setup_status` 返回 `baselineVersion=yht-mcp-baseline/v1`、`ready=true`、`mode=official`、`toolCount=20`、`manualShellRequired=false`、`manualJsonRequired=false`。
- 未授权访问远程网关时，返回结构化 `AUTH_REQUIRED` 与 `oauthDiscoveryUrl`，引导 OAuth 2.1 + PKCE 浏览器授权，不出现桌面回环弹窗，不向用户索取明文密码或验证码。
- 合同文件/模板与草稿通过 `file_ingest` / `draft_upsert` 准备完成后，正文可读时才询问审查，并通过 `draft_upsert(..., reviewDecision: "reviewed" | "skipped")` 记录。
- 发起合同前先执行 `draft_prepare` 生成 `previewHash` 与托管 HTTPS 确认页 `/ai-confirm/:token`，未获明确批准前 `contract_commit` 必须被拒绝。
- 催签（`contract_urge`）与撤回（`contract_revoke`）同样受人类确认门禁保护；本人签署通过 `contract_signing_link` 由本人完成；归档下载通过 `contract_archive_fetch` 签发一次性令牌。

## 失败怎么办

- 未发现插件：确认导入的是解压后的 `yihetong-contract` 根目录，目录内直接包含 `.codebuddy-plugin`、`skills` 与 `runtime`。
- MCP 未启动：让 AI 检查 Node.js 20 或更高版本以及宿主信任状态，不要让普通用户手工修改路径。
- 远程返回 `AUTH_REQUIRED`：按 `oauthDiscoveryUrl` 在浏览器完成 OAuth 2.1 + PKCE 授权，不要降级为聊天明文登录。
- 私有部署提示 `CONNECTION_PROFILE_REQUIRED`：请交付方配置客户自己的 HTTPS `apiBaseUrl` / `mcpUrl` 或非秘密 Profile 后重启 MCP。
- 遇到 `WRITE_OUTCOME_UNKNOWN`：停止写入，只通过 `contract_list` / `approval_list` 对账，不重复发起。

WorkBuddy 真实 UI 导入、信任确认与正式账号业务联调须由使用该版本的人员现场完成，本清单不代替生产验收结论。
