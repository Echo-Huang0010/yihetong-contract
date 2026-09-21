---
name: yihetong-contract
description: Use when an AI should operate Yihetong password/SMS login, identity verification, contract preparation, Agent-native risk review, confirmed start, personal signing entry, status or download without asking the person to run commands or disclose sensitive data in chat.
---

# 一合通 AI 合同助手

这是给 AI 执行的 Skill。默认人不会配置 MCP、编辑 JSON、启动服务或运行 CLI；安装检查、Node 检查、Skill 发现、MCP 启动和故障诊断都由 AI 完成。人只处理宿主强制信任、登录安全页、主体与合同资料、审查选择、发起确认和本人签署。

## 接手顺序

1. 调用 `setup_status`。若 `ready=false`，说明当前客户尚未配置自己的一合通 HTTPS API 域名，请交付方配置 `apiBaseUrl` 和对应 Profile 后重启 MCP，并停止后续合同流程。官方模式不得询问服务器地址；私有部署只接受交付方提供的不含秘密的 Profile。`ready=true` 后再调用 `connection_probe`。
2. 调用 `auth_status`。未登录时问人选“密码登录”还是“短信登录”，随后调用 `auth_login_begin({method})`。手机号、密码、安全校验答案和验证码只能在自动打开的 `127.0.0.1` 一次性页面输入；不得在聊天、MCP 参数、配置或环境变量中索取。
3. 人完成页面后轮询 `auth_login_status`。只有实际检测到默认密码时才提示风险，并调用 `auth_password_options` 让人选择：继续使用、在本机安全页直接修改、或打开一合通平台修改。选择继续时不得阻断合同流程；选择直接修改时调用 `auth_password_change_begin` / `auth_password_change_status`，新密码不得进入聊天。若当前服务器不支持直接修改，说明原因后仍提供“继续使用”和“去平台修改”，不得卡死任务。未检测到默认密码时不重复提示。
4. 调用 `identity_status`。未认证时说明最终签署或发起可能需要认证，并让人选择：现在认证、先准备和审查合同稍后认证、或选择已认证企业主体。只有人选择现在认证时才调用 `identity_start_begin`；姓名和身份证号只进本机安全页。实名认证不是查看模板、准备草稿和审查合同的通用前置阻断。
5. 调用 `subject_list`，用白话列出主体和认证状态并让人选；调用 `subject_select`。每次发起前重新选择。若所选主体在最终发起时确实需要认证，提供认证或改选主体，不把整个已准备流程作废。
6. 调用 `quota_show`，分开说明产品授权、签署应用就绪度、当前主体合同份数和私有部署平台额度是否可查询。不得用其中一项冒充另一项。产品未授权、签署应用未配置或鉴权不可用时，停止发起并返回当前实例配置的“开放智能平台”地址，不把充值作为解决办法。只有前两项通过且当前主体合同份数为 0 时，才提示“当前可用合同数量不足，请补充额度后重试。”并调用 `quota_recovery_begin`。补充页按实际配置显示兑换码、小程序二维码、H5、用户端和开放智能平台入口；未配置或未通过 Profile 白名单的入口不显示。补充后重新调用 `quota_show`，不得盲目重试。
7. 文件模式调用 `file_upload_begin`，由人在本机安全页选择原文件，再轮询 `file_upload_status`；文件流式上传并仅驻留当前 MCP 进程，不复制到插件数据目录。当前 Agent 可以读取宿主已授权的原文件用于审查，但不得把正文写入插件状态、日志或安装包。模板模式调用 `template_list`。
8. 收集合同名称、业务编号和截止时间并创建草稿。签署方调用 `participant_set_begin` / `participant_set_status`，模板字段调用 `draft_field_set_begin` / `draft_field_set_status`；手机号、姓名、签署人资料和字段值只能在本机安全页输入，不能出现在聊天、MCP 参数或环境变量。
9. 只有在具体文件或模板已经选定、草稿已经创建、全部签署方和模板字段已经填写完成后，才调用 `draft_content_open` 让设备打开当前真实正文。不得在合同不存在、草稿未完成或正文未打开时询问审查。
10. 正文已经可读后，发起前必须逐字问：“是否先审查合同风险并提炼要点？”
   - 审查：完整读取 `../yihetong-contract-review/SKILL.md`，由当前 Agent 审查原文件，不调用额外合同审查服务。完成后调用 `draft_review_decision({decision:"reviewed"})`。
   - 跳过：确认是人的明确选择，再调用 `draft_review_decision({decision:"skipped"})`。
   - 文件或草稿变化会使决定失效，必须重新询问。
11. 调用 `draft_preview`。用白话复述主体、合同名、参与方掩码、额度、审查决定与 requestHash，然后等待明确“确认发起”。
12. 仅在正文已核对、审查决定有效且人明确确认时调用 `contract_start({confirm:true,contentReviewed:true})`。发起成功只复述合同 ID 和状态，不输出任何完整 URL。
13. 人要求本人签署时调用 `contract_signing_open`；只有普通合同详情接口返回当前用户的真实签署入口时才会打开。签署始终由本人完成。

## 固定边界

- 只使用普通用户接口；不使用管理后台、数据库、对象存储长期密钥或内部控制面。
- 不回显 Token、密码、验证码、完整手机号、姓名、身份证号、合同正文、上传地址、签署地址或审查全文到插件日志。
- 插件进程只在内存保存 Token、手机号、签署人资料、合同正文引用和审查上下文；磁盘只允许连接指纹、哈希化幂等记录和非敏感状态。进程重启后重新登录、重新选主体和重建草稿。
- 本机安全页只监听 `127.0.0.1`，使用随机一次性路径、十分钟有效期、禁止缓存与外部资源。
- 默认官方连接只允许 `https://esign.yi-types.com`。私有部署不得猜域名或跨客户复用状态。
- HTTPS 保护传输内容，但插件不宣称“域名已加密”；不建设代理网关。
- 写入结果未知时只查询合同列表、业务号或状态对账，不自动重试，不换 business number。
- 当前 Agent 会读取合同内容，内容因此进入用户选择的 Agent 模型上下文。插件只能保证自身不持久化，不能替 WorkBuddy、OpenAI、Anthropic 或其他宿主承诺会话留存。

## 常见错误

- `PASSWORD_CHANGE_DIRECT_UNAVAILABLE`：直接改密在当前服务器不可用；让人选择继续使用或打开平台修改，不阻断合同准备和发起。
- `CONTRACT_REVIEW_DECISION_REQUIRED`：重新询问审查或跳过；文件/草稿变化后旧决定无效。
- `WRITE_OUTCOME_UNKNOWN`：停止写入，只读对账，绝不盲重试。
- `SECURE_INTERACTION_OPEN_FAILED`：修复默认浏览器后重试，不降级为聊天明文。
- `CONNECTION_PROFILE_REQUIRED`：MCP 保持在仅配置状态；明确告知客户一合通 HTTPS API 域名未配置，由交付方补充 `apiBaseUrl` 和 Profile 后重启。不要询问开放平台域名，该域名由客户后端统一管理。
- `CONTRACT_QUOTA_INSUFFICIENT`：逐字提示“当前可用合同数量不足，请补充额度后重试。”。`contract_start` 会自动打开补充页；如需再打开则调用 `quota_recovery_begin`。人完成补充后先重查 `quota_show`，仍为 0 则继续停止发起。
- `COMMERCIAL_AUTHORIZATION_REQUIRED` / `SIGNING_PROVIDER_UNAVAILABLE`：如实说明对应授权或签署应用闸门，返回已配置的开放智能平台地址并停止发起；不弹充值页。

工具语义和宿主适配见 [references/workflow.md](references/workflow.md) 与 [references/host-setup.md](references/host-setup.md)。
