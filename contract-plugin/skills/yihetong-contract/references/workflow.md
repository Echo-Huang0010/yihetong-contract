# AI 工具流程

普通用户不需要记 CLI。AI 优先调用 MCP：

`setup_status` → 若 `ready=false` 则提示交付方配置客户 HTTPS `apiBaseUrl`/Profile 并停止；若 `ready=true` 再调用 `connection_probe` → `auth_status` → 必要时 `auth_login_begin` / `auth_login_status` → 仅在检测到默认密码时通过 `auth_password_options` 提供“继续 / 本机安全页修改 / 去平台修改” → `identity_status` → 未认证时由人选择现在认证、延后认证或改选已认证主体 → `subject_list` → 人选择 → `subject_select` → `quota_show` → 授权/签署应用异常时返回配置化开放智能平台地址并停止；仅当前主体份数为 0 时提示“当前可用合同数量不足，请补充额度后重试。”并调用 `quota_recovery_begin` / `quota_recovery_status`，补充后重查 `quota_show` → `file_upload_begin` / `file_upload_status` 或 `template_list` → `draft_create` → `participant_set_begin` / `participant_set_status`、`draft_field_set_begin` / `draft_field_set_status` → `draft_content_open` → 具体正文可读后询问是否由当前 Agent 审查并记录 `draft_review_decision` → `draft_preview` → 人明确确认 → `contract_start` → 人要求本人签署时 `contract_signing_open` → `contract_status` → 完成后 `contract_download`。

CLI `yht`/`yhtctl contract` 是 AI 的诊断后备入口，不是客户操作手册。无参数时使用固定官方连接；私有部署必须同时提供 Profile 文件与 Profile ID。CLI 和 MCP 共享同一客户端、状态门禁与错误码。

手机号、密码、新密码、临时码、安全校验答案、短信验证码、姓名、身份证号、签署方资料和模板字段值都不得进入聊天、环境变量或普通工具参数；合同文件通过本机回环页选择并流式上传。登录、直接改密、个人认证、签署方和字段资料均在本机回环页输入，证件/人脸在官方 H5 由本人完成。默认密码提示与实名认证都允许先延后，不得阻断合同准备和审查；正式发起仍需要具体合同与完整草稿、真实正文、有效审查决定、人的明确确认及服务端实际要求的主体资格。签署始终由本人完成。

补充额度页也只在本机回环地址打开。合同兑换码通过当前登录态申请一次性安全入口；小程序二维码、H5、用户端和开放智能平台只使用当前实例的公开品牌/客户端配置，不猜测地址。小程序二维码未配置时必须隐藏该选项。
