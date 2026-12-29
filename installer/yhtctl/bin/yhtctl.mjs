#!/usr/bin/env node

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { createInterface } from 'node:readline/promises'
import {
  atomicWrite,
  canonicalJson,
  cliRoot,
  defaultAuthorityMapPath,
  defaultSchemaPath,
  jsonResult,
  parseArgs,
  readJson,
  sha256Object,
  YhtError,
} from '../lib/common.mjs'
import { driftPlan, materializeAuthority } from '../lib/authority.mjs'
import { buildRequiredConfigurationChecklist, createConfigurationWorkspace, renderRequiredConfigurationChecklist } from '../lib/config-init.mjs'
import { buildDeploymentPreflight } from '../lib/deployment.mjs'
import { queryInstalledDeployRows, install, installationStatus, verifyInstallation, createBackup, rollback } from '../lib/installation.mjs'
import { packageSummary, verifyPackage } from '../lib/package.mjs'
import { prepareDocumentDependencies } from '../lib/prepare.mjs'
import { activationTrustContext, installationAuthorizationContext } from '../lib/installation-authorization.mjs'
import { readRuntimeAuthorization } from '../lib/runtime-authorization.mjs'
import { assertProfileDocuments, validateProfileDocuments } from '../lib/profile.mjs'
import { renderConfiguration } from '../lib/render.mjs'
import {
  collectSecretsForBundle,
  encryptSecretBundle,
  resolveSecrets,
} from '../lib/secrets.mjs'
import { doctorChecks } from '../lib/system.mjs'
import { createInstallerSession, publicInstallerSession, storeInstallerSecrets } from '../lib/installer-session.mjs'
import { bootstrapEnvironmentFromProcess, runInstallerAction } from '../lib/installer-session-runner.mjs'
import { startInstallerServer } from '../lib/installer-server.mjs'
import {
  activateCommercialLicense,
  activationTrustBundleFingerprint,
  activationFileDescriptors,
  applyTrustTransition,
  assertCommercialAuthorization,
  communityAuthorizationStatus,
  createInstanceRequest,
  evaluateCommercialAuthorization,
  generateInstanceIdentity,
  refreshCommercialLease,
} from '../lib/license.mjs'
import { contractHelp, dispatchContractCommand } from '../lib/contract-cli.mjs'
import {
  formatCheckHuman,
  formatCliToken,
  formatDiagnoseHuman,
  formatDoctorHuman,
  formatDriftHuman,
  formatUpgradeHuman,
  redactDisplayText,
  translateYhtError,
} from '../lib/human-format.mjs'
import { runDiagnostics, probeRemoteDiagnostics, evaluateLiveDrift } from '../lib/diagnose.mjs'
import { formatSmsHuman, syncSmsTemplates, verifySmsTemplates } from '../lib/sms.mjs'
import { executeUpgrade, runDeploymentCheck, safeDoctorChecks } from '../lib/upgrade.mjs'

const packageJson = readJson(path.join(cliRoot, 'package.json'))

function help() {
  return `yhtctl ${packageJson.version}

Usage:
  yhtctl doctor [--profile FILE] [--human] [--json]
  yhtctl check [--profile FILE --secrets FILE] [--package-root DIR] [--human] [--json]
  yhtctl drift --profile FILE --secrets FILE [--deploy-db-snapshot FILE] [--human] [--json] [--package-root DIR] [--endpoint URL] [--diagnostics-token-env NAME] [--pf-token-env NAME]
  yhtctl diagnose [--profile FILE --secrets FILE] [--deploy-db-snapshot FILE] [--package-root DIR] [--endpoint URL] [--diagnostics-token-env NAME] [--pf-token-env NAME] [--out FILE] [--human] [--json]
  yhtctl sms verify [--profile FILE --secrets FILE] [--endpoint URL] [--pf-token-env NAME] [--human] [--json]
  yhtctl sms sync --profile FILE --secrets FILE --endpoint URL [--pf-token-env NAME] [--dry-run] [--yes] [--human] [--json]
  yhtctl prepare --package-root DIR [--yes] [--json]
  yhtctl config init --output DIR [--answers FILE | --interactive | command options]
  yhtctl config checklist --profile FILE --secrets FILE [--out FILE] [--json]
  yhtctl config validate --profile FILE --secrets FILE [--json]
  yhtctl config plan --profile FILE --secrets FILE [--deploy-db-snapshot FILE] [--json]
  yhtctl config drift --profile FILE --secrets FILE [--deploy-db-snapshot FILE] [--human] [--json] [--package-root DIR] [--endpoint URL] [--diagnostics-token-env NAME] [--pf-token-env NAME]
  yhtctl config render --profile FILE --secrets FILE [--secrets-bundle FILE] [--output DIR]
  yhtctl config update --profile FILE --secrets FILE --package-root DIR --yes
  yhtctl config secrets pack --secrets FILE --out FILE
  yhtctl deployment preflight --profile FILE --secrets FILE --asset-manifest FILE [--target-snapshot FILE] [--deploy-db-snapshot FILE] [--database-schema-snapshot FILE] [--database-manifest FILE] [--runtime-assets-snapshot FILE] [--out FILE]
  yhtctl instance create --activation-dir DIR [--profile FILE --secrets FILE] [--instance-id UUID]
  yhtctl instance request --profile FILE --secrets FILE --package-root DIR --activation-dir DIR --out FILE
  yhtctl license activate --profile FILE --secrets FILE --package-root DIR --activation-dir DIR --license FILE [--trust-bundle FILE] [--lease FILE]
  yhtctl license status --profile FILE --secrets FILE --package-root DIR --activation-dir DIR
  yhtctl license refresh --profile FILE --secrets FILE --package-root DIR --activation-dir DIR
  yhtctl license trust-update --current-trust-bundle FILE --transition FILE [--out FILE]
  yhtctl install --profile FILE --secrets FILE --package-root DIR [--activation-dir DIR] [--yes]
  yhtctl upgrade --profile FILE --secrets FILE --package-root DIR [--legacy-v2-adopt] [--dry-run] [--yes] [--human] [--json]
  yhtctl status --profile FILE --secrets FILE [--json]
  yhtctl verify --profile FILE --secrets FILE [--json]
  yhtctl evidence --profile FILE --secrets FILE [--json]
  yhtctl backup --profile FILE --secrets FILE [--reason TEXT] [--json]
  yhtctl rollback --profile FILE --secrets FILE (--receipt FILE | --database-manifest FILE) --yes
  yhtctl session create --mode quick|custom [--answers FILE] [--state-root DIR]
  yhtctl session show --id UUID [--state-root DIR]
  yhtctl session action --id UUID --action NAME [--dry-run] [--state-root DIR]
  yhtctl session secrets-from-env --id UUID --refs FILE [--state-root DIR]
  yhtctl session serve [--port PORT] [--no-open] [--state-root DIR]
  yhtctl version [--package-root DIR] [--json]
  yhtctl manifest --package-root DIR [--verify] [--json]
  yhtctl contract help

Customer secrets are referenced by secrets.refs.yaml. Commands never print secret values.
Pass --profile FILE --secrets FILE to \`yhtctl instance create\` to automatically reuse commercialAuthorization.instanceId and prevent INSTANCE_PROFILE_MISMATCH.

${contractHelp()}
`
}

function requireOption(options, key) {
  const value = options[key]
  if (!value || value === true) throw new YhtError(`Missing required option: --${key}`, { code: 'OPTION_REQUIRED' })
  return path.resolve(String(value))
}

function installerRootOption(options) {
  const value = options['package-root'] || process.env.YHT_INSTALLER_ROOT
  if (!value || value === true) {
    throw new YhtError('Missing installer root; use --package-root or YHT_INSTALLER_ROOT', { code: 'PACKAGE_ROOT_REQUIRED' })
  }
  return path.resolve(String(value))
}

function activationDirOption(options) {
  const value = options['activation-dir'] || process.env.YHT_ACTIVATION_DIR
  if (!value || value === true) {
    throw new YhtError('Missing activation directory; use --activation-dir or YHT_ACTIVATION_DIR', { code: 'ACTIVATION_DIR_REQUIRED' })
  }
  return path.resolve(String(value))
}

function profileOptions(options) {
  return {
    profilePath: requireOption(options, 'profile'),
    secretsPath: requireOption(options, 'secrets'),
    schemaPath: options.schema ? path.resolve(String(options.schema)) : defaultSchemaPath,
  }
}

function placeholderSecrets(refs) {
  return Object.fromEntries(Object.keys(refs.refs || {}).map((id) => [id, `<secret:${id}>`]))
}

function readDeploySnapshot(filePath) {
  if (!filePath) return []
  const document = readJson(path.resolve(String(filePath)))
  if (Array.isArray(document)) return document
  if (Array.isArray(document.rows)) return document.rows
  throw new YhtError('Deploy DB snapshot must be an array or contain rows[]', { code: 'DEPLOY_DB_SNAPSHOT_INVALID' })
}

function readOptionalJson(filePath) {
  return filePath ? readJson(path.resolve(String(filePath))) : null
}

function deploymentPreflightImplementationFingerprint() {
  const files = ['bin/yhtctl.mjs', 'lib/deployment.mjs', 'lib/authority.mjs', 'lib/profile.mjs']
  return sha256Object(Object.fromEntries(files.map((relative) => [relative, readFileSync(path.join(cliRoot, relative), 'utf8')])))
}

function deploymentPreflightProfile(options) {
  const result = validateProfileDocuments(options)
  const classifiedByPreflight = new Set([
    'PRODUCTION_PLACEHOLDER_FORBIDDEN',
    'DEFAULT_WORKBENCH_PROFILE_FORBIDDEN',
    'UNCONFIRMED_WORKBENCH_PROFILE_FORBIDDEN',
  ])
  const blockingErrors = result.errors.filter((error) => !classifiedByPreflight.has(error.code))
  if (blockingErrors.length) {
    throw new YhtError('Customer deployment profile validation failed', {
      code: 'PROFILE_INVALID',
      details: blockingErrors,
    })
  }
  return result
}

function makePlan({ profileResult, secrets, mapPath, deployRows }) {
  const authority = materializeAuthority({
    profile: profileResult.profile,
    secrets,
    mapPath,
    profileRoot: path.dirname(profileResult.profilePath),
  })
  const drift = driftPlan({
    deployRows,
    authority,
    compatibilityMode: profileResult.profile.security.sensitiveDbCompatibilityMode,
  })
  const plan = {
    apiVersion: 'yht.io/v1',
    kind: 'ConfigurationPlan',
    status: drift.status,
    profileFingerprint: profileResult.profileFingerprint,
    authorityFingerprint: authority.authorityFingerprint,
    providerScope: ['aliyun-oss'],
    sensitiveDbCompatibilityMode: profileResult.profile.security.sensitiveDbCompatibilityMode,
    priorities: Object.fromEntries(['P0', 'P1', 'P2', 'P3'].map((priority) => [priority, authority.records.filter((record) => record.priority === priority).length])),
    authorities: Object.fromEntries(authority.map.authorityValues.map((name) => [name, authority.records.filter((record) => record.authority === name).length])),
    drift,
  }
  plan.planDigest = sha256Object(plan)
  return { plan, authority, drift }
}

async function loadResolved(options, { allowPrompt = false } = {}) {
  const input = profileOptions(options)
  const profileResult = assertProfileDocuments(input)
  const secretResult = await resolveSecrets({
    refsPath: input.secretsPath,
    profile: profileResult.profile,
    bundlePath: options['secrets-bundle'] ? path.resolve(String(options['secrets-bundle'])) : null,
    passphrase: process.env.YHT_SECRETS_PASSPHRASE,
    allowPrompt,
  })
  return { input, profileResult, secretResult }
}

function rootPrefix(options) {
  return options.root ? path.resolve(String(options.root)) : path.parse(process.cwd()).root
}

function evaluateAuthorizationSafe(options) {
  try {
    return evaluateCommercialAuthorization(options)
  } catch (error) {
    return {
      state: 'restricted',
      reason: error.code || 'authorization_verification_failed',
      details: Array.isArray(error.details) ? error.details : [],
    }
  }
}

async function commandDoctor(options) {
  let profile
  if (options.profile) {
    profile = validateProfileDocuments({
      profilePath: path.resolve(String(options.profile)),
      secretsPath: options.secrets ? path.resolve(String(options.secrets)) : undefined,
      schemaPath: options.schema ? path.resolve(String(options.schema)) : defaultSchemaPath,
    }).profile
  }
  const result = safeDoctorChecks(profile)
  if (options.human && !options.json) {
    process.stdout.write(`${formatDoctorHuman(result)}\n`)
  } else {
    process.stdout.write(jsonResult(result))
  }
  if (result.status !== 'pass') process.exitCode = 2
}

async function commandCheck(options) {
  const profilePath = options.profile !== undefined ? requireOption(options, 'profile') : null
  const secretsPath = options.secrets !== undefined ? requireOption(options, 'secrets') : null
  const packageRoot = options['package-root'] !== undefined ? requireOption(options, 'package-root') : null
  const result = runDeploymentCheck({
    profilePath,
    secretsPath,
    packageRoot,
    schemaPath: options.schema ? path.resolve(String(options.schema)) : defaultSchemaPath,
    skipHost: Boolean(options['skip-host']),
    strictHost: Boolean(options['strict-host']),
  })
  if (options.human && !options.json) {
    process.stdout.write(`${formatCheckHuman(result)}\n`)
  } else {
    process.stdout.write(jsonResult(result))
  }
  if (result.status !== 'pass') process.exitCode = 3
}

async function commandDiagnose(options) {
  if (options['diagnostics-token'] !== undefined || options['pf-token'] !== undefined) {
    throw new YhtError(
      'Raw secret CLI flags (--diagnostics-token, --pf-token) are forbidden; pass environment variable names via --diagnostics-token-env or --pf-token-env',
      { code: 'DIAGNOSE_TOKEN_CLI_FORBIDDEN' },
    )
  }
  for (const flag of ['profile', 'secrets', 'deploy-db-snapshot', 'package-root', 'endpoint', 'diagnostics-token-env', 'pf-token-env', 'out', 'schema', 'authority-map']) {
    if (options[flag] === true || (options[flag] !== undefined && flag !== 'endpoint' && !String(options[flag]).trim())) {
      throw new YhtError(`Missing required value for option: --${flag}`, { code: 'OPTION_REQUIRED' })
    }
  }
  const bundle = await runDiagnostics({
    profilePath: options.profile !== undefined ? requireOption(options, 'profile') : null,
    secretsPath: options.secrets !== undefined ? requireOption(options, 'secrets') : null,
    deployDbSnapshotPath: options['deploy-db-snapshot'] !== undefined ? path.resolve(String(options['deploy-db-snapshot'])) : null,
    packageRoot: options['package-root'] !== undefined ? requireOption(options, 'package-root') : null,
    schemaPath: options.schema ? path.resolve(String(options.schema)) : defaultSchemaPath,
    authorityMapPath: options['authority-map'] ? path.resolve(String(options['authority-map'])) : defaultAuthorityMapPath,
    endpoint: options.endpoint !== undefined ? String(options.endpoint) : null,
    diagnosticsTokenEnv: options['diagnostics-token-env'] !== undefined ? String(options['diagnostics-token-env']) : undefined,
    pfTokenEnv: options['pf-token-env'] !== undefined ? String(options['pf-token-env']) : undefined,
    outPath: options.out !== undefined ? path.resolve(String(options.out)) : null,
    skipHost: Boolean(options['skip-host']),
    strictHost: Boolean(options['strict-host']),
  })
  if (options.human && !options.json) {
    process.stdout.write(`${formatDiagnoseHuman(bundle)}\n`)
  } else {
    process.stdout.write(jsonResult(bundle))
  }
  if (bundle.status === 'fail') process.exitCode = 3
}

async function commandUpgrade(options) {
  const input = profileOptions(options)
  const packageRoot = installerRootOption(options)
  const result = await executeUpgrade({
    profilePath: input.profilePath,
    secretsPath: input.secretsPath,
    schemaPath: input.schemaPath,
    packageRoot,
    legacyV2Adopt: Boolean(options['legacy-v2-adopt']),
    dryRun: Boolean(options['dry-run']),
    yes: Boolean(options.yes),
    reason: options.reason ? String(options.reason) : undefined,
    rootPrefix: options['root-prefix'] ? path.resolve(String(options['root-prefix'])) : rootPrefix(options),
    secretsBundlePath: options['secrets-bundle'] ? path.resolve(String(options['secrets-bundle'])) : null,
    passphrase: process.env.YHT_SECRETS_PASSPHRASE,
    allowPrompt: Boolean(options.interactive),
    skipRuntime: Boolean(options['skip-runtime']),
  })
  if (options.human && !options.json) {
    process.stdout.write(`${formatUpgradeHuman(result)}\n`)
  } else {
    process.stdout.write(jsonResult(result))
  }
}

async function commandPrepare(options) {
  const result = prepareDocumentDependencies({
    packageRoot: installerRootOption(options),
    install: Boolean(options.yes),
  })
  process.stdout.write(jsonResult(result))
}

function optionAnswer(options, key, answerKey = key.replace(/-([a-z])/g, (_match, char) => char.toUpperCase())) {
  return options[key] === true ? undefined : options[key] ?? options[answerKey]
}

async function configurationInitAnswers(options) {
  const fromFile = options.answers ? readJson(path.resolve(String(options.answers))) : {}
  const answers = {
    ...fromFile,
    customerCode: optionAnswer(options, 'customer-code') ?? fromFile.customerCode,
    projectName: optionAnswer(options, 'project-name') ?? fromFile.projectName,
    companyName: optionAnswer(options, 'company-name') ?? fromFile.companyName,
    baseDomain: optionAnswer(options, 'base-domain') ?? fromFile.baseDomain,
    environment: optionAnswer(options, 'environment') ?? fromFile.environment,
    installProfile: optionAnswer(options, 'install-profile') ?? fromFile.installProfile,
    owner: optionAnswer(options, 'owner') ?? fromFile.owner,
    provider: optionAnswer(options, 'provider') ?? fromFile.provider,
    region: optionAnswer(options, 'region') ?? fromFile.region,
    instanceId: optionAnswer(options, 'instance-id') ?? fromFile.instanceId,
    workbenchProfile: optionAnswer(options, 'workbench-profile') ?? fromFile.workbenchProfile,
    targetId: optionAnswer(options, 'target-id') ?? fromFile.targetId,
    storageRegion: optionAnswer(options, 'storage-region') ?? fromFile.storageRegion,
    privateBucket: optionAnswer(options, 'private-bucket') ?? fromFile.privateBucket,
    assetsBucket: optionAnswer(options, 'assets-bucket') ?? fromFile.assetsBucket,
    storageCredentialMode: optionAnswer(options, 'storage-credential-mode') ?? fromFile.storageCredentialMode,
    ramRoleName: optionAnswer(options, 'ram-role-name') ?? fromFile.ramRoleName,
    controlPlaneUrl: optionAnswer(options, 'control-plane-url') ?? fromFile.controlPlaneUrl,
    miniAppId: optionAnswer(options, 'mini-app-id') ?? fromFile.miniAppId,
    miniProgramEnabled: options['mini-program-enabled'] ?? fromFile.miniProgramEnabled,
  }
  if (!options.interactive) return answers
  const prompt = createInterface({ input: process.stdin, output: process.stderr })
  const lineIterator = prompt[Symbol.asyncIterator]()
  try {
    process.stderr.write('请按提示输入本次交付的非涉密基础信息（直接回车使用方括号内默认值；密码与密钥不会在此收集）：\n')
    const ask = async (key, label, fallback = '') => {
      if (answers[key] !== undefined && answers[key] !== '') return
      process.stderr.write(`${label}${fallback ? ` [默认: ${fallback}]` : ''}: `)
      const next = await lineIterator.next()
      const reply = next.done ? '' : String(next.value ?? '')
      answers[key] = reply.trim() || fallback
    }
    await ask('customerCode', '客户唯一标识（小写字母/数字/短横线，如 acme-sign）')
    await ask('projectName', '对外产品名称（显示在官网与后台标题）', '一合通')
    await ask('companyName', '运营企业主体全称（用于隐私协议与版权落款）')
    await ask('baseDomain', '客户主域名（纯域名，不带 https:// 和 /api，如 sign.example.com）')
    await ask('environment', '部署环境类型（staging=测试预发 / production=正式生产）', 'staging')
    await ask('installProfile', '安装版本类型（community=社区体验版 / commercial=商业正式版）', 'community')
    await ask('owner', '第三方平台待办负责人标识（如 delivery-owner）', 'delivery-owner')
    if (answers.environment === 'production') {
      for (const [key, label] of [
        ['provider', '服务器主机类型（generic-linux=通用Linux / aliyun-ecs=阿里云ECS）'],
        ['region', '服务器所在地域或机房编码（如 cn-hangzhou）'],
        ['instanceId', '服务器实例 ID（如 ecs-prod-01）'],
        ['targetId', '部署目标环境标识（如 acme-prod）'],
        ['storageRegion', '阿里云 OSS 所属地域（如 oss-cn-hangzhou）'],
        ['privateBucket', 'OSS 合同私有文件桶名称（与公开桶严格分开）'],
        ['assetsBucket', 'OSS 公开图片素材桶名称（与私有桶严格分开）'],
        ['storageCredentialMode', 'OSS 访问凭据方式（secret-ref=受保护密钥引用 / ram-role=ECS实例RAM角色）'],
      ]) await ask(key, label)
      if (answers.storageCredentialMode === 'ram-role') await ask('ramRoleName', '阿里云 ECS 实例 RAM 角色名称')
      if (answers.installProfile === 'commercial') await ask('controlPlaneUrl', '商业授权控制面地址（HTTPS URL）')
    }
    return answers
  } finally {
    prompt.close()
  }
}

async function commandConfigInit(options) {
  const outputDir = requireOption(options, 'output')
  const answers = await configurationInitAnswers(options)
  const result = createConfigurationWorkspace({
    outputDir,
    answers,
    packageRoot: options['package-root'] ? path.resolve(String(options['package-root'])) : process.env.YHT_INSTALLER_ROOT,
  })
  process.stdout.write(jsonResult(result))
}

async function commandValidate(options) {
  const result = validateProfileDocuments(profileOptions(options))
  const output = {
    status: result.valid ? 'pass' : 'fail',
    profileFingerprint: result.profileFingerprint,
    schema: defaultSchemaPath,
    providerScope: result.profile?.storage?.provider ? [result.profile.storage.provider] : [],
    errors: result.errors,
  }
  process.stdout.write(jsonResult(output))
  if (!result.valid) process.exitCode = 2
}

async function commandChecklist(options) {
  const result = validateProfileDocuments(profileOptions(options))
  const checklist = buildRequiredConfigurationChecklist(result.profile, result.refs, { validationErrors: result.errors })
  const markdown = renderRequiredConfigurationChecklist(checklist)
  const outputPath = options.out ? path.resolve(String(options.out)) : null
  if (outputPath) atomicWrite(outputPath, markdown, 0o640)
  if (options.json) {
    process.stdout.write(jsonResult({
      status: result.valid ? checklist.status : 'needs_input',
      profileFingerprint: result.profileFingerprint,
      validationErrors: result.errors,
      output: outputPath,
      checklist,
    }))
  } else {
    process.stdout.write(markdown)
  }
  if (!result.valid) process.exitCode = 2
}

async function commandPlan(options) {
  const input = profileOptions(options)
  const profileResult = assertProfileDocuments(input)
  const secrets = placeholderSecrets(profileResult.refs)
  const deployRows = readDeploySnapshot(options['deploy-db-snapshot'])
  const { plan } = makePlan({
    profileResult,
    secrets,
    mapPath: options['authority-map'] ? path.resolve(String(options['authority-map'])) : defaultAuthorityMapPath,
    deployRows,
  })
  process.stdout.write(jsonResult(plan))
  if (plan.status === 'blocked') process.exitCode = 3
}

async function commandDrift(options) {
  for (const flag of [
    'profile',
    'secrets',
    'deploy-db-snapshot',
    'package-root',
    'endpoint',
    'diagnostics-token-env',
    'pf-token-env',
    'authority-map',
    'schema',
  ]) {
    if (options[flag] === true || (options[flag] !== undefined && flag !== 'endpoint' && !String(options[flag]).trim())) {
      throw new YhtError(`Missing required value for option: --${flag}`, { code: 'OPTION_REQUIRED' })
    }
  }

  const endpointProvided = options.endpoint !== undefined && options.endpoint !== null
  const hasRawTokenFlags = options['diagnostics-token'] !== undefined || options['pf-token'] !== undefined
  if (hasRawTokenFlags) {
    await probeRemoteDiagnostics({
      endpoint: endpointProvided ? String(options.endpoint) : '',
      diagnosticsTokenEnv: options['diagnostics-token-env'] !== undefined ? String(options['diagnostics-token-env']) : undefined,
      pfTokenEnv: options['pf-token-env'] !== undefined ? String(options['pf-token-env']) : undefined,
      rawDiagnosticsToken: options['diagnostics-token'],
      rawPfToken: options['pf-token'],
    })
  }

  const hasProfileInput = options.profile !== undefined || options.secrets !== undefined
  const rawSnapshot = options['deploy-db-snapshot']
  const snapshotProvided = Boolean(rawSnapshot)
  const packageRoot = options['package-root'] !== undefined
    ? path.resolve(String(options['package-root']))
    : null

  let profileResult = null
  let drift = null
  if (hasProfileInput || snapshotProvided || !endpointProvided) {
    const input = profileOptions(options)
    profileResult = assertProfileDocuments(input)
    const secrets = placeholderSecrets(profileResult.refs)
    const deployRows = readDeploySnapshot(rawSnapshot)
    drift = makePlan({
      profileResult,
      secrets,
      mapPath: options['authority-map'] ? path.resolve(String(options['authority-map'])) : defaultAuthorityMapPath,
      deployRows,
    }).drift
  }

  let remoteDiagnostics = null
  let liveResult = null
  if (endpointProvided) {
    remoteDiagnostics = await probeRemoteDiagnostics({
      endpoint: String(options.endpoint),
      diagnosticsTokenEnv: options['diagnostics-token-env'] !== undefined ? String(options['diagnostics-token-env']) : undefined,
      pfTokenEnv: options['pf-token-env'] !== undefined ? String(options['pf-token-env']) : undefined,
      rawDiagnosticsToken: options['diagnostics-token'],
      rawPfToken: options['pf-token'],
    })
    liveResult = evaluateLiveDrift({
      remoteDiagnostics,
      packageRoot,
    })
  }

  const staticFindings = drift ? drift.findings : []
  const liveFindings = liveResult ? liveResult.findings : []
  const findings = [...staticFindings, ...liveFindings]
  const errorCount = findings.filter((item) => item.severity === 'error').length
  const warningCount = findings.filter((item) => item.severity === 'warning').length
  const infoCount = findings.filter((item) => item.severity === 'info').length

  const status = liveResult
    ? (errorCount > 0 ? 'blocked' : (warningCount > 0 ? 'warning' : 'clean'))
    : drift.status

  const counts = {
    total: findings.length,
    error: errorCount,
    warning: warningCount,
    info: infoCount,
    sensitiveBlocked: staticFindings.filter((item) => item.code === 'SENSITIVE_DB_OVERRIDE_BLOCKED').length,
    sensitiveCompatibility: staticFindings.filter((item) => item.code === 'SENSITIVE_DB_OVERRIDE_COMPATIBILITY').length,
    deployDbOverrides: staticFindings.filter((item) => item.code === 'DEPLOY_DB_OVERRIDES_PROFILE').length,
    unknownOverrides: staticFindings.filter((item) => item.code === 'UNKNOWN_DB_OVERRIDE').length,
    profileFallbackToEnv: staticFindings.filter((item) => item.code === 'PROFILE_FALLBACK_TO_ENV').length,
    liveFindings: liveFindings.length,
    runtimePendingApply: liveFindings.filter((item) => item.code === 'RUNTIME_PENDING_APPLY').length,
    liveDbOverrideShadowsEnv: liveFindings.filter((item) => item.code === 'LIVE_DB_OVERRIDE_SHADOWS_ENV').length,
    liveLegacySensitiveDbRow: liveFindings.filter((item) => item.code === 'LIVE_LEGACY_SENSITIVE_DB_ROW').length,
    smsCacheOutOfSync: liveFindings.filter((item) => item.code === 'SMS_CACHE_OUT_OF_SYNC').length,
    wxpayModeInconsistent: liveFindings.filter((item) => item.code === 'WXPAY_MODE_INCONSISTENT').length,
    artifactJarDrift: liveFindings.filter((item) => item.code === 'ARTIFACT_JAR_DRIFT').length,
  }

  const profileCli = profileResult ? formatCliToken(profileResult.profilePath) : null
  const secretsCli = profileResult ? formatCliToken(profileResult.secretsPath) : null
  const profileArgs = profileCli && secretsCli ? ` --profile ${profileCli} --secrets ${secretsCli}` : ''
  const snapshotCli = snapshotProvided ? ` --deploy-db-snapshot ${formatCliToken(path.resolve(String(rawSnapshot)))}` : ''
  const pkgCli = packageRoot ? ` --package-root ${formatCliToken(packageRoot)}` : ''
  const endpointCli = remoteDiagnostics?.endpoint ? ` --endpoint ${formatCliToken(remoteDiagnostics.endpoint)}` : ''
  const nextCommands = []
  if (status === 'blocked') {
    if (liveFindings.some((item) => item.code === 'ARTIFACT_JAR_DRIFT')) {
      nextCommands.push({
        label: '核对线上 esign.jar 与目标安装包制品哈希不一致问题，必要时执行受控升级',
        command: `yhtctl upgrade${profileArgs}${pkgCli} --dry-run --human`.trim(),
      })
    }
    if (liveFindings.some((item) => item.code === 'WXPAY_MODE_INCONSISTENT')) {
      nextCommands.push({
        label: '核对微信支付平台证书/公钥模式配置并在修复后重新检测',
        command: `yhtctl check${profileArgs}${pkgCli} --human`.trim(),
      })
    }
    nextCommands.push({
      label: '清理或修复以上阻断项后重新核查漂移',
      command: `yhtctl drift${profileArgs}${snapshotCli}${pkgCli}${endpointCli} --human`,
    })
  } else {
    if (liveFindings.some((item) => item.code === 'SMS_CACHE_OUT_OF_SYNC')) {
      nextCommands.push({
        label: '刷新线上短信模板 Redis 缓存',
        command: `yhtctl sms sync${profileArgs}${endpointCli || ' --endpoint https://<api-domain>'} --yes --human`,
      })
    }
    if (!snapshotProvided && profileArgs) {
      nextCommands.push({
        label: '如需比对线上数据库 system_deploy_config 实际值与本地配置，请传入快照重新检测',
        command: `yhtctl drift${profileArgs} --deploy-db-snapshot <deploy-db-snapshot.json> --human`,
      })
    } else if (counts.warning > 0 && profileArgs) {
      nextCommands.push({
        label: '核对管理后台改写或兼容项后，可执行配置预览或重新渲染',
        command: `yhtctl config render${profileArgs}`,
      })
    }
  }
  if (profileArgs) {
    nextCommands.push({
      label: '执行交付前综合总检',
      command: `yhtctl check${profileArgs}${pkgCli} --human`,
    })
  }

  const report = {
    apiVersion: 'yht.io/v1',
    kind: 'ConfigurationDriftReport',
    status,
    customerCode: profileResult?.profile?.metadata?.customerCode || null,
    environment: profileResult?.profile?.metadata?.environment || null,
    snapshotProvided,
    compatibilityMode: drift
      ? drift.compatibilityMode
      : Boolean(remoteDiagnostics?.configAuthority?.sensitiveDbCompatibilityMode),
    rowsChecked: drift ? drift.rowsChecked : 0,
    live: liveResult ? {
      endpoint: remoteDiagnostics.endpoint,
      status: liveResult.status,
      expectedJarSha256: liveResult.expectedJarSha256,
      liveJarSha256: liveResult.liveJarSha256,
      productVersion: remoteDiagnostics.runtime?.productVersion || null,
      pendingApplyCount: remoteDiagnostics.configAuthority?.pendingApplyCount ?? null,
      findings: liveResult.findings,
    } : null,
    counts,
    findings,
    nextCommands,
  }
  if (options.human && !options.json) {
    process.stdout.write(`${formatDriftHuman(report)}\n`)
  } else {
    process.stdout.write(jsonResult(report))
  }
  if (status === 'blocked') process.exitCode = 3
}

async function commandSms(subcommand, options) {
  for (const flag of ['profile', 'secrets', 'endpoint', 'pf-token-env', 'schema']) {
    if (options[flag] === true || (options[flag] !== undefined && flag !== 'endpoint' && !String(options[flag]).trim())) {
      throw new YhtError(`Missing required value for option: --${flag}`, { code: 'OPTION_REQUIRED' })
    }
  }
  const hasProfile = options.profile !== undefined
  const hasSecrets = options.secrets !== undefined
  if (hasProfile !== hasSecrets) {
    throw new YhtError(`Missing required option: --${hasProfile ? 'secrets' : 'profile'}`, { code: 'OPTION_REQUIRED' })
  }
  const rawPfToken = options['pf-token'] !== undefined
    ? (options['pf-token'] === true ? '<cli-flag>' : (String(options['pf-token']) || '<empty-cli-flag>'))
    : undefined
  const shared = {
    profilePath: hasProfile ? requireOption(options, 'profile') : undefined,
    secretsPath: hasSecrets ? requireOption(options, 'secrets') : undefined,
    schemaPath: options.schema ? path.resolve(String(options.schema)) : defaultSchemaPath,
    endpoint: options.endpoint !== undefined ? String(options.endpoint) : undefined,
    pfTokenEnv: options['pf-token-env'] !== undefined ? String(options['pf-token-env']) : undefined,
    rawPfToken,
  }
  const receipt = subcommand === 'sync'
    ? await syncSmsTemplates({
        ...shared,
        dryRun: Boolean(options['dry-run']),
        yes: Boolean(options.yes),
      })
    : await verifySmsTemplates(shared)
  if (options.human && !options.json) {
    process.stdout.write(`${formatSmsHuman(receipt)}\n`)
  } else {
    process.stdout.write(jsonResult(receipt))
  }
  if (receipt?.status === 'fail') process.exitCode = 3
}

async function commandDeploymentPreflight(options) {
  const input = profileOptions(options)
  const profileResult = deploymentPreflightProfile(input)
  const secrets = placeholderSecrets(profileResult.refs)
  const deployRows = readDeploySnapshot(options['deploy-db-snapshot'])
  const { plan } = buildDeploymentPreflight({
    profileResult,
    secrets,
    deployRows,
    deploySnapshotProvided: Boolean(options['deploy-db-snapshot']),
    targetSnapshot: readOptionalJson(options['target-snapshot']),
    databaseSchemaSnapshot: readOptionalJson(options['database-schema-snapshot']),
    runtimeAssetsSnapshot: readOptionalJson(options['runtime-assets-snapshot']),
    databaseManifestPath: options['database-manifest'] ? path.resolve(String(options['database-manifest'])) : undefined,
    assetManifestPath: requireOption(options, 'asset-manifest'),
    authorityMapPath: options['authority-map'] ? path.resolve(String(options['authority-map'])) : defaultAuthorityMapPath,
    toolVersion: packageJson.version,
    toolImplementationFingerprint: deploymentPreflightImplementationFingerprint(),
  })
  if (options.out) atomicWrite(path.resolve(String(options.out)), canonicalJson(plan), 0o640)
  process.stdout.write(jsonResult(plan))
  if (plan.status === 'blocked') process.exitCode = 3
}

async function renderResolved(options, { outputDir, authorizationFiles = {}, additionalEnvironment = {} } = {}) {
  const { profileResult, secretResult } = await loadResolved(options, { allowPrompt: Boolean(options.interactive) })
  const deployRows = readDeploySnapshot(options['deploy-db-snapshot'])
  const { authority, drift } = makePlan({
    profileResult,
    secrets: secretResult.values,
    mapPath: options['authority-map'] ? path.resolve(String(options['authority-map'])) : defaultAuthorityMapPath,
    deployRows,
  })
  if (drift.status === 'blocked') {
    throw new YhtError('Configuration render is blocked by deployment database drift', {
      code: 'CONFIG_DRIFT_BLOCKED',
      details: drift.findings,
    })
  }
  const target = outputDir || (options.output
    ? path.resolve(String(options.output))
    : path.join(path.dirname(profileResult.profilePath), 'generated'))
  const rendered = renderConfiguration({
    profile: profileResult.profile,
    authority,
    outputDir: target,
    sourceRoot: options['package-root']
      ? path.resolve(String(options['package-root']))
      : (process.env.YHT_INSTALLER_ROOT ? path.resolve(process.env.YHT_INSTALLER_ROOT) : undefined),
    drift,
    authorizationFiles,
    additionalEnvironment,
  })
  return { profileResult, secretResult, authority, drift, rendered }
}

async function commandRender(options) {
  const { rendered } = await renderResolved(options)
  process.stdout.write(jsonResult({
    status: 'pass',
    outputDir: rendered.outputDir,
    planDigest: rendered.plan.planDigest,
    files: rendered.manifestEntries.map((item) => ({ path: item.path, sha256: item.sha256, sensitive: item.sensitive })),
  }))
}

async function commandInstall(options, allowUpdate = false) {
  if (!options.yes) throw new YhtError(`${allowUpdate ? 'Config update' : 'Install'} requires --yes after reviewing config plan`, { code: 'CONFIRMATION_REQUIRED' })
  const packageRoot = installerRootOption(options)
  const packageCheck = verifyPackage(packageRoot)
  const profileInput = profileOptions(options)
  const authorizationProfile = assertProfileDocuments(profileInput)
  const installAuthorization = installationAuthorizationContext({
      profile: authorizationProfile.profile,
      profileFingerprint: authorizationProfile.profileFingerprint,
      version: packageCheck.version,
      installerManifestFingerprint: packageCheck.manifestFingerprint,
      activationDir: options['activation-dir'] ? activationDirOption(options) : null,
      installedActivationDir: path.join(rootPrefix(options), authorizationProfile.profile.deployment.paths.configRoot, 'commercial'),
    })
  const authorization = installAuthorization.authorization
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'yhtctl-render-'))
  try {
    const context = await renderResolved(options, {
      outputDir: tempDir,
      authorizationFiles: {
        ...installAuthorization.files,
        'customer-profile.yaml': { content: readFileSync(profileInput.profilePath, 'utf8'), mode: 0o640, sensitive: false },
        'secrets.refs.yaml': { content: readFileSync(profileInput.secretsPath, 'utf8'), mode: 0o640, sensitive: false },
      },
      additionalEnvironment: {
        WX_PAY_ENABLED: String(authorizationProfile.profile.capabilities.payment.enabled),
        ...bootstrapEnvironmentFromProcess(process.env),
        ...installAuthorization.environment,
      },
    })
    const deployRows = allowUpdate
      ? queryInstalledDeployRows({ profile: context.profileResult.profile, rootPrefix: rootPrefix(options) })
      : []
    if (allowUpdate && deployRows.length) {
      const checked = driftPlan({
        deployRows,
        authority: context.authority,
        compatibilityMode: context.profileResult.profile.security.sensitiveDbCompatibilityMode,
      })
      if (checked.status === 'blocked') {
        throw new YhtError('Config update is blocked by sensitive deployment database drift', {
          code: 'CONFIG_DRIFT_BLOCKED',
          details: checked.findings,
        })
      }
    }
    const result = await install({
      profile: context.profileResult.profile,
      profilePath: context.profileResult.profilePath,
      profileFingerprint: context.profileResult.profileFingerprint,
      secrets: context.secretResult.values,
      authority: context.authority,
      renderDir: tempDir,
      packageRoot,
      rootPrefix: rootPrefix(options),
      allowUpdate,
      skipRuntime: Boolean(options['skip-runtime']),
    })
    process.stdout.write(jsonResult({
      status: result.status,
      receiptPath: result.receiptPath,
      profileFingerprint: result.state.profileFingerprint,
      version: result.state.version,
      idempotentConvergence: result.receipt.idempotentConvergence,
      controlledUpdate: result.receipt.controlledUpdate,
      rollbackReceipt: result.state.rollbackReceipt,
      rollbackSnapshotDigest: result.receipt.rollbackSnapshotDigest,
      databaseRollbackPoint: result.state.databaseRollbackPoint,
      authorization,
    }))
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

async function commandStatus(options, verify = false) {
  const input = profileOptions(options)
  const profileResult = assertProfileDocuments(input)
  const result = verify
    ? verifyInstallation({ profile: profileResult.profile, profileFingerprint: profileResult.profileFingerprint, rootPrefix: rootPrefix(options), skipRuntime: Boolean(options['skip-runtime']) })
    : installationStatus({ profile: profileResult.profile, profileFingerprint: profileResult.profileFingerprint, rootPrefix: rootPrefix(options), skipRuntime: Boolean(options['skip-runtime']) })
  if (result.state) {
    const community = profileResult.profile.installProfile === 'community'
    const localAuthorization = community
      ? communityAuthorizationStatus()
      : evaluateAuthorizationSafe({
        profile: profileResult.profile,
        profileFingerprint: profileResult.profileFingerprint,
        version: result.state.version,
        installerManifestFingerprint: result.state.packageManifestFingerprint,
        activationDir: path.join(result.paths.configRoot, 'commercial'),
        purpose: 'runtime',
      })
    const runtimeAuthorization = await readRuntimeAuthorization({ profile: profileResult.profile,
      rootPrefix: rootPrefix(options), skipRuntime: Boolean(options['skip-runtime']) })
    const authorization = runtimeAuthorization || localAuthorization
    result.authorization = authorization
    result.businessAuthorizationReady = !community && ['active', 'bootstrap', 'grace'].includes(authorization.state)
    // Health verifies the installation, not commercial service activation.
    // The backend continues to deny formal signing until authorization is valid.
    if (verify && result.receiptPath && result.receipt) {
      result.receipt.status = result.status
      result.receipt.authorization = authorization
      delete result.receipt.receiptDigest
      result.receipt.receiptDigest = sha256Object(result.receipt)
      atomicWrite(result.receiptPath, canonicalJson(result.receipt), 0o640)
    }
  }
  process.stdout.write(jsonResult(result))
  if (result.status !== 'pass') process.exitCode = 3
}

async function commandBackup(options) {
  const { profileResult, secretResult } = await loadResolved(options, { allowPrompt: Boolean(options.interactive) })
  const result = await createBackup({
    profile: profileResult.profile,
    secrets: secretResult.values,
    rootPrefix: rootPrefix(options),
    reason: String(options.reason || 'manual'),
  })
  process.stdout.write(jsonResult({
    status: result.status,
    manifestPath: result.manifestPath,
    receiptPath: result.receiptPath,
    sha256: result.manifest.sha256,
    bytes: result.manifest.bytes,
  }))
}

async function commandRollback(options) {
  const { profileResult, secretResult } = await loadResolved(options, { allowPrompt: Boolean(options.interactive) })
  const result = await rollback({
    profile: profileResult.profile,
    profileFingerprint: profileResult.profileFingerprint,
    secrets: secretResult.values,
    rootPrefix: rootPrefix(options),
    rollbackReceipt: options.receipt ? path.resolve(String(options.receipt)) : null,
    databaseManifest: options['database-manifest'] ? path.resolve(String(options['database-manifest'])) : null,
    yes: Boolean(options.yes),
  })
  process.stdout.write(jsonResult({ status: result.status, receiptPath: result.receiptPath, actions: result.actions }))
}

async function commandSecretsPack(options) {
  const refsPath = requireOption(options, 'secrets')
  const outputPath = requireOption(options, 'out')
  const passphrase = process.env.YHT_SECRETS_PASSPHRASE
  if (!passphrase) throw new YhtError('Set YHT_SECRETS_PASSPHRASE for encrypted bundle creation', { code: 'SECRET_BUNDLE_PASSPHRASE_REQUIRED' })
  const values = await collectSecretsForBundle(refsPath)
  atomicWrite(outputPath, canonicalJson(encryptSecretBundle(values, passphrase)), 0o600)
  process.stdout.write(jsonResult({ status: 'pass', output: outputPath, secretCount: Object.keys(values).length }))
}

async function commandInstanceCreate(options) {
  let instanceId = options['instance-id'] ? String(options['instance-id']) : undefined
  if (options.profile) {
    const profileResult = assertProfileDocuments(profileOptions(options))
    instanceId = profileResult.profile.commercialAuthorization.instanceId
  }
  const result = generateInstanceIdentity({
    activationDir: activationDirOption(options),
    instanceId,
  })
  process.stdout.write(jsonResult({
    status: 'pass',
    activationDir: result.activationDir,
    instanceId: result.identity.instanceId,
    instanceKeyFingerprint: result.identity.publicKeyFingerprint,
  }))
}

async function commandInstanceRequest(options) {
  const profileResult = assertProfileDocuments(profileOptions(options))
  const packageCheck = verifyPackage(installerRootOption(options))
  const request = createInstanceRequest({
    activationDir: activationDirOption(options),
    profile: profileResult.profile,
    profileFingerprint: profileResult.profileFingerprint,
    version: packageCheck.version,
    installerManifestFingerprint: packageCheck.manifestFingerprint,
  })
  const output = requireOption(options, 'out')
  atomicWrite(output, canonicalJson(request), 0o640)
  process.stdout.write(jsonResult({ status: 'pass', output, requestFingerprint: sha256Object(request) }))
}

async function commandLicenseActivate(options) {
  const profileResult = assertProfileDocuments(profileOptions(options))
  const packageRoot = installerRootOption(options)
  const packageCheck = verifyPackage(packageRoot)
  const activationDir = activationDirOption(options)
  const rawLicenseInput = requireOption(options, 'license')
  let resolvedLicensePath = rawLicenseInput
  let suppliedTrustBundlePath = options['trust-bundle'] ? path.resolve(String(options['trust-bundle'])) : null
  let resolvedLeasePath = options.lease ? path.resolve(String(options.lease)) : null

  // Support single-file combined activation bundles downloaded from GET /v1/portal/customer/licenses/:id/activation
  const rawJson = readJson(rawLicenseInput)
  const bundleContainer = rawJson?.activation && typeof rawJson.activation === 'object' ? rawJson.activation : rawJson
  if (bundleContainer?.license && typeof bundleContainer.license === 'object' && bundleContainer?.trustBundle && typeof bundleContainer.trustBundle === 'object') {
    const unpackDir = path.join(activationDir, '.unpacked-activation-bundle')
    mkdirSync(unpackDir, { recursive: true, mode: 0o700 })
    resolvedLicensePath = path.join(unpackDir, 'license.json')
    atomicWrite(resolvedLicensePath, canonicalJson(bundleContainer.license), 0o600)
    if (!suppliedTrustBundlePath) {
      suppliedTrustBundlePath = path.join(unpackDir, 'trust-bundle.json')
      atomicWrite(suppliedTrustBundlePath, canonicalJson(bundleContainer.trustBundle), 0o600)
    }
    if (!resolvedLeasePath && bundleContainer.lease && typeof bundleContainer.lease === 'object') {
      resolvedLeasePath = path.join(unpackDir, 'lease.json')
      atomicWrite(resolvedLeasePath, canonicalJson(bundleContainer.lease), 0o600)
    }
  }

  const officialTrust = activationTrustContext({ packageRoot, suppliedTrustBundlePath })
  const activated = activateCommercialLicense({
    activationDir,
    licensePath: resolvedLicensePath,
    officialTrustBundlePath: officialTrust.path,
    suppliedTrustBundlePath,
    leasePath: resolvedLeasePath,
  })
  let refreshedLease = false
  if (!resolvedLeasePath && profileResult.profile.commercialAuthorization.leaseRequired && !options['skip-lease-refresh']) {
    await refreshCommercialLease({
      activationDir,
      controlPlaneUrl: String(options['control-plane'] || profileResult.profile.commercialAuthorization.controlPlaneUrl),
    })
    refreshedLease = true
  }
  const authorization = assertCommercialAuthorization({
    profile: profileResult.profile,
    profileFingerprint: profileResult.profileFingerprint,
    version: packageCheck.version,
    installerManifestFingerprint: packageCheck.manifestFingerprint,
    activationDir,
    purpose: 'install',
  })
  process.stdout.write(jsonResult({
    status: 'pass',
    ...activated,
    authorization,
    platformBinding: refreshedLease
      ? {
          status: 'verified_active_lease',
          reason: 'online_lease_refreshed_during_activation',
          proofCommand: 'yhtctl license status',
        }
      : {
          status: 'not_verified',
          reason: 'static_license_activation_only',
          proofCommand: 'yhtctl license refresh',
        },
  }))
}

async function commandLicenseStatus(options) {
  const profileResult = assertProfileDocuments(profileOptions(options))
  const packageCheck = verifyPackage(installerRootOption(options))
  const authorization = evaluateAuthorizationSafe({
    profile: profileResult.profile,
    profileFingerprint: profileResult.profileFingerprint,
    version: packageCheck.version,
    installerManifestFingerprint: packageCheck.manifestFingerprint,
    activationDir: activationDirOption(options),
    purpose: String(options.purpose || 'runtime'),
  })
  process.stdout.write(jsonResult({
    status: authorization.state === 'restricted' ? 'fail' : 'pass',
    authorization,
    platformBinding: {
      status: authorization.leaseState === 'active' ? 'cached_lease_present' : 'not_verified',
      reason: 'local_status_does_not_prove_current_control_plane_binding',
      proofCommand: 'yhtctl license refresh',
    },
  }))
  if (authorization.state === 'restricted') process.exitCode = 4
}

async function commandLicenseRefresh(options) {
  const profileResult = assertProfileDocuments(profileOptions(options))
  const activationDir = activationDirOption(options)
  const refreshed = await refreshCommercialLease({
    activationDir,
    controlPlaneUrl: String(options['control-plane'] || profileResult.profile.commercialAuthorization.controlPlaneUrl),
  })
  process.stdout.write(jsonResult(refreshed))
}

async function commandLicenseTrustUpdate(options) {
  const currentTrustBundlePath = requireOption(options, 'current-trust-bundle')
  const result = applyTrustTransition({
    currentTrustBundlePath,
    transitionPath: requireOption(options, 'transition'),
    outputPath: options.out ? path.resolve(String(options.out)) : currentTrustBundlePath,
  })
  process.stdout.write(jsonResult({ status: 'pass', ...result }))
}

async function commandVersion(options) {
  const result = { yhtctl: packageJson.version, node: process.version }
  if (options['package-root'] || process.env.YHT_INSTALLER_ROOT) result.installer = packageSummary(installerRootOption(options)).version
  process.stdout.write(jsonResult(result))
}

async function commandManifest(options) {
  const packageRoot = installerRootOption(options)
  const result = options.verify ? verifyPackage(packageRoot) : packageSummary(packageRoot)
  process.stdout.write(jsonResult(result))
}

function sessionRootOption(options) {
  return options['state-root'] ? path.resolve(String(options['state-root'])) : undefined
}

async function commandSessionCreate(options) {
  const config = options.answers ? readJson(path.resolve(String(options.answers))) : {}
  const result = createInstallerSession({
    root: sessionRootOption(options),
    packageRoot: options['package-root'] ? path.resolve(String(options['package-root'])) : (process.env.YHT_INSTALLER_ROOT || path.resolve(cliRoot, '..', '..')),
    mode: String(options.mode || 'quick'),
    platform: String(options.platform || process.platform),
    config,
    createdBy: 'cli',
  })
  process.stdout.write(jsonResult(result))
}

async function commandSessionShow(options) {
  process.stdout.write(jsonResult(publicInstallerSession({ root: sessionRootOption(options), id: String(options.id || '') })))
}

async function commandSessionAction(options) {
  const result = await runInstallerAction({
    root: sessionRootOption(options),
    id: String(options.id || ''),
    action: String(options.action || ''),
    dryRun: Boolean(options['dry-run']),
  })
  process.stdout.write(jsonResult(result))
}

async function commandSessionSecretsFromEnv(options) {
  const refs = readYaml(requireOption(options, 'refs'))
  const secrets = {}
  for (const [id, descriptor] of Object.entries(refs.refs || {})) {
    if (descriptor.provider !== 'env' || !descriptor.key || !process.env[descriptor.key]) continue
    secrets[id] = process.env[descriptor.key]
  }
  process.stdout.write(jsonResult(storeInstallerSecrets({ root: sessionRootOption(options), id: String(options.id || ''), secrets })))
}

async function commandSessionServe(options) {
  const started = await startInstallerServer({
    port: Number(options.port || 0),
    stateRoot: sessionRootOption(options),
    packageRoot: options['package-root'] ? path.resolve(String(options['package-root'])) : (process.env.YHT_INSTALLER_ROOT || path.resolve(cliRoot, '..', '..')),
  })
  process.stdout.write(jsonResult({ status: 'pass', url: started.url, port: started.port }))
}

async function main() {
  const { positionals, options } = parseArgs(process.argv.slice(2))
  if (!positionals.length || options.help || positionals[0] === 'help') {
    process.stdout.write(help())
    return
  }
  const [command, subcommand, third] = positionals
  if (command === 'contract') {
    const output = await dispatchContractCommand(positionals.slice(1), options)
    process.stdout.write(output.help || jsonResult(output))
    return
  }
  if (command === 'doctor') return commandDoctor(options)
  if (command === 'check') return commandCheck(options)
  if (command === 'drift') return commandDrift(options)
  if (command === 'diagnose') return commandDiagnose(options)
  if (command === 'sms' && subcommand === 'verify') return commandSms('verify', options)
  if (command === 'sms' && subcommand === 'sync') return commandSms('sync', options)
  if (command === 'prepare') return commandPrepare(options)
  if (command === 'config' && subcommand === 'init') return commandConfigInit(options)
  if (command === 'config' && subcommand === 'checklist') return commandChecklist(options)
  if (command === 'config' && subcommand === 'validate') return commandValidate(options)
  if (command === 'config' && subcommand === 'plan') return commandPlan(options)
  if (command === 'config' && subcommand === 'drift') return commandDrift(options)
  if (command === 'config' && subcommand === 'render') return commandRender(options)
  if (command === 'config' && subcommand === 'update') return commandInstall(options, true)
  if (command === 'config' && subcommand === 'secrets' && third === 'pack') return commandSecretsPack(options)
  if (command === 'deployment' && subcommand === 'preflight') return commandDeploymentPreflight(options)
  if (command === 'instance' && subcommand === 'create') return commandInstanceCreate(options)
  if (command === 'instance' && subcommand === 'request') return commandInstanceRequest(options)
  if (command === 'license' && subcommand === 'activate') return commandLicenseActivate(options)
  if (command === 'license' && subcommand === 'status') return commandLicenseStatus(options)
  if (command === 'license' && subcommand === 'refresh') return commandLicenseRefresh(options)
  if (command === 'license' && subcommand === 'trust-update') return commandLicenseTrustUpdate(options)
  if (command === 'install') return commandInstall(options, false)
  if (command === 'upgrade') return commandUpgrade(options)
  if (command === 'status') return commandStatus(options, false)
  if (command === 'verify' || command === 'evidence') return commandStatus(options, true)
  if (command === 'backup') return commandBackup(options)
  if (command === 'rollback') return commandRollback(options)
  if (command === 'session' && subcommand === 'create') return commandSessionCreate(options)
  if (command === 'session' && subcommand === 'show') return commandSessionShow(options)
  if (command === 'session' && subcommand === 'action') return commandSessionAction(options)
  if (command === 'session' && subcommand === 'secrets-from-env') return commandSessionSecretsFromEnv(options)
  if (command === 'session' && subcommand === 'serve') return commandSessionServe(options)
  if (command === 'version') return commandVersion(options)
  if (command === 'manifest') return commandManifest(options)
  throw new YhtError(`Unknown command: ${positionals.join(' ')}`, { code: 'UNKNOWN_COMMAND' })
}

main().catch((error) => {
  const humanHint = translateYhtError(error)
  const safeMessage = redactDisplayText(error?.message || 'Unexpected error')
  const safe = error instanceof YhtError
    ? { status: 'fail', code: error.code, message: safeMessage, details: error.details || [], humanHint }
    : { status: 'fail', code: 'UNEXPECTED_ERROR', message: safeMessage, humanHint }
  const wantsHuman = process.argv.includes('--human') && !process.argv.includes('--json')
  if (wantsHuman) {
    const lines = [
      `[阻断] ${humanHint.title}（错误码：${safe.code}）`,
      `说明：${humanHint.plainMessage}`,
      `下一步：${humanHint.nextStep}`,
    ]
    process.stderr.write(`${lines.join('\n')}\n`)
  } else {
    process.stderr.write(jsonResult(safe))
  }
  process.exitCode = error?.exitCode || 2
})
