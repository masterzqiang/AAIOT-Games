import type {
  Change,
  Court,
  Decision,
  Game,
  Group,
  Match,
  Phase,
  Ranking,
  Results,
  Score,
  Sex,
  Standing,
  Team,
} from '../miniprogram/shared/types'
import { groups, isScoreValid, two } from '../miniprogram/shared/inputs'
import { check, valid, version } from './errors'
export { isScoreValid }

export const ids = groups.flatMap(g => [g + '1', g + '2', g + '3'])
export const groupIds = (group: Group) => [group + '1', group + '2', group + '3']
export type RandomInt = (exclusive: number) => number
export function shuffle<T>(items: T[], pick: RandomInt): T[] {
  const result = items.slice()
  for (let end = result.length - 1; end > 0; end--) {
    const i = pick(end + 1)
    valid(Number.isInteger(i) && i >= 0 && i <= end)
    const item = result[i]
    result[i] = result[end]
    result[end] = item
  }
  return result
}
export function pair(players: { no: string; sex: Sex }[], pick: RandomInt): Team[] {
  check(
    players.length === 24 &&
      players.every(p => p && (p.sex === 'F' || p.sex === 'M')) &&
      players
        .map(p => p.no)
        .sort()
        .every((n, i) => n === two(i + 1)),
    'INVALID_ROSTER',
    '请核对 24 位参赛选手及编号',
  )
  const pool = (s: Sex) =>
    shuffle(
      players.filter(p => p.sex === s).map(p => p.no),
      pick,
    )
  const males = pool('M'),
    females = pool('F'),
    pairs: string[][] = []
  while (males.length && females.length) pairs.push([males.pop()!, females.pop()!])
  const rest = [...males, ...females]
  while (rest.length) pairs.push([rest.pop()!, rest.pop()!])
  // 避免通过每对成员的左右顺序透露原始分列。
  return shuffle(pairs, pick).map((members, i) => ({
    teamId: ids[i],
    members: shuffle(members, pick),
    name: '',
    nameVersion: 0,
  }))
}
function node(id: string, stage: Match['stage'], sources: Match['sources'], group: Group | null = null): Match {
  return {
    id,
    stage,
    sources,
    group,
    teams: group ? [...sources] : [null, null],
    score: null,
    court: null,
    timed: false,
    matchVersion: 0,
  }
}
export function schedule(): Game {
  const matches = groups.flatMap(g =>
    groupIds(g).map((id, i, all) => node('G-' + g + '-' + (i + 1), 'GROUP', [id, all[(i + 1) % 3]], g)),
  )
  matches.push(
    node('SF-1', 'SEMI', ['A 组第一', 'C 组第一']),
    node('SF-2', 'SEMI', ['B 组第一', 'D 组第一']),
    node('F', 'MEDALS', ['半决赛 1 胜者', '半决赛 2 胜者']),
    node('BR', 'MEDALS', ['半决赛 1 负者', '半决赛 2 负者']),
  )
  return { matches, decisions: {}, confirmed: null, placements: null }
}
export function rankGroup({
  group,
  scores,
  decision = null,
}: {
  group: Group
  scores: (Score | null)[]
  decision?: Decision | null
}): Ranking {
  const teams = groupIds(group)
  const rows: Standing[] = teams.map(team => ({ team, played: 0, wins: 0, diff: 0, points: 0, against: 0 }))
  const pending = (state: Ranking['state']): Ranking => ({
    state,
    order: null,
    standings: rows,
    decision: null,
  })
  if (!groups.includes(group) || scores.length !== 3 || scores.some(s => s !== null && !isScoreValid(s, true)))
    return pending('REJECTED')
  const beaten = new Set<string>()
  scores.forEach((s, i) => {
    if (!s) return
    const a = rows[i],
      b = rows[(i + 1) % 3]
    a.played++
    b.played++
    a.points += s[0]
    b.points += s[1]
    a.against += s[1]
    b.against += s[0]
    a.diff += s[0] - s[1]
    b.diff += s[1] - s[0]
    const [winner, loser] = s[0] > s[1] ? [a, b] : [b, a]
    winner.wins++
    beaten.add(winner.team + '>' + loser.team)
  })
  if (scores.includes(null)) return pending(decision ? 'REJECTED' : 'INCOMPLETE')

  // 只有三队循环胜负才比较净胜分。先分桶，再单独处理二队交锋，避免循环比较器。
  const cycle = rows.every(r => r.wins === 1)
  const metric = (r: Standing) => (cycle ? r.diff : r.wins)
  const levels = Array.from(new Set(rows.map(metric))).sort((a, b) => b - a)
  let ordered: Standing[] = []
  if (levels.length === 1) {
    if (!decision) return pending('PENDING_DECISION')
    if (
      !['SERVICE', 'ONSITE_LOT'].includes(decision.method) ||
      !Array.isArray(decision.order) ||
      decision.order.length !== 3 ||
      !teams.every(id => decision.order.includes(id))
    )
      return pending('REJECTED')
    ordered = decision.order.map(id => rows.find(r => r.team === id)!)
  } else {
    if (decision) return pending('REJECTED')
    for (const level of levels) {
      const tied = rows.filter(r => metric(r) === level)
      if (tied.length === 2 && beaten.has(tied[1].team + '>' + tied[0].team)) tied.reverse()
      ordered.push(...tied)
    }
  }
  return { state: 'RANKED', order: ordered.map(r => r.team), standings: ordered, decision }
}

export function rank(game: Game, group: Group) {
  return rankGroup({
    group,
    scores: game.matches.filter(m => m.group === group).map(m => m.score),
    decision: game.decisions[group],
  })
}
export function rankings(game: Game): Record<Group, Ranking> {
  return { A: rank(game, 'A'), B: rank(game, 'B'), C: rank(game, 'C'), D: rank(game, 'D') }
}
export function decide(game: Game, group: Group, decision: Decision) {
  valid(groups.includes(group))
  check(
    !game.confirmed && rank(game, group).state === 'PENDING_DECISION',
    'LOCKED',
    '只有三队净胜分相同时才能录入现场裁决',
  )
  const result = rankGroup({
    group,
    scores: game.matches.filter(m => m.group === group).map(m => m.score),
    decision,
  })
  valid(result.state === 'RANKED', '请选择有效依据，三支队伍各出现一次')
  game.decisions[group] = { method: decision.method, order: decision.order.slice() }
}
export function preview(game: Game): Results | null {
  const r = rankings(game)
  if (!groups.every(g => r[g].state === 'RANKED')) return null
  const orders = { A: r.A.order!, B: r.B.order!, C: r.C.order!, D: r.D.order! }
  const qualifiers = { A: orders.A[0], B: orders.B[0], C: orders.C[0], D: orders.D[0] }
  return { orders, qualifiers, drawEligible: ids.filter(id => !Object.values(qualifiers).includes(id)) }
}
export function findMatch(game: Game, id: unknown) {
  const match = game.matches.find(m => m.id === id)
  valid(match, '找不到该场比赛')
  return match
}
function seat(m: Match, left: string | null, right: string | null) {
  if (m.teams[0] === left && m.teams[1] === right) return
  check(!m.score, 'DEPENDENCY_LOCKED', '下游比赛已有比分，请由现场负责人核实')
  m.teams = [left, right]
  m.matchVersion++
}
export function confirm(game: Game) {
  check(!game.confirmed, 'LOCKED', '四强名单已确认')
  const result = preview(game)
  check(result, 'PENDING_DECISION', '请完成全部小组赛并处理待裁决的组别')
  game.confirmed = result
  const { A, B, C, D } = result.qualifiers
  seat(findMatch(game, 'SF-1'), A, C)
  seat(findMatch(game, 'SF-2'), B, D)
}
function finish(m: Match, win: boolean): string | null {
  if (!m.score) return null
  return m.teams[m.score[0] > m.score[1] === win ? 0 : 1]
}
function downstream(game: Game) {
  const [sf1, sf2, f, br] = ['SF-1', 'SF-2', 'F', 'BR'].map(id => findMatch(game, id))
  seat(f, finish(sf1, true), finish(sf2, true))
  seat(br, finish(sf1, false), finish(sf2, false))
  game.placements =
    f.score && br.score ? [finish(f, true)!, finish(f, false)!, finish(br, true)!, finish(br, false)!] : null
}
export function stage(game: Game): Phase {
  if (!game.confirmed) return 'GROUP'
  if (game.placements) return 'DONE'
  return game.matches.filter(m => m.stage === 'SEMI').every(m => m.score) ? 'MEDALS' : 'SEMI'
}
export interface ResultInput {
  matchId: unknown
  score: unknown
  timed: unknown
  court?: unknown
  matchVersion: unknown
}
function validateResult(game: Game, p: ResultInput) {
  const m = findMatch(game, p.matchId)
  version(p.matchVersion, m.matchVersion)
  check(
    typeof p.timed === 'boolean' && isScoreValid(p.score, p.timed),
    'INVALID_SCORE',
    '一方须为 11 分，另一方 0–10 分。限时结束可低于 11 分，不能平分',
  )
  const court = p.court === undefined ? m.court : p.court
  valid(court === 1 || court === 2 || court === null, '请选择 1 号场、2 号场或待通知')
  return { m, score: p.score, timed: p.timed, court: court as Court }
}
export function setResult(game: Game, p: ResultInput) {
  const { m, score, timed, court } = validateResult(game, p)
  check(
    !m.score && m.stage === stage(game) && m.teams.every(Boolean),
    'LOCKED',
    '对手尚未确定、比赛未开放或已有比分，请刷新核对',
  )
  Object.assign(m, { score, timed, court, matchVersion: m.matchVersion + 1 })
  if (m.stage !== 'GROUP') downstream(game)
}

/** 在副本预演，调用方经二次核对后才持久化。绝不清空已录入的任何下游比分。 */
export function correction(game: Game, p: ResultInput): { game: Game; change: Change } {
  const next: Game = JSON.parse(JSON.stringify(game))
  const { m, score, timed, court } = validateResult(next, p)
  const old = findMatch(game, m.id)
  check(old.score, 'LOCKED', '该场尚未录入比分')
  valid(
    score.join() !== old.score.join() || timed !== old.timed || court !== old.court,
    '比分、场地和限时标记均未改变',
  )
  const impacts: string[] = []
  Object.assign(m, { score, timed, court, matchVersion: m.matchVersion + 1 })
  if (m.group && score.join() !== old.score.join()) {
    const g = m.group
    if (next.decisions[g]) {
      delete next.decisions[g]
      impacts.push(g + ' 组原现场裁决将撤销')
    }
    const r = rank(next, g)
    if (game.confirmed) {
      check(
        r.order && r.order.join() === game.confirmed.orders[g].join(),
        'DEPENDENCY_LOCKED',
        '会改变已确认排名或需要新裁决，请由现场负责人核实抽签资格和后续比赛',
      )
    }
    impacts.push(
      g +
        ' 组排名：' +
        (r.order ? r.order.join(' › ') : r.state === 'PENDING_DECISION' ? '待现场裁决' : '尚未完赛'),
    )
  }
  if (m.stage === 'SEMI' && finish(old, true) !== finish(m, true)) {
    check(
      !next.matches.some(x => x.stage === 'MEDALS' && x.score),
      'DEPENDENCY_LOCKED',
      '名次赛已有比分，不能变更半决赛胜负，请联系现场负责人',
    )
    downstream(next)
    for (const id of ['F', 'BR'])
      impacts.push(
        (id === 'F' ? '决赛' : '季军赛') +
          '将更新为 ' +
          findMatch(next, id)
            .teams.map(t => t || '待定')
            .join(' 对 '),
      )
  } else if (m.stage === 'MEDALS') {
    downstream(next)
    impacts.push(next.placements ? '前四名：' + next.placements.join(' › ') : '名次将在两场名次赛结束后公布')
  }
  if (!impacts.length) impacts.push('晋级路线及资格不变')
  return {
    game: next,
    change: {
      matchId: m.id,
      before: old.score,
      after: score,
      oldCourt: old.court,
      newCourt: court,
      oldTimed: old.timed,
      newTimed: timed,
      impacts,
    },
  }
}
