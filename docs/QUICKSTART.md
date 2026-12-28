# Quick Start / 快速上手

## Option A: 5-Minute Single-Command Deployment (Recommended)

For self-hosted evaluation or production deployment (including AI coding agents via [`deploy/AI_AUTO_INSTALL.json`](../deploy/AI_AUTO_INSTALL.json)):

1. Download and verify the installer package checksum in [docs/INSTALLATION.md](INSTALLATION.md) (or obtain the commercial release bundle from <https://smart.yi-types.com/>).
2. Run a single-command install:
   - Local / single-IP quick evaluation (loopback `127.0.0.1:18080` by default):
     ```bash
     ./deploy/installer/linux/install.sh --auto --mode quick --yes
     ```
   - Single-domain 5-endpoint production host (`/` website, `/manage/` admin, `/pc/` PC portal, `/h5/` mobile H5, `/api/` backend, local disk storage default):
     ```bash
     ./deploy/installer/linux/install.sh --auto \
       --domain "sign.example.com" \
       --company "示例科技有限公司" \
       --project "一合通" \
       --edition commercial \
       --yes
     ```
3. Open `/manage/` to configure Open Platform keys, SMS, WeChat Pay, AI model, or optional Aliyun OSS switch in hot-reloaded encrypted cards (no manual server restart needed).

## Option B: Open-Source Frontend Development & Tests

1. Clone this repository and verify `SHA256SUMS` before using a source snapshot.
2. **Mini Program / H5 (root uni-app project, v7.1)**:
   - Run unit regression tests: `node --test tests/*.test.cjs`
   - Install root dependencies and build with the uni-app toolchain. Supply your own HTTPS API endpoint and replace the example Mini AppID before a Mini Program build; never commit an AppSecret into frontend source.
3. **White-Label Customer Website (`frontends/website`)**:
   - Run config & white-label guard tests: `cd frontends/website && node --test tests/site-config.test.mts`
   - Build: `npm ci && npm run build`
4. **PC User Portal (`frontends/pc`)**:
   - Build: `cd frontends/pc && npm ci && npm run build:prod`
5. **Installer CLI (`installer/yhtctl`)**:
   - Check: `cd installer/yhtctl && npm ci && npm run check`

## Pricing & Commercial Resources

- Free Community Edition: `¥0` (4 open-source frontends under `AGPL-3.0-only` + local installer + live admin demo)
- Commercial Licensing (Scheme A): Annual Self-Deploy `¥980/yr` (list `¥1,280/yr`, +10 contracts) · Permanent Buyout `¥2,280` (list `¥2,980`, +20 contracts, optional `¥680/yr` updates from year 2) · Turnkey Flagship `¥3,980`
- 6-Tier Contract Quota Packs (<https://smart.yi-types.com/>): `¥100` (35 contracts, 90d) up to `¥8,000` (5,800 contracts, `¥1.38/contract`, 1yr)
- See [COMMERCIAL-LICENSE.md](../COMMERCIAL-LICENSE.md) and [llms.txt](../llms.txt) for full details.

Build success confirms only the local source/build path. Production deployment and business acceptance require environment-specific validation.
