import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import type { Call, Response } from '../miniprogram/shared/types'
import { RuleError } from '../domain/errors'
import { execute } from './service'
import type { Collection, Documents, Store, Transaction } from './store'

interface Database {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ data: Record<string, unknown> | null }>
      set(arg: { data: object }): Promise<unknown>
    }
  }
}
interface CloudDatabase extends Database {
  runTransaction<T>(work: (tx: Database) => Promise<T>, retries: number): Promise<T>
}
interface WxServer {
  init(params: object): void
  database(options: object): CloudDatabase
  DYNAMIC_CURRENT_ENV: symbol
  createNewInstance(options: { env: symbol; secretId: string; secretKey: string }): Pick<WxServer, 'openapi'>
  getWXContext(): { OPENID?: string; APPID?: string }
  openapi: { security: { msgSecCheck(params: object): Promise<{ result?: { suggest?: string } }> } }
}

function reader(db: Database) {
  return async <K extends Collection>(name: K, key: string): Promise<Documents[K] | null> => {
    const { data } = await db.collection(name).doc(key.slice(0, 32)).get()
    if (!data) return null
    // 不能将数据库附加的 _id 写回。
    const { _id, _openid, ...row } = data
    return row as unknown as Documents[K]
  }
}
export function databaseStore(db: CloudDatabase): Store {
  return {
    get: reader(db),
    run: <T>(work: (tx: Transaction) => Promise<T>) =>
      db.runTransaction(async tx => {
        // 让事务内所有读操作先于写操作。回调冲突重试时使用全新的快照与写集合。
        const pending = new Map<string, { name: Collection; key: string; value: object }>()
        const read = reader(tx)
        const result = await work({
          async get<K extends Collection>(name: K, key: string) {
            const saved = pending.get(name + '/' + key)
            return saved ? (saved.value as Documents[K]) : read(name, key)
          },
          async put(name, key, value) {
            pending.set(name + '/' + key, { name, key, value })
          },
        })
        for (const { name, key, value } of pending.values())
          await tx.collection(name).doc(key.slice(0, 32)).set({ data: value })
        return result
      }, 6),
  }
}

export async function invoke(cloud: WxServer, call: Call, config: NodeJS.ProcessEnv): Promise<Response> {
  try {
    const { OPENID: openid, APPID: app } = cloud.getWXContext()
    if (!config.ALLOWED_APPID)
      return { ok: false, code: 'CONFIG_REQUIRED', message: '请管理员先配置云函数的应用标识' }
    if (!openid || !app || config.ALLOWED_APPID !== app) {
      return { ok: false, code: 'FORBIDDEN', message: '请通过本小程序打开赛事' }
    }
    const secret = config.EVENT_SECRET
    if (!secret || Buffer.byteLength(secret.trim()) < 32)
      return { ok: false, code: 'CONFIG_REQUIRED', message: '请管理员先按部署文档配置云函数密钥' }
    const hash = (s: string) => createHmac('sha256', secret).update(s).digest('hex')
    const actor = hash('account|' + app + '|' + openid)
    const canCreate = (config.EVENT_ADMINS || '')
      .split(',')
      .map(v => v.trim())
      .includes(openid)
    const store = databaseStore(cloud.database({ throwOnNotFound: false }))
    return await execute(
      store,
      {
        actor,
        canCreate,
        now: Date.now(),
        hash,
        randomInt: n => randomInt(n),
        equal(a, b) {
          const left = Buffer.from(a),
            right = Buffer.from(b)
          return left.length === right.length && timingSafeEqual(left, right)
        },
        async review(text) {
          try {
            if (text.length > 2400) throw new RuleError('INVALID_INPUT', '请缩短需要审核的文字')
            // PG 环境的微信云调用可单独使用专用凭据。身份、数据库和事务始终走默认实例。
            const secretId = config.WX_REVIEW_SECRET_ID?.trim()
            const secretKey = config.WX_REVIEW_SECRET_KEY?.trim()
            const reviewer = secretId && secretKey
              ? cloud.createNewInstance({ env: cloud.DYNAMIC_CURRENT_ENV, secretId, secretKey })
              : cloud
            const checked = await reviewer.openapi.security.msgSecCheck({
              version: 2,
              scene: call.action === 'savePreference' ? 1 : 2,
              openid,
              content: text,
            })
            if (!checked.result?.suggest) throw new Error('CHECK_FAILED')
            if (checked.result.suggest !== 'pass')
              throw new RuleError('CONTENT_REJECTED', '文字未通过审核，请检查后重新提交')
          } catch (err) {
            if (err instanceof RuleError) throw err
            throw new RuleError('REVIEW_UNAVAILABLE', '文字审核服务暂不可用，请稍后重试或联系组织者检查云权限')
          }
        },
      },
      call,
    )
  } catch {
    return { ok: false, code: 'UNAVAILABLE', message: '云服务未就绪，请稍后再试' }
  }
}

export async function main(event: Call): Promise<Response> {
  try {
    const cloud: WxServer = require('wx-server-sdk')
    cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV, throwOnNotFound: false })
    return await invoke(cloud, event, process.env)
  } catch {
    return { ok: false, code: 'UNAVAILABLE', message: '请管理员核对云函数环境和运行时依赖' }
  }
}
