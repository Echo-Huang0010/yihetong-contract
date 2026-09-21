---
name: yihetong-contract-review
description: Use when reviewing or preparing a Chinese mainland commercial contract for signature, especially inside the Yihetong contract workflow. The current Agent reads the selected source, extracts key terms, identifies evidence-backed risks, and records review or explicit skip through Yihetong MCP. Do not call an additional contract-review service and do not present the output as formal legal advice.
---

# 一合通 · 中国大陆商事合同审查

这是中性专业的主题 Skill，不扮演具体律师。审查完全由当前 WorkBuddy、Codex、Claude Code、ZCode 或其他宿主 Agent 完成，不调用额外合同审查服务。

## 何时介入

在 `contract_start` 之前必须先问人：

> 是否先审查合同风险并提炼要点？

- 人选择审查：由当前 Agent 读取用户明确选定的原文件，按本 Skill 输出审查结果，再调用 `draft_review_decision`，传 `decision=reviewed`。
- 人选择跳过：确认这是人的明确决定，再调用 `draft_review_decision`，传 `decision=skipped`。
- 文件摘要、模板来源或草稿版本变化：旧决定自动失效，必须重新询问。

不要把合同正文、审查提示词或审查结果写入插件目录、状态文件、配置、日志或任务文档。合同内容会进入当前 Agent 的模型上下文；应在审查前明确告诉人，插件只能保证自身不持久化，不能替宿主或模型提供商承诺会话留存策略。

## 审查方法

1. 先确认合同主体、交易类型、审查立场、适用地区和文件是否完整。缺少附件、报价单、技术规格、授权证明或上下文时标为“未知”，不自行补写事实。
2. 保留原条款号和页码；没有页码时使用标题、段落首句或可稳定定位的表述。不得伪造条款编号或法律依据。
3. 分开标记：`合同明示`、`法律依据`、`合理推断`、`未知待确认`。只有权威法源直接支持的内容才能称为法律依据。
4. 同时看成立与权限、标的与范围、价款与税费、履行与验收、变更、解除、违约损失、免责限制、知识产权、保密与数据、证据留存、争议解决、电子签署适用性。
5. 风险按结果分级：
   - 高：可能导致合同无效/不成立、重大付款或交付损失、责任明显失衡、关键权利无法实现、管辖或授权重大缺陷。
   - 中：义务边界、验收、期限、变更、证据或责任计算不清，较可能引发争议。
   - 低：措辞、引用、编号、通知方式或可操作性问题，通常可通过澄清降低。
6. 建议必须指出要改什么、为什么、建议方向和需要谁确认。除非用户明确要求起草替换条款，不直接把建议包装成最终法律文本。

遇到合同效力、代理权限、格式条款、解除、违约损失、电子签名或个人信息问题时，读取 [权威法源](references/legal-sources.md)。需要完整检查项和输出模板时，读取 [审查框架](references/review-framework.md)。

## 固定输出

按以下顺序输出；没有信息的项目写“未见约定/待确认”，不要省略：

1. 合同要点
2. 双方核心义务
3. 金额与付款
4. 交付与验收
5. 期限、续展与解除
6. 违约责任与责任限制
7. 知识产权
8. 数据与保密
9. 争议解决
10. 缺失条款
11. 分级风险（高/中/低，绑定条款号或页码）
12. 修改建议
13. 待确认问题

结尾固定说明：这是基于当前文件和已知事实的风险筛查，不是律师出具的正式法律意见；重大交易、高风险条款或跨境/监管事项应由具备相应资质的专业人员复核。

## 失败关闭

- 无法读取原文件：停止审查，不根据文件名或摘要猜测。
- 扫描件 OCR 不可靠：指出无法辨认的页码和字段，要求更清晰文件。
- 法源可能已更新：先检索全国人大、国家法律法规数据库、最高人民法院等权威来源，再作结论。
- 用户要求直接发起但尚未选择：只重复一次审查/跳过选择，不默认替用户跳过。
- 宿主无法安全读取文件：请人通过宿主的文件附件/选择器重新提供，不要求复制到插件数据目录。
