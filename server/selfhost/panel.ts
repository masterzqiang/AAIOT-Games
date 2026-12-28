import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Options } from './api'

// For the panel's non-root, single-process project only. Keep the project
// completely separate from the Nginx document root, including on upgrades.
export function panelSettings(root: string): Options {
  if (process.getuid?.() === 0) throw Error('请使用非 root 账号启动赛事项目')
  const appid = process.env.WX_APPID || ''
  if (!/^wx[a-z0-9]{16}$/i.test(appid)) throw Error('请配置 WX_APPID')
  const dir = join(root, 'private')
  if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
  const stat = lstatSync(dir)
  if (!stat.isDirectory() || (process.platform !== 'win32' &&
      ((stat.mode & 0o077) || stat.uid !== process.getuid?.())))
    throw Error('请检查项目数据目录归属和私有权限')
  const database = join(dir, 'events.sqlite')
  const key = join(dir, 'event.key')
  const secret = join(dir, 'wx-app-secret.txt')
  const admin = join(dir, 'organizer-id.txt')
  const init = (path: string, value: string) =>
    writeFileSync(path, value, { flag: 'wx', mode: 0o600, encoding: 'utf8' })
  function value(path: string, pattern: RegExp) {
    try {
      const s = lstatSync(path)
      if (!s.isFile() || s.nlink !== 1 || s.size > 256) return ''
      const content = readFileSync(path, 'utf8').trim()
      return pattern.test(content) ? content : ''
    } catch {
      return ''
    }
  }
  if (!existsSync(key)) {
    if (existsSync(database)) throw Error('请从原备份还原赛事密钥')
    init(key, randomBytes(32).toString('hex'))
  }
  const eventSecret = value(key, /^[0-9a-f]{64}$/)
  if (!eventSecret) throw Error('请检查赛事密钥')
  if (!existsSync(secret)) init(secret, '')
  if (!existsSync(admin)) init(admin, '')
  if (existsSync(database) && !lstatSync(database).isFile()) throw Error('赛事数据库路径异常')
  return {
    appid, database, eventSecret,
    get appSecret() { return value(secret, /^[a-zA-Z0-9_-]{24,128}$/) },
    get admin() { return value(admin, /^[0-9a-f]{64}$/) },
  }
}
