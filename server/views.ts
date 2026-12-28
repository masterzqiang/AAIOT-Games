import type { EventInfo, Lobby, Board, Player, Preference, Team } from '../miniprogram/shared/types'
import { check } from '../domain/errors'
import { preview, rankings } from '../domain/tournament'
import type { EventDoc } from './store'
import { blankPreference } from './store'

export function info(e: EventDoc): EventInfo {
  const { eventId, title, eventDate, phase, revision } = e
  return { eventId, title, eventDate, phase, revision }
}
export function player(e: EventDoc, no: string): Player {
  const p = e.players.find(x => x.no === no)
  check(p, 'FORBIDDEN', '请先认领本场参赛证')
  return { no: p.no, name: p.name, avatar: p.avatar }
}
export function mine(e: EventDoc, no: string) {
  const t = e.teams.find(x => x.members.includes(no))
  check(t, 'FORBIDDEN', '请先认领本场参赛证')
  return t
}
export function partner(e: EventDoc, t: Team, no: string) {
  return player(e, t.members.find(x => x !== no)!)
}
export function preference(p: Preference = blankPreference()): Preference {
  // 只返回当前默契卡的字段，兼容保留旧数据的赛事。
  const { tags, intro, version } = p
  return { tags, intro, version }
}
export function lobby(e: EventDoc, no: string, revealed: boolean): Lobby {
  const t = mine(e, no)
  return {
    me: player(e, no),
    avatars: e.players.map(p => p.avatar),
    revealed,
    teamId: revealed ? t.teamId : '',
    mate: revealed ? partner(e, t, no) : null,
  }
}
export function board(e: EventDoc, no: string, owner: boolean, admin: boolean): Board {
  const { game } = e
  return {
    ...info(e),
    players: e.players.map(p => player(e, p.no)),
    teams: e.teams,
    matches: game.matches,
    myNo: no,
    myTeam: no ? mine(e, no).teamId : '',
    isOwner: owner,
    rankings: rankings(game),
    qualifiers: game.confirmed?.qualifiers || null,
    placements: game.placements,
    ...(admin
      ? { preview: game.confirmed || preview(game), drawEligible: game.confirmed?.drawEligible || null }
      : {}),
  }
}
