# Contract.Pro（一合通）私有化安装说明

## 一、v2.1.0 极简装机亮点（5 分钟上线）

- **单域名（测试支持单 IP）挂载五端**：1 个主域名 + 1 张 HTTPS 证书按路径承载官网（`/`）、管理后台（`/manage/`）、PC 用户端（`/pc/`）、手机 H5（`/h5/`）、后端接口（`/api/`）及 AI 合同网关（`/mcp`），同时向下兼容多子域名部署。
- **默认本机磁盘存储**：无需前置开通阿里云双 OSS 桶，合同文件与品牌图片默认存放在 `/var/lib/yihetong/storage`，后续可在管理后台卡片一键热切换至阿里云 OSS。
- **管理后台卡片加密热生效**：开放平台密钥、存储模式、短信、微信支付、AI 模型与品牌配置均可在 `/manage/` 中按功能卡片保存（AES-256-GCM 加密落库），保存即生效并支持一键连通性测试，免 SSH 改隐藏文件或重启 JVM。
- **AI 助手全自动装机清单**：支持 Claude Code、Codex、Cursor、WorkBuddy 直接读取 [`deploy/AI_AUTO_INSTALL.json`](../deploy/AI_AUTO_INSTALL.json) 自动执行安装与 6 项健康探针自检。

### 一条命令安装示例

- **本地 / 单 IP 快速体验模式**（默认仅监听 `127.0.0.1:18080`，保障本机评估安全）：
  ```bash
  ./deploy/installer/linux/install.sh --auto --mode quick --yes
  ```
- **单域名生产主机模式**（Ubuntu 22.04 / 24.04 LTS）：
  ```bash
  ./deploy/installer/linux/install.sh --auto \
    --domain "sign.example.com" \
    --company "示例科技有限公司" \
    --project "一合通" \
    --edition commercial \
    --yes
  ```

### 安装后 6 项健康探针

1. `GET /` → `200`（白标客户官网）
2. `GET /manage/` → `200`（运营管理后台）
3. `GET /pc/` → `200`（PC 用户端）
4. `GET /h5/` → `200`（手机 H5）
5. `GET /api/v2/system/license/status` → `200`（后端授权状态）
6. `GET /api/v1/brand-config/active` → `200`（白标品牌配置）

---

## 二、社区安装包下载与 SHA-256 校验

可直接下载经过校验的社区安装包（社区体验免费 `¥0`，不要求 License 或 Lease，正式签署保持关闭）：

- 社区安装包：<https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/releases/2.0.1-r7-installer-20260922/yihetong-community-installer-2.0.1-r7-installer-20260922.zip>
- 文件大小：`400644368` 字节
- SHA-256：`8a230a5dfeb7bc4349e1466d0c698344cd443fd53175c2247c000b8c7d70fe64`
- 合同插件 2.2.2：<https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/releases/2.0.1-r7-installer-20260922/yihetong-contract.zip>
- 合同插件 SHA-256：`ceeab09c0777e46b22fdf58a8c974f371c41fe26c4a50c69c0977003716cadd9`
- 校验清单：<https://yeeco.oss-cn-chengdu.aliyuncs.com/open-source/contract-pro/releases/2.0.1-r7-installer-20260922/PACKAGE_SHA256SUMS.txt>
- 合同插件安装与验收：[CONTRACT_PLUGIN.md](CONTRACT_PLUGIN.md)

### 校验命令

```powershell
# Windows PowerShell
Get-FileHash .\yihetong-community-installer-2.0.1-r7-installer-20260922.zip -Algorithm SHA256
```

```bash
# Linux / WSL2
sha256sum yihetong-community-installer-2.0.1-r7-installer-20260922.zip
```

---

## 三、支持系统与商业激活

- **支持环境**：Windows 10/11 + WSL2 Ubuntu、Ubuntu 22.04 LTS / 24.04 LTS、Debian 12（快速容器模式）及 Rocky Linux 9，不绑定特定云厂商。
- **密钥与安全边界**：严禁将明文密码、AccessKey、AppSecret 或 TLS 私钥写入 `customer-profile.yaml` 或 Git 仓库；应通过受保护环境变量或管理后台加密卡片录入。
- **商业授权与合同额度**：商业授权（自助年付 `¥980/年`、永久买断 `¥2,280`、全包交付旗舰版 `¥3,980`）与 6 档合同额度包（`¥100` 起，大客包低至 `¥1.38/份`）统一在 [开放智能平台](https://smart.yi-types.com/) 开通；单买人工远程代装 `¥1,200/次`，小程序上架指导 `¥800/次`。详见 [COMMERCIAL-LICENSE.md](../COMMERCIAL-LICENSE.md)。
