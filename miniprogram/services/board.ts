import type { Board, Match, Player, Ranking, Team } from '../shared/types'
import { displayName, groups } from '../shared/inputs'
import { api, session, stale, unavailable, message } from './api'
import { courtLabel, dateTime, phaseNames } from './ui'

export type TeamView = Team & { title: string; players: Player[]; mine: boolean; membersLabel: string }
export interface Side {
  id: string
  title: string
  players: Player[]
  mine: boolean
  winner: boolean
  value: string
  source: string
}
export interface GameView extends Match {
  sides: Side[]
  label: string
  caption: string
  venue: string
  result: string
  mine: boolean
  canScore: boolean
}
export interface GroupView {
  group: string
  matches: GameView[]
  mine: boolean
  rank: Ranking
  done: number
}
export function present(b: Board) {
  const teams: TeamView[] = b.teams.map(t => {
    const players = t.members.map(n => b.players.find(p => p.no === n)!)
    return {
      ...t,
      title: displayName(t.teamId, t.name),
      players,
      mine: t.teamId === b.myTeam,
      membersLabel: players.map(p => p.name).join('、'),
    }
  })
  const team = (id: string) => teams.find(t => t.teamId === id)!
  const games: GameView[] = b.matches.map(m => {
    const sides = m.teams.map((id, i) => {
      const t = id ? team(id) : null
      return {
        id: id || '',
        title: t ? t.title : m.sources[i],
        players: t?.players || [],
        mine: !!t?.mine,
        winner: !!m.score && m.score[i] > m.score[1 - i],
        value: m.score ? String(m.score[i]) : '',
        source: m.sources[i],
      }
    })
    return {
      ...m,
      sides,
      label: m.group ? m.group + ' 组 · 第 ' + m.id.slice(-1) + ' 场' : phaseNames[m.id],
      caption: m.group ? m.id : phaseNames[m.id],
      venue: courtLabel(m.court),
      mine: sides.some(x => x.mine),
      result: m.score ? m.score.join(' : ') : 'VS',
      canScore: !m.score && b.phase === m.stage && m.teams.every(Boolean),
    }
  })
  const pools: GroupView[] = groups.map(group => {
    const matches = games.filter(m => m.group === group)
    return {
      group,
      matches,
      mine: b.myTeam.startsWith(group),
      rank: b.rankings[group],
      done: matches.filter(m => m.score).length,
    }
  })
  const placements = (b.placements || []).map((id, i) => ({
    ...team(id),
    rank: ['冠军', '亚军', '季军', '第四名'][i],
  }))
  return {
    teams,
    games,
    pools,
    knockouts: games.slice(12),
    placements,
    me: b.myTeam ? team(b.myTeam) : null,
    completed: games.filter(m => m.score).length,
    eligible: (b.drawEligible || b.preview?.drawEligible || []).map(team),
    qualified: Object.values(b.qualifiers || b.preview?.qualifiers || {}).map(team),
  }
}
export type View = ReturnType<typeof present>

// 每个页面仅保留自己最近一次获得授权的视图，不将赛果、名单或私信写入公共缓存。
export class Feed {
  private timer = 0
  private pending = false
  private key = -1
  private version = -1
  private seq = 0
  constructor(
    private admin: boolean,
    private update: (b: Board, v: View) => void,
    private status: (error: string, offline: string, time: string) => void,
  ) {}
  start() {
    this.stop()
    this.refresh()
    // 连接慢于 10 秒时不要用下一次轮询废弃仍在途的有效响应。
    this.timer = setInterval(() => {
      if (!this.pending) this.refresh()
    }, 10000)
  }
  stop() {
    clearInterval(this.timer)
    this.seq++
    this.pending = false
  }
  async refresh(force = false) {
    const seq = ++this.seq,
      key = session()
    this.pending = true
    if (key !== this.key) {
      this.version = -1
      this.key = key
    }
    const current = () => seq === this.seq && key === session()
    try {
      const b = await api<Board | { unchanged: true }>('getBoard', {
        manage: this.admin,
        sinceRevision: force ? -1 : this.version,
      })
      if (!current()) return
      if (!('unchanged' in b) && b.revision >= this.version) {
        this.update(b, present(b))
        this.version = b.revision
      }
      this.status('', '', dateTime())
    } catch (e) {
      if (!current() || stale(e)) return
      if (unavailable(e) && this.version >= 0) this.status('', '连接中断，以下为最近快照', '')
      else {
        this.version = -1
        this.status(message(e), '', '')
      }
    } finally {
      if (seq === this.seq) this.pending = false
    }
  }
}
