import type {
  Action,
  AuditEntry,
  Directory,
  EventInfo,
  Game,
  Player,
  Preference,
  RosterRow,
  Team,
} from '../miniprogram/shared/types'

export interface EventDoc extends EventInfo {
  /** 云控制台维护开关。关闭后包括旧收据重放在内的赛事访问都被拒绝。 */
  closed?: boolean
  owner: string
  rosterVersion: number
  pairVersion: number
  timezone: 'Asia/Shanghai'
  players: Player[]
  /** 配对时预留邀请码的重试序号，仅服务端使用，首发后删除对应条目。 */
  inviteSlots?: Record<string, number>
  /** 未标记的旧赛事用锁定的名单纠正展示，不改写存档。 */
  portraitVersion?: 2
  teams: Team[]
  game: Game
  auditCount: number
}
export interface Admission {
  verifier: string
  history?: string[]
  generation: number
  expiresAt: number
  usedAt: number | null
}
export type Bindings = {
  actor: string
  no: string
  generation?: number
  boundAt: number
  revealedAt: number | null
}[]
export interface Limit {
  failures: number
  until: number
  last: number
}
export interface Documents {
  events: EventDoc
  rosters: { rows: RosterRow[]; version: number }
  admissions: { list: Record<string, Admission>; indexed?: boolean }
  inviteCodes: { eventId: string; no: string; generation: number }
  bindings: { list: Bindings }
  preferences: { list: Record<string, Preference> }
  commands: {
    eventId: string
    actor: string
    action: Action
    fingerprint: string
    revision: number
    expiresAt: number
    failure: string
    subject: string
  }
  audit: { eventId: string; rows: (AuditEntry & { actor: string })[] }
  accounts: { events: Directory['events'] }
  limits: Limit & { eventId: string }
}
export type Collection = keyof Documents
export interface ReadStore {
  get<K extends Collection>(name: K, key: string): Promise<Documents[K] | null>
}
export interface Transaction extends ReadStore {
  /** 自建版旧库无全局索引，仅在未命中时核对升级前已发过码的赛事。 */
  legacyAdmissions?(): Iterable<[string, Documents['admissions']]>
  put<K extends Collection>(name: K, key: string, doc: Documents[K]): Promise<void>
}
export interface Store extends ReadStore {
  run<T>(callback: (tx: Transaction) => Promise<T>): Promise<T>
}
/** actor 来自可信上下文，绝不从客户端读取。hash 为带服务端密钥的摘要。 */
export interface Context {
  actor: string
  canCreate: boolean
  now: number
  randomInt(n: number): number
  hash(s: string): string
  equal(a: string, b: string): boolean
  review?(text: string): Promise<void>
}
export const auditSize = 40
export function blankPreference(): Preference {
  return { tags: [], intro: '', version: 0 }
}
export function blankEvent(id: string, title: string, eventDate: string, owner: string): EventDoc {
  return {
    eventId: id,
    title,
    eventDate,
    owner,
    phase: 'DRAFT',
    revision: 0,
    timezone: 'Asia/Shanghai',
    players: [],
    teams: [],
    game: { matches: [], decisions: {}, confirmed: null, placements: null },
    pairVersion: 0,
    rosterVersion: 0,
    auditCount: 0,
  }
}
