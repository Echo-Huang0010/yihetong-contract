const SECRET_VALUE_LINE_PATTERN = /((?:password|passphrase|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)\s*[:=]\s*)(?!secret:\/\/|<redacted>|<secret:|\$\{)([^\s,;]+)/ig
const PRIVATE_KEY_BLOCK_PATTERN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g

/**
 * Redact any accidental secret or private key pattern before displaying text to humans.
 */
export function redactDisplayText(value) {
  if (value === undefined || value === null) return ''
  return String(value)
    .replace(/\uFEFF/g, '')
    .replace(/\u0000/g, '')
    .replace(PRIVATE_KEY_BLOCK_PATTERN, '<redacted-private-key>')
    .replace(SECRET_VALUE_LINE_PATTERN, '$1<redacted>')
}

export function formatCliToken(value) {
  const text = String(value || '')
  if (!text) return '""'
  return /\s/.test(text) ? `"${text}"` : text
}

const ERROR_TRANSLATIONS = {
  OPTION_REQUIRED: {
    title: '缺少必填参数',
    plainMessage: '执行命令时缺少必要的参数（例如配置文件 --profile、密钥引用 --secrets 或输出目录 --output）。',
    nextStep: '请核对命令参数后重新执行，或运行 yhtctl --help 查看完整用法。',
  },
  CONFIG_INIT_OUTPUT_EXISTS: {
    title: '目标配置目录已存在',
    plainMessage: '为防止误覆盖您已填写的客户配置，工具不会在已存在的目录上重新初始化。',
    nextStep: '请改用一个新的 --output 目录路径，或先将原目录重命名/备份后再运行。',
  },
  CONFIG_INIT_OUTPUT_PROTECTED: {
    title: '配置目录不能放在源码或安装包内部',
    plainMessage: '客户配置工作区必须独立保存在程序源码与安装包目录之外，避免升级或打包时混入客户信息。',
    nextStep: '请将 --output 指向独立的交付配置目录（例如 /srv/yht-configs/customer-demo）。',
  },
  CONFIG_INIT_ANSWER_REQUIRED: {
    title: '初始化必填项缺失或格式不正确',
    plainMessage: '初始化配置时仍有客户代码、运营主体、生产域名/存储桶或小程序 AppID 未填写或格式不符合规范。',
    nextStep: '请补齐缺失参数（或加上 --interactive 按交互提示逐项输入）后重新执行 config init。',
  },
  PROFILE_VALIDATION_FAILED: {
    title: '配置文件校验未通过',
    plainMessage: 'customer-profile.yaml 或 secrets.refs.yaml 存在格式错误、必填项缺失或多端防呆冲突。',
    nextStep: '请运行 yhtctl check --profile <配置文件> --secrets <密钥引用文件> --human 查看具体出错位置和修改说明。',
  },
  PROFILE_INVALID: {
    title: '配置文件校验未通过',
    plainMessage: 'customer-profile.yaml 或 secrets.refs.yaml 存在字段校验错误或安全规范冲突。',
    nextStep: '请运行 yhtctl check --profile <配置文件> --secrets <密钥引用文件> --human 查看逐项原因与修复建议。',
  },
  PROFILE_SCHEMA_INVALID: {
    title: '配置文件结构不符合规范',
    plainMessage: 'customer-profile.yaml 的字段类型、必填项或枚举值不符合 Schema 约束。',
    nextStep: '请运行 yhtctl check --profile <配置文件> --secrets <密钥引用文件> --human 对照提示修正配置字段。',
  },
  SECRET_MISSING: {
    title: '缺少受保护密码或密钥',
    plainMessage: '系统所需的密码或密钥引用未在当前受保护环境中提供，或对应的密钥引用条目缺失。',
    nextStep: '请在受保护环境变量或密钥文件中注入对应键名（不要写入 YAML 明文），再用 yhtctl check --human 复核。',
  },
  SECRET_UNAVAILABLE: {
    title: '受保护密码或密钥当前不可用',
    plainMessage: 'secrets.refs.yaml 中声明的环境变量或密钥文件在当前终端中未读取到有效内容。',
    nextStep: '请先导出对应的 YHT_SECRET_* 环境变量、准备密钥文件或传入 --secrets-bundle，再重新执行。',
  },
  SECRET_REFS_INVALID: {
    title: '密钥引用文件格式不正确',
    plainMessage: 'secrets.refs.yaml 的结构、提供方类型（env/file/encrypted-bundle）或缺失的引用项未通过校验。',
    nextStep: '请核对 secrets.refs.yaml 中是否补齐了 profile 里所有 secret:// 引用键名，并检查 provider 字段。',
  },
  SECRET_VALUE_PLACEHOLDER: {
    title: '密钥仍为占位示例值',
    plainMessage: '检测到的密码或密钥内容仍是 change_me / null 等占位文本，不能用于真实部署。',
    nextStep: '请替换为客户真实的强密码或真实密钥值后再执行安装或升级。',
  },
  SECRET_VALUE_INVALID: {
    title: '密钥内容包含非法字符',
    plainMessage: '读取到的密钥包含空字符或不支持的换行控制字符，无法安全写入运行环境。',
    nextStep: '请检查密钥文件末尾是否混入多余特殊字符，重新写入纯文本密钥值后重试。',
  },
  SECRET_BASE64_INVALID: {
    title: 'Base64 密钥编码格式无效',
    plainMessage: '声明为 base64 编码的密钥内容无法正确解码。',
    nextStep: '请确认输入内容为标准 Base64 字符串，或将 secrets.refs.yaml 中对应项的 encoding 改为 text。',
  },
  SECRET_PROMPT_UNAVAILABLE: {
    title: '当前终端无法交互式输入密码',
    plainMessage: '当前在非交互式后台终端中运行，无法弹出隐藏密码输入框。',
    nextStep: '请改用环境变量（provider: env）、受保护密钥文件或 --secrets-bundle 加密密钥包方式提供密钥。',
  },
  INVALID_SECRET_REF: {
    title: '密钥引用 URI 格式不正确',
    plainMessage: '配置文件中的密钥引用必须采用 secret://小写标识 的格式。',
    nextStep: '请检查 profile 中以 secret:// 开头的配置项拼写，并确保与 secrets.refs.yaml 一一对应。',
  },
  DATABASE_CREDENTIAL_UNAVAILABLE: {
    title: '数据库账号密码尚未注入',
    plainMessage: '运行、迁移或备份所需的数据库账号凭据在当前环境中不可用。',
    nextStep: '请确认已注入 YHT_SECRET_DATABASE_PASSWORD、MIGRATION 与 BACKUP 密码环境变量后重试。',
  },
  SECRET_BUNDLE_PASSPHRASE_REQUIRED: {
    title: '缺少加密密钥包口令',
    plainMessage: '打包或解密受保护密钥包（secrets bundle）必须通过环境变量提供解密口令。',
    nextStep: '请在受保护终端设置 YHT_SECRETS_PASSPHRASE（至少 12 位字符）后重试，切勿将口令写入命令行参数。',
  },
  WEAK_SECRET_BUNDLE_PASSPHRASE: {
    title: '加密密钥包口令长度不足',
    plainMessage: 'YHT_SECRETS_PASSPHRASE 长度不能少于 12 个字符。',
    nextStep: '请更换为至少 12 位的高强度口令后再重新打包或解密密钥包。',
  },
  SECRET_BUNDLE_DECRYPT_FAILED: {
    title: '加密密钥包解密失败',
    plainMessage: 'YHT_SECRETS_PASSPHRASE 口令不正确，或加密密钥包文件已损坏。',
    nextStep: '请核对解密口令是否与打包时一致，或重新运行 yhtctl config secrets pack 生成新的加密密钥包。',
  },
  INVALID_SECRET_BUNDLE: {
    title: '加密密钥包格式无效',
    plainMessage: '指定的 --secrets-bundle 文件不是有效的加密密钥包格式。',
    nextStep: '请使用 yhtctl config secrets pack 重新生成标准加密密钥包后重试。',
  },
  INSTANCE_PROFILE_MISMATCH: {
    title: '授权实例 ID 与配置文件不匹配',
    plainMessage: '授权目录中生成的实例身份与 customer-profile.yaml 里的 commercialAuthorization.instanceId 不一致。',
    nextStep: '请执行 yhtctl instance create --activation-dir <授权目录> --profile <配置文件> --secrets <密钥引用文件> 自动复用一致的 instanceId。',
  },
  LICENSE_INSTANCE_MISMATCH: {
    title: '授权文件与当前服务器实例不匹配',
    plainMessage: '传入的正式 License 绑定的是另一台机器或另一个实例指纹，不能在当前实例使用。',
    nextStep: '请使用当前服务器生成的 instance-request 文件重新向授权方申请匹配的正式 License。',
  },
  ACTIVATION_DIR_REQUIRED: {
    title: '缺少商业授权目录参数',
    plainMessage: '执行实例或授权操作时未指定 --activation-dir（或环境变量 YHT_ACTIVATION_DIR）。',
    nextStep: '请补充 --activation-dir <授权目录路径> 后重试。',
  },
  ACTIVATION_FILE_MISSING: {
    title: '商业授权目录缺少必要文件',
    plainMessage: '授权目录中缺少实例身份、公钥/私钥、正式 License 或信任根文件。',
    nextStep: '请依次检查 instance create 与 license activate 是否已在同一授权目录完成。',
  },
  EXTERNAL_ACTION_NOT_FOUND: {
    title: '找不到对应的第三方平台待办编号',
    plainMessage: 'tls.externalActionId 或 miniProgram.platformActionIds 引用了一个未在 externalActions 中定义的编号。',
    nextStep: '请在 customer-profile.yaml 的 externalActions 中补齐对应 id 的操作条目，或修正引用编号。',
  },
  FILE_NOT_READABLE: {
    title: '文件不存在或没有读取权限',
    plainMessage: '指定的配置文件、证书或回执文件无法打开或当前账号无权读取。',
    nextStep: '请核对文件路径是否存在、权限是否为当前用户可读，然后重试。',
  },
  YAML_READ_FAILED: {
    title: '无法读取 YAML 配置文件',
    plainMessage: '指定的 YAML 文件路径不存在或没有读取权限。',
    nextStep: '请确认 --profile 与 --secrets 参数传入了正确存在的 YAML 文件路径。',
  },
  INVALID_YAML: {
    title: 'YAML 配置文件语法有误',
    plainMessage: '配置文件存在缩进错乱、冒号后缺少空格或重复键名等 YAML 语法错误。',
    nextStep: '请检查出错行附近的缩进与引号格式（注意 YAML 只允许空格缩进，不能使用 Tab）。',
  },
  INVALID_JSON: {
    title: 'JSON 文件格式无效或无法读取',
    plainMessage: '目标 JSON 文件不存在、内容为空或存在多余逗号/括号不匹配等语法问题。',
    nextStep: '请确认文件路径正确且内容为合法 JSON 格式后重试。',
  },
  REFERENCED_FILE_MISSING: {
    title: '配置文件引用的素材或证书文件不存在',
    plainMessage: 'profile 中以 asset:// 或 file://certificates/ 引用的文件在配置目录中找不到。',
    nextStep: '请将对应的品牌图片或公开证书文件放入配置目录的 assets/ 或 certificates/ 文件夹后再校验。',
  },
  ROLLBACK_RECEIPT_REQUIRED: {
    title: '缺少回退回执路径',
    plainMessage: '执行回退操作时必须明确指定升级或安装前生成的回执文件，否则无法安全定位还原点。',
    nextStep: '请补充 --receipt <回执文件路径> --yes 后重新执行回退命令。',
  },
  ROLLBACK_RECEIPT_MISSING: {
    title: '找不到指定的回退回执文件',
    plainMessage: '传入的 --receipt 路径在磁盘上不存在，无法核验回退快照。',
    nextStep: '请检查备份目录或升级失败提示中的回执完整路径，确认文件存在后重新运行 rollback。',
  },
  ROLLBACK_RECEIPT_INVALID: {
    title: '回退回执校验未通过',
    plainMessage: '回退回执摘要不匹配、版本不兼容或快照清单已损坏，工具拒绝执行不安全的回退。',
    nextStep: '请使用最近一次成功备份/升级生成的原始 ROLLBACK.json 或 --database-manifest 进行恢复。',
  },
  ROLLBACK_CONFIRMATION_REQUIRED: {
    title: '回退操作需要显式确认',
    plainMessage: '回退会还原程序版本与配置，为防误触发必须显式传入 --yes。',
    nextStep: '确认需要回退到指定备份点后，在命令末尾加上 --yes 重新执行。',
  },
  ROLLBACK_INPUT_MISSING: {
    title: '缺少回退目标参数',
    plainMessage: '未指定 --receipt 或 --database-manifest，不知道要恢复到哪一个备份点。',
    nextStep: '请通过 --receipt <回执路径> 或 --database-manifest <数据库备份清单> 指定恢复点。',
  },
  ROLLBACK_BACKUP_REQUIRED: {
    title: '社区体验版回退前需先指定备份包',
    plainMessage: '当前会话尚未选择社区版备份包，无法自动执行还原。',
    nextStep: '请先创建或选择一份社区版备份包后再触发回退。',
  },
  PACKAGE_INTEGRITY_FAILED: {
    title: '安装包完整性校验未通过',
    plainMessage: '安装包内文件可能被修改、缺失或存在未登记的多余文件，SHA-256 校验失败。',
    nextStep: '请重新下载或解压完整官方安装包（不要手改安装包内容），然后重新检查。',
  },
  PACKAGE_MANIFEST_INVALID: {
    title: '安装包清单与文件哈希不一致',
    plainMessage: '安装包的 MANIFEST.json 或 SHA256SUMS.txt 与目录中的实际文件不匹配。',
    nextStep: '请使用未经修改的完整官方安装包目录重新执行（可通过 yhtctl manifest --package-root <目录> --verify 复核）。',
  },
  PACKAGE_METADATA_MISSING: {
    title: '安装包目录缺少版本清单文件',
    plainMessage: '指定的 --package-root 目录中找不到 VERSION.json 或 MANIFEST.json，可能传错了目录层级。',
    nextStep: '请将 --package-root 指向解压后的安装包根目录（包含 VERSION.json 的那一层目录）。',
  },
  PACKAGE_PAYLOAD_MISSING: {
    title: '安装包缺少核心运行载荷（payload）',
    plainMessage: '安装包目录中缺少 payload 子目录，无法安装或升级后端与前端服务。',
    nextStep: '请确认传输和解压过程中没有遗漏 payload 目录，建议重新完整解压安装包。',
  },
  PACKAGE_ROOT_REQUIRED: {
    title: '未指定安装包目录',
    plainMessage: '缺少 --package-root 参数且未设置 YHT_INSTALLER_ROOT 环境变量。',
    nextStep: '请在命令中补充 --package-root <安装包目录路径> 后重新执行。',
  },
  COMMAND_FAILED: {
    title: '系统命令执行失败',
    plainMessage: '在调用宿主机命令（如 mysql、mysqldump、nginx、systemctl 等）时发生错误或命令未找到。',
    nextStep: '请先运行 yhtctl check --human 查看缺少哪些系统组件或具体命令报错，再联系运维排查。',
  },
  MYSQL_QUERY_FAILED: {
    title: '数据库连接或查询失败',
    plainMessage: '无法连接到指定的 MySQL 8 实例或执行查询被拒绝，请检查地址、端口、账号权限和 TLS 配置。',
    nextStep: '请核对 MySQL 服务状态、防火墙策略、账号密码环境变量以及库名权限后重试。',
  },
  MYSQL_APPLY_FAILED: {
    title: '执行数据库升级/初始化 SQL 失败',
    plainMessage: '向 MySQL 导入建表或增量升级脚本时报错，请排查迁移账号权限或 SQL 执行冲突。',
    nextStep: '如有升级前备份回执，请先按回退指引恢复现场并查看 MySQL 具体报错后处理。',
  },
  NGINX_CONFIG_INVALID: {
    title: 'Nginx 配置检查未通过',
    plainMessage: '生成的 Nginx 站点配置在 nginx -t 校验时报错（常见于证书路径缺失或端口冲突）。',
    nextStep: '请运行 nginx -t 查看详细出错行，确认 TLS 证书文件存在且无旧配置冲突。',
  },
  NGINX_RELOAD_FAILED: {
    title: '重载 Nginx 失败',
    plainMessage: '配置检查通过但 systemctl reload nginx 执行失败，请检查 Nginx 主进程状态。',
    nextStep: '请执行 systemctl status nginx 检查服务运行状态后重试。',
  },
  LICENSE_ACTIVATION_REQUIRED: {
    title: '需要完成商业授权激活',
    plainMessage: '当前为商业版环境，在正式启用签署能力前需要完成实例绑定与正式 License 激活。',
    nextStep: '请执行 yhtctl instance create -> instance request -> 换取正式授权 -> yhtctl license activate。',
  },
  COMMERCIAL_AUTHORIZATION_REQUIRED: {
    title: '商业授权未生效或校验未通过',
    plainMessage: '商业授权文件缺失、无效、与当前实例不匹配，或尚未完成本地激活。',
    nextStep: '请运行 yhtctl license status --profile <配置文件> --secrets <密钥引用文件> --package-root <安装包目录> --activation-dir <授权目录> 核查。',
  },
  COMMERCIAL_AUTHORIZATION_RESTRICTED: {
    title: '商业授权当前处于受限状态',
    plainMessage: '商业授权已到期、被吊销、离线租约宽限期已过或环境绑定发生变化，系统已保护性暂停签署功能。',
    nextStep: '请检查服务器网络连通授权中心情况并执行 yhtctl license refresh，或联系服务方续期/重新签发。',
  },
  OFFICIAL_TRUST_ROOT_MISSING: {
    title: '缺少官方商业授权信任根文件',
    plainMessage: '当前商业安装包需要显式提供官方公钥信任文件（--trust-bundle）才能验证 License 签名。',
    nextStep: '请通过 --trust-bundle <官方信任根文件路径> 传入随交付提供的公钥信任文件。',
  },
  OFFICIAL_TRUST_ROOT_MISMATCH: {
    title: '官方信任根文件与安装包不匹配',
    plainMessage: '提供的 --trust-bundle 文件与当前安装包绑定的官方信任根指纹不一致。',
    nextStep: '请确认使用了与当前安装包配套的官方信任根文件，切勿混用其他版本或环境的文件。',
  },
  LEASE_REFRESH_FAILED: {
    title: '在线刷新商业授权租约失败',
    plainMessage: '连接授权控制面刷新租约时请求失败或返回结果无效。',
    nextStep: '请检查服务器出网访问 controlPlaneUrl 的网络与 TLS 连通性，确认实例授权未被停用。',
  },
  UPGRADE_CONFIRMATION_REQUIRED: {
    title: '正式升级前需要显式确认',
    plainMessage: '直接执行升级会备份数据库并更新线上服务与配置，请先确认预览计划后再补充 --yes。',
    nextStep: '请先运行 --dry-run 核对升级影响项与回退命令，确认无误后在命令末尾加上 --yes 正式升级。',
  },
  UPGRADE_BACKUP_FAILED: {
    title: '升级前强制备份失败，升级已中止',
    plainMessage: '出于数据安全保护，正式升级前必须成功生成数据库备份与回执；备份失败时系统不会触碰任何业务数据或线上文件。',
    nextStep: '请先排查数据库连接、backup 账号权限和备份目录剩余磁盘空间，确保 yhtctl backup 成功后再试。',
  },
  UPGRADE_FAILED: {
    title: '升级过程发生异常（已自动保留备份回执）',
    plainMessage: '升级执行过程中出现错误，程序已中止后续发布步骤；升级前已生成并保留完整的数据库备份与回执。',
    nextStep: '请勿删除已有备份文件，先查看具体错误详情，或直接复制下方一键回退命令恢复至升级前状态。',
  },
  CONFIRMATION_REQUIRED: {
    title: '变更线上环境需要显式确认',
    plainMessage: '安装或配置更新操作会修改系统目录与服务状态，必须显式加上 --yes 参数确认。',
    nextStep: '请先运行 config plan 或 check 核对无误后，在命令中加上 --yes 重新执行。',
  },
  INSTALL_CHANGE_REQUIRES_CONTROLLED_UPDATE: {
    title: '检测到配置或版本变更，请使用升级或受控更新入口',
    plainMessage: '当前服务器已安装过一合通，且新传入的配置或版本与已安装版本不一致，不能直接用普通 install 覆盖。',
    nextStep: '请先用 yhtctl upgrade --dry-run --profile <配置文件> --secrets <密钥引用文件> --package-root <安装包目录> --human 预览升级计划后再升级。',
  },
  CONFIG_DRIFT_BLOCKED: {
    title: '检测到数据库敏感配置漂移，更新已拦截',
    plainMessage: '数据库 system_deploy_config 中存在敏感配置被直接覆盖的记录，在未开启兼容模式时不允许继续覆盖。',
    nextStep: '请运行 yhtctl config plan 查看具体冲突键名，清理手工写入的敏感数据库配置后再升级。',
  },
  LINUX_REQUIRED: {
    title: '此命令必须在目标 Linux 服务器上运行',
    plainMessage: '真实安装、升级与系统服务切换仅支持在目标 Linux（systemd + Nginx）环境中执行。',
    nextStep: '如需在当前电脑提前核验配置与安装包，请先使用 yhtctl check 或 yhtctl upgrade --dry-run；正式执行请登录目标 Linux 服务器。',
  },
  ROOT_REQUIRED: {
    title: '需要管理员（root / sudo）权限',
    plainMessage: '写入 /opt、/etc、/var 目录以及重载 systemd、Nginx 需要 root 权限。',
    nextStep: '请切换到 root 用户或使用 sudo 重新执行该命令。',
  },
  INSTALL_LOCKED: {
    title: '已有另一个安装或升级任务正在执行',
    plainMessage: '检测到状态目录下存在互斥锁文件，为防止并发操作损坏数据，当前操作已安全拒绝。',
    nextStep: '请等待另一个 yhtctl 进程完成；如确认无其他任务存活，排查锁文件后再重试。',
  },
  DATABASE_NOT_EMPTY: {
    title: '目标数据库不是空库，已拒绝全新安装',
    plainMessage: '全新安装（install）要求目标库表数量为 0，检测到库内已有数据表，已阻止覆盖老客户业务数据。',
    nextStep: '如果是老客户原地升级，请改用 yhtctl upgrade --legacy-v2-adopt --dry-run --human；全新安装请先核对是否连错了库名。',
  },
  DATABASE_SCHEMA_INCOMPLETE: {
    title: '已安装数据库表结构不完整',
    plainMessage: '检测到已有安装状态记录，但目标数据库中的业务表数量低于最低预期基线，继续更新存在风险。',
    nextStep: '请先联系数据库负责人核对数据库连通性与表结构完整性，确认未误连空库后再继续。',
  },
  UNKNOWN_COMMAND: {
    title: '无法识别的命令',
    plainMessage: '输入的子命令拼写有误或当前版本不支持该指令。',
    nextStep: '请运行 yhtctl --help 查看所有可用命令与参数示例。',
  },
  UNKNOWN_OPTION: {
    title: '存在未知的命令行参数',
    plainMessage: '命令行中包含了无法识别的开关名称。',
    nextStep: '请运行 yhtctl --help 核对参数拼写（注意双连字符 -- 与参数名）。',
  },
  ENDPOINT_API_SUFFIX_FORBIDDEN: {
    title: '系统访问域名末尾不能带 /api',
    plainMessage: '多端访问地址只能填协议和域名（如 https://api.example.com），末尾带上 /api 会导致前端拼接出 /api/api/v1 而全部报错 404。',
    nextStep: '请打开 customer-profile.yaml 的 deployment.endpoints，删掉所有网址末尾的 /api 后重新检查。',
  },
  OSS_BUCKET_CONFLICT: {
    title: 'OSS 私有桶与公开素材桶不能混用',
    plainMessage: '合同私有文件桶（privateBucket）与公开素材桶（assetsBucket）填成了同一个桶，可能导致合同文件越权暴露或权限错乱。',
    nextStep: '请在阿里云 OSS 准备两个独立的 Bucket，分别填入 privateBucket 与 assetsBucket。',
  },
  OSS_DOMAIN_CONFLICT: {
    title: 'OSS 私有域名与公开素材域名不能混用',
    plainMessage: 'privateDomain 与 assetsDomain 指向了同一个访问域名，违反了公私隔离要求。',
    nextStep: '请为私有合同与公开素材分别绑定不同的 HTTPS 访问域名后再校验。',
  },
  PAYMENT_PUBLIC_KEY_PARTIAL: {
    title: '微信支付公钥模式配置只填了一半',
    plainMessage: '微信支付的 publicKeyId 与 publicKeyRef 必须同时填写或同时留空，不能只配置其中一项。',
    nextStep: '如使用微信支付公钥模式，请同时补全 PUB_KEY_ID_... 与公钥文件引用；如使用平台证书模式，请两项同时留空。',
  },
  PAYMENT_PUBLIC_KEY_CONFUSED_WITH_MERCHANT_CERT: {
    title: '误把商户证书（apiclient_cert）当成了微信支付公钥',
    plainMessage: 'publicKeyRef 指向了商户 API 证书（apiclient_cert）或 X.509 证书文件，这会导致微信支付回调验签失败。',
    nextStep: '请到微信支付商户平台“API安全 -> 微信支付公钥”下载专用公钥文件（如 pub_key.pem）并配置到 publicKeyRef，勿与 certificateRef 混淆。',
  },
  INSTALLER_CONFIG_REQUIRED: {
    title: '尚未生成配置工作区',
    plainMessage: '使用现有 MySQL 与 Redis 的自定义模式前，必须先生成并校验非保密配置工作区。',
    nextStep: '请先在向导最后一步点击「生成并校验配置」（或先运行 yhtctl config init），确认通过后再继续安装或检查。',
  },
  INSTALLER_ACTION_FAILED: {
    title: '安装器执行步骤未通过',
    plainMessage: '本机或容器运行环境检查/执行未通过（如 WSL2 Ubuntu 发行版、Docker Desktop 未启动或命令执行返回非零退出码）。',
    nextStep: '请核对下方具体输出提示、启动 WSL2/Docker Desktop 后点击重试，或运行 yhtctl check --human 查看完整检查结果。',
  },
  REQUEST_JSON_INVALID: {
    title: '请求数据格式无效',
    plainMessage: '向本机安装器提交的请求体不是合法的 JSON 格式，已被安全拦截。',
    nextStep: '请刷新向导页面后重新提交；如通过命令行调用本机接口，请检查 JSON 语法。',
  },
  INSTALLER_SESSION_NOT_FOUND: {
    title: '安装会话不存在或已过期',
    plainMessage: '未能在本机安装状态目录中找到对应的安装会话 ID，可能是会话目录已清理或地址参数已过期。',
    nextStep: '请刷新向导页面并在当前会话中重新发起操作。',
  },
  DIAGNOSE_ENDPOINT_INSECURE: {
    title: '诊断目标地址不安全，已拒绝发送凭据',
    plainMessage: '为防止运维诊断令牌或管理员访问令牌在明文链路中泄露，yhtctl diagnose 仅允许访问 https:// 远程地址或本机回环地址（http://127.0.0.1 / http://localhost / http://[::1]）。',
    nextStep: '请改用 https:// 正式域名（或本机回环地址）作为 --endpoint 参数后重试。',
  },
  DIAGNOSE_TOKEN_CLI_FORBIDDEN: {
    title: '禁止在命令行参数中直接传入诊断令牌',
    plainMessage: '使用 --diagnostics-token 或 --pf-token 会将敏感凭据暴露在进程列表和命令历史中，已被工具安全拦截。',
    nextStep: '请移除明文令牌参数，改将令牌导出到受保护环境变量（默认 YHT_OPS_DIAGNOSTICS_TOKEN），再通过 --diagnostics-token-env 或 --pf-token-env 指定环境变量名。',
  },
  DIAGNOSE_TOKEN_REQUIRED: {
    title: '探测远程诊断接口需要提供认证令牌环境变量',
    plainMessage: '传入 --endpoint 探测线上 /pf/v1/ops/diagnostics 接口时，未检测到非空的诊断令牌或管理员登录令牌环境变量。',
    nextStep: '请在受保护终端导出环境变量（例如 YHT_OPS_DIAGNOSTICS_TOKEN，或通过 --pf-token-env 指定管理员令牌变量名）后重试。',
  },
  DIAGNOSE_REMOTE_UNAUTHORIZED: {
    title: '远程诊断接口鉴权未通过',
    plainMessage: '目标后端拒绝了当前提供的运维诊断令牌（Bearer Token）或管理员令牌（pf-access-token），可能令牌无效、已过期或请求经过了非直连代理转发。',
    nextStep: '请核对环境变量中的令牌是否与后端配置一致（且直连本机回环未携带代理转发头），或重新登录后更新管理员令牌重试。',
  },
  DIAGNOSE_REMOTE_UNREACHABLE: {
    title: '无法连接远程诊断接口或响应异常',
    plainMessage: '请求目标后端 /pf/v1/ops/diagnostics 超时（<= 5 秒）、网络不可达或返回了错误状态。',
    nextStep: '请确认后端服务已启动、端口与防火墙策略正确且 --endpoint 地址可连通后重试。',
  },
  SMS_ENDPOINT_INSECURE: {
    title: '短信配置同步目标地址不安全，已拒绝发送凭据',
    plainMessage: '为防止管理员访问令牌（pf-access-token）在明文链路中泄露，yhtctl sms 仅允许访问 https:// 远程地址或本机回环地址（http://127.0.0.1 / http://localhost / http://[::1]）。',
    nextStep: '请改用 https:// 正式域名（或本机回环地址）作为 --endpoint 参数后重试。',
  },
  SMS_TOKEN_CLI_FORBIDDEN: {
    title: '禁止在命令行参数中直接传入管理员令牌',
    plainMessage: '使用 --pf-token 会将管理员凭据暴露在进程列表和命令历史中，已被工具安全拦截。',
    nextStep: '请移除 --pf-token 参数，改将令牌导出到受保护环境变量（默认 YHT_PF_ACCESS_TOKEN），再通过 --pf-token-env 指定环境变量名。',
  },
  SMS_TOKEN_REQUIRED: {
    title: '线上短信模板核验/同步需要提供管理员令牌环境变量',
    plainMessage: '传入 --endpoint 访问线上 /pf/v1/sms-templates 接口时，未检测到非空的管理员访问令牌环境变量（默认 YHT_PF_ACCESS_TOKEN）。',
    nextStep: '请在受保护终端导出环境变量 YHT_PF_ACCESS_TOKEN（或通过 --pf-token-env 指定变量名）后重试。',
  },
  SMS_SYNC_CONFIRMATION_REQUIRED: {
    title: '同步线上短信模板需要显式确认',
    plainMessage: 'yhtctl sms sync 会修改线上数据库短信模板编码并触发 Redis 热刷新，为防误操作必须先预览或显式传入 --yes。',
    nextStep: '请先执行 --dry-run 预览待更新的短信模板清单，确认无误后在命令末尾加上 --yes 重新执行。',
  },
  SMS_REMOTE_UNAUTHORIZED: {
    title: '线上短信模板接口鉴权未通过',
    plainMessage: '目标后端拒绝了当前提供的管理员令牌（pf-access-token），可能令牌无效、已过期或账号无部署配置权限。',
    nextStep: '请重新登录管理后台获取有效的管理员令牌，更新环境变量后重试。',
  },
  SMS_REMOTE_UNREACHABLE: {
    title: '无法连接远程短信模板接口或响应异常',
    plainMessage: '请求目标后端 /pf/v1/sms-templates 接口超时、网络不可达或返回了错误状态。',
    nextStep: '请确认后端服务已启动、网络与端口策略正确且 --endpoint 地址可连通后重试。',
  },
  UNEXPECTED_ERROR: {
    title: '执行过程中遇到未预期的错误',
    plainMessage: '命令运行期间发生了未分类异常，请查看错误摘要定位具体原因。',
    nextStep: '请先运行 yhtctl check --human 排查环境与配置，若仍无法解决请保存脱敏日志联系技术支持。',
  },
}

function findRollbackCommand(error) {
  if (!error || typeof error !== 'object') return null
  if (typeof error.rollbackCommand === 'string' && error.rollbackCommand.trim()) {
    return error.rollbackCommand.trim()
  }
  if (Array.isArray(error.details)) {
    for (const item of error.details) {
      if (item && typeof item === 'object' && typeof item.rollbackCommand === 'string' && item.rollbackCommand.trim()) {
        return item.rollbackCommand.trim()
      }
    }
  }
  return null
}

function summarizeSafeDetails(details) {
  if (!Array.isArray(details) || !details.length) return ''
  const parts = []
  for (const item of details.slice(0, 4)) {
    if (typeof item === 'string') {
      parts.push(redactDisplayText(item))
    } else if (item && typeof item === 'object') {
      const safe = []
      if (item.path) safe.push(`位置 ${item.path}`)
      if (item.field) safe.push(`字段 ${item.field}`)
      if (item.id && !String(item.id).includes('password')) safe.push(`标识 ${item.id}`)
      if (item.code) safe.push(`原因 ${item.code}`)
      if (item.message) safe.push(redactDisplayText(item.message))
      if (item.command) safe.push(`命令 ${item.command}`)
      if (safe.length) parts.push(safe.join('，'))
    }
  }
  return parts.filter(Boolean).join('；')
}

/**
 * Translate a YhtError (or error-like object) into plain-language Chinese guidance without leaking secrets.
 */
export function translateYhtError(error) {
  if (!error) {
    return { ...ERROR_TRANSLATIONS.UNEXPECTED_ERROR }
  }
  const code = typeof error === 'string' ? error : (error.code || 'UNEXPECTED_ERROR')
  const rollbackCommand = findRollbackCommand(error)
  if (error && typeof error === 'object' && error.humanHint && typeof error.humanHint === 'object') {
    const existing = error.humanHint
    const baseNext = redactDisplayText(existing.nextStep || ERROR_TRANSLATIONS.UNEXPECTED_ERROR.nextStep)
    return {
      title: redactDisplayText(existing.title || ERROR_TRANSLATIONS[code]?.title || '操作未成功'),
      plainMessage: redactDisplayText(existing.plainMessage || error.message || ''),
      nextStep: rollbackCommand && !baseNext.includes(rollbackCommand)
        ? `${baseNext}（可直接复制执行回退命令：${rollbackCommand}）`
        : baseNext,
    }
  }

  const template = ERROR_TRANSLATIONS[code] || ERROR_TRANSLATIONS.UNEXPECTED_ERROR
  const detailText = typeof error === 'object' ? summarizeSafeDetails(error.details) : ''
  const rawMessage = typeof error === 'object' && error.message ? redactDisplayText(error.message) : ''

  let plainMessage = template.plainMessage
  if (code === 'UNEXPECTED_ERROR' && rawMessage) {
    plainMessage = `${template.plainMessage}（详细信息：${rawMessage}）`
  } else if (code === 'INSTALLER_ACTION_FAILED' && rawMessage) {
    plainMessage = `${template.plainMessage}（具体输出：${rawMessage}）`
  } else if (detailText) {
    plainMessage = `${template.plainMessage}（涉及项：${detailText}）`
  }

  let nextStep = template.nextStep
  if (rollbackCommand && !nextStep.includes(rollbackCommand)) {
    nextStep = `请先保留现场备份文件，直接复制执行一键回退命令：${rollbackCommand}`
  }

  return {
    title: template.title,
    plainMessage: redactDisplayText(plainMessage),
    nextStep: redactDisplayText(nextStep),
  }
}

const HOST_CHECK_LABELS = {
  os: '操作系统类型（需为 Linux）',
  arch: 'CPU 架构（需为 x64 / x86_64）',
  root: '管理员权限（需 root / sudo）',
  'command:bash': 'Bash 命令行工具',
  'command:curl': 'curl 网络探测工具',
  'command:find': 'find 文件查找工具',
  'command:gzip': 'gzip 压缩工具',
  'command:java': 'Java 运行环境',
  'command:mysql': 'MySQL 客户端命令',
  'command:mysqldump': 'MySQL 备份工具 mysqldump',
  'command:nginx': 'Nginx 反向代理',
  'command:node': 'Node.js 运行时',
  'command:python3': 'Python 3 运行时',
  'command:redis-cli': 'Redis 命令行客户端',
  'command:sha256sum': 'SHA-256 校验工具',
  'command:ss': '端口查看工具 ss',
  'command:systemctl': 'Systemd 服务管理器',
  'version:mysql': 'MySQL 版本要求（需 MySQL 8.x）',
  'version:redis': 'Redis 版本要求（需 >= 6.0）',
  'version:java': 'Java 版本要求（需 Java 8 / 1.8）',
  'version:node': 'Node.js 版本要求（需 >= 20）',
  'version:python': 'Python 版本要求（需 >= 3.10）',
  'version:nginx': 'Nginx 可执行版本检查',
  'port-uniqueness': 'API 与官网端口无冲突',
  'provider-scope': '对象存储厂商范围（仅限 aliyun-oss）',
}

function hostCheckTag(check, hostMode = 'strict') {
  if (check.ok) return '[通过]'
  return hostMode === 'workstation-deferred' || hostMode === 'skipped' ? '[待处理]' : '[阻断]'
}

function renderHostSection(hostReport, lines) {
  lines.push('一、服务器环境与命令')
  if (!hostReport) {
    lines.push('  [待处理] 本次未执行宿主机环境探测。')
    lines.push('')
    return
  }
  const mode = hostReport.mode || 'strict'
  if (mode === 'skipped') {
    lines.push('  [待处理] 已通过 --skip-host 跳过宿主机检查；正式安装/升级前请在目标 Linux 服务器复核。')
  } else if (mode === 'workstation-deferred') {
    lines.push(`  [待处理] 当前正在 ${hostReport.platform || '非 Linux'} 本地电脑进行配置预检（不代表目标服务器环境已就绪），正式部署前请在目标 Linux 服务器执行一次检查。`)
  }
  const checks = Array.isArray(hostReport.checks) ? hostReport.checks : []
  const coreChecks = checks.filter((item) => !['port-uniqueness', 'provider-scope'].includes(item.id))
  const failed = coreChecks.filter((item) => !item.ok)
  const passed = coreChecks.filter((item) => item.ok)
  lines.push(`  [${failed.length === 0 ? '通过' : (mode === 'strict' ? '阻断' : '待处理')}] 宿主机基础环境：共 ${coreChecks.length} 项，通过 ${passed.length} 项，未通过 ${failed.length} 项（平台=${hostReport.platform || 'unknown'}，架构=${hostReport.architecture || 'unknown'}）`)
  for (const item of failed) {
    const label = HOST_CHECK_LABELS[item.id] || item.id
    lines.push(`  ${hostCheckTag(item, mode)} ${label}：当前为 ${redactDisplayText(item.actual)}，要求为 ${redactDisplayText(item.expected)}`)
  }
  lines.push('')
}

function renderProfileAndFoolproofSection(report, lines) {
  lines.push('二、配置文件与多端防呆')
  if (report.package) {
    const pkgTag = report.package.status === 'pass' ? '[通过]' : '[阻断]'
    if (report.package.status === 'pass') {
      lines.push(`  ${pkgTag} 安装包完整性校验通过（版本 ${report.package.version || '未知'}，已校验 ${report.package.checkedFiles ?? '-'} 个文件）`)
    } else {
      lines.push(`  ${pkgTag} 安装包完整性校验失败：${redactDisplayText(report.package.message || report.package.code || 'PACKAGE_INTEGRITY_FAILED')}`)
    }
  }
  const profile = report.profile
  const foolproofing = report.foolproofing
  if (!profile && !foolproofing) {
    const hostChecks = Array.isArray(report.checks) ? report.checks : []
    const profileSpecific = hostChecks.filter((item) => ['port-uniqueness', 'provider-scope'].includes(item.id))
    if (profileSpecific.length) {
      for (const item of profileSpecific) {
        lines.push(`  ${item.ok ? '[通过]' : '[阻断]'} ${HOST_CHECK_LABELS[item.id] || item.id}：当前 ${JSON.stringify(item.actual)}`)
      }
    } else {
      lines.push('  [待处理] 本次未传入 --profile 与 --secrets，未检查业务配置与多端防呆。')
    }
    lines.push('')
    return
  }

  if (profile) {
    if (profile.valid !== false) {
      lines.push(`  [通过] 基础配置 Schema 与语义校验通过（客户代码=${profile.customerCode || '-'}，环境=${profile.environment || '-'}，版本类型=${profile.installProfile || '-'}）`)
    } else {
      lines.push(`  [阻断] 基础配置校验发现 ${(profile.errors || []).length} 处错误：`)
      for (const err of (profile.errors || []).slice(0, 8)) {
        lines.push(`  [阻断]   位置 ${err.path || '/'}：${redactDisplayText(err.code || err.message || err.keyword || '校验失败')}`)
      }
    }
  }

  if (foolproofing) {
    const findings = Array.isArray(foolproofing.findings) ? foolproofing.findings : []
    const blocking = findings.filter((item) => item.severity === 'blocked')
    const pending = findings.filter((item) => item.severity === 'pending' || item.severity === 'warning')
    if (blocking.length === 0 && pending.length === 0) {
      lines.push('  [通过] 多端防呆全部通过：5 个访问域名均无 /api 尾缀、OSS 公私桶与域名已隔离、微信支付证书/公钥模式一致。')
    } else {
      if (blocking.length === 0) {
        lines.push('  [通过] 多端核心防呆规则无阻断冲突。')
      }
      for (const item of blocking) {
        lines.push(`  [阻断] ${redactDisplayText(item.message)}（字段=${item.path || '-'}，规则=${item.code}）`)
      }
      for (const item of pending) {
        lines.push(`  [待处理] ${redactDisplayText(item.message)}（字段=${item.path || '-'}，提示=${item.code}）`)
      }
    }
  }

  if (report.legacyV2Safeguards) {
    const sg = report.legacyV2Safeguards
    lines.push(`  [通过] 旧版 v2 客户原地升级三条保命守则已锁定：preserveBusinessDatabase=${sg.preserveBusinessDatabase}、preserveUserMealQuota=${sg.preserveUserMealQuota}、preservePermanentAuthorization=${sg.preservePermanentAuthorization}`)
    lines.push('  [待处理] 升级前必做 SQL 基线留档提示：')
    for (const sqlHint of sg.preUpgradeSqlBaselineChecklist || []) {
      lines.push(`    - ${sqlHint}`)
    }
    lines.push('  [待处理] 升级后核对清单（须确认 授权类型=permanent、expiresAt=null、原合同份数/期限零变动）：')
    for (const postItem of sg.postUpgradeVerificationChecklist || []) {
      lines.push(`    - ${postItem}`)
    }
  }
  lines.push('')
}

function renderSecretsAndCertsSection(report, lines) {
  lines.push('三、密码引用与证书就绪')
  const secretRefs = report.secretRefs
  if (!secretRefs) {
    lines.push('  [待处理] 未传入 --secrets，本次未核对密码引用键名与证书文件状态。')
    lines.push('')
    return
  }
  const declaredCount = secretRefs.totalDeclared ?? 0
  const missingRefs = secretRefs.missingRefs || []
  const invalidRefs = secretRefs.invalidRefs || []
  const missingFiles = secretRefs.missingFiles || []
  const unsetEnvKeys = secretRefs.unsetEnvKeys || []
  const certificateChecks = secretRefs.certificateChecks || []

  if (missingRefs.length === 0 && invalidRefs.length === 0 && missingFiles.length === 0) {
    lines.push(`  [通过] 密钥引用清单完整（共登记 ${declaredCount} 项受保护引用，仅核查键名与格式，绝不打印任何密钥值）。`)
  } else {
    for (const item of missingRefs) {
      lines.push(`  [阻断] profile 中使用的 ${item.uri || item.id} 在 secrets.refs.yaml 中缺少对应定义。`)
    }
    for (const item of invalidRefs) {
      lines.push(`  [阻断] 密钥引用 ${item.id} 配置格式有误：${redactDisplayText(item.message)}`)
    }
    for (const item of missingFiles) {
      lines.push(`  [阻断] 密钥引用 ${item.id} 指向的文件不存在：${item.path}`)
    }
  }

  if (unsetEnvKeys.length > 0) {
    lines.push(`  [待处理] 以下环境变量在当前终端尚未导出（正式安装/升级前请确保已在运行环境或加密包注入，共 ${unsetEnvKeys.length} 项）：${unsetEnvKeys.map((item) => item.key).join('、')}`)
  } else if (declaredCount > 0) {
    lines.push('  [通过] 当前声明的环境变量型密钥均已在当前环境中检测到（值已隐藏）。')
  }

  if (certificateChecks.length > 0) {
    for (const cert of certificateChecks) {
      lines.push(`  ${cert.ok ? '[通过]' : '[阻断]'} 证书/公钥文件检查（${cert.field}）：${redactDisplayText(cert.message)}`)
    }
  }

  if (report.backupReceiptPath) {
    lines.push(`  [通过] 升级前强制备份已完成，备份回执路径：${report.backupReceiptPath}`)
  }
  lines.push('')
}

function renderExternalActionsSection(report, lines) {
  lines.push('四、第三方平台人工待办（如微信白名单/审核）')
  const ext = report.externalActions
  if (!ext) {
    lines.push('  [待处理] 本次未传入 --profile，未汇总微信白名单、域名证书及第三方平台待办清单。')
    lines.push('')
    return
  }
  const items = Array.isArray(ext.items) ? ext.items : []
  if (items.length === 0) {
    lines.push('  [通过] 当前无需要额外登记的第三方平台人工待办。')
    lines.push('')
    return
  }
  lines.push(`  汇总：共 ${ext.total} 项（已完成 ${ext.completed} 项 / 不适用 ${ext.notApplicable} 项 / 待处理 ${ext.pendingCount} 项）`)
  for (const action of items) {
    const done = action.state === 'completed' || action.state === 'not-applicable'
    const tag = done ? '[通过]' : '[待处理]'
    lines.push(`  ${tag} [${action.platform}] ${action.id}（状态=${action.state}，负责人=${action.owner}）：${redactDisplayText(action.action)}`)
  }
  lines.push('')
}

function renderNextStepsSection(commands, lines, heading = '五、下一步直接复制执行的命令') {
  lines.push(heading)
  if (!commands || commands.length === 0) {
    lines.push('  暂无需要追加执行的命令。')
    lines.push('')
    return
  }
  for (const item of commands) {
    if (typeof item === 'string') {
      lines.push(`  ${item}`)
    } else if (item && item.command) {
      lines.push(`  # ${item.label || '执行命令'}`)
      lines.push(`  ${item.command}`)
    }
  }
  lines.push('')
}

/**
 * Format `yhtctl doctor` output as a 5-section human-readable Chinese report.
 */
export function formatDoctorHuman(report) {
  const lines = [
    `=== 一合通服务器体检报告（yhtctl doctor） [${report?.status === 'pass' ? '通过' : '阻断'}] ===`,
    '',
  ]
  renderHostSection({ ...report, mode: 'strict' }, lines)
  renderProfileAndFoolproofSection({ checks: report?.checks || [] }, lines)
  renderSecretsAndCertsSection({}, lines)
  renderExternalActionsSection({}, lines)
  const nextCommands = report?.status === 'pass'
    ? [
        { label: '下一步：核验配置文件、密钥引用与安装包完整性', command: 'yhtctl check --profile <配置文件> --secrets <密钥引用文件> --package-root <安装包目录> --human' },
      ]
    : [
        { label: '请先安装或修复上方标为 [阻断] 的系统依赖，再复查', command: 'yhtctl doctor --human' },
      ]
  renderNextStepsSection(nextCommands, lines)
  return lines.join('\n')
}

/**
 * Format `yhtctl check` output as a 5-section human-readable Chinese report.
 */
export function formatCheckHuman(report) {
  const headerTag = report?.status === 'fail'
    ? '阻断'
    : (report?.pendingCount > 0 ? '待处理' : '通过')
  const lines = [
    `=== 一合通交付前总检报告（yhtctl check） [${headerTag}] ===`,
    '',
  ]
  renderHostSection(report?.host, lines)
  renderProfileAndFoolproofSection(report || {}, lines)
  renderSecretsAndCertsSection(report || {}, lines)
  renderExternalActionsSection(report || {}, lines)
  const nextCommands = report?.nextCommands?.length
    ? report.nextCommands
    : [
        {
          label: report?.status === 'fail' ? '修正阻断项后重新执行总检' : '使用配置文件继续查看安装或升级计划',
          command: `yhtctl check ${report?.profile?.profilePath ? `--profile ${formatCliToken(report.profile.profilePath)} --secrets ${formatCliToken(report.profile.secretsPath)} ` : ''}--human`,
        },
      ]
  renderNextStepsSection(nextCommands, lines)
  return lines.join('\n')
}

/**
 * Format `yhtctl upgrade` (both --dry-run and real execution) as a 5-section human-readable Chinese report.
 */
export function formatUpgradeHuman(report) {
  const modeLabel = report?.dryRun ? '升级演练预览（--dry-run，零文件修改、零重启）' : '正式原地升级执行结果'
  const statusTag = report?.status === 'pass' ? '通过' : '阻断'
  const lines = [
    `=== 一合通升级报告：${modeLabel} [${statusTag}] ===`,
    `客户代码：${report?.profile?.customerCode || '-'}　环境：${report?.profile?.environment || '-'}　目标版本：${report?.package?.version || '-'}　旧版 v2 保留模式：${report?.legacyV2Adopt ? '已开启' : '未开启'}`,
    '',
  ]

  lines.push('一、服务器环境与命令')
  lines.push(`  [${report?.package?.manifestFingerprint ? '通过' : '阻断'}] 安装包目录校验：${report?.package?.packageRoot || '-'}（版本=${report?.package?.version || '-'}，指纹=${String(report?.package?.manifestFingerprint || '').slice(0, 16) || '-'}…）`)
  if (report?.existingInstallation?.installed) {
    lines.push(`  [通过] 检测到现有安装状态文件：${report.existingInstallation.stateFile}（当前版本=${report.existingInstallation.currentVersion || '未知'}）`)
  } else {
    lines.push(`  [待处理] 未在指定根前缀下发现 install-state.json，升级时将按目标库现状核验后收敛配置与发布包。`)
  }
  if (Array.isArray(report?.impactedItems) && report.impactedItems.length) {
    lines.push('  预计影响范围：')
    for (const item of report.impactedItems) lines.push(`    - ${item}`)
  }
  lines.push('')

  renderProfileAndFoolproofSection(report || {}, lines)
  renderSecretsAndCertsSection(report || {}, lines)
  renderExternalActionsSection(report || {}, lines)

  const nextCommands = []
  if (report?.dryRun) {
    const profileArg = formatCliToken(report?.profile?.profilePath || '<配置文件>')
    const secretsArg = formatCliToken(report?.profile?.secretsPath || '<密钥引用文件>')
    const pkgArg = formatCliToken(report?.package?.packageRoot || '<安装包目录>')
    const legacyFlag = report?.legacyV2Adopt ? ' --legacy-v2-adopt' : ''
    nextCommands.push({
      label: '确认上述检查与影响项无误后，复制执行正式升级（执行前会自动强制备份）',
      command: `yhtctl upgrade --profile ${profileArg} --secrets ${secretsArg} --package-root ${pkgArg}${legacyFlag} --yes --human`,
    })
    if (report?.rollbackPreview?.command) {
      nextCommands.push({
        label: '应急回退命令预览（实际回执路径将在正式升级备份阶段生成）',
        command: report.rollbackPreview.command,
      })
    }
  } else {
    if (report?.rollbackCommand) {
      nextCommands.push({
        label: '如需立即回退至升级前备份点，请复制执行',
        command: report.rollbackCommand,
      })
    }
    const profileArg = formatCliToken(report?.profile?.profilePath || '<配置文件>')
    const secretsArg = formatCliToken(report?.profile?.secretsPath || '<密钥引用文件>')
    nextCommands.push({
      label: '升级完成后请执行安装与接口健康验收',
      command: `yhtctl verify --profile ${profileArg} --secrets ${secretsArg}`,
    })
  }
  renderNextStepsSection(nextCommands, lines)
  return lines.join('\n')
}

const DRIFT_FINDING_TRANSLATIONS = {
  SENSITIVE_DB_OVERRIDE_BLOCKED: {
    tag: '[阻断]',
    title: '数据库存在被拦截的敏感配置覆盖',
    plainMessage: '数据库 system_deploy_config 中写入了密码/密钥/私钥等敏感配置项（敏感值已隐藏），当前为推荐安全模式（未开启兼容模式），系统已阻断渲染与更新以防止明文密钥滞留数据库。',
    owner: '运维与数据库负责人',
    nextAction: '请将该敏感参数改由服务器受保护环境变量（runtime.env）或加密密钥包注入，并从数据库 system_deploy_config 中清理对应敏感行后重试。',
  },
  SENSITIVE_DB_OVERRIDE_COMPATIBILITY: {
    tag: '[待处理]',
    title: '数据库存在敏感配置覆盖（兼容模式暂放行）',
    plainMessage: '数据库 system_deploy_config 中存在敏感配置记录（敏感值已隐藏），因已开启兼容模式暂未阻断，但存在明文密钥长期滞留数据库的风险。',
    owner: '运维与安全负责人',
    nextAction: '请尽快将该密钥迁移至受保护环境变量注入，清理数据库敏感行并将 sensitiveDbCompatibilityMode 改回 false。',
  },
  DEPLOY_DB_OVERRIDES_PROFILE: {
    tag: '[待处理]',
    title: '管理后台或数据库已改写此项，实际运行以数据库为准',
    plainMessage: '数据库 system_deploy_config 中的配置与本地 customer-profile.yaml 不一致；按生效优先级，系统实际运行会优先采用数据库中的已改写值（这也是“改了本地文件却不生效”的常见原因）。',
    owner: '客户管理员与运维负责人',
    nextAction: '请登录管理后台「系统配置 → 部署配置」核对是否为有意改写；若需以本地配置为准，请同步修正后台配置或更新本地 customer-profile.yaml。',
  },
  UNKNOWN_DB_OVERRIDE: {
    tag: '[待处理]',
    title: '数据库存在未登记在标准映射表中的覆盖键',
    plainMessage: '数据库 system_deploy_config 中出现了当前标准部署配置映射未收录的键名（值已隐藏），可能是历史遗留配置、手工误填或拼写有误。',
    owner: '运维与技术支持',
    nextAction: '请核对数据库该键名是否为业务仍需使用的历史扩展项或拼写错误；确认废弃后建议清理，避免长期配置漂移。',
  },
  PROFILE_FALLBACK_TO_ENV: {
    tag: '[提示]',
    title: '数据库暂无覆盖记录，将按本地配置与环境变量默认生效',
    plainMessage: '该配置项目前未在数据库 system_deploy_config 中被后台或手工改写，系统启动时将直接读取本地 profile 与环境变量提供的默认值。',
    owner: '运维负责人',
    nextAction: '无需额外处理；若后续在管理后台「部署配置」页面保存修改，对应项将转为由数据库记录接管。',
  },
  RUNTIME_PENDING_APPLY: {
    tag: '[待处理]',
    title: '线上存在尚未生效的部署配置变更',
    plainMessage: '线上后端仍有待应用的部署配置修改（pendingApplyCount > 0），实际运行状态可能与已保存配置不一致。',
    owner: '运维与管理员',
    nextAction: '请登录管理后台「系统配置 → 部署配置」执行受控应用生效，或按提示重启后端服务后复查。',
  },
  LIVE_DB_OVERRIDE_SHADOWS_ENV: {
    tag: '[待处理]',
    title: '线上数据库配置正在覆盖环境变量与本地默认值',
    plainMessage: '线上运行实例从数据库 system_deploy_config 读取了该键的改写值，覆盖了启动环境变量与本地 profile 默认配置。',
    owner: '客户管理员与运维负责人',
    nextAction: '请登录管理后台「系统配置 → 部署配置」核对是否需要保留该改写；若需以本地配置为准，请同步清理或更新 profile。',
  },
  LIVE_LEGACY_SENSITIVE_DB_ROW: {
    tag: '[阻断]',
    title: '线上数据库仍存有遗留敏感配置行（值已脱敏）',
    plainMessage: '线上后端检测到数据库 system_deploy_config 中残留密码或密钥等敏感键名（敏感值已隐藏），存在明文滞留与安全策略阻断风险。',
    owner: '运维与数据库负责人',
    nextAction: '请将该敏感参数迁移至服务器受保护环境变量注入，并从数据库 system_deploy_config 中清理对应敏感行后复检。',
  },
  SMS_CACHE_OUT_OF_SYNC: {
    tag: '[待处理]',
    title: '线上短信模板 Redis 缓存未加载或与数据库不同步',
    plainMessage: '线上后端检测到短信模板 Redis 缓存缺失或与数据库 system_sms_template 不一致，可能导致发送短信仍沿用旧模板编码。',
    owner: '运维与系统管理员',
    nextAction: '请执行 yhtctl sms sync --yes 刷新线上短信模板缓存，或在管理后台「部署配置 → 短信通知」点击「立即刷新缓存」。',
  },
  WXPAY_MODE_INCONSISTENT: {
    tag: '[阻断]',
    title: '线上微信支付验签模式配置不一致',
    plainMessage: '线上微信支付已启用，但平台证书模式与微信支付公钥模式配置存在冲突，会导致支付回调验签或主动查单失败。',
    owner: '运维与支付配置负责人',
    nextAction: '请核对微信支付 verificationMode（平台证书 / 微信支付公钥）及对应证书与公钥文件路径，修正后重新应用生效。',
  },
  ARTIFACT_JAR_DRIFT: {
    tag: '[阻断]',
    title: '线上运行后端 JAR 与目标安装包制品哈希不一致',
    plainMessage: '线上运行中的 esign.jar SHA-256 摘要与安装包 MANIFEST.json 中的预期版本不一致，说明线上可能存在未同步更新或手工替换的制品。',
    owner: '运维与发布负责人',
    nextAction: '请核对目标服务器上部署的 payload/server/esign.jar 版本与安装包清单是否一致，必要时通过 yhtctl upgrade 执行受控升级。',
  },
}

const SENSITIVE_DRIFT_CODES = new Set([
  'SENSITIVE_DB_OVERRIDE_BLOCKED',
  'SENSITIVE_DB_OVERRIDE_COMPATIBILITY',
  'LIVE_LEGACY_SENSITIVE_DB_ROW',
])

/**
 * Format `yhtctl drift` report into plain-language Chinese guidance with owner and next action,
 * never revealing sensitive database values.
 */
export function formatDriftHuman(report) {
  const status = report?.status || 'ready'
  const counts = report?.counts || {}
  const live = report?.live || report?.liveDrift || null
  const liveEndpoint = live?.endpoint || report?.remoteEndpoint || report?.endpoint || null
  const expectedJarSha256 = live?.expectedJarSha256 ?? report?.expectedJarSha256 ?? null
  const liveJarSha256 = live?.liveJarSha256 ?? report?.liveJarSha256 ?? null
  const hasLiveMetadata = Boolean(live || liveEndpoint || expectedJarSha256 || liveJarSha256)

  const findings = Array.isArray(report?.findings)
    ? report.findings
    : (Array.isArray(live?.findings) ? live.findings : [])
  const errorCount = counts.error ?? findings.filter((item) => item.severity === 'error').length
  const warningCount = counts.warning ?? findings.filter((item) => item.severity === 'warning').length
  const infoCount = counts.info ?? findings.filter((item) => item.severity === 'info').length
  const totalCount = counts.total ?? findings.length

  const headerTag = status === 'blocked' ? '阻断' : ((status === 'warning' || warningCount > 0) ? '待处理' : '通过')
  const lines = [
    `=== 一合通部署配置漂移检查报告（yhtctl drift） [${headerTag}] ===`,
    `客户代码：${redactDisplayText(report?.customerCode || '-')}　环境：${redactDisplayText(report?.environment || '-')}　兼容模式：${report?.compatibilityMode ? '已开启（兼容放行）' : '未开启（推荐安全模式）'}　已检查数据库行数：${report?.rowsChecked ?? 0}`,
  ]
  if (hasLiveMetadata) {
    const liveJarPrefix = liveJarSha256 ? `${String(liveJarSha256).slice(0, 12)}…` : '-'
    const expectedJarPrefix = expectedJarSha256 ? `${String(expectedJarSha256).slice(0, 12)}…` : '-'
    const liveStatusLabel = live?.status ? `　运行态状态：${redactDisplayText(live.status)}` : ''
    lines.push(`线上探测地址：${redactDisplayText(liveEndpoint || '-')}　线上 JAR 摘要：${liveJarPrefix}　安装包 JAR 预期：${expectedJarPrefix}${liveStatusLabel}`)
  }
  lines.push('')
  lines.push('一、配置生效冲突与漂移明细')

  if (!report?.snapshotProvided) {
    if (hasLiveMetadata) {
      lines.push('  [提示] 本次未传入 --deploy-db-snapshot，本地仅核对默认配置与环境变量兜底键，并已结合线上只读诊断接口进行运行态漂移探测。')
    } else {
      lines.push('  [待处理] 本次未传入 --deploy-db-snapshot，未读取线上数据库 system_deploy_config 快照；下方仅展示将由本地配置与环境变量兜底生效的键。')
    }
  }

  lines.push(`  汇总：共 ${totalCount} 项（阻断 ${errorCount} 项 / 告警 ${warningCount} 项 / 默认兜底 ${infoCount} 项）`)

  const nonInfoFindings = findings.filter((item) => item.code !== 'PROFILE_FALLBACK_TO_ENV')
  const fallbackFindings = findings.filter((item) => item.code === 'PROFILE_FALLBACK_TO_ENV')

  if (nonInfoFindings.length === 0 && errorCount === 0) {
    lines.push(hasLiveMetadata
      ? '  [通过] 未发现本地/数据库配置冲突或线上运行态与制品漂移。'
      : '  [通过] 未发现数据库敏感配置覆盖冲突或非敏感改写漂移。')
  }

  for (const item of nonInfoFindings) {
    const template = DRIFT_FINDING_TRANSLATIONS[item.code] || {
      tag: item.severity === 'error' ? '[阻断]' : '[待处理]',
      title: `检测到配置差异（${redactDisplayText(item.code || 'UNKNOWN')}）`,
      plainMessage: '数据库、线上运行态或安装包制品存在差异（敏感内容已隐藏）。',
      owner: '运维负责人',
      nextAction: redactDisplayText(item.suggestion || '请核对数据库 system_deploy_config 与本地 customer-profile.yaml 是否一致。'),
    }
    const safeKey = redactDisplayText(item.key || '<unknown>')
    const isSensitive = Boolean(item.sensitive) || item.code === 'LIVE_LEGACY_SENSITIVE_DB_ROW'
    const sensitivityLabel = isSensitive ? '，敏感字段：是（值已隐藏）' : ''
    const detailSuffix = (!isSensitive && !SENSITIVE_DRIFT_CODES.has(item.code) && item.message)
      ? `（详情：${redactDisplayText(item.message)}）`
      : ''
    lines.push(`  ${template.tag} ${template.title}（键名：${safeKey}，代码：${item.code}${sensitivityLabel}）`)
    lines.push(`    说明：${template.plainMessage}${detailSuffix}`)
    lines.push(`    负责人：${template.owner}`)
    lines.push(`    下一步：${template.nextAction}`)
  }

  if (fallbackFindings.length > 0) {
    const template = DRIFT_FINDING_TRANSLATIONS.PROFILE_FALLBACK_TO_ENV
    const safeKeys = fallbackFindings.map((item) => redactDisplayText(item.key || '<unknown>'))
    const keySummary = safeKeys.length === 1
      ? `键名：${safeKeys[0]}`
      : `涉及键名（共 ${safeKeys.length} 项）：${safeKeys.join('、')}`
    lines.push(`  ${template.tag} ${template.title}（${keySummary}，代码：PROFILE_FALLBACK_TO_ENV）`)
    lines.push(`    说明：${template.plainMessage}`)
    lines.push(`    负责人：${template.owner}`)
    lines.push(`    下一步：${template.nextAction}`)
  }

  lines.push('')
  const nextCommands = Array.isArray(report?.nextCommands) ? report.nextCommands : []
  renderNextStepsSection(nextCommands, lines, '二、下一步直接复制执行的命令')
  return lines.join('\n')
}

function diagnoseStatusLabel(status) {
  if (status === 'fail') return '阻断'
  if (status === 'warn') return '告警'
  return '通过'
}

function diagnoseFindingTag(severity) {
  if (severity === 'fail' || severity === 'error' || severity === 'blocked') return '[阻断]'
  if (severity === 'warn' || severity === 'warning' || severity === 'pending') return '[待处理]'
  return '[提示]'
}

function renderDiagnoseRemoteDependency(name, dep, lines) {
  if (!dep || typeof dep !== 'object') return
  const parts = []
  if (dep.status !== undefined) parts.push(`status=${dep.status}`)
  if (dep.ok !== undefined) parts.push(`ok=${dep.ok}`)
  if (dep.reachable !== undefined) parts.push(`reachable=${dep.reachable}`)
  if (dep.enabled !== undefined) parts.push(`enabled=${dep.enabled}`)
  if (dep.configured !== undefined) parts.push(`configured=${dep.configured}`)
  if (dep.credentialsConfigured !== undefined) parts.push(`credentialsConfigured=${dep.credentialsConfigured}`)
  if (dep.credentialSource !== undefined) parts.push(`credentialSource=${dep.credentialSource}`)
  if (dep.provider !== undefined) parts.push(`provider=${dep.provider}`)
  if (dep.verificationMode !== undefined) parts.push(`verificationMode=${dep.verificationMode}`)
  if (dep.modeConsistent !== undefined) parts.push(`modeConsistent=${dep.modeConsistent}`)
  if (dep.certFilesReadable !== undefined) parts.push(`certFilesReadable=${dep.certFilesReadable}`)
  if (dep.bucketsDistinct !== undefined) parts.push(`bucketsDistinct=${dep.bucketsDistinct}`)
  if (dep.domainsDistinct !== undefined) parts.push(`domainsDistinct=${dep.domainsDistinct}`)
  if (dep.latencyMs !== undefined) parts.push(`latencyMs=${dep.latencyMs}`)
  const isBad = dep.ok === false
    || dep.reachable === false
    || dep.bucketsDistinct === false
    || dep.domainsDistinct === false
    || (dep.enabled === true && (dep.modeConsistent === false || dep.certFilesReadable === false))
    || ['fail', 'down', 'error'].includes(String(dep.status || '').toLowerCase())
  const isWarn = !isBad && ['warn', 'degraded', 'unavailable'].includes(String(dep.status || '').toLowerCase())
  const tag = isBad ? '[阻断]' : (isWarn ? '[待处理]' : '[通过]')
  lines.push(`  ${tag} ${redactDisplayText(name)}：${redactDisplayText(parts.join('，') || 'ok')}`)
}

/**
 * Format `yhtctl diagnose` bundle as a redacted, human-readable 5-section Chinese report.
 */
export function formatDiagnoseHuman(bundle) {
  const status = bundle?.status || 'pass'
  const summary = bundle?.summary || {}
  const findings = Array.isArray(bundle?.findings) ? bundle.findings : []
  const failCount = summary.failCount ?? findings.filter((item) => item.severity === 'fail').length
  const warnCount = summary.warnCount ?? findings.filter((item) => item.severity === 'warn').length
  const infoCount = summary.infoCount ?? findings.filter((item) => item.severity === 'info').length

  const lines = [
    `=== 一合通综合诊断报告（yhtctl diagnose） [${diagnoseStatusLabel(status)}] ===`,
    `生成时间：${redactDisplayText(bundle?.generatedAt || '-')}　Schema：${redactDisplayText(bundle?.schemaVersion || 'yht-diagnostics-bundle/v1')}`,
    `诊断汇总：阻断 ${failCount} 项 / 告警 ${warnCount} 项 / 提示 ${infoCount} 项`,
    '',
    '一、本地环境与配置校验',
  ]

  const local = bundle?.local
  if (!local) {
    lines.push('  [待处理] 未包含本地检测结果。')
  } else if (local.kind === 'DeploymentCheckReport' || local.host) {
    const host = local.host || {}
    const hostChecks = Array.isArray(host.checks) ? host.checks : []
    const hostFailed = hostChecks.filter((item) => !item.ok)
    const hostMode = host.mode || 'strict'
    if (hostMode === 'workstation-deferred') {
      lines.push(`  [待处理] 当前在 ${redactDisplayText(host.platform || '非 Linux')} 本地工作站执行检查，宿主机 Linux 依赖已延后核验（未通过 ${hostFailed.length}/${hostChecks.length} 项）。`)
    } else if (hostMode === 'skipped') {
      lines.push('  [待处理] 已跳过宿主机依赖探测。')
    } else {
      lines.push(`  [${hostFailed.length === 0 ? '通过' : '阻断'}] 宿主机检查：通过 ${hostChecks.length - hostFailed.length}/${hostChecks.length} 项（平台=${redactDisplayText(host.platform || 'unknown')}）`)
    }
    if (local.package) {
      lines.push(`  [${local.package.status === 'pass' ? '通过' : '阻断'}] 安装包完整性：${redactDisplayText(local.package.status)}（版本=${redactDisplayText(local.package.version || '未知')}）`)
    }
    if (local.profile) {
      lines.push(`  [${local.profile.valid !== false ? '通过' : '阻断'}] 配置文件校验：客户=${redactDisplayText(local.profile.customerCode || '-')}，环境=${redactDisplayText(local.profile.environment || '-')}，版本=${redactDisplayText(local.profile.installProfile || '-')}`)
    }
    if (local.foolproofing) {
      lines.push(`  [${local.foolproofing.blockingCount === 0 ? '通过' : '阻断'}] 多端防呆：阻断 ${local.foolproofing.blockingCount} 项 / 待处理 ${local.foolproofing.pendingCount} 项`)
    }
    if (local.secretRefs) {
      const missingCount = (local.secretRefs.missingRefs?.length || 0) + (local.secretRefs.invalidRefs?.length || 0) + (local.secretRefs.missingFiles?.length || 0)
      const unsetCount = local.secretRefs.unsetEnvKeys?.length || 0
      lines.push(`  [${missingCount > 0 ? '阻断' : (unsetCount > 0 ? '待处理' : '通过')}] 密钥引用核查：共登记 ${local.secretRefs.totalDeclared ?? 0} 项（缺失/无效 ${missingCount} 项，当前终端未导出环境变量 ${unsetCount} 项，绝不输出密钥明文）`)
    }
  } else {
    const checks = Array.isArray(local.checks) ? local.checks : []
    const failed = checks.filter((item) => !item.ok)
    lines.push(`  [${local.status === 'pass' ? '通过' : '阻断'}] 宿主机体检（doctor）：共 ${checks.length} 项，通过 ${checks.length - failed.length} 项，未通过 ${failed.length} 项（平台=${redactDisplayText(local.platform || 'unknown')}）`)
    for (const item of failed.slice(0, 8)) {
      const label = HOST_CHECK_LABELS[item.id] || item.id
      lines.push(`  [阻断] ${redactDisplayText(label)}：当前为 ${redactDisplayText(item.actual)}，要求为 ${redactDisplayText(item.expected)}`)
    }
  }
  lines.push('')

  lines.push('二、数据库配置漂移检查')
  const drift = bundle?.drift
  if (!drift) {
    lines.push('  [待处理] 本次未传入 --profile 与 --secrets，未执行部署配置漂移检查。')
  } else {
    const driftFindings = Array.isArray(drift.findings) ? drift.findings : []
    const nonInfo = driftFindings.filter((item) => item.code !== 'PROFILE_FALLBACK_TO_ENV')
    const driftTag = drift.status === 'blocked' ? '[阻断]' : (nonInfo.length > 0 ? '[待处理]' : '[通过]')
    lines.push(`  ${driftTag} 漂移检查状态：${redactDisplayText(drift.status || 'unknown')}（兼容模式=${Boolean(drift.compatibilityMode)}，已检查数据库行数=${drift.rowsChecked ?? 0}）`)
    for (const item of nonInfo) {
      lines.push(`  ${diagnoseFindingTag(item.severity)} 键名=${redactDisplayText(item.key || '<unknown>')}，代码=${redactDisplayText(item.code || 'DRIFT')}${item.sensitive ? '（敏感值已隐藏）' : ''}`)
    }
  }
  lines.push('')

  lines.push('三、线上后端只读运行态探测')
  const remote = bundle?.remote
  if (!remote) {
    lines.push('  [待处理] 本次未传入 --endpoint，未执行线上后端 /pf/v1/ops/diagnostics 只读探测。')
  } else {
    lines.push(`  [通过] 已采集远程诊断快照：${redactDisplayText(remote.endpoint || '-')}（Schema=${redactDisplayText(remote.schemaVersion || 'unknown')}）`)
    if (remote.runtime && typeof remote.runtime === 'object') {
      lines.push(`  [提示] 运行实例：version=${redactDisplayText(remote.runtime.productVersion || '-')}，instanceId=${redactDisplayText(remote.runtime.runtimeInstanceId || '-')}，uptime=${remote.runtime.uptimeSeconds ?? '-'}s，supervisor=${redactDisplayText(remote.runtime.supervisorMode || '-')}`)
    }
    if (remote.configAuthority && typeof remote.configAuthority === 'object') {
      const ca = remote.configAuthority
      lines.push(`  [${(ca.pendingApplyCount > 0 || (ca.legacySensitiveDbRowsDetected?.length > 0)) ? '待处理' : '通过'}] 配置权威状态：serverHost=${redactDisplayText(ca.serverHostEffective || '-')}（来源=${redactDisplayText(ca.serverHostSource || '-')}），待应用变更=${ca.pendingApplyCount ?? 0}，兼容模式=${Boolean(ca.sensitiveDbCompatibilityMode)}`)
    }
    if (remote.authorization && typeof remote.authorization === 'object') {
      const authState = remote.authorization.state || remote.authorization.status || 'unknown'
      const authLower = String(authState).toLowerCase()
      const authTag = ['restricted', 'fail', 'blocked'].includes(authLower)
        ? '[阻断]'
        : (['grace', 'bootstrap', 'pending', 'warn'].includes(authLower) ? '[待处理]' : '[通过]')
      lines.push(`  ${authTag} 商业授权状态：${redactDisplayText(authState)}`)
    }
    if (remote.dependencies && typeof remote.dependencies === 'object') {
      for (const [depName, depVal] of Object.entries(remote.dependencies)) {
        renderDiagnoseRemoteDependency(depName, depVal, lines)
      }
    }
    if (remote.smsTemplates && typeof remote.smsTemplates === 'object') {
      const sms = remote.smsTemplates
      const smsOk = sms.redisCachePresent !== false && sms.dbRedisInSync !== false
      lines.push(`  [${smsOk ? '通过' : '待处理'}] 短信模板缓存：redisCachePresent=${Boolean(sms.redisCachePresent)}，dbRedisInSync=${Boolean(sms.dbRedisInSync)}，captchaOverrideConfigured=${Boolean(sms.captchaOverrideConfigured)}`)
    }
  }
  lines.push('')

  lines.push('四、诊断发现明细')
  if (findings.length === 0) {
    lines.push('  [通过] 未发现阻断或告警项。')
  } else {
    for (const item of findings) {
      lines.push(`  ${diagnoseFindingTag(item.severity)} [${redactDisplayText(item.source || 'local')}] ${redactDisplayText(item.title || item.code || '诊断项')}：${redactDisplayText(item.message || '')}`)
      if (item.owner) lines.push(`    负责人：${redactDisplayText(item.owner)}`)
      if (item.nextAction) lines.push(`    建议动作：${redactDisplayText(item.nextAction)}`)
    }
  }
  lines.push('')

  const nextActions = Array.isArray(bundle?.nextActions) ? bundle.nextActions : []
  renderNextStepsSection(nextActions, lines, '五、下一步直接复制执行的命令')
  return lines.join('\n')
}
