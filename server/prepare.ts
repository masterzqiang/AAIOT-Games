import { check, valid, version } from '../domain/errors'
import { pair } from '../domain/tournament'
import { previewRoster } from '../miniprogram/shared/inputs'
import type { Action, Call, Player, Team } from '../miniprogram/shared/types'
import type { Context, Store } from './store'
import { canonical, content } from './validators'

const queries: Action[] = [
  'listMine',
  'resolveCode',
  'getHome',
  'getHost',
  'previewRoster',
  'getLobby',
  'getPartner',
  'getBoard',
  'previewCorrection',
  'getAudit',
]
const mutations: Action[] = [
  'createEvent',
  'saveRoster',
  'pairOnce',
  'issueCode',
  'claim',
  'rebindPlayer',
  'revealMine',
  'savePreference',
  'renameTeam',
  'startGroups',
  'setResult',
  'resolveTie',
  'confirmGroups',
  'correctResult',
]
const owners: Action[] = [
  'previewRoster',
  'saveRoster',
  'getHost',
  'pairOnce',
  'issueCode',
  'rebindPlayer',
  'startGroups',
  'setResult',
  'resolveTie',
  'confirmGroups',
  'previewCorrection',
  'correctResult',
  'getAudit',
]
const members: Action[] = ['getLobby', 'revealMine', 'getPartner', 'savePreference', 'renameTeam']
const revealedOnly: Action[] = ['getPartner', 'savePreference', 'renameTeam']
export const forbidden = (allowed: unknown) => check(allowed, 'FORBIDDEN', '无权执行此操作，请核对活动和身份')
export async function prepare(store: Store, ctx: Context, call: Call) {
  forbidden(ctx.actor)
  valid(call && typeof call === 'object' && JSON.stringify(call).length < 64000, '请求数据格式异常或过长')
  const { action, requestId, payload: p = {} } = call
  const write = mutations.includes(action)
  valid(write || queries.includes(action), '不支持的操作')
  valid(p && typeof p === 'object' && !Array.isArray(p))
  if (write)
    valid(typeof requestId === 'string' && /^[a-zA-Z0-9_-]{8,96}$/.test(requestId), '缺少有效的请求编号')
  const create = action === 'createEvent'
  if (create) forbidden(ctx.canCreate)
  const id = create ? 'e' + ctx.hash('event|' + ctx.actor + '|' + requestId).slice(0, 24) : call.eventId || ''
  if (action !== 'listMine' && action !== 'resolveCode')
    valid(typeof id === 'string' && /^[a-zA-Z0-9_-]{6,32}$/.test(id), '请从有效的赛事邀请进入')
  const ownerOnly = owners.includes(action) || (action === 'getBoard' && p.manage === true)
  const member = members.includes(action)
  const afterReveal = revealedOnly.includes(action)
  // 身份、目标和胜者一律服务端推导。拒绝给私有接口指定他人。
  if (member || action === 'getBoard')
    forbidden(
      !['playerId', 'target', 'targetId', 'teamId', 'actor', 'no', 'account', 'openid'].some(k => k in p),
    )
  const key = ctx.hash('command|' + id + '|' + ctx.actor + '|' + requestId)
  const fingerprint = write ? ctx.hash('params|' + action + '|' + canonical(p)) : ''
  // 已提交的请求无需重新送审。事务内仍要复核权限、收据和指纹，防止清理后绕过内容审核。
  const needsReview =
    !!ctx.review && ['createEvent', 'saveRoster', 'renameTeam', 'savePreference'].includes(action)
  const receiptOnly = needsReview && Boolean(await store.get('commands', key))
  let candidate: { players: Player[]; teams: Team[] } | undefined
  // 事务外生成候选。因冲突重试的每次事务都会重新检查身份、阶段、版本。
  if (action === 'pairOnce') {
    const e = await store.get('events', id)
    check(!e?.closed, 'NOT_FOUND', '活动不存在或已关闭，请核对邀请')
    forbidden(e && e.owner === ctx.actor)
    if (e?.phase === 'DRAFT') {
      const draft = await store.get('rosters', id)
      version(p.rosterVersion, draft?.version || 0)
      const r = previewRoster(draft?.rows || [])
      check(r.valid, 'INVALID_ROSTER', '需要恰好 24 位信息有效且不重名的选手')
      candidate = {
        players: r.rows.map(({ no, name, avatar }) => ({ no, name, avatar })),
        teams: pair(
          r.rows.map(({ no, sex }) => ({ no, sex: sex === '男' ? 'M' : 'F' })),
          ctx.randomInt,
        ),
      }
    }
  }
  if (ctx.review && needsReview && !receiptOnly) {
    // 文本安全接口在事务外执行，先校验调用者，避免越权触发审核。
    if (!create) {
      const e = await store.get('events', id)
      check(!e?.closed, 'NOT_FOUND', '活动不存在或已关闭，请核对邀请')
      if (ownerOnly) {
        forbidden(e && e.owner === ctx.actor)
        check(e?.phase === 'DRAFT', 'LOCKED', '名单已经锁定，请刷新')
      } else {
        const b = (await store.get('bindings', id))?.list.find(x => x.actor === ctx.actor)
        forbidden(e && b && (e.phase !== 'PAIRED' || b.revealedAt !== null))
        check(
          action === 'renameTeam' ? e?.phase === 'PAIRED' : e?.phase !== 'DONE',
          'LOCKED',
          '赛事阶段已变化，请刷新',
        )
      }
    }
    const text = content(action, p)
    if (text) await ctx.review(text)
  }
  return {
    action,
    p,
    id,
    key,
    fingerprint,
    write,
    ownerOnly,
    member,
    afterReveal,
    create,
    candidate,
    receiptOnly,
  }
}
