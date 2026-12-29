#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { canonicalJson, parseArgs, readYaml, sha256, YhtError } from '../lib/common.mjs'

const textExtensions = new Set([
  '.conf', '.css', '.csv', '.env', '.html', '.ini', '.js', '.json', '.md', '.mjs',
  '.cer', '.crt', '.key', '.pem', '.properties', '.ps1', '.sh', '.sql', '.svg', '.ts', '.tsx', '.txt', '.vue', '.xml', '.yaml', '.yml',
])

const forbiddenPromptPatterns = [
  /<codex_delegation/i,
  /<codex_internal_context/i,
  /you are (?:chatgpt|codex),? an?/i,
  /assistant to=functions\./i,
  /analysis channel/i,
  /system prompt/i,
]

const secretPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----[\r\n]+[\s\S]+?-----END (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/,
  /\b(?:sk|ghp|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{16,}\b/,
]
const secretAssignmentPattern = /^\s*(?:password|appsecret|api[_-]?key|access[_-]?key[_-]?secret|private[_-]?key)\s*[:=]\s*(.*)$/gim

const machinePathPatterns = [
  /D:\\(?:AgentRuntime|ClaudeCode)\\/i,
  /D:\/(?:AgentRuntime|ClaudeCode)\//i,
  /C:\\Users\\黄鑫\\/i,
  /C:\/Users\/黄鑫\//i,
  /\/mnt\/[a-z]\/(?:AgentRuntime|ClaudeCode|Users\/黄鑫)\//i,
]
const secretAssignmentExtensions = new Set(['.env', '.ini', '.json', '.md', '.properties', '.txt', '.yaml', '.yml'])
const privateMaterialExtensions = new Set(['.key', '.p12', '.pfx', '.jks'])
const forbiddenGenericCustomerDefaults = ['企安签', '富鑫'].map((value) => Buffer.from(value, 'utf8'))

function walk(root, current = root, files = []) {
  for (const name of readdirSync(current)) {
    const full = path.join(current, name)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(root, full, files)
    else if (stat.isFile()) files.push({ full, relative: path.relative(root, full).split(path.sep).join('/'), bytes: stat.size })
  }
  return files
}

function customerValues(profile) {
  return [
    profile.metadata.customerCode,
    profile.brand.companyName,
    profile.miniProgram.appId,
    profile.storage.privateBucket,
    profile.storage.assetsBucket,
    ...Object.values(profile.deployment.endpoints),
  ].filter((value) => typeof value === 'string' && value.length >= 4)
}

function add(findings, pathName, code, severity = 'error') {
  findings.push({ path: pathName, code, severity })
}

function scanPackage(root, kind, exactCustomerValues = []) {
  const findings = []
  const files = walk(root)
  for (const file of files) {
    const lower = file.relative.toLowerCase()
    if (kind === 'generic' && lower.startsWith('deploy/customer-profile/template/certificates/') && !lower.endsWith('readme.md')) {
      add(findings, file.relative, 'GENERIC_PACKAGE_CERTIFICATE_MATERIAL')
    }
    if (kind === 'customer' && (lower.includes('node_modules/') || /(^|\/)generated\/(?:runtime\.env|mysql-client\.cnf)$/i.test(lower))) {
      add(findings, file.relative, 'CUSTOMER_PACKAGE_FORBIDDEN_GENERATED_SECRET_FILE')
    }
    const buffer = readFileSync(file.full)
    const ascii = buffer.toString('utf8')
    for (const pattern of machinePathPatterns) {
      if (pattern.test(ascii) || pattern.test(file.relative)) add(findings, file.relative, 'MACHINE_PATH_LEAK')
    }
    for (const pattern of forbiddenPromptPatterns) {
      if (pattern.test(ascii)) add(findings, file.relative, 'CHAT_OR_AI_PROMPT_FRAGMENT')
    }
    if (kind === 'generic') {
      for (const value of exactCustomerValues) {
        if (buffer.includes(Buffer.from(value, 'utf8'))) add(findings, file.relative, 'CUSTOMER_VALUE_IN_GENERIC_PACKAGE')
      }
      for (const forbidden of forbiddenGenericCustomerDefaults) {
        if (buffer.includes(forbidden)) add(findings, file.relative, 'FORBIDDEN_CUSTOMER_DEFAULT_IN_GENERIC_PACKAGE')
      }
    }
    const extension = path.extname(lower)
    if (kind === 'customer' && (privateMaterialExtensions.has(extension) || /(^|\/)[^/]*private[^/]*\.(?:pem|crt|cer)$/i.test(lower))) {
      add(findings, file.relative, 'CUSTOMER_PACKAGE_PRIVATE_KEY_FILE')
    }
    if (file.bytes <= 10 * 1024 * 1024) {
      for (const pattern of secretPatterns) {
        if (pattern.test(ascii)) add(findings, file.relative, 'PLAINTEXT_SECRET_PATTERN')
      }
    }
    if (textExtensions.has(extension) && file.bytes <= 10 * 1024 * 1024) {
      if (secretAssignmentExtensions.has(extension)) {
        for (const match of ascii.matchAll(secretAssignmentPattern)) {
          const value = String(match[1] || '').trim()
          const allowed = !value
            || /^change[_-]?me$/i.test(value)
            || value === '<redacted>'
            || value.startsWith('<secret:')
            || value.startsWith('secret://')
            || value.startsWith('${')
          if (!allowed && value.length >= 8) add(findings, file.relative, 'PLAINTEXT_SECRET_PATTERN')
        }
      }
    }
  }
  return {
    root: path.resolve(root),
    kind,
    fileCount: files.length,
    packageFingerprint: sha256(files.map((file) => `${file.relative}:${sha256(readFileSync(file.full))}`).sort().join('\n')),
    findings,
  }
}

async function main() {
  const { options } = parseArgs(process.argv.slice(2))
  if (!options.installer || !options.customer || !options.profile) {
    throw new YhtError('Use --installer DIR --customer DIR --profile FILE', { code: 'OPTION_REQUIRED' })
  }
  const profile = readYaml(path.resolve(String(options.profile)))
  const installerRoot = path.resolve(String(options.installer))
  const genericTemplatePath = path.join(installerRoot, 'deploy', 'customer-profile', 'template', 'customer-profile.yaml')
  const genericTemplateValues = existsSync(genericTemplatePath)
    ? new Set(customerValues(readYaml(genericTemplatePath)))
    : new Set()
  const values = customerValues(profile).filter((value) => !genericTemplateValues.has(value))
  const installer = scanPackage(installerRoot, 'generic', values)
  const customer = scanPackage(path.resolve(String(options.customer)), 'customer')
  const findings = [...installer.findings, ...customer.findings]
  process.stdout.write(canonicalJson({
    status: findings.length ? 'fail' : 'pass',
    installer,
    customer,
    findingCount: findings.length,
  }))
  if (findings.length) process.exitCode = 2
}

main().catch((error) => {
  process.stderr.write(canonicalJson({ status: 'fail', code: error.code || 'UNEXPECTED_ERROR', message: error.message }))
  process.exitCode = error.exitCode || 2
})
