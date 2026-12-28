import { sha256 } from 'js-sha256'
import { blankEvent, blankPreference } from '../server/store'
import type { Context } from '../server/store'
import { execute } from '../server/service'
import { schedule, setResult, confirm, findMatch, stage } from '../domain/tournament'
import { chinaDate, day } from '../miniprogram/shared/inputs'
import type { Call, Response, Sex } from '../miniprogram/shared/types'
import { memoryStore } from './memory'
import type { State } from './memory'

// 这两个输入只出现在本地开发模块，正式构建排除整个模块。
const demo: {
  eventTitle: string
  players: { no: string; name: string; sex: Sex; avatar: string }[]
  fixedTeams: { teamId: string; name: string; members: string[] }[]
} = require('../examples/data/demo.json')
const scores: { id: string; score: number[] }[] = require('../examples/data/tournament.json').matches
const fixture = 'local_demo'
type Storage = { getStorageSync(key: string): unknown; setStorageSync(key: string, v: unknown): void }
const storageName = 'aaiot:practice:v1'
const identity = 'aaiot:role:v1'
function context(role: string): Context {
  return {
    actor: 'practice_' + role,
    canCreate: role === 'host',
    hash: s => sha256.hmac('practice-only', s),
    randomInt: n => Math.floor(Math.random() * n),
    now: Date.now(),
    equal: (a, b) => a === b,
  }
}
function sample(count: number): State {
  const host = context('host'),
    now = Date.now()
  const e = blankEvent(fixture, demo.eventTitle, chinaDate(now + 3 * day), host.actor)
  e.players = demo.players.map(({ name, no, avatar }) => ({ name, no, avatar }))
  e.teams = demo.fixedTeams.map(t => ({ ...t, nameVersion: 1 }))
  e.pairVersion = e.rosterVersion = 1
  e.game = schedule()
  e.phase = 'PAIRED'
  e.revision = 3 + count
  for (const { id, score } of scores.slice(0, count)) {
    setResult(e.game, { matchId: id, score, timed: false, matchVersion: findMatch(e.game, id).matchVersion })
    if (id === 'G-D-3') confirm(e.game)
    e.phase = stage(e.game)
  }
  const rows = demo.players.map(({ name, sex }, i) => ({ name, sex: sex === 'M' ? '男' : '女', line: i + 2 }))
  const bound = ['07', '16', '02', '06', '19']
  const list = bound.map(no => ({
    actor: context(no).actor,
    no,
    boundAt: now,
    revealedAt: count || no !== '07' ? now : null,
  }))
  const state: State = {
    ['events/' + fixture]: e,
    ['rosters/' + fixture]: { rows, version: 1 },
    ['bindings/' + fixture]: { list },
    ['preferences/' + fixture]: {
      list: {
        '16': {
          ...blankPreference(),
          tags: ['守后场', '打高远球'],
          intro: '我发球还行，网前靠你了！',
        },
      },
    },
  }
  for (const role of ['host', ...bound])
    state['accounts/' + context(role).actor] = {
      events: [{ eventId: fixture, title: e.title, owner: role === 'host' }],
    }
  return state
}
export function simulator(storage: Storage) {
  const save = (state: State) => storage.setStorageSync(storageName, state)
  let store = memoryStore((storage.getStorageSync(storageName) as State) || sample(0), save)
  let role = (storage.getStorageSync(identity) as string) || '07'
  return {
    fixture,
    get role() {
      return role
    },
    change(value: string) {
      role = value
      storage.setStorageSync(identity, value)
    },
    reset(count: number) {
      const state = count < 0 ? {} : sample(count)
      save(state)
      store = memoryStore(state, save)
      this.change(count < 0 ? 'host' : '07')
    },
    request(call: Call): Promise<Response> {
      return execute(store, context(role), call)
    },
    roster: demo.players.map(p => p.name + '\t' + (p.sex === 'F' ? '女' : '男')).join('\n'),
  }
}
