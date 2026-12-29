#!/usr/bin/env node

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { spawnSync } from 'node:child_process'
import { parseArgs, readJson, repoRoot, YhtError } from '../lib/common.mjs'

function required(options, key) {
  const value = options[key]
  if (!value || value === true) throw new YhtError(`Missing --${key}`, { code: 'OPTION_REQUIRED' })
  return path.resolve(String(value))
}

function write(root, relative, content) {
  const filePath = path.join(root, ...relative.split('/'))
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, content, 'utf8')
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) {
    throw new YhtError(`Synthetic fixture command failed: ${command}`, {
      code: 'SYNTHETIC_BUILD_FAILED',
      details: [{ status: result.status, stderr: result.stderr }],
    })
  }
}

function syntheticSql() {
  const authority = readJson(path.join(repoRoot, 'deploy', 'customer-profile', 'profile-authority-map.json'))
  const brandColumns = [...new Set(authority.fields.filter((field) => field.brandColumn).map((field) => field.brandColumn))].sort()
  const requiredTables = [
    'approval_flow_node',
    'approval_flow_template',
    'contract_approval_instance',
    'contract_approval_task',
    'contract_compare_record',
    'contract_template_approval_rel',
    'news_content_category',
    'platform_approval_role',
    'service_apply',
    'service_type',
  ]
  const tables = new Set([...requiredTables, 'platform_admin', 'system_deploy_config', 'system_brand_config'])
  for (let index = 1; tables.size < 51; index += 1) tables.add(`synthetic_table_${String(index).padStart(2, '0')}`)
  const lines = [
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS=0;',
    'CREATE TABLE `system_deploy_config` (`id` bigint NOT NULL AUTO_INCREMENT, `config_key` varchar(128) NOT NULL, `config_value` varchar(2000) NOT NULL DEFAULT \'\', `group_key` varchar(64) NOT NULL DEFAULT \'\', `display_name` varchar(128) NOT NULL DEFAULT \'\', `value_type` varchar(32) NOT NULL DEFAULT \'string\', `sensitive` tinyint(1) NOT NULL DEFAULT 0, `client_visible` tinyint(1) NOT NULL DEFAULT 0, `editable` tinyint(1) NOT NULL DEFAULT 1, `remark` varchar(255) NOT NULL DEFAULT \'\', `is_deleted` tinyint(1) NOT NULL DEFAULT 0, PRIMARY KEY (`id`), UNIQUE KEY `uk_system_deploy_config_key` (`config_key`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;',
    `CREATE TABLE \`system_brand_config\` (\`id\` bigint NOT NULL, ${brandColumns.map((column) => `\`${column}\` ${column.endsWith('_enabled') ? 'tinyint(1)' : 'text'} NULL`).join(', ')}, \`is_deleted\` tinyint(1) NOT NULL DEFAULT 0, PRIMARY KEY (\`id\`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,
    'CREATE TABLE `platform_admin` (`id` bigint NOT NULL PRIMARY KEY) ENGINE=InnoDB;',
  ]
  for (const table of [...tables].sort()) {
    if (['system_deploy_config', 'system_brand_config', 'platform_admin'].includes(table)) continue
    lines.push(`CREATE TABLE \`${table}\` (\`id\` bigint NOT NULL PRIMARY KEY) ENGINE=InnoDB;`)
  }
  lines.push('SET FOREIGN_KEY_CHECKS=1;', '')
  return lines.join('\n')
}

async function main() {
  const { options } = parseArgs(process.argv.slice(2))
  const output = required(options, 'out')
  const javaHome = options['java-home'] ? path.resolve(String(options['java-home'])) : process.env.JAVA_HOME
  if (!javaHome) throw new YhtError('JAVA_HOME or --java-home is required', { code: 'JAVA_HOME_REQUIRED' })
  rmSync(output, { recursive: true, force: true })
  mkdirSync(output, { recursive: true })
  const javaWork = path.join(output, '.java-work')
  mkdirSync(javaWork, { recursive: true })
  const source = path.join(repoRoot, 'tools', 'yhtctl', 'test', 'fixtures', 'SyntheticApi.java')
  const sourceCopy = path.join(javaWork, 'SyntheticApi.java')
  writeFileSync(sourceCopy, readFileSync(source))
  run(path.join(javaHome, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), ['-source', '8', '-target', '8', 'SyntheticApi.java'], javaWork)
  write(javaWork, 'MANIFEST.MF', 'Manifest-Version: 1.0\nMain-Class: SyntheticApi\n\n')
  mkdirSync(path.join(output, 'java'), { recursive: true })
  run(path.join(javaHome, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar'), ['cfm', path.join(output, 'java', 'esign.jar'), 'MANIFEST.MF', 'SyntheticApi.class', 'SyntheticApi$JsonHandler.class'], javaWork)
  rmSync(javaWork, { recursive: true, force: true })

  for (const frontend of ['manage-html', 'admin-html', 'h5-html']) {
    write(output, `${frontend}/index.html`, `<!doctype html><html><body>${frontend} synthetic acceptance</body></html>\n`)
    write(output, `${frontend}/.yihetong-build.env`, `BUILD_APP=${frontend}\nSOURCE_COMMIT=${'1'.repeat(40)}\n`)
  }
  write(output, 'website-node/server.js', `const http=require('http');const port=Number(process.env.PORT||3001);http.createServer((req,res)=>{res.writeHead(200,{'content-type':'text/plain'});res.end('synthetic website');}).listen(port,'127.0.0.1');\n`)
  write(output, 'website-node/.yihetong-build.env', 'BUILD_APP=website-node\nRUNTIME_MODE=standalone\nSTART_COMMAND=node server.js\n')
  write(output, 'mp-weixin/app.json', '{}\n')
  write(output, 'mp-weixin/project.config.json', '{"appid":"wx1111111111111111"}\n')
  write(output, 'mp-weixin/pages/index/index.wxml', '<view>synthetic acceptance</view>\n')
  write(output, 'mp-weixin/.yihetong-build.env', `BUILD_APP=mp-weixin\nMINI_APP_ID=wx1111111111111111\nSOURCE_COMMIT=${'1'.repeat(40)}\n`)
  write(output, 'sql/fresh-install-mysql8-current.sql', syntheticSql())
  write(output, 'sql/upgrade-mysql8-current.sql', 'SELECT 1;\n')
  process.stdout.write(`${JSON.stringify({ status: 'pass', output }, null, 2)}\n`)
}

main().catch((error) => {
  process.stderr.write(`${JSON.stringify({ status: 'fail', code: error.code || 'UNEXPECTED_ERROR', message: error.message, details: error.details || [] }, null, 2)}\n`)
  process.exitCode = error.exitCode || 2
})
