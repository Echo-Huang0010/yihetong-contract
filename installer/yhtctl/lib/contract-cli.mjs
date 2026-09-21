import process from 'node:process'
import { createContractClient } from './contract-client.mjs'
import { connectionClientOptions, resolveContractConnection } from './contract-connection-profile.mjs'
import { YhtError } from './common.mjs'

export function contractHelp() {
  return `Contract automation (ordinary user-session APIs only):
  yhtctl contract auth challenge --profile-file FILE --profile-id ID [--phone-env YHT_CONTRACT_PHONE_REF]
  yhtctl contract auth send-code --phone-env YHT_CONTRACT_PHONE --answer-env YHT_CONTRACT_CHALLENGE_ANSWER [--state FILE]
  yhtctl contract auth login --profile-file FILE --profile-id ID [--method password|sms]
  yhtctl contract auth status [--state FILE]
  yhtctl contract auth logout [--state FILE] [--purge]
  yhtctl contract connection probe
  yhtctl contract subject list [--state FILE]
  yhtctl contract subject select --subject personal|company:ID [--state FILE]
  yhtctl contract quota show [--state FILE]
  yhtctl contract template list [--name TEXT] [--page-num N] [--page-size N]
  yhtctl contract file upload --path FILE [--state FILE]
  yhtctl contract draft create --mode file|template --business-no ID --name TEXT --end-time ISO --subject SUBJECT (--upload-id ID | --template-id ID)
  yhtctl contract draft show --draft ID
  yhtctl contract draft open-content --draft ID
  yhtctl contract participant set --draft ID --type personal|company --name TEXT --mobile-env YHT_CONTRACT_SIGNER_MOBILE [--agent-name TEXT] [--slot TEXT | --ct-signer-id ID]
  yhtctl contract field set --draft ID (--field-key KEY | --component-id ID) --value-env YHT_CONTRACT_FIELD_VALUE
  yhtctl contract review decide --draft ID --decision reviewed|skipped
  yhtctl contract preview --draft ID
  yhtctl contract start --draft ID --confirm --content-reviewed
  yhtctl contract list [--state-code N] [--self N] [--started-by-me true|false]
  yhtctl contract status --contract-id ID [--sync]
  yhtctl contract signing open --contract-id ID
  yhtctl contract download --contract-id ID --output FILE [--sync] [--overwrite]

With no connection arguments, commands use the fixed official Yihetong profile at https://esign.yi-types.com and keep state outside the package. Private deployments require both --profile-file and --profile-id (or both matching environment variables); there is no arbitrary website fallback. Explicit --base-url/--state overrides are accepted only for controlled diagnostics.
Protected values are read only from the dedicated references declared by that profile (or matching --*-env/--*-stdin selectors), never from positional arguments or arbitrary inherited environment names. A state file is permanently bound to one customer connection and account until explicit logout --purge. Contract start requires a matching metadata preview, review of the actual source document, --confirm and --content-reviewed.
Cross-origin downloads and signing entries use the exact downloadHosts/launchHosts in the selected Profile; wildcards are rejected. File upload is limited to the Profile uploadRoots directories.
`
}

const PROTECTED_ENVIRONMENT = Object.freeze({
  phone: 'YHT_CONTRACT_PHONE',
  secret: 'YHT_CONTRACT_SECRET',
  answer: 'YHT_CONTRACT_CHALLENGE_ANSWER',
  'invite-code': 'YHT_CONTRACT_INVITE_CODE',
  mobile: 'YHT_CONTRACT_SIGNER_MOBILE',
  value: 'YHT_CONTRACT_FIELD_VALUE',
})

const CONTRACT_COMMAND_OPTIONS = new Map([
  ['auth challenge', ['phone-env', 'phone-stdin']],
  ['auth send-code', ['phone-env', 'phone-stdin', 'answer-env', 'answer-stdin', 'secret-env', 'secret-stdin']],
  ['auth login', ['method', 'phone-env', 'phone-stdin', 'secret-env', 'secret-stdin', 'invite-code-env', 'invite-code-stdin']],
  ['auth status', []],
  ['auth logout', ['purge']],
  ['connection probe', []],
  ['subject list', []],
  ['subject select', ['subject']],
  ['quota show', []],
  ['template list', ['name', 'page-num', 'page-size', 'category-id']],
  ['file upload', ['path']],
  ['draft create', ['draft-id', 'mode', 'business-no', 'name', 'end-time', 'subject', 'upload-id', 'template-id', 'require-video']],
  ['draft show', ['draft']],
  ['draft open-content', ['draft']],
  ['participant set', ['draft', 'type', 'name', 'mobile-env', 'mobile-stdin', 'agent-name', 'slot', 'ct-signer-id', 'require-video']],
  ['field set', ['draft', 'field-key', 'component-id', 'value-env', 'value-stdin']],
  ['review decide', ['draft', 'decision']],
  ['preview', ['draft']],
  ['start', ['draft', 'confirm', 'content-reviewed']],
  ['list', ['state-code', 'self', 'started-by-me', 'page-num', 'page-size']],
  ['status', ['contract-id', 'sync']],
  ['signing open', ['contract-id']],
  ['download', ['contract-id', 'output', 'sync', 'overwrite']],
])

function validateOptions(area, action, options) {
  const key = [area, action].filter(Boolean).join(' ')
  const commandOptions = CONTRACT_COMMAND_OPTIONS.get(key)
  if (!commandOptions) return
  const allowed = new Set(['profile-file', 'profile-id', 'state', 'base-url', 'help', ...commandOptions])
  const unexpected = Object.keys(options).filter((option) => !allowed.has(option))
  if (unexpected.length) {
    throw new YhtError(`Unknown option for ${key}: --${unexpected[0]}`, { code: 'UNKNOWN_OPTION', details: unexpected.map((option) => ({ option })) })
  }
}

function required(options, key, label = key) {
  const value = options[key]
  if (value === undefined || value === null || value === true || String(value).trim() === '') {
    throw new YhtError(`Missing required option: --${key}`, { code: 'OPTION_REQUIRED', details: [{ field: label }] })
  }
  return String(value)
}

async function stdinValue() {
  if (process.stdin.isTTY) throw new YhtError('Pipe the secret to stdin or use a named environment variable', { code: 'SECRET_INPUT_REQUIRED' })
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  const value = Buffer.concat(chunks.map((item) => Buffer.isBuffer(item) ? item : Buffer.from(item))).toString('utf8').replace(/[\r\n]+$/, '')
  if (!value) throw new YhtError('Secret input is empty', { code: 'SECRET_INPUT_REQUIRED' })
  return value
}

function allowedSecretReference(name, expectedName) {
  return name === expectedName || new RegExp(`^${expectedName}_[A-Z][A-Z0-9_]{0,31}$`).test(name)
}

async function protectedValue(options, key, { fallbackKey = 'secret', requiredValue = true, profileRef } = {}) {
  const envOption = `${key}-env`
  const stdinOption = `${key}-stdin`
  const fallbackEnvOption = `${fallbackKey}-env`
  const fallbackStdinOption = `${fallbackKey}-stdin`
  const envName = options[envOption] || options[fallbackEnvOption] || profileRef
  if (envName && envName !== true) {
    const expectedName = PROTECTED_ENVIRONMENT[key] || PROTECTED_ENVIRONMENT[fallbackKey]
    if (!expectedName || !allowedSecretReference(String(envName), expectedName)) {
      throw new YhtError(`Only ${expectedName || 'a dedicated YHT_CONTRACT_* variable'} is allowed for ${key}`, { code: 'SECRET_ENV_NOT_ALLOWED' })
    }
    if (profileRef && String(envName) !== profileRef) {
      throw new YhtError(`The selected ${key} reference does not match the customer connection profile`, {
        code: 'CONNECTION_SECRET_REF_MISMATCH',
        details: [{ field: key }],
      })
    }
    const value = process.env[String(envName)]
    if (value) return value
    if (requiredValue) throw new YhtError(`Environment variable ${envName} is empty`, { code: 'SECRET_INPUT_REQUIRED' })
    return null
  }
  if (options[stdinOption] || options[fallbackStdinOption]) return stdinValue()
  if (requiredValue) throw new YhtError(`Use --${envOption} ENV or --${stdinOption}`, { code: 'SECRET_INPUT_REQUIRED' })
  return null
}

function selectedConnection(options) {
  return resolveContractConnection({
    ...(options['profile-file'] && options['profile-file'] !== true ? { profileFile: String(options['profile-file']) } : {}),
    ...(options['profile-id'] && options['profile-id'] !== true ? { profileId: String(options['profile-id']) } : {}),
    ...(options.state && options.state !== true ? { statePath: String(options.state) } : {}),
    ...(options['base-url'] && options['base-url'] !== true ? { baseUrl: String(options['base-url']) } : {}),
  })
}

function result(operation, data) {
  return { status: 'pass', operation, data }
}

export async function dispatchContractCommand(positionals, options) {
  const [area, action] = positionals
  if (!area || area === 'help' || options.help) return { help: contractHelp() }
  validateOptions(area, action, options)
  const connection = selectedConnection(options)
  const client = createContractClient(connectionClientOptions(connection))
  const auth = connection.auth

  if (area === 'auth' && action === 'challenge') {
    if (auth.method !== 'sms') throw new YhtError('This customer connection profile does not use SMS authentication', { code: 'CONNECTION_AUTH_METHOD_MISMATCH' })
    return result('contract.auth.challenge', await client.authChallenge({ phone: await protectedValue(options, 'phone', { fallbackKey: 'phone', profileRef: auth.phoneRef }) }))
  }
  if (area === 'auth' && action === 'send-code') {
    if (auth.method !== 'sms') throw new YhtError('This customer connection profile does not use SMS authentication', { code: 'CONNECTION_AUTH_METHOD_MISMATCH' })
    return result('contract.auth.send-code', await client.authSendCode({
      phone: await protectedValue(options, 'phone', { fallbackKey: 'phone', profileRef: auth.phoneRef }),
      challengeAnswer: await protectedValue(options, 'answer', { profileRef: auth.challengeAnswerRef }),
    }))
  }
  if (area === 'auth' && action === 'login') {
    const method = String(options.method || auth.method)
    if (method !== auth.method) throw new YhtError('The requested login method does not match the selected customer connection profile', { code: 'CONNECTION_AUTH_METHOD_MISMATCH' })
    return result('contract.auth.login', await client.authLogin({
      phone: await protectedValue(options, 'phone', { fallbackKey: 'phone', profileRef: auth.phoneRef }),
      secret: await protectedValue(options, 'secret', { profileRef: auth.secretRef }),
      method,
      inviteCode: auth.inviteCodeRef || options['invite-code-env']
        ? await protectedValue(options, 'invite-code', { fallbackKey: 'invite-code', requiredValue: false, profileRef: auth.inviteCodeRef })
        : undefined,
    }))
  }
  if (area === 'auth' && action === 'status') return result('contract.auth.status', await client.authStatus())
  if (area === 'auth' && action === 'logout') return result('contract.auth.logout', await client.authLogout({ purge: options.purge === true }))
  if (area === 'connection' && action === 'probe') return result('contract.connection.probe', await client.connectionProbe())

  if (area === 'subject' && action === 'list') return result('contract.subject.list', await client.subjectList())
  if (area === 'subject' && action === 'select') return result('contract.subject.select', await client.subjectSelect({ subject: required(options, 'subject') }))
  if (area === 'quota' && action === 'show') return result('contract.quota.show', await client.quotaShow())
  if (area === 'template' && action === 'list') return result('contract.template.list', await client.templateList({
    pageNum: options['page-num'],
    pageSize: options['page-size'],
    name: options.name,
    categoryId: options['category-id'],
  }))
  if (area === 'file' && action === 'upload') return result('contract.file.upload', await client.fileUpload({ filePath: required(options, 'path') }))

  if (area === 'draft' && action === 'create') return result('contract.draft.create', await client.draftCreate({
    draftId: options['draft-id'],
    mode: String(options.mode || 'file'),
    businessNo: required(options, 'business-no'),
    name: required(options, 'name'),
    endTime: required(options, 'end-time'),
    subject: options.subject,
    uploadId: options['upload-id'],
    templateId: options['template-id'],
    requireVideo: options['require-video'],
  }))
  if (area === 'draft' && action === 'show') return result('contract.draft.show', await client.draftShow({ draftId: required(options, 'draft') }))
  if (area === 'draft' && action === 'open-content') return result('contract.draft.open-content', await client.draftContentOpen({ draftId: required(options, 'draft') }))
  if (area === 'participant' && action === 'set') return result('contract.participant.set', await client.participantSet({
    draftId: required(options, 'draft'),
    type: required(options, 'type'),
    name: required(options, 'name'),
    mobile: await protectedValue(options, 'mobile'),
    agentName: options['agent-name'],
    slot: options.slot,
    ctSignerId: options['ct-signer-id'],
    requireVideo: options['require-video'],
  }))
  if (area === 'field' && action === 'set') return result('contract.field.set', await client.draftFieldSet({
    draftId: required(options, 'draft'),
    fieldKey: options['field-key'],
    componentId: options['component-id'],
    value: await protectedValue(options, 'value'),
  }))
  if (area === 'review' && action === 'decide') return result('contract.review.decide', await client.draftReviewDecision({
    draftId: required(options, 'draft'),
    decision: required(options, 'decision'),
  }))
  if (area === 'preview' && !action) return result('contract.preview', await client.draftPreview({ draftId: required(options, 'draft') }))
  if (area === 'start' && !action) return result('contract.start', await client.contractStart({
    draftId: required(options, 'draft'),
    confirm: options.confirm === true,
    contentReviewed: options['content-reviewed'] === true,
  }))
  if (area === 'list' && !action) return result('contract.list', await client.contractList({
    state: options['state-code'],
    self: options.self,
    startedByMe: options['started-by-me'],
    pageNum: options['page-num'],
    pageSize: options['page-size'],
  }))
  if (area === 'status' && !action) return result('contract.status', await client.contractStatus({ contractId: required(options, 'contract-id'), sync: options.sync === true }))
  if (area === 'signing' && action === 'open') return result('contract.signing.open', await client.contractSigningOpen({ contractId: required(options, 'contract-id') }))
  if (area === 'download' && !action) return result('contract.download', await client.contractDownload({
    contractId: required(options, 'contract-id'),
    outputPath: required(options, 'output'),
    sync: options.sync === true,
    overwrite: options.overwrite === true,
  }))

  throw new YhtError(`Unknown contract command: ${positionals.join(' ')}`, { code: 'UNKNOWN_COMMAND' })
}
