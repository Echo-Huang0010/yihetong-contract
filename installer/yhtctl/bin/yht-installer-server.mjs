#!/usr/bin/env node

import { spawn } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { parseArgs, YhtError } from '../lib/common.mjs'
import { startInstallerServer } from '../lib/installer-server.mjs'

function openBrowser(url) {
  const invocation = process.platform === 'win32'
    ? ['cmd.exe', ['/c', 'start', '', url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : ['xdg-open', [url]]
  const child = spawn(invocation[0], invocation[1], { detached: true, stdio: 'ignore', windowsHide: true })
  child.unref()
}

async function main() {
  const { options } = parseArgs(process.argv.slice(2))
  const started = await startInstallerServer({
    host: String(options.host || '127.0.0.1'),
    port: Number(options.port || 0),
    stateRoot: options['state-root'] ? path.resolve(String(options['state-root'])) : undefined,
    packageRoot: options['package-root'] ? path.resolve(String(options['package-root'])) : process.env.YHT_INSTALLER_ROOT,
  })
  process.stdout.write(`${JSON.stringify({ status: 'pass', url: started.url, port: started.port })}\n`)
  if (options.open !== false) openBrowser(started.url)
}

main().catch((error) => {
  const safe = error instanceof YhtError
    ? { status: 'fail', code: error.code, message: error.message, details: error.details || [] }
    : { status: 'fail', code: 'UNEXPECTED_ERROR', message: error.message }
  process.stderr.write(`${JSON.stringify(safe)}\n`)
  process.exitCode = 2
})
