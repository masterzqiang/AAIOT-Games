import { check, RuleError, valid, version } from '../domain/errors'
import { confirm, correction, decide, ids, schedule, setResult, stage } from '../domain/tournament'
import { compareKey, day, displayName, groups, previewRoster } from '../miniprogram/shared/inputs'
import type {
  Action,
  AuditEntry,
  Call,
  Decision,
  Group,
  Home,
  Host,
  Partner,
  Response,
} from '../miniprogram/shared/types'
import { claim, denied, issue, rebind, reserveInvites, resolveCode, updateDirectory } from './admission'
import { forbidden, prepare } from './prepare'
import { auditSize, blankEvent } from './store'
import type { Context, Documents, Store, Transaction } from './store'
import { canonical, readDate, readRows, readTags, textField } from './validators'
import { board, info, lobby, mine, partner, player, preference } from './views'

export async function execute(store: Store, ctx: Context, call: Call): Promise<Response> {
  try {
    const request = await prepare(store, ctx, call)
    return await store.run(tx => dispatch(tx, ctx, request))
  } catch (err) {
    if (err instanceof RuleError) {
      return {
        ok: false,
        code: err.code,
        message: err.message,
        ...(err.latestVersion === undefined ? {} : { latestVersion: err.latestVersion }),
        ...(err.currentName === undefined ? {} : { currentName: err.currentName }),
      }
    }
    // 绝不向调用方或控制台泄漏 SDK 的内部参数、调用人或输入。
    return { ok: false, code: 'UNAVAILABLE', message: '服务暂时不可用，请刷新核对后重试' }
  }
}
type Prepared = Awaited<ReturnType<typeof prepare>>
async function dispatch(tx: Transaction, ctx: Context, r: Prepared): Promise<Response> {
  const { id, action, p, key, write, create, fingerprint, candidate } = r
  const { actor, now } = ctx
  if (action === 'resolveCode') return resolveCode(tx, ctx, p)
  if (action === 'listMine')
    return {
      ok: true,
      revision: 0,
      data: { canCreate: ctx.canCreate, events: (await tx.get('accounts', actor))?.events || [] },
    }
  const current = await tx.get('events', id)
  check(!current?.closed && (create || current), 'NOT_FOUND', '活动不存在或已关闭，请核对邀请')
  const e = current || blankEvent(id, textField(p.title, 28, '赛事名称'), readDate(p.eventDate), actor)
  const owner = e.owner === actor
  const bindings = (await tx.get('bindings', id))?.list || []
  const b = bindings.find(v => v.actor === actor)
  const no = b?.no || ''
  const visible = Boolean(b && (b.revealedAt !== null || e.phase !== 'PAIRED'))
  if (r.ownerOnly || create) forbidden(owner)
  if (r.member) forbidden(b && e.phase !== 'DRAFT')
  if (r.afterReveal) forbidden(visible)
  if (action === 'getBoard') forbidden(e.phase !== 'DRAFT' && (visible || owner))
  // 旧版随机头像可能和名单不符。仅在需要展示人物时用同版锁定名单校正，
  // 保持已存队伍、认领、比分、版本和操作记录不变，选手接口仍然不含性别字段。
  async function readRoster() {
    const doc = await tx.get('rosters', id)
    return { version: doc?.version, roster: previewRoster(doc?.rows || []) }
  }
  async function displayEvent(saved?: Awaited<ReturnType<typeof readRoster>>) {
    if (e.portraitVersion === 2 || !e.players.length) return e
    const { version, roster } = saved || await readRoster()
    if (version !== e.rosterVersion || !roster.valid || roster.rows.length !== e.players.length) return e
    const players = e.players.map(p => {
      const row = roster.rows[Number(p.no) - 1]
      return row && row.no === p.no && row.name === p.name ? { ...p, avatar: row.avatar } : p
    })
    return { ...e, players }
  }
  const ok = (data: unknown): Response => ({ ok: true, revision: e.revision, data })
  const pref = async () => (await tx.get('preferences', id))?.list || {}
  const prior = write ? await tx.get('commands', key) : null
  check(!r.receiptOnly || prior, 'RETRY', '请求记录已过期，请刷新后重试')
  // 认领后才有绑定。即便同一账号重新认领原号码，也不能重放上一轮的揭晓或写入回执。
  const subject = () => {
    const bound = bindings.find(x => x.actor === actor)
    return bound ? bound.no + '#' + (bound.generation || 0) : ''
  }
  const saveReceipt = async (failure = '') => {
    await tx.put('commands', key, {
      eventId: id,
      actor,
      action,
      fingerprint,
      revision: e.revision,
      failure,
      expiresAt: now + 30 * day,
      subject: r.member || action === 'claim' ? subject() : '',
    })
  }
  if (prior) {
    check(
      prior.fingerprint === fingerprint && prior.action === action,
      'REQUEST_REUSED',
      '同一请求编号不能提交不同内容',
    )
    if (prior.failure) return denied(prior.failure)
    if (r.member || action === 'claim') forbidden(b && subject() === prior.subject)
    const data =
      action === 'revealMine'
        ? lobby(await displayEvent(), no, visible)
        : { eventId: id, pairVersion: e.pairVersion, committed: true }
    return { ok: true, revision: e.revision, replay: true, data }
  }
  const requirePhase = (...phases: string[]) =>
    check(phases.includes(e.phase), 'LOCKED', '赛事阶段已变化，此操作已锁定，请刷新')
  const expected = () => version(p.expectedVersion, e.revision)
  const hasPairs = () => check(e.phase !== 'DRAFT', 'LOCKED', '请先锁定名单并完成配对')
  const auditKey = (page: number) => ctx.hash('log|' + id + '|' + page)
  let log: Omit<AuditEntry, 'revision'> | null = null
  function note(action: Action, target: string, summary: string, reason = '') {
    log = { action, target, summary, reason, at: now }
  }
  let changed = true,
    result: unknown
  switch (action) {
    case 'createEvent': {
      check(!current, 'LOCKED', '该赛事已创建，请在我的赛事中查看')
      await updateDirectory(tx, actor, e, true)
      note(action, '', '创建赛事')
      break
    }
    case 'getHome': {
      return ok({
        ...info(e),
        isOwner: owner,
        canCreate: ctx.canCreate,
        me: b ? player(await displayEvent(), no) : null,
        revealed: !!b && b.revealedAt !== null,
        teamId: visible ? mine(e, no).teamId : '',
      } satisfies Home)
    }
    case 'getHost': {
      const saved = await readRoster()
      const roster = saved.roster
      const shown = await displayEvent(saved)
      const list = (await tx.get('admissions', id))?.list || {}
      const statuses: Host['statuses'] = shown.players.map(v => {
        const a = list[v.no]
        return {
          ...player(shown, v.no),
          state: bindings.some(x => x.no === v.no)
            ? 'CLAIMED'
            : !a || !a.verifier
              ? 'NONE'
              : a.expiresAt <= now
                ? 'EXPIRED'
                : 'ISSUED',
          generation: a?.generation || 0,
          expiresAt: a?.expiresAt || 0,
        }
      })
      return ok({
        ...info(e),
        rosterVersion: e.rosterVersion,
        pairVersion: e.pairVersion,
        roster,
        statuses,
      } satisfies Host)
    }
    case 'previewRoster':
    case 'saveRoster': {
      requirePhase('DRAFT')
      const rows = readRows(p),
        preview = previewRoster(rows)
      if (action === 'previewRoster') return ok(preview)
      version(p.rosterVersion, e.rosterVersion)
      e.rosterVersion++
      await tx.put('rosters', id, { rows, version: e.rosterVersion })
      result = { preview, rosterVersion: e.rosterVersion }
      note(action, '', '保存名单草稿，共 ' + rows.length + ' 人')
      break
    }
    case 'pairOnce': {
      if (e.phase === 'DRAFT') {
        version(p.rosterVersion, e.rosterVersion)
        const draft = await tx.get('rosters', id)
        check(
          candidate && draft && draft.version === e.rosterVersion && previewRoster(draft.rows).valid,
          'INVALID_ROSTER',
          '名单已变化，请重新核对',
        )
        e.players = candidate.players
        if (p.reserveInvites === true) await reserveInvites(tx, ctx, e)
        e.portraitVersion = 2
        e.teams = candidate.teams
        e.game = schedule()
        e.pairVersion = 1
        e.phase = 'PAIRED'
        note(action, '', '锁定名单，生成 12 队与 16 场对阵')
      } else changed = false
      result = { pairVersion: e.pairVersion }
      break
    }
    case 'issueCode': {
      hasPairs()
      const issued = await issue(tx, ctx, e, bindings, p)
      result = issued
      note(action, issued.no + ' 号', '单独发码')
      break
    }
    case 'claim': {
      hasPairs()
      const c = await claim(tx, ctx, e, bindings, p)
      if (!c.ok) {
        await saveReceipt(c.code)
        return c
      }
      result = { me: player(await displayEvent(), c.no) }
      break
    }
    case 'rebindPlayer': {
      hasPairs()
      expected()
      const reason = textField(p.reason, 100, '核验原因')
      const number = await rebind(tx, e, bindings, p.playerId)
      note(action, number + ' 号', '核验后解除原绑定，保留队伍', reason)
      break
    }
    case 'getLobby':
      return ok(lobby(await displayEvent(), no, visible))
    case 'revealMine': {
      if (b!.revealedAt === null) {
        b!.revealedAt = now
        await tx.put('bindings', id, { list: bindings })
      } else changed = false
      result = lobby(await displayEvent(), no, true)
      break
    }
    case 'getPartner': {
      const shown = await displayEvent()
      const team = mine(e, no),
        mate = partner(shown, team, no),
        prefs = await pref()
      return ok({
        team,
        me: player(shown, no),
        mate,
        mine: preference(prefs[no]),
        theirs: preference(prefs[mate.no]),
        phase: e.phase,
      } satisfies Partner)
    }
    case 'savePreference': {
      requirePhase('PAIRED', 'GROUP', 'SEMI', 'MEDALS')
      const list = await pref(),
        currentVersion = list[no]?.version ?? 0
      version(p.version, currentVersion)
      list[no] = {
        tags: readTags(p.tags),
        intro: textField(p.intro, 60, '留言', true),
        version: currentVersion + 1,
      }
      await tx.put('preferences', id, { list })
      break
    }
    case 'renameTeam': {
      requirePhase('PAIRED')
      const team = mine(e, no)
      version(p.nameVersion, team.nameVersion, displayName(team.teamId, team.name))
      const name = textField(p.name, 8, '队名'),
        label = compareKey(name)
      const reserved = ids.some(t => t !== team.teamId && [compareKey(t), compareKey(t + '队')].includes(label))
      check(
        !reserved &&
          !e.teams.some(t => t.teamId !== team.teamId && compareKey(displayName(t.teamId, t.name)) === label),
        'NAME_TAKEN',
        '队名已被使用，请换一个名字',
      )
      team.name = name
      team.nameVersion++
      result = team
      break
    }
    case 'getBoard': {
      if (p.sinceRevision === e.revision) return ok({ unchanged: true })
      return ok(board(await displayEvent(), visible ? no : '', owner, owner && p.manage === true))
    }
    case 'startGroups': {
      requirePhase('PAIRED')
      expected()
      e.phase = 'GROUP'
      note(action, '', '锁定队名，小组赛开始')
      break
    }
    case 'resolveTie': {
      requirePhase('GROUP')
      expected()
      const g = p.group as Group
      valid(groups.includes(g))
      const decision = { method: p.method, order: p.order } as Decision
      decide(e.game, g, decision)
      note(
        action,
        g + ' 组',
        (decision.method === 'SERVICE' ? '发球加赛' : '重发仍平，现场抽签') +
          ' · ' +
          decision.order.join(' › '),
      )
      break
    }
    case 'confirmGroups': {
      requirePhase('GROUP')
      expected()
      confirm(e.game)
      e.phase = 'SEMI'
      result = e.game.confirmed
      note(action, '四强', Object.values(e.game.confirmed!.qualifiers).join('、') + ' 晋级')
      break
    }
    case 'setResult':
    case 'previewCorrection':
    case 'correctResult': {
      requirePhase('GROUP', 'SEMI', 'MEDALS', 'DONE')
      const input = {
        matchId: p.matchId,
        score: p.score,
        court: p.court,
        timed: p.timed,
        matchVersion: p.matchVersion,
      }
      if (action === 'setResult') {
        check(e.phase !== 'DONE', 'LOCKED', '比赛已结束，仅可更正比分')
        setResult(e.game, input)
        note(
          action,
          String(input.matchId),
          (input.score as number[]).join(' : ') + (input.timed ? ' · 限时' : ''),
        )
      } else {
        expected()
        const reason = textField(p.reason, 100, '更正原因')
        const { game, change } = correction(e.game, input)
        const token = ctx.hash(canonical(['correction', actor, id, e.revision, change, reason]))
        if (action === 'previewCorrection') return ok({ change, token })
        check(
          typeof p.token === 'string' && ctx.equal(p.token, token),
          'PREVIEW_REQUIRED',
          '请先预览本次更正并确认影响',
        )
        e.game = game
        const describe = (score: number[], court: number | null, timed: boolean) =>
          score.join(':') + (court ? ' / ' + court + ' 号场' : '') + (timed ? ' / 限时' : '')
        note(
          action,
          change.matchId,
          describe(change.before, change.oldCourt, change.oldTimed) +
            ' → ' +
            describe(change.after, change.newCourt, change.newTimed) +
            '。' +
            change.impacts.join('。'),
          reason,
        )
      }
      e.phase = stage(e.game)
      break
    }
    case 'getAudit': {
      const last = Math.max(0, Math.ceil(e.auditCount / auditSize) - 1)
      const page =
        typeof p.page === 'number' && Number.isInteger(p.page) && p.page >= 0 && p.page <= last ? p.page : last
      const rows = (await tx.get('audit', auditKey(page)))?.rows || []
      return ok({
        page,
        last,
        rows: rows
          .map(({ at, action, target, reason, summary, revision }) => ({
            at,
            action,
            target,
            reason,
            summary,
            revision,
          }))
          .reverse(),
      })
    }
    default:
      valid(false)
  }
  if (changed) {
    e.revision++
    if (log) {
      const page = auditKey(Math.floor(e.auditCount / auditSize))
      const history: Documents['audit'] = (await tx.get('audit', page)) || { eventId: id, rows: [] }
      history.rows.push(Object.assign({ actor, revision: e.revision }, log))
      e.auditCount++
      await tx.put('audit', page, history)
    }
    await tx.put('events', id, e)
  }
  await saveReceipt()
  return ok(result || info(e))
}
