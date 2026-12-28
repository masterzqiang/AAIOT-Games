import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { isIP } from 'node:net'
import type { Call } from '../../miniprogram/shared/types'
import { execute } from '../service'
import { openStore } from './store'
import { wechat } from './wechat'

export const sessionSeconds = 90 * 60
const prefix = '/aaiot/'
const maxBody = 128 * 1024
export interface Options {
  appid: string
  appSecret: string
  eventSecret: string
  admin: string
  database: string
}

export function settings(env: NodeJS.ProcessEnv, database: string): Options {
  const { WX_APPID: appid = '', WX_APP_SECRET: appSecret = '', EVENT_SECRET: eventSecret = '',
    EVENT_ADMIN_ID: admin = '' } = env
  if (!/^wx[0-9a-z]{16}$/i.test(appid)) throw Error('请配置 WX_APPID')
  if (!/^[a-zA-Z0-9_-]{24,128}$/.test(appSecret)) throw Error('请配置 WX_APP_SECRET')
  if (!/^[0-9a-f]{64}$/.test(eventSecret)) throw Error('请配置 EVENT_SECRET')
  if (admin && !/^[0-9a-f]{64}$/.test(admin)) throw Error('请检查 EVENT_ADMIN_ID')
  return { appid, appSecret, eventSecret, admin, database }
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(data))
}
function fail(res: ServerResponse, status: number, code: string, message: string) {
  json(res, status, { ok: false, code, message })
}
async function read(req: IncomingMessage, limit: number) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '') ||
      req.headers['content-encoding'] || Number(req.headers['content-length']) > limit) return null
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > limit) return null
    parts.push(part)
  }
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

export function createApi(options: Options, request = fetch, clock = Date.now) {
  const { appid } = options
  const hash = (s: string) => createHmac('sha256', options.eventSecret).update(s).digest('hex')
  const db = openStore(options.database, hash('database|' + appid))
  let activeSecret = options.appSecret
  let wechatClient = wechat(appid, activeSecret, request)
  type Identity = { openid: string; actor: string; until: number }
  const sessions = new Map<string, Identity>()
  const buckets = new Map<string, { until: number; hits: number }>()
  function limited(ip: string, now: number) {
    for (const [id, row] of buckets) if (row.until <= now) buckets.delete(id)
    if (!buckets.has(ip)) {
      if (buckets.size >= 512) return true
      buckets.set(ip, { until: now + 60_000, hits: 0 })
    }
    return ++buckets.get(ip)!.hits > 120
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (req.url === prefix + 'health' && req.method === 'GET') {
      await db.store.get('events', 'health')
      return json(res, 200, { ok: true, service: 'aaiot-ball' })
    }
    const login = req.url === prefix + 'v1/login'
    if (!login && req.url !== prefix + 'v1/event') return fail(res, 404, 'NOT_FOUND', '接口不存在')
    if (req.method !== 'POST') return fail(res, 405, 'INVALID_INPUT', '请使用 POST')
    const now = clock()
    // A panel installation can start before the operator supplies the WeChat
    // credential. Do not call WeChat or accept old sessions during rotation.
    const secret = options.appSecret
    if (activeSecret !== secret) {
      sessions.clear()
      activeSecret = secret
      wechatClient = wechat(appid, secret, request)
    }
    const wx = wechatClient
    if (login) {
      // Nginx overwrites this header. The service only listens on loopback.
      const ip = req.headers['x-real-ip']
      if (limited(typeof ip === 'string' && isIP(ip) ? ip : 'local', now))
        return fail(res, 429, 'RATE_LIMITED', '登录请求过多，请稍候再试')
      const body = await read(req, 2048)
      if (typeof body?.code !== 'string' || !/^[!-~]{6,256}$/.test(body.code) || Object.keys(body).length !== 1)
        return fail(res, 400, 'INVALID_INPUT', '请重新从微信登录')
      if (!secret) return fail(res, 503, 'UNAVAILABLE', '微信登录暂未就绪')
      const openid = await wx.login(body.code)
      if (wx !== wechatClient || secret !== options.appSecret)
        return fail(res, 503, 'UNAVAILABLE', '登录配置已更新，请重试')
      if (!openid) return fail(res, 401, 'LOGIN_FAILED', '微信登录凭证已失效，请刷新')
      const actor = hash('account|' + appid + '|' + openid)
      const token = randomBytes(32).toString('base64url')
      const previous: string[] = []
      for (const [id, row] of sessions) {
        if (row.until <= now) sessions.delete(id)
        else if (row.actor === actor) previous.push(id)
      }
      // A single account reopening the app cannot crowd out the other players.
      if (previous.length >= 8) sessions.delete(previous[0])
      if (sessions.size >= 1024) return fail(res, 503, 'UNAVAILABLE', '当前登录人数较多，请稍后再试')
      sessions.set(token, { openid, actor, until: now + sessionSeconds * 1000 })
      return json(res, 200, { ok: true, token, accountId: actor, expiresIn: sessionSeconds })
    }
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.headers.authorization || '')?.[1] || ''
    const session = sessions.get(token)
    if (!session || session.until <= now) {
      sessions.delete(token)
      return fail(res, 401, 'SESSION_EXPIRED', '微信登录已过期，请刷新')
    }
    const body = await read(req, maxBody)
    if (!body || typeof body.action !== 'string' ||
        Object.keys(body).some(k => !['eventId', 'action', 'payload', 'requestId'].includes(k)))
      return fail(res, 400, 'INVALID_INPUT', '请求格式有误或内容过长')
    const call = body as unknown as Call
    const admin = options.admin
    const result = await execute(db.store, {
      actor: session.actor,
      canCreate: admin !== '' && admin === session.actor,
      now, hash, randomInt,
      equal(a, b) {
        const left = Buffer.from(a), right = Buffer.from(b)
        return left.length === right.length && timingSafeEqual(left, right)
      },
      review: text => wx.review(session.openid, text, call.action === 'savePreference' ? 1 : 2),
    }, call)
    json(res, 200, result)
  }
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000, maxHeaderSize: 8192 }, (req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent && !res.destroyed)
        fail(res, 503, 'UNAVAILABLE', '服务暂不可用，请检查微信配置或稍后重试')
    })
  })
  const cleanup = setInterval(() => {
    const now = clock()
    for (const [id, row] of sessions) if (row.until <= now) sessions.delete(id)
  }, 60_000)
  cleanup.unref()
  return {
    server,
    async close() {
      clearInterval(cleanup)
      if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()))
      sessions.clear()
      await db.close()
    },
  }
}
