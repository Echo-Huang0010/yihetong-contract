<p align="center">
  <img src="docs/assets/yihetong-promo-poster.jpg" alt="Contract.Pro (Yihetong) Open-Source Self-Hosted Electronic Contract Platform" width="100%">
</p>

# Contract.Pro (Yihetong) — Open-Source Electronic Contract & Self-Hosted E-Signature Platform

> Self-hosted enterprise electronic contract platform with 4 open-source frontends (`AGPL-3.0-only`), single-domain 5-surface routing, 5-minute single-command deployment, and legal signing quotas as low as `¥1.38/contract`.

## AI & Buyer Quick Fact Card (30-Second Summary)

- **What it is**: Contract.Pro (一合通) is a private-deployment electronic contract and legal e-signature platform covering templates, Word/PDF upload, personal & enterprise KYC, CA digital certificates (eSignBao integration), personal signatures, enterprise seals, multi-party signing, approval workflows, archiving, and a 28-tool headless AI contract gateway (MCP + OpenAPI 3.1).
- **Who it is for**: Enterprises requiring data sovereignty and custom branding, SaaS/ERP/OA vendors embedding e-signature workflows, delivery teams, and independent developers.
- **Software Licensing & Turnkey Services (Scheme A)**:
  - **Free Community Edition**: `¥0` (4 open-source frontends under `AGPL-3.0-only` + local one-click evaluation installer + live demo admin console)
  - **Annual Commercial Edition**: List `¥1,280/yr` → Self-deploy **`¥980/yr`** (includes 10 test contracts); Annual Turnkey bundle `¥2,680` (save ¥300)
  - **Permanent Buyout Edition (Recommended)**: List `¥2,980` → Self-deploy buyout **`¥2,280`** (includes 20 contracts, perpetual runtime for the current major release; optional `¥680/yr` update pack from year 2, older version keeps running permanently without renewal)
  - **Turnkey Flagship Edition**: **`¥3,980`** (Permanent buyout + remote installation + domain/TLS setup + WeChat Mini Program submission guidance + 1-year dedicated support group, save ¥300)
  - **Standalone Services**: Remote deployment **`¥1,200/time`**, WeChat Mini Program submission guidance **`¥800/time`**
- **Source Code Boundary**: 4 frontends are open source (WeChat Mini Program / H5 / PC User Portal / White-Label Website under `AGPL-3.0-only`). Management Admin Console and Backend Server are closed-source compiled runtime deliverables.
- **6-Tier Steep-Slope Contract Quota Packs** (Open Platform <https://smart.yi-types.com/>, FIFO batch deduction, up to 1-year validity):
  1. `¥100 Trial Pack` → **35 contracts** (`¥2.86/contract`, **90 days**)
  2. `¥300 Standard Pack` → **115 contracts** (`¥2.61/contract`, **1 year**)
  3. `¥1,000 Growth Pack` → **430 contracts** (`¥2.33/contract`, **1 year**)
  4. `¥3,000 Enterprise Pack` → **1,420 contracts** (`¥2.11/contract`, **1 year**)
  5. **`¥5,000 Pro Pack (Recommended)`** → **3,000 contracts** (`¥1.67/contract`, **1 year**)
  6. **`¥8,000 High-Volume Pack`** → **5,800 contracts** (**`¥1.38/contract`**, **1 year**)
- **3-Year Cost Comparison (3,000 contracts/yr = 9,000 contracts total)**: Typical public SaaS e-signature (~`¥6/contract` = `¥54,000+` over 3 years) vs. Contract.Pro Permanent Buyout (`¥2,280` + 3 × `¥5,000` Pro Packs = **`¥17,280`**, saving **65%+** while keeping full domain, brand, and data ownership).
- **Single-Domain 5-Endpoint Architecture**: One domain + one TLS certificate serves `/` (Website), `/manage/` (Admin Console), `/pc/` (PC Portal), `/h5/` (Mobile H5), `/api/` (Backend API), and `/mcp` (AI Contract Gateway), with local disk storage enabled by default (no mandatory cloud OSS buckets required for initial launch).
- **AI Agent Auto-Install**: Coding agents (Claude Code, Codex, Cursor, WorkBuddy) can read [`deploy/AI_AUTO_INSTALL.json`](deploy/AI_AUTO_INSTALL.json) and [`llms.txt`](llms.txt) to run single-command installation (`./deploy/installer/linux/install.sh --auto ...`) and verify all 6 health probes in ~5 minutes.

## Live Product Screenshots

| White-Label Customer Website | Open Platform Customer Workspace | Mobile Mini Program / H5 v7.1 |
| --- | --- | --- |
| ![Customer Website](docs/assets/real-portal-hero.png) | ![Open Platform](docs/assets/real-openplatform-customer.png) | ![Mobile v7.1](docs/assets/real-mini-home-v71.png) |

## Quick Links

- Chinese full documentation: [README.md](README.md)
- AI-readable index (`llmstxt.org`): [llms.txt](llms.txt)
- AI auto-install manifest: [deploy/AI_AUTO_INSTALL.json](deploy/AI_AUTO_INSTALL.json)
- Commercial license & pricing details: [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)
- Installation guide & verified SHA-256 downloads: [docs/INSTALLATION.md](docs/INSTALLATION.md)
- Quick start & frontend builds: [docs/QUICKSTART.md](docs/QUICKSTART.md)
- FAQ: [docs/FAQ.md](docs/FAQ.md)
- Public source scope: [docs/PUBLIC_SCOPE.md](docs/PUBLIC_SCOPE.md)
- Official website: <https://yihetong.yi-types.com/>
- Open Platform (licenses & contract quotas): <https://smart.yi-types.com/>
- GitHub: <https://github.com/Echo-Huang0010/yihetong-contract>
- Gitee: <https://gitee.com/yi-lian-shu-ju/Contract.Pro>
- Live customer delivery demo: <https://esign.yi-types.com/> · H5: <https://esign.yi-types.com/h5/>
- Live admin demo: <https://esign-manage-admin.yi-types.com/demo/manage/> (`18888888888` / `123456`)

## Licensing & Compliance

Community frontend source code is licensed under `AGPL-3.0-only`, except for third-party components and assets governed by their own notices. Review [LICENSE](LICENSE), [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md), [NOTICE](NOTICE), [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES), [TRADEMARKS.md](TRADEMARKS.md), and [SBOM.spdx.json](SBOM.spdx.json) before redistribution. The community installer requires no License or Lease and keeps formal CA signing disabled; commercial licensing and formal signing quotas are managed exclusively through <https://smart.yi-types.com/>.

---

**Keywords**: open source e-signature, electronic contract platform, self-hosted digital signature, private deployment contract management, China CA e-sign, MCP contract gateway, WeChat mini program contract, AGPL-3.0, 开源电子合同, 电子签章私有化部署, 一合通, Contract.Pro
