# 一合通 AI 模型接入与配置说明（v2.1.0）

一合通内置的 **合同智能生成、合同风险审查、双版本合同比对** 三项 AI 能力默认使用 **DeepSeek 官方 OpenAI 兼容接口**（`https://api.deepseek.com/v1`，默认模型 `deepseek-chat`），并同时支持按场景覆盖模型及参数，或无缝接入任意 OpenAI 兼容网关。

## 1. 标准配置项（`application-prod.yml`）

```yaml
deep-seek:
  api:
    key: ${DEEPSEEK_API_KEY:change_me}
    url: ${DEEPSEEK_API_URL:https://api.deepseek.com/v1}
    model: ${DEEPSEEK_MODEL:deepseek-chat}
    temperature: ${DEEPSEEK_TEMPERATURE:0.4}
    max-tokens: ${DEEPSEEK_MAX_TOKENS:8192}
    stream: false
    connect-timeout: ${DEEPSEEK_CONNECT_TIMEOUT:10000}
    read-timeout: ${DEEPSEEK_READ_TIMEOUT:120000}
    max-retries: ${DEEPSEEK_MAX_RETRIES:3}
    retry-delay: ${DEEPSEEK_RETRY_DELAY:1000}
    # 可选按场景覆盖（不配置时默认继承上方 model / max-tokens）
    generate-model: ${DEEPSEEK_GENERATE_MODEL:}
    generate-temperature: ${DEEPSEEK_GENERATE_TEMPERATURE:0.4}
    generate-max-tokens: ${DEEPSEEK_GENERATE_MAX_TOKENS:8192}
    audit-model: ${DEEPSEEK_AUDIT_MODEL:}
    audit-temperature: ${DEEPSEEK_AUDIT_TEMPERATURE:0.2}
    audit-max-tokens: ${DEEPSEEK_AUDIT_MAX_TOKENS:8192}
    compare-model: ${DEEPSEEK_COMPARE_MODEL:}
    compare-temperature: ${DEEPSEEK_COMPARE_TEMPERATURE:0.1}
    compare-max-tokens: ${DEEPSEEK_COMPARE_MAX_TOKENS:8192}
    compare-json-mode: ${DEEPSEEK_COMPARE_JSON_MODE:true}
```

## 2. v2.1.0 底层接口优化要点

- **三场景独立参数解析**：合同生成默认低漂移温度 `0.4`、合同审查默认严谨温度 `0.2`、双版本合同比对默认严格温度 `0.1`，且均可按需单独指定不同模型（例如仅在审查或比对场景切换 `deepseek-reasoner`）。
- **思考模型自动适配**：检测到思考模型（如 `deepseek-reasoner`、`o1*`、`o3*`）时，自动省略 `temperature` 字段并将截断重试上限提升至 `16384` tokens，防止推理预算耗尽导致空响应。
- **结构化 JSON 模式与自动回退**：合同比对默认发送标准 `response_format: { "type": "json_object" }`；若客户自配的第三方兼容网关拒绝 `response_format`，自动无感回退为提示词约束重试一次。
- **显式状态码拦截与指数退避重试**：针对 HTTP `408 / 429 / 500 / 502 / 503 / 504` 与网络抖动执行指数退避重试（支持 `Retry-After` 上限保护）；对 `401`（鉴权失败）、`402`（余额不足）、`403`（拒绝访问）立即快速失败并返回中文排障提示。
- **超时基准统一**：默认连接超时 `10s`、读取超时 `120s`，避免长合同全文审查与双版本比对出现过早读超时。
