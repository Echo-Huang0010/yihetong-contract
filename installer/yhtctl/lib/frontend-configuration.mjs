import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import path from 'node:path'
import { atomicWrite, YhtError } from './common.mjs'

// Only the installed copy is personalized; the verified package stays immutable.
export function configureIntegratedFrontend(directory, endpoints) {
  const metadata = readFileSync(path.join(directory, '.yihetong-build.env'), 'utf8')
  const settings = Object.fromEntries(metadata.split(/\r?\n/).filter(line => line.includes('=')).map(line => {
    const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1)]
  }))
  const mapping = new Map()
  for (const [key, endpoint] of [['API_BASE_URL','apiBaseUrl'], ['H5_BASE_URL','h5BaseUrl'], ['MANAGE_ADMIN_URL','manageBaseUrl']]) {
    if (!settings[key] || !endpoints[endpoint]) continue
    const original = new URL(settings[key]), target = new URL(endpoints[endpoint])
    const allowSubpath = endpoint !== 'apiBaseUrl'
    const validPath = target.pathname === '/' || (allowSubpath && /^\/[A-Za-z0-9/_-]+$/.test(target.pathname))
    if (!['localhost','127.0.0.1'].includes(original.hostname) || !['http:','https:'].includes(target.protocol)
        || target.username || target.password || target.search || target.hash || !validPath) {
      throw new YhtError('Integrated frontend endpoint must map a neutral build to a configured origin', {code: 'FRONTEND_ENDPOINT_MAPPING_INVALID'})
    }
    const fromPrefix = original.pathname === '/' ? original.origin : `${original.origin}${original.pathname.replace(/\/+$/, '')}`
    const targetCleanPath = target.pathname === '/' ? '' : target.pathname.replace(/\/+$/, '')
    const toPrefix = original.pathname !== '/' && targetCleanPath === ''
      ? `${target.origin}${original.pathname.replace(/\/+$/, '')}`
      : `${target.origin}${targetCleanPath}`
    if (mapping.has(fromPrefix) && mapping.get(fromPrefix) !== toPrefix) throw new YhtError('Conflicting frontend endpoint mapping', {code: 'FRONTEND_ENDPOINT_MAPPING_INVALID'})
    mapping.set(fromPrefix, toPrefix)
    if (targetCleanPath === '') {
      if (mapping.has(original.origin) && mapping.get(original.origin) !== target.origin) throw new YhtError('Conflicting frontend endpoint mapping', {code: 'FRONTEND_ENDPOINT_MAPPING_INVALID'})
      mapping.set(original.origin, target.origin)
    }
  }
  if (!mapping.size) throw new YhtError('Integrated frontend build metadata has no endpoint mapping', {code: 'FRONTEND_BUILD_METADATA_MISSING'})
  let changed = 0
  function visit(root) {
    for (const name of readdirSync(root)) {
      const file = path.join(root, name), stat = lstatSync(file)
      if (stat.isSymbolicLink()) throw new YhtError('Frontend symlink is not allowed', {code: 'FRONTEND_SYMLINK_REJECTED'})
      if (stat.isDirectory()) visit(file)
      else if (/\.(?:js|html|css|json)$/.test(name)) {
        const before = readFileSync(file, 'utf8')
        let after = before
        for (const [from,to] of mapping) after = after.split(from).join(to)
        if (after !== before) {atomicWrite(file, after, 0o644); changed++}
      }
    }
  }
  visit(directory)
  return {changedFiles: changed, configuredOrigins: [...mapping.values()]}
}
