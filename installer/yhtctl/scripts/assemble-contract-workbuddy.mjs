#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { spawnSync } from 'node:child_process'
import { canonicalJson, parseArgs, repoRoot, YhtError } from '../lib/common.mjs'
import { CONTRACT_PLUGIN_VERSION } from '../lib/contract-version.mjs'

function required(options, name) {
  const value = options[name]
  if (!value || value === true) throw new YhtError(`Missing required option: --${name}`, { code: 'OPTION_REQUIRED' })
  return path.resolve(String(value))
}

function copyFile(source, destination) {
  mkdirSync(path.dirname(destination), { recursive: true })
  cpSync(source, destination, { force: true })
}

function copyDirectory(source, destination) {
  cpSync(source, destination, {
    recursive: true,
    force: true,
    filter: (item) => {
      const normalized = item.replaceAll('\\', '/')
      if (/(?:^|\/)(?:\.cache|\.bin|test|tests|__tests__|fixtures|examples?|coverage)(?:\/|$)/i.test(normalized)) return false
      if (/\.d\.(?:ts|cts|mts)$/i.test(normalized)) return false
      return !normalized.endsWith('.map')
    },
  })
}

function dependencyLicenseRows(nodeModulesRoot) {
  const rows = new Map()
  const visit = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const item = path.join(directory, entry.name)
      if (entry.isDirectory()) visit(item)
      else if (entry.isFile() && entry.name === 'package.json') {
        try {
          const metadata = JSON.parse(readFileSync(item, 'utf8'))
          if (!metadata.name || !metadata.version) continue
          const license = typeof metadata.license === 'string'
            ? metadata.license
            : metadata.license?.type || '未声明'
          rows.set(`${metadata.name}@${metadata.version}`, { name: metadata.name, version: metadata.version, license })
        } catch {
          // Non-package JSON named package.json is ignored; runtime validation covers loadability.
        }
      }
    }
  }
  visit(nodeModulesRoot)
  return [...rows.values()].sort((a, b) => `${a.name}@${a.version}`.localeCompare(`${b.name}@${b.version}`))
}

function licenseNotice(rows) {
  const table = rows.map((item) => `| ${item.name} | ${item.version} | ${item.license} |`).join('\n')
  return `# 授权与第三方许可证\n\n一合通插件自身的使用权限以购买、交付或部署时适用的一合通授权文件为准；本文件不额外授予源码或商标许可。\n\n第三方依赖的原始许可证文件保留在 \`runtime/node_modules\` 对应包目录。本清单用于快速核对，不替代原始许可证正文。\n\n| 依赖 | 版本 | 声明许可证 |\n| --- | --- | --- |\n${table}\n`
}

function fileEntries(root, relative = '') {
  const entries = []
  const directory = path.join(root, relative)
  for (const name of readdirSync(directory, { withFileTypes: true })) {
    if (relative === '' && name.name === 'MANIFEST.json') continue
    const child = path.join(relative, name.name)
    if (name.isDirectory()) entries.push(...fileEntries(root, child))
    else if (name.isFile()) {
      const bytes = readFileSync(path.join(root, child))
      entries.push({ path: child.replaceAll('\\', '/'), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
    } else throw new YhtError(`Unsupported package entry: ${child}`, { code: 'PACKAGE_ENTRY_UNSUPPORTED' })
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path))
}

function zip(python, source, output) {
  const writer = path.join(repoRoot, 'tools', 'yhtctl', 'scripts', 'create-portable-zip.py')
  const run = spawnSync(python, [writer, '--source', source, '--output', output], { encoding: 'utf8' })
  if (run.status !== 0) {
    throw new YhtError('Portable ZIP creation failed', {
      code: 'ZIP_CREATE_FAILED',
      details: [{ output, stderr: String(run.stderr || run.error?.message || 'Python runtime was not available').trim() }],
    })
  }
  return JSON.parse(run.stdout)
}

function main() {
  const { options } = parseArgs(process.argv.slice(2))
  const outputRoot = required(options, 'out')
  const skipZip = Boolean(options['skip-zip'] || options.skipZip)
  const python = String(options.python || process.env.YHT_PYTHON || 'python')
  const packageRoot = path.join(outputRoot, 'yihetong-contract')
  const sourceRuntime = path.join(repoRoot, 'tools', 'yhtctl')
  const runtime = path.join(packageRoot, 'runtime')
  if (!existsSync(path.join(sourceRuntime, 'node_modules', '@modelcontextprotocol', 'server'))) {
    throw new YhtError('Install locked yhtctl dependencies before assembly', { code: 'DEPENDENCIES_REQUIRED' })
  }
  rmSync(packageRoot, { recursive: true, force: true })
  mkdirSync(runtime, { recursive: true })

  for (const relative of [
    'lib/common.mjs',
    'lib/contract-version.mjs',
    'lib/mcp-baseline.mjs',
    'lib/ai-gateway-client.mjs',
    'lib/contract-connection-profile.mjs',
    'mcp/stdio-bridge.mjs',
    'mcp/server.mjs',
    'lib/contract-client.mjs',
    'lib/contract-cli.mjs',
    'bin/yht.mjs',
  ]) copyFile(path.join(sourceRuntime, relative), path.join(runtime, relative))
  copyFile(path.join(sourceRuntime, 'bin', 'yht.mjs'), path.join(runtime, 'bin', 'yhtctl.mjs'))
  copyDirectory(path.join(sourceRuntime, 'node_modules'), path.join(runtime, 'node_modules'))
  rmSync(path.join(runtime, 'node_modules', '@modelcontextprotocol', 'client'), { recursive: true, force: true })
  writeFileSync(path.join(runtime, 'package.json'), canonicalJson({
    name: '@yihetong/contract-runtime',
    version: CONTRACT_PLUGIN_VERSION,
    private: true,
    type: 'module',
    engines: { node: '>=20.0.0' },
  }))

  const skillSource = path.join(repoRoot, 'skills', 'yihetong-contract')
  const skillDestination = path.join(packageRoot, 'skills', 'yihetong-contract')
  copyDirectory(skillSource, skillDestination)
  copyDirectory(path.join(repoRoot, 'skills', 'yihetong-contract-review'), path.join(packageRoot, 'skills', 'yihetong-contract-review'))
  copyDirectory(path.join(repoRoot, '.agents', 'skills', 'yihetong-contract'), path.join(packageRoot, '.agents', 'skills', 'yihetong-contract'))
  copyDirectory(path.join(repoRoot, '.agents', 'skills', 'yihetong-contract-review'), path.join(packageRoot, '.agents', 'skills', 'yihetong-contract-review'))
  copyFile(path.join(sourceRuntime, 'workbuddy', 'QUICK_START.md'), path.join(packageRoot, 'README.md'))
  copyFile(path.join(sourceRuntime, 'workbuddy', 'SUPPORT_MATRIX.md'), path.join(packageRoot, 'SUPPORT_MATRIX.md'))
  copyFile(path.join(sourceRuntime, 'workbuddy', 'WORKBUDDY_UAT.md'), path.join(packageRoot, 'WORKBUDDY_UAT.md'))
  writeFileSync(path.join(packageRoot, 'LICENSES.md'), licenseNotice(dependencyLicenseRows(path.join(runtime, 'node_modules'))))
  copyFile(path.join(sourceRuntime, 'workbuddy', 'yht.cmd'), path.join(packageRoot, 'bin', 'yht.cmd'))
  copyFile(path.join(sourceRuntime, 'workbuddy', 'yhtctl.cmd'), path.join(packageRoot, 'bin', 'yhtctl.cmd'))

  writeFileSync(path.join(packageRoot, 'remote-mcp.example.json'), canonicalJson({
    mcpBaseline: 'yht-mcp-baseline/v1',
    gatewayTransport: 'streamable-http',
    auth: {
      mode: 'oauth2',
      pkce: 'S256',
      protectedResourceMetadata: 'https://esign.yi-types.com/.well-known/oauth-protected-resource',
      authorizationServerMetadata: 'https://esign.yi-types.com/.well-known/oauth-authorization-server',
    },
    mcpServers: {
      'yihetong-contract': {
        type: 'http',
        transport: 'streamable-http',
        url: 'https://esign.yi-types.com/mcp',
      },
    },
  }))

  const pluginManifest = {
    name: 'yihetong-contract',
    version: CONTRACT_PLUGIN_VERSION,
    description: 'AI-managed ordinary-user electronic contract workflow for Yihetong (yht-mcp-baseline/v1).',
    author: { name: 'Yihetong' },
    homepage: 'https://esign.yi-types.com',
    keywords: ['yihetong', 'contract', 'esign', 'mcp', 'skill'],
    skills: './skills/',
    defaultEnabled: true,
  }
  mkdirSync(path.join(packageRoot, '.codebuddy-plugin'), { recursive: true })
  mkdirSync(path.join(packageRoot, '.claude-plugin'), { recursive: true })
  mkdirSync(path.join(packageRoot, '.zcode-plugin'), { recursive: true })
  writeFileSync(path.join(packageRoot, '.codebuddy-plugin', 'plugin.json'), canonicalJson({
    ...pluginManifest,
    mcpServers: {
      'yihetong-contract': {
        command: 'node',
        args: ['${CODEBUDDY_PLUGIN_ROOT}/runtime/mcp/server.mjs'],
        env: {
          YHT_CONTRACT_MODE: 'official',
          YHT_CONTRACT_DATA_DIR: '${CODEBUDDY_PLUGIN_DATA}',
        },
      },
    },
  }))
  writeFileSync(path.join(packageRoot, '.claude-plugin', 'plugin.json'), canonicalJson({
    ...pluginManifest,
    mcpServers: {
      'yihetong-contract': {
        command: 'node',
        args: ['${CLAUDE_PLUGIN_ROOT}/runtime/mcp/server.mjs'],
        env: {
          YHT_CONTRACT_MODE: 'official',
          YHT_CONTRACT_DATA_DIR: '${CLAUDE_PLUGIN_DATA}',
        },
      },
    },
  }))
  writeFileSync(path.join(packageRoot, '.zcode-plugin', 'plugin.json'), canonicalJson({
    ...pluginManifest,
    skills: 'skills',
    mcpServers: {
      'yihetong-contract': {
        command: 'node',
        args: ['${ZCODE_PLUGIN_ROOT}/runtime/mcp/server.mjs'],
        env: {
          YHT_CONTRACT_MODE: 'official',
          YHT_CONTRACT_DATA_DIR: '${ZCODE_PLUGIN_DATA}',
        },
      },
    },
  }))
  const codexManifest = {
    name: 'yihetong-contract',
    version: CONTRACT_PLUGIN_VERSION,
    description: pluginManifest.description,
    author: pluginManifest.author,
    homepage: pluginManifest.homepage,
    keywords: pluginManifest.keywords,
    skills: './skills/',
    mcpServers: './.mcp.json',
    interface: {
      displayName: '一合通电子合同',
      shortDescription: '让 AI 办理普通用户电子合同流程',
      longDescription: '基于 yht-mcp-baseline/v1 统一网关基线，AI 自动检查连接、授权、主体、三闸门与合同状态；人只完成 OAuth/网页绑定、审阅正文、托管页确认发起并本人签署。',
      developerName: 'Yihetong',
      category: 'Productivity',
      capabilities: ['Interactive', 'Write'],
      websiteURL: 'https://esign.yi-types.com',
      defaultPrompt: ['帮我用一合通发起一份合同', '查看我的合同状态', '下载已完成的合同'],
      brandColor: '#1677FF',
    },
  }
  mkdirSync(path.join(packageRoot, '.codex-plugin'), { recursive: true })
  writeFileSync(path.join(packageRoot, '.codex-plugin', 'plugin.json'), canonicalJson(codexManifest))
  writeFileSync(path.join(packageRoot, '.mcp.json'), canonicalJson({
    mcpServers: {
      'yihetong-contract': {
        command: 'node',
        args: ['${PLUGIN_ROOT}/runtime/mcp/server.mjs'],
        env: {
          YHT_CONTRACT_MODE: 'official',
          YHT_CONTRACT_DATA_DIR: '${PLUGIN_DATA}',
        },
      },
    },
  }))
  const files = fileEntries(packageRoot)
  const manifest = {
    schemaVersion: 'yht-contract-ai-plugin/v1',
    mcpBaseline: 'yht-mcp-baseline/v1',
    gatewayTransport: 'streamable-http',
    stdioBridge: true,
    package: 'yihetong-contract',
    version: CONTRACT_PLUGIN_VERSION,
    runtime: { node: '>=20.0.0', transport: 'stdio', upstreamTransport: 'streamable-http' },
    publicCommands: ['yht', 'yhtctl'],
    mcpServer: 'yihetong-contract',
    remoteMcpExample: 'remote-mcp.example.json',
    skills: ['yihetong-contract', 'yihetong-contract-review'],
    licenseNotice: 'LICENSES.md',
    supportMatrix: 'SUPPORT_MATRIX.md',
    workBuddyUat: 'WORKBUDDY_UAT.md',
    files,
  }
  manifest.packageFingerprint = createHash('sha256').update(canonicalJson(files)).digest('hex')
  writeFileSync(path.join(packageRoot, 'MANIFEST.json'), canonicalJson(manifest))
  const packageZip = skipZip ? null : `${packageRoot}.zip`
  const packageZipResult = skipZip ? null : zip(python, packageRoot, packageZip)
  process.stdout.write(canonicalJson({
    status: 'pass',
    packageRoot,
    packageZip,
    packageFingerprint: manifest.packageFingerprint,
    fileCount: files.length,
    packageArchive: packageZipResult,
  }))
}

try {
  main()
} catch (error) {
  const output = error instanceof YhtError
    ? { status: 'fail', code: error.code, message: error.message, details: error.details || [] }
    : { status: 'fail', code: 'UNEXPECTED_ERROR', message: error.message }
  process.stderr.write(canonicalJson(output))
  process.exitCode = error.exitCode || 2
}
