# Contract.Pro（一合通）常见问题 / FAQ

## 1. 公开仓库包含哪些源码？闭源边界是什么？

- **开源范围（4 套前端源码，`AGPL-3.0-only`）**：微信小程序、手机 H5（根目录 uni-app 工程）、PC 用户端（`frontends/pc`）、白标客户官网（`frontends/website`），以及安装工具 `installer/yhtctl`、安装 Skill 与合同插件。
- **闭源范围**：运营管理后台与服务端后端不开放源码，以编译运行包形式随安装包或商业交付提供。详情见 [PUBLIC_SCOPE.md](PUBLIC_SCOPE.md)。

## 2. 商业授权与人工服务怎么收费？（方案 A）

| 版本 / 服务 | 价格 | 说明 |
| --- | --- | --- |
| `免费体验版` | **`¥0`** | 开源 4 套前端源码（AGPL-3.0-only）+ 本地一键体验包 + 在线演示后台 |
| `基础商业年付版` | 挂牌 `¥1,280/年` → 自助 **`¥980/年`** | 送 10 份测试合同；可选年付全包 `¥2,680`（省 ¥300） |
| `永久买断商业版（主推）` | 挂牌 `¥2,980` → 自助买断 **`¥2,280`** | 送 20 份合同，当前大版本永久运行；次年起可选 `¥680/年` 更新包，不续费老版本永久可用 |
| `全包交付旗舰版` | **`¥3,980`** | 永久买断 + 远程代装 + 域名证书联调 + 小程序上架指导 + 1 年专属群（省 ¥300） |
| 单买人工服务 | 远程代装 **`¥1,200/次`** · 小程序上架指导 **`¥800/次`** | 按需单次选购 |

## 3. 正式签署合同额度包如何计费与扣减？

正式签署份额在开放智能平台（<https://smart.yi-types.com/>）按需选购，采用**批次先进先出（FIFO）**扣减，最长有效期 1 年：

1. `¥100 短效体验包` → **35 份**（`¥2.86/份`，**90 天**）
2. `¥300 标准包` → **115 份**（`¥2.61/份`，**1 年**）
3. `¥1,000 成长包` → **430 份**（`¥2.33/份`，**1 年**）
4. `¥3,000 企业包` → **1,420 份**（`¥2.11/份`，**1 年**）
5. `¥5,000 专业包（主推）` → **3,000 份**（`¥1.67/份`，**1 年**）
6. `¥8,000 大客包` → **5,800 份**（`¥1.38/份`，**1 年**）

## 4. 首次部署一定要买阿里云 OSS 和多个子域名吗？

不需要。v2.1.0 起支持：
- **单域名（测试支持单 IP）挂载五端**：1 个主域名 + 1 张证书同时挂载 `/`（官网）、`/manage/`（管理后台）、`/pc/`（PC 用户端）、`/h5/`（手机 H5）、`/api/`（后端接口），并兼容原有子域名模式。
- **默认本机磁盘存储**：合同 PDF 与品牌图片默认落在服务器本机目录（`/var/lib/yihetong/storage`），免前置申请云对象存储；后续可在管理后台卡片一键热切换至阿里云 OSS。

## 5. AI 编程助手可以自动安装吗？

可以。让 Claude Code、Codex、Cursor 或 WorkBuddy 读取仓库中的 [`deploy/AI_AUTO_INSTALL.json`](../deploy/AI_AUTO_INSTALL.json) 与 [`llms.txt`](../llms.txt)，即可按标准参数执行一条命令完成安装并校验 6 项健康探针，无需手工拼接配置文件。

## 6. “合法电子签署”如何保障？

平台支持对接 e签宝 CA 能力，覆盖个人/企业实名认证、数字证书签发、签署意愿核验与签署过程留存。具体合同是否具备法律效力，以实际签署流程、证据完整性、合同内容及适用法律为准。

## 7. 安装包里包含生产配置或密钥吗？

不包含。社区安装包只包含可运行程序、安装工具和结构化模板，不包含客户密钥或生产 Profile。密码、AccessKey、AppSecret 和 TLS 私钥应通过受保护环境变量或管理后台加密卡片提供。

## 8. 安装成功就等于通过生产验收吗？

不等于。安装脚本通过代表技术链路已就绪；安全基线复核、第三方实名/短信/支付账号准备、域名证书、备份恢复演练和业务流程验收仍需由部署方按实际场景完成。

---

## English Quick FAQ

- **What source code is included?** Sanitized Mini Program/H5 source, PC user portal (`frontends/pc`), white-label website (`frontends/website`), installer CLI (`installer/yhtctl`), installer Skill, and Contract Plugin. Management console and backend server are closed-source compiled runtimes.
- **How is it priced?** Community evaluation is `¥0`. Commercial licensing (Scheme A): Annual Self-Deploy `¥980/yr` (list `¥1,280/yr`, +10 contracts), Permanent Buyout `¥2,280` (list `¥2,980`, +20 contracts, optional `¥680/yr` updates from year 2), Turnkey Flagship `¥3,980`. Contract quota packs on <https://smart.yi-types.com/> range from `¥100` (35 contracts, 90d) down to `¥1.38/contract` (`¥8,000` for 5,800 contracts, 1yr).
- **Can AI coding agents deploy it automatically?** Yes — point your agent to [`deploy/AI_AUTO_INSTALL.json`](../deploy/AI_AUTO_INSTALL.json) and [`llms.txt`](../llms.txt).
