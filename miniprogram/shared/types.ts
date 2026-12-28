/** 只包含可以发送给对应页面的字段。凭据、账号和数据库结构另放在服务端。 */
export type Phase = 'DRAFT' | 'PAIRED' | 'GROUP' | 'SEMI' | 'MEDALS' | 'DONE'
export type Group = 'A' | 'B' | 'C' | 'D'
export type Court = 1 | 2 | null
export type Score = [number, number]
export type Sex = 'M' | 'F'
export interface Player {
  no: string
  name: string
  avatar: string
}
export interface RosterRow {
  line: number
  name: string
  sex: string
  extra?: string
}
export interface RosterPreview {
  rows: (RosterRow & { no: string; error: string; avatar: string })[]
  count: number
  males: number
  females: number
  mixed: number
  malePairs: number
  femalePairs: number
  issues: number
  valid: boolean
}
export interface Team {
  teamId: string
  members: string[]
  name: string
  nameVersion: number
}
export interface Decision {
  method: 'SERVICE' | 'ONSITE_LOT'
  order: string[]
}
export interface Standing {
  team: string
  wins: number
  diff: number
  points: number
  against: number
  played: number
}
export interface Ranking {
  state: 'INCOMPLETE' | 'PENDING_DECISION' | 'RANKED' | 'REJECTED'
  order: string[] | null
  standings: Standing[]
  decision: Decision | null
}
export interface Match {
  id: string
  stage: 'GROUP' | 'SEMI' | 'MEDALS'
  group: Group | null
  sources: [string, string]
  teams: [string | null, string | null]
  court: Court
  score: Score | null
  timed: boolean
  matchVersion: number
}
export interface Results {
  qualifiers: Record<Group, string>
  drawEligible: string[]
  orders: Record<Group, string[]>
}
export interface Game {
  matches: Match[]
  decisions: Partial<Record<Group, Decision>>
  confirmed: Results | null
  placements: string[] | null
}
export interface EventInfo {
  eventId: string
  title: string
  eventDate: string
  phase: Phase
  revision: number
}
export interface Home extends EventInfo {
  isOwner: boolean
  canCreate: boolean
  me: Player | null
  revealed: boolean
  teamId: string
}
export interface Directory {
  canCreate: boolean
  events: { eventId: string; title: string; owner: boolean }[]
}
export interface Board extends EventInfo {
  teams: Team[]
  players: Player[]
  matches: Match[]
  rankings: Record<Group, Ranking>
  myTeam: string
  myNo: string
  placements: string[] | null
  qualifiers: Record<Group, string> | null
  isOwner: boolean
  preview?: Results | null
  drawEligible?: string[] | null
}
export interface Lobby {
  me: Player
  avatars: string[]
  revealed: boolean
  teamId: string
  mate: Player | null
}
export interface Preference {
  intro: string
  tags: string[]
  version: number
}
export interface Partner {
  phase: Phase
  team: Team
  me: Player
  mate: Player
  mine: Preference
  theirs: Preference
}
export interface Host extends EventInfo {
  rosterVersion: number
  pairVersion: number
  roster: RosterPreview
  statuses: (Player & {
    state: 'NONE' | 'EXPIRED' | 'ISSUED' | 'CLAIMED'
    generation: number
    expiresAt: number
  })[]
}
export interface Issued {
  no: string
  code: string
  expiresAt: number
}
/** 仅在验证个人邀请码后显示，姓名已脱敏，尚未绑定微信。 */
export interface InvitePreview {
  eventId: string
  title: string
  phase: Phase
  no: string
  name: string
}
export interface Change {
  matchId: string
  before: Score
  after: Score
  oldTimed: boolean
  newTimed: boolean
  oldCourt: Court
  newCourt: Court
  impacts: string[]
}
export interface AuditEntry {
  action: string
  target: string
  summary: string
  reason: string
  at: number
  revision: number
}
export type Action =
  | 'createEvent'
  | 'listMine'
  | 'getHome'
  | 'getHost'
  | 'previewRoster'
  | 'saveRoster'
  | 'pairOnce'
  | 'issueCode'
  | 'resolveCode'
  | 'claim'
  | 'rebindPlayer'
  | 'getLobby'
  | 'revealMine'
  | 'getPartner'
  | 'savePreference'
  | 'renameTeam'
  | 'getBoard'
  | 'startGroups'
  | 'setResult'
  | 'resolveTie'
  | 'confirmGroups'
  | 'previewCorrection'
  | 'correctResult'
  | 'getAudit'
export interface Call {
  action: Action
  eventId?: string
  requestId?: string
  payload?: Record<string, unknown>
}
export type Response<T = unknown> =
  | { ok: true; revision: number; data: T; replay?: boolean }
  | { ok: false; code: string; message: string; latestVersion?: number; currentName?: string }
