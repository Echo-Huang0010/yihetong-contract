#!/usr/bin/env node

import process from 'node:process'
import { contractHelp, dispatchContractCommand } from '../lib/contract-cli.mjs'
import { jsonResult, parseArgs, YhtError } from '../lib/common.mjs'

function shortHelp() {
  return contractHelp().replaceAll('yhtctl contract ', 'yht ')
}

async function main() {
  const { positionals, options } = parseArgs(process.argv.slice(2))
  const command = positionals[0] === 'contract' ? positionals.slice(1) : positionals
  if (!command.length || command[0] === 'help' || options.help) {
    process.stdout.write(shortHelp())
    return
  }
  const output = await dispatchContractCommand(command, options)
  process.stdout.write(output.help ? shortHelp() : jsonResult(output))
}

main().catch((error) => {
  const safe = error instanceof YhtError
    ? { status: 'fail', code: error.code, message: error.message, details: error.details || [] }
    : { status: 'fail', code: 'UNEXPECTED_ERROR', message: error.message }
  process.stderr.write(jsonResult(safe))
  process.exitCode = error.exitCode || 2
})
