#!/usr/bin/env node

import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { parse, stringify } from 'yaml'
import { parseArgs, readYaml, YhtError } from '../lib/common.mjs'

function required(options, key) {
  const value = options[key]
  if (!value || value === true) throw new YhtError(`Missing --${key}`, { code: 'OPTION_REQUIRED' })
  return path.resolve(String(value))
}

async function main() {
  const { options } = parseArgs(process.argv.slice(2))
  const templateRoot = required(options, 'template-root')
  const outputRoot = required(options, 'out')
  const revision = Number.parseInt(String(options.revision || '1'), 10)
  if (!Number.isInteger(revision) || revision < 1) {
    throw new YhtError('--revision must be a positive integer', { code: 'PROFILE_REVISION_INVALID' })
  }
  rmSync(outputRoot, { recursive: true, force: true })
  mkdirSync(outputRoot, { recursive: true })
  const profile = readYaml(path.join(templateRoot, 'customer-profile.yaml'))
  profile.metadata.customerCode = 'acceptance-org'
  profile.metadata.profileRevision = revision
  profile.metadata.environment = 'staging'
  profile.deployment.endpoints = {
    apiBaseUrl: 'https://api.acceptance.invalid',
    manageBaseUrl: 'https://manage.acceptance.invalid',
    userBaseUrl: 'https://user.acceptance.invalid',
    h5BaseUrl: 'https://h5.acceptance.invalid',
    websiteBaseUrl: 'https://www.acceptance.invalid',
  }
  profile.storage.privateBucket = 'acceptance-private-synthetic'
  profile.storage.assetsBucket = 'acceptance-assets-synthetic'
  profile.storage.privateDomain = 'https://private.acceptance.invalid'
  profile.storage.assetsDomain = 'https://assets.acceptance.invalid'
  profile.storage.credentialMode = 'disabled'
  delete profile.storage.ramRoleName
  delete profile.storage.accessKeyIdRef
  delete profile.storage.accessKeySecretRef
  profile.miniProgram = {
    enabled: false,
    notApplicable: {
      reason: 'Mini program is outside this synthetic package assembly check.',
      approvedBy: 'acceptance-owner',
    },
  }
  profile.brand.companyName = '合成验收主体'
  if (revision > 1) profile.brand.subtitle = `企业电子合同全流程服务平台 验收修订 ${revision}`
  profile.brand.copyrightText = 'Copyright (c) 合成验收主体'
  profile.brand.privacySubject = '合成验收主体'
  profile.brand.serviceAgreementSubject = '合成验收主体'
  profile.brand.websiteContactEmail = 'acceptance@example.invalid'
  profile.externalActions = profile.externalActions
    .filter((action) => !action.id.startsWith('wechat-'))
    .map((action) => ({ ...action, owner: 'acceptance-owner' }))

  const refs = readYaml(path.join(templateRoot, 'secrets.refs.yaml'))
  refs.mode = 'recommended'
  delete refs.refs['storage.access-key-id']
  delete refs.refs['storage.access-key-secret']
  delete refs.refs['mini-program.app-secret']
  for (const [id, ref] of Object.entries(refs.refs)) {
    ref.provider = 'env'
    ref.key = `YHT_ACCEPTANCE_${id.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`
    delete ref.label
    delete ref.path
    delete ref.bundleKey
    ref.required = true
  }

  writeFileSync(path.join(outputRoot, 'customer-profile.yaml'), stringify(profile), 'utf8')
  writeFileSync(path.join(outputRoot, 'secrets.refs.yaml'), stringify(refs), 'utf8')
  for (const directory of ['assets', 'certificates', 'external-actions', 'receipts']) {
    cpSync(path.join(templateRoot, directory), path.join(outputRoot, directory), { recursive: true })
  }
  mkdirSync(path.join(outputRoot, 'generated'), { recursive: true })
  writeFileSync(path.join(outputRoot, 'generated', 'README.md'), 'Synthetic acceptance render output is generated during the test run and is not packaged as plaintext.\n', 'utf8')
  process.stdout.write(`${JSON.stringify({ status: 'pass', outputRoot, customerCode: profile.metadata.customerCode }, null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`${JSON.stringify({ status: 'fail', code: error.code || 'UNEXPECTED_ERROR', message: error.message }, null, 2)}\n`)
  process.exitCode = error.exitCode || 2
})
