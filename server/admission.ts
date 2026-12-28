import { check, valid, version } from '../domain/errors'
import { expiresOn } from '../miniprogram/shared/inputs'
import type { InvitePreview, Response } from '../miniprogram/shared/types'
import type { Context, Documents, EventDoc, Transaction, Bindings } from './store'
import { player } from './views'
import type { Payload } from './validators'

export function denied(code = 'INVALID_CREDENTIAL') {
  return {
    ok: false as const,
    code,
    message:
      code === 'RATE_LIMITED' ? '尝试过多，请 10 分钟后再试' : '邀请码无效或已失效，请核对或联系组织者重发',
  }
}
const verify = (ctx: Context, id: string, no: string, generation: number, code: string) =>
  ctx.hash(JSON.stringify(['admission', id, no, generation, code]))
const inviteKey = (ctx: Context, code: string) => ctx.hash('invite-code|' + code)
const historyMark = (ctx: Context, id: string, no: string, code: string) =>
  ctx.hash(JSON.stringify(['issued-before', id, no, code]))

// 旧版仅保存逐人校验值。仅核验刚收到的一个码，匹配多个人（含已作废记录）时拒绝猜测。
function legacyMatch(tx: Transaction, ctx: Context, code: string) {
  let match: Documents['inviteCodes'] | undefined
  for (const [eventId, admissions] of tx.legacyAdmissions?.() ?? []) {
    for (const [no, ad] of Object.entries(admissions.list)) {
      const current = !!ad.verifier && ctx.equal(ad.verifier, verify(ctx, eventId, no, ad.generation, code))
      if (!current && !ad.history?.includes(historyMark(ctx, eventId, no, code))) continue
      if (!current || match) return { conflict: true }
      match = { eventId, no, generation: ad.generation }
    }
  }
  return { match, conflict: false }
}

async function available(tx: Transaction, ctx: Context, code: string) {
  if (await tx.get('inviteCodes', inviteKey(ctx, code))) return false
  const prior = legacyMatch(tx, ctx, code)
  return !prior.conflict && !prior.match
}
// 预留时仅保存重试序号和带密钥的索引。组织者首次取码时才激活并开始计时。
function reservedCode(ctx: Context, id: string, no: string, slot: number) {
  const token = ctx.hash(JSON.stringify(['invite-reservation', id, no, slot]))
  return String(parseInt(token.slice(0, 12), 16) % 1_000_000).padStart(6, '0')
}
export async function reserveInvites(tx: Transaction, ctx: Context, e: EventDoc) {
  e.inviteSlots = {}
  for (const { no } of e.players) {
    for (let slot = 0; slot < 16; slot++) {
      const code = reservedCode(ctx, e.eventId, no, slot)
      if (!(await available(tx, ctx, code))) continue
      await tx.put('inviteCodes', inviteKey(ctx, code), { eventId: e.eventId, no, generation: 1 })
      e.inviteSlots[no] = slot
      break
    }
    // 极端情况下只延后该选手的发码，不影响锁定名单和抽签。
  }
}

export async function issue(tx: Transaction, ctx: Context, e: EventDoc, bindings: Bindings, p: Payload) {
  const id = e.eventId,
    no = p.playerId
  valid(typeof no === 'string' && e.players.some(r => r.no === no), '请核对参赛号')
  check(!bindings.some(b => b.no === no), 'ALREADY_BOUND', '该选手已认领。如需重绑，请先人工核验')
  const admissions = (await tx.get('admissions', id)) || { list: {} as Documents['admissions']['list'], indexed: true }
  const old = admissions.list[no],
    generation = (old?.generation || 0) + 1
  version(p.generation, generation - 1)
  let code = '',
    mark = ''
  // 与当前校验值分离，避免重发、消费或重绑后偶然再次生成同一码。
  const history = old?.history || []
  const slot = e.inviteSlots?.[no]
  if (slot !== undefined && !old) {
    const reserved = reservedCode(ctx, id, no, slot)
    const item = await tx.get('inviteCodes', inviteKey(ctx, reserved))
    if (item && item.eventId === id && item.no === no && item.generation === generation) code = reserved
  }
  if (e.inviteSlots) delete e.inviteSlots[no]
  // 兼容未预留邀请码的旧赛事，也用于作废重发。
  for (let i = 0; !code && i < 8; i++) {
    code = String(ctx.randomInt(1000000)).padStart(6, '0')
    if (
      !history.includes(historyMark(ctx, id, no, code)) &&
      (!old?.verifier || !ctx.equal(old.verifier, verify(ctx, id, no, old.generation, code))) &&
      await available(tx, ctx, code)
    ) break
    code = ''
  }
  check(code, 'RETRY', '请稍后重新发码')
  mark = historyMark(ctx, id, no, code)
  const expiresAt = expiresOn(e.eventDate, ctx.now)
  // 发码和占用索引在同一事务中完成。保留旧摘要，避免作废的码被另一场赛事重新发出。
  await tx.put('inviteCodes', inviteKey(ctx, code), { eventId: id, no, generation })
  admissions.list[no] = {
    verifier: verify(ctx, id, no, generation, code),
    history: [...history, mark],
    generation,
    expiresAt,
    usedAt: null,
  }
  await tx.put('admissions', id, admissions)
  return { no, code, expiresAt }
}
const pause = 600_000
function counter(current: Documents['limits'] | null, ctx: Context, id: string) {
  if (current && (!current.until || current.until > ctx.now)) return current
  return { eventId: id, failures: 0, until: 0, last: ctx.now }
}
const globalLimit = (ctx: Context) => ctx.hash('invite-limit|' + ctx.actor)
const claimLimits = (ctx: Context, id: string, no: string) => [
  ctx.hash('account-limit|' + id + '|' + ctx.actor),
  ctx.hash('number-limit|' + id + '|' + no),
]

export async function resolveCode(tx: Transaction, ctx: Context, p: Payload): Promise<Response<InvitePreview>> {
  const key = globalLimit(ctx)
  const limit = counter(await tx.get('limits', key), ctx, '')
  if (limit.until > ctx.now) return denied('RATE_LIMITED')
  const invalid = async () => {
    if (ctx.now - limit.last >= pause) limit.failures = 0
    limit.last = ctx.now
    if (++limit.failures >= 5) limit.until = ctx.now + pause
    await tx.put('limits', key, limit)
    return denied(limit.until > ctx.now ? 'RATE_LIMITED' : 'INVALID_CREDENTIAL')
  }
  const code = p.code
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return invalid()
  const entry = (await tx.get('inviteCodes', inviteKey(ctx, code))) ?? legacyMatch(tx, ctx, code).match
  if (!entry) return invalid()
  const { eventId: id, no, generation } = entry
  const ad = (await tx.get('admissions', id))?.list[no]
  if (!ad || ad.generation !== generation || ad.usedAt !== null || ad.expiresAt <= ctx.now ||
      !ad.verifier || !ctx.equal(ad.verifier, verify(ctx, id, no, generation, code))) return invalid()
  const e = await tx.get('events', id)
  if (!e || e.closed || e.phase === 'DRAFT') return invalid()
  const bindings = (await tx.get('bindings', id))?.list || []
  if (bindings.some(b => b.no === no)) return invalid()
  for (const k of claimLimits(ctx, id, no)) {
    if (((await tx.get('limits', k))?.until ?? 0) > ctx.now) return denied('RATE_LIMITED')
  }
  check(!bindings.some(b => b.actor === ctx.actor), 'ALREADY_BOUND', '你已加入这场赛事，请从「我的赛事」进入')
  const chars = Array.from(player(e, no).name)
  const name = chars.length > 1 ? chars[0] + '*' + (chars.length > 2 ? chars[chars.length - 1] : '') : '*'
  // 预览不消费码、切换赛事或重置限流。最终认领仍在 claim 的独立事务中重新验证。
  return { ok: true, revision: 0, data: { eventId: id, title: e.title, phase: e.phase, no, name } }
}
export async function claim(tx: Transaction, ctx: Context, e: EventDoc, bindings: Bindings, p: Payload) {
  const id = e.eventId,
    now = ctx.now
  check(!bindings.some(b => b.actor === ctx.actor), 'ALREADY_BOUND', '当前账号已认领，请返回参赛证')
  const no = typeof p.no === 'string' && /^\d{2}$/.test(p.no) ? p.no : 'unknown'
  const code = typeof p.code === 'string' && /^\d{6}$/.test(p.code) ? p.code : ''
  const keys = claimLimits(ctx, id, no)
  const global = await tx.get('limits', globalLimit(ctx))
  if (global && global.until > now) return denied('RATE_LIMITED')
  const limits: Documents['limits'][] = []
  for (const key of keys) limits.push(counter(await tx.get('limits', key), ctx, id))
  if (limits.some(c => c.until > now)) return denied('RATE_LIMITED')
  const admissions = await tx.get('admissions', id)
  const list = admissions?.list || {}
  const ad = list[no]
  const digest = verify(ctx, id, no, ad?.generation || 0, code)
  const verified = ctx.equal(ad?.verifier || ctx.hash('none'), digest)
  if (
    !verified ||
    !code ||
    !ad ||
    ad.usedAt !== null ||
    ad.expiresAt <= now ||
    bindings.some(b => b.no === no)
  ) {
    // 返回失败结果而非抛异常。计数和失败请求收据也必须提交。
    for (const [i, c] of limits.entries()) {
      c.last = now
      c.failures++
      if (c.failures >= 5) c.until = now + pause
      await tx.put('limits', keys[i], c)
    }
    return denied(limits.some(c => c.until > now) ? 'RATE_LIMITED' : 'INVALID_CREDENTIAL')
  }
  player(e, no)
  ad.usedAt = now
  ad.verifier = ''
  bindings.push({ actor: ctx.actor, no, generation: ad.generation, boundAt: now, revealedAt: null })
  await updateDirectory(tx, ctx.actor, e, true)
  await tx.put('admissions', id, { ...admissions, list })
  await tx.put('bindings', id, { list: bindings })
  for (const key of keys) await tx.put('limits', key, counter(null, ctx, id))
  if (global) await tx.put('limits', globalLimit(ctx), counter(null, ctx, ''))
  return { ok: true as const, no }
}
export async function updateDirectory(tx: Transaction, actor: string, e: EventDoc, include: boolean) {
  const events = ((await tx.get('accounts', actor))?.events || []).filter(item => item.eventId !== e.eventId)
  if (include || e.owner === actor)
    events.unshift({ eventId: e.eventId, title: e.title, owner: e.owner === actor })
  await tx.put('accounts', actor, { events })
}
export async function rebind(tx: Transaction, e: EventDoc, bindings: Bindings, no: unknown) {
  const old = bindings.find(b => b.no === no)
  valid(old, '该选手没有有效绑定')
  const id = e.eventId,
    admissions = await tx.get('admissions', id)
  const prefs = await tx.get('preferences', id)
  await updateDirectory(tx, old.actor, e, false)
  if (admissions?.list[old.no]) {
    const ad = admissions.list[old.no]
    ad.expiresAt = 0
    ad.verifier = ''
    ad.generation++
    await tx.put('admissions', id, admissions)
  }
  if (prefs) {
    delete prefs.list[old.no]
    await tx.put('preferences', id, prefs)
  }
  await tx.put('bindings', id, { list: bindings.filter(b => b !== old) })
  return old.no
}
