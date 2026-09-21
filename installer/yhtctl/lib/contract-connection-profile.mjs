import { readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { cliRoot, repoRoot, YhtError } from './common.mjs'

export const CONTRACT_CONNECTIONS_SCHEMA = 'yht-contract-connections/v1'
export const OFFICIAL_CONTRACT_PROFILE_ID = 'yihetong-official'
export const OFFICIAL_CONTRACT_API_BASE_URL = 'https://esign.yi-types.com'
export const OPEN_INTELLIGENT_PLATFORM_HOST = 'openapi.yi-types.com'

const SECRET_PREFIXES = Object.freeze({
  phoneRef: 'YHT_CONTRACT_PHONE',
  secretRef: 'YHT_CONTRACT_SECRET',
  challengeAnswerRef: 'YHT_CONTRACT_CHALLENGE_ANSWER',
  inviteCodeRef: 'YHT_CONTRACT_INVITE_CODE',
})

export function defaultContractProfileFile() {
  const root = process.env.APPDATA || path.join(os.homedir(), '.config')
  return path.join(root, 'yihetong', 'contract-connections.json')
}

export function defaultContractDataDir(environment = process.env) {
  const root = environment.YHT_CONTRACT_DATA_DIR
    || environment.CODEBUDDY_PLUGIN_DATA
    || environment.CLAUDE_PLUGIN_DATA
    || path.join(environment.APPDATA || path.join(os.homedir(), '.config'), 'yihetong', 'contract')
  return path.resolve(String(root))
}

export function officialContractConnection({ environment = process.env } = {}) {
  const dataDir = defaultContractDataDir(environment)
  return normalizeProfile(OFFICIAL_CONTRACT_PROFILE_ID, {
    connectionId: 'yihetong-official-primary',
    apiBaseUrl: OFFICIAL_CONTRACT_API_BASE_URL,
    tenantId: 'yihetong-official',
    customerId: 'yihetong-official',
    statePath: path.join(dataDir, 'state', 'official.json'),
    auth: {
      method: 'sms',
      phoneRef: 'YHT_CONTRACT_PHONE_OFFICIAL',
      secretRef: 'YHT_CONTRACT_SECRET_OFFICIAL',
      challengeAnswerRef: 'YHT_CONTRACT_CHALLENGE_ANSWER_OFFICIAL',
    },
    downloadHosts: ['esign.yi-types.com'],
    launchHosts: [
      'esign.yi-types.com',
      'esign-pc-admin.yi-types.com',
      'openapi.yi-types.com',
      'smart.yi-types.com',
      'rzw5111833684.h5.esign.cn',
    ],
    uploadRoots: [path.join(dataDir, 'documents')],
  }, null)
}

function nonEmpty(value, field) {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw new YhtError(`Connection profile field is required: ${field}`, {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ field }],
    })
  }
  return String(value).trim()
}

function secretReference(value, field, { optional = false } = {}) {
  if ((value === undefined || value === null || value === '') && optional) return null
  const reference = nonEmpty(value, `auth.${field}`)
  const prefix = SECRET_PREFIXES[field]
  if (reference !== prefix && !new RegExp(`^${prefix}_[A-Z][A-Z0-9_]{0,31}$`).test(reference)) {
    throw new YhtError(`Connection profile secret reference must use the ${prefix} namespace`, {
      code: 'CONNECTION_SECRET_REF_INVALID',
      details: [{ field: `auth.${field}`, reference }],
    })
  }
  return reference
}

function parseRegistry(profileFile, { requiredFile }) {
  let registry
  try {
    registry = JSON.parse(readFileSync(profileFile, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new YhtError(
        requiredFile
          ? 'The selected contract connection profile file does not exist'
          : 'Select a contract connection profile; no local profile registry exists',
        {
          code: requiredFile ? 'CONNECTION_PROFILE_FILE_NOT_FOUND' : 'CONNECTION_PROFILE_REQUIRED',
          details: [{ profileFile }],
        },
      )
    }
    throw new YhtError('The contract connection profile file is invalid JSON', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileFile, cause: error.message }],
    })
  }
  if (registry?.schemaVersion !== CONTRACT_CONNECTIONS_SCHEMA || !registry.profiles || Array.isArray(registry.profiles) || typeof registry.profiles !== 'object') {
    throw new YhtError('The contract connection profile registry schema is unsupported', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileFile, expectedSchema: CONTRACT_CONNECTIONS_SCHEMA }],
    })
  }
  return registry
}

function assertExternalStatePath(statePath, profileId) {
  const resolvedStatePath = path.resolve(statePath)
  const normalizeIdentity = (value) => process.platform === 'win32' ? value.toLowerCase() : value
  const stateIdentity = normalizeIdentity(resolvedStatePath)
  for (const protectedRoot of [repoRoot, cliRoot]) {
    const rootIdentity = normalizeIdentity(path.resolve(protectedRoot))
    if (stateIdentity === rootIdentity || stateIdentity.startsWith(`${rootIdentity}${path.sep}`)) {
      throw new YhtError('Connection profile statePath must be outside the source or installed package', {
        code: 'CONNECTION_PROFILE_INVALID',
        details: [{ profileId, field: 'statePath' }],
      })
    }
  }
  return resolvedStatePath
}

function normalizeProfile(profileId, input, profileFile) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new YhtError('The selected contract connection profile is invalid', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileId }],
    })
  }
  const connectionId = nonEmpty(input.connectionId, 'connectionId')
  const apiBaseUrl = nonEmpty(input.apiBaseUrl || input.baseUrl, 'apiBaseUrl')
  const tenantId = nonEmpty(input.tenantId, 'tenantId')
  const customerId = nonEmpty(input.customerId, 'customerId')
  const statePath = nonEmpty(input.statePath, 'statePath')
  if (!path.isAbsolute(statePath)) {
    throw new YhtError('Connection profile statePath must be absolute and outside the repository', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileId, field: 'statePath' }],
    })
  }
  const resolvedStatePath = assertExternalStatePath(statePath, profileId)
  const method = String(input.auth?.method || '').trim().toLowerCase()
  if (!['password', 'sms'].includes(method)) {
    throw new YhtError('Connection profile auth.method must be password or sms', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileId, field: 'auth.method' }],
    })
  }
  const auth = {
    method,
    phoneRef: secretReference(input.auth?.phoneRef, 'phoneRef'),
    secretRef: secretReference(input.auth?.secretRef, 'secretRef'),
    challengeAnswerRef: secretReference(input.auth?.challengeAnswerRef, 'challengeAnswerRef', { optional: method !== 'sms' }),
    inviteCodeRef: secretReference(input.auth?.inviteCodeRef, 'inviteCodeRef', { optional: true }),
  }
  if (method === 'sms' && !auth.challengeAnswerRef) {
    throw new YhtError('SMS connection profiles require auth.challengeAnswerRef', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileId, field: 'auth.challengeAnswerRef' }],
    })
  }
  const downloadHosts = input.downloadHosts === undefined ? [] : input.downloadHosts
  if (!Array.isArray(downloadHosts) || downloadHosts.some((item) => !String(item || '').trim())) {
    throw new YhtError('Connection profile downloadHosts must be an array of exact hostnames', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileId, field: 'downloadHosts' }],
    })
  }
  const launchHosts = input.launchHosts === undefined ? [] : input.launchHosts
  if (!Array.isArray(launchHosts) || launchHosts.some((item) => !String(item || '').trim())) {
    throw new YhtError('Connection profile launchHosts must be an array of exact hostnames', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileId, field: 'launchHosts' }],
    })
  }
  const uploadRoots = input.uploadRoots === undefined ? [] : input.uploadRoots
  if (!Array.isArray(uploadRoots) || uploadRoots.some((item) => !String(item || '').trim() || !path.isAbsolute(String(item)))) {
    throw new YhtError('Connection profile uploadRoots must be an array of absolute directories', {
      code: 'CONNECTION_PROFILE_INVALID',
      details: [{ profileId, field: 'uploadRoots' }],
    })
  }
  return {
    profileId,
    connectionId,
    apiBaseUrl,
    tenantId,
    customerId,
    statePath: resolvedStatePath,
    auth,
    downloadHosts: downloadHosts.map((item) => String(item).trim()),
    launchHosts: [...new Set([
      ...launchHosts.map((item) => String(item).trim()),
      OPEN_INTELLIGENT_PLATFORM_HOST,
    ])],
    uploadRoots: uploadRoots.map((item) => path.resolve(String(item))),
    profileFile,
  }
}

function assertRegistryIsolation(registry, profileFile) {
  const connectionIds = new Map()
  const statePaths = new Map()
  for (const [profileId, input] of Object.entries(registry.profiles)) {
    const profile = normalizeProfile(profileId, input, profileFile)
    const stateIdentity = process.platform === 'win32' ? profile.statePath.toLowerCase() : profile.statePath
    for (const [map, key, field] of [[connectionIds, profile.connectionId, 'connectionId'], [statePaths, stateIdentity, 'statePath']]) {
      if (map.has(key)) {
        throw new YhtError(`Contract connection profiles must not share ${field}`, {
          code: 'CONNECTION_PROFILE_COLLISION',
          details: [{ field, profiles: [map.get(key), profileId] }],
        })
      }
      map.set(key, profileId)
    }
  }
}

export function resolveContractConnection({
  profileFile: explicitProfileFile,
  profileId: explicitProfileId,
  baseUrl: explicitBaseUrl,
  statePath: explicitStatePath,
  environment = process.env,
} = {}) {
  const configuredProfileFile = explicitProfileFile || environment.YHT_CONTRACT_PROFILE_FILE
  const configuredProfileId = explicitProfileId || environment.YHT_CONTRACT_PROFILE_ID
  const mode = String(environment.YHT_CONTRACT_MODE || '').trim().toLowerCase()
  if (!configuredProfileFile && !configuredProfileId) {
    if (mode === 'private') {
      throw new YhtError('当前客户实例尚未配置一合通 API 域名，请由交付方配置 HTTPS apiBaseUrl 并选择对应的客户 Profile。', {
        code: 'CONNECTION_PROFILE_REQUIRED',
        details: [{ requiredFields: ['apiBaseUrl', 'profileId', 'profileFile'] }],
      })
    }
    const profile = officialContractConnection({ environment })
    profile.apiBaseUrl = String(explicitBaseUrl || profile.apiBaseUrl)
    profile.statePath = assertExternalStatePath(String(explicitStatePath || profile.statePath), profile.profileId)
    return profile
  }
  if (!configuredProfileFile || !configuredProfileId) {
    throw new YhtError('客户模式需要同时配置一合通 API 域名所在的 Profile 文件和 Profile ID。', {
      code: 'CONNECTION_PROFILE_REQUIRED',
      details: [{ requiredFields: ['apiBaseUrl', 'profileId', 'profileFile'] }],
    })
  }
  const profileFile = path.resolve(String(explicitProfileFile || environment.YHT_CONTRACT_PROFILE_FILE || defaultContractProfileFile()))
  const registry = parseRegistry(profileFile, { requiredFile: Boolean(explicitProfileFile || environment.YHT_CONTRACT_PROFILE_FILE) })
  assertRegistryIsolation(registry, profileFile)

  const explicitSelection = Boolean(explicitProfileFile || explicitProfileId)
  const profileId = String(
    explicitProfileId
      || (explicitProfileFile ? registry.selectedProfileId : null)
      || environment.YHT_CONTRACT_PROFILE_ID
      || registry.selectedProfileId
      || '',
  ).trim()
  if (!profileId) {
    throw new YhtError('Select a contract connection profile explicitly; no profile is active', {
      code: 'CONNECTION_PROFILE_REQUIRED',
      details: [{ profileFile }],
    })
  }
  if (!Object.hasOwn(registry.profiles, profileId)) {
    throw new YhtError('The selected contract connection profile does not exist', {
      code: 'CONNECTION_PROFILE_NOT_FOUND',
      details: [{ profileFile, profileId }],
    })
  }
  const profile = normalizeProfile(profileId, registry.profiles[profileId], profileFile)
  const environmentBaseUrl = explicitSelection ? null : environment.YHT_CONTRACT_BASE_URL
  const environmentStatePath = explicitSelection ? null : environment.YHT_CONTRACT_STATE
  profile.apiBaseUrl = String(explicitBaseUrl || environmentBaseUrl || profile.apiBaseUrl)
  profile.statePath = assertExternalStatePath(String(explicitStatePath || environmentStatePath || profile.statePath), profileId)
  const environmentDownloadHosts = explicitSelection ? null : environment.YHT_CONTRACT_DOWNLOAD_HOSTS
  if (environmentDownloadHosts) profile.downloadHosts = String(environmentDownloadHosts).split(',').map((item) => item.trim()).filter(Boolean)
  const environmentLaunchHosts = explicitSelection ? null : environment.YHT_CONTRACT_LAUNCH_HOSTS
  if (environmentLaunchHosts) profile.launchHosts = String(environmentLaunchHosts).split(',').map((item) => item.trim()).filter(Boolean)
  return profile
}

export function connectionClientOptions(profile) {
  return {
    statePath: profile.statePath,
    baseUrl: profile.apiBaseUrl,
    connectionProfile: profile,
    downloadHosts: profile.downloadHosts.join(','),
    launchHosts: profile.launchHosts.join(','),
    uploadRoots: profile.uploadRoots,
  }
}
