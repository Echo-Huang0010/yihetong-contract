# 宿主接入

## WorkBuddy / CodeBuddy

标准交付物是 `yihetong-contract` 插件目录或 ZIP。插件自带 `.codebuddy-plugin/plugin.json`、`skills/`、`.mcp.json`、`bin/` 和 `runtime/`。

启用插件后，宿主自动发现 Skill 并自动启动 MCP。登录时 MCP 只在 `127.0.0.1` 打开随机一次性本机页面，支持密码和短信两种方式。密码页会说明：账号从未修改初始密码时可使用手机号后六位，已修改过则使用现有密码。只有实际检测到默认密码后才提示风险，并允许继续使用、本机安全页直接修改或打开平台修改；直接改密能力由当前服务器决定，不可用时不得阻断合同流程。插件不需要静态密码、手机号环境变量或 `userConfig` 秘密。合同文件、签署方资料和模板字段同样通过本机安全页提交。AI 不得让普通用户编辑 MCP JSON、填写命令路径或在聊天中粘贴任何敏感资料。

AI 首先调用 `setup_status`。默认官方连接为固定的 `https://esign.yi-types.com`，持久状态使用宿主提供的插件数据目录。`login.defaultMethod=sms`、`login.protectedLocalInteraction=true`，且 `manualShellRequired` 和 `manualJsonRequired` 必须都是 `false`。

## Claude Code / Codex

插件同时带 Claude 与 Codex 元数据。宿主支持插件安装时直接加载插件；只支持项目 MCP 时，可由 AI 读取插件内 `.mcp.json` 并完成配置。该兼容路径仍由 AI 执行，不把命令步骤交给普通用户。

不同宿主不需要实现秘密配置协议，只需允许 MCP 进程监听本机回环地址并打开默认浏览器。无法打开本机安全页面时返回 `SECURE_INTERACTION_OPEN_FAILED`，不得退化为聊天明文。

## 私有部署

只有用户明确说“私有部署/客户独立域名”时才切换。由人提供交付方生成的非秘密 Profile 文件，AI 设置 `YHT_CONTRACT_MODE=private`、Profile 文件和 ID，并重启 MCP。私有 Profile 仍需独立状态路径和精确下载/跳转域名白名单；本机安全页文件选择不需要配置上传目录。
