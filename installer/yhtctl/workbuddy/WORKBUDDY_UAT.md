# WorkBuddy 导入与人工验收

## 导入

1. 解压 `yihetong-contract.zip`，不要只打开 ZIP 内的文件。
2. 在 WorkBuddy 的插件或扩展管理页选择本地导入，目标选择解压后的 `yihetong-contract` 文件夹。不同版本的入口名称可能略有不同；若没有本地导入入口，请由 WorkBuddy 管理员加载该目录。
3. WorkBuddy 显示插件或 MCP 信任提示时，核对名称为“一合通电子合同”，运行命令为本包内的 Node MCP 后再确认。
4. 新建一个对话，直接说：“检查一合通合同插件是否可用。”不要编辑 MCP JSON，也不要粘贴手机号、密码或验证码。

## 最小验收

- AI 能发现 `yihetong-contract` 和 `yihetong-contract-review` 两个 Skill。
- AI 能启动 `yihetong-contract` MCP，并调用 `setup_status`。
- 返回 `mode=official`、`manualShellRequired=false`、`manualJsonRequired=false`。
- 登录时自动打开 `127.0.0.1` 本机安全页；聊天中不出现手机号、密码、验证码或 Token。
- 选择合同前不会询问合同审查；完成合同、签署方和字段并打开正文后才询问。
- 发起、签署短信和本人签署都存在明确人工确认点。

## 失败怎么办

- 未发现插件：确认选择的是解压后的根目录，根目录内应直接看到 `.codebuddy-plugin`、`skills` 和 `runtime`。
- MCP 未启动：让 AI 检查 Node.js 20 或更高版本以及插件信任状态，不要让人手改路径。
- 本机安全页未打开：检查默认浏览器和安全软件是否允许 `127.0.0.1`，不要改为聊天明文登录。
- 接口不可用：让 AI 先调用连接检查；不要重复发起合同或重复发送短信。
