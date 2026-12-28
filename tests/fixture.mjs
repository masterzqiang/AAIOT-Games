import { readFileSync } from 'node:fs'
import { createHmac, randomInt } from 'node:crypto'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { execute } = require('../.build/service.cjs')
const { memoryStore } = require('../.build/memory.cjs')
const path = name => new URL('../examples/data/' + name, import.meta.url)
export const tsv = readFileSync(path('players.tsv'), 'utf8')
export const fixture = JSON.parse(readFileSync(path('tournament.json'), 'utf8'))
export const hash = s => createHmac('sha256', 'testing-secret-only').update(s).digest('hex')
export function ensure(r) {
  assert.ok(r.ok, JSON.stringify(r))
  return r.data
}
export function fail(r, code) {
  assert.equal(r.ok, false)
  assert.equal(r.code, code, r.message)
}
export function environment() {
  const store = memoryStore({})
  let serial = 0
  const env = {
    store,
    id: '',
    now: Date.parse('2026-01-01T00:00:00+08:00'),
    code: 100000,
    async call(actor, action, payload = {}, requestId = 'check_id_' + ++serial, eventId = env.id) {
      return execute(
        store,
        {
          actor,
          canCreate: actor.startsWith('host'),
          now: env.now,
          hash,
          equal: (a, b) => a === b,
          randomInt: n => (n === 1000000 ? env.code++ : randomInt(n)),
        },
        { eventId, requestId, action, payload },
      )
    },
    host: (a, p, q) => env.call('host', a, p, q),
    async start(opts = {}) {
      const e = ensure(await env.host('createEvent', { title: '双打邀请赛', ...opts }))
      env.id = e.eventId
      return e
    },
    async pair() {
      if (!env.id) await env.start()
      ensure(await env.host('saveRoster', { rows: tsv, rosterVersion: 0 }))
      ensure(await env.host('pairOnce', { rosterVersion: 1 }))
      return env.board()
    },
    async board() {
      return ensure(await env.host('getBoard', { manage: true }))
    },
    async rev() {
      return ensure(await env.host('getHome')).revision
    },
    async step(action, p = {}) {
      return env.host(action, { ...p, expectedVersion: await env.rev() })
    },
    async issue(no, generation = 0) {
      return ensure(await env.host('issueCode', { playerId: no, generation })).code
    },
    async bind(actor, no, skip = true) {
      const code = await env.issue(no)
      ensure(await env.call(actor, 'claim', { no, code }))
      if (skip) return ensure(await env.call(actor, 'revealMine'))
    },
    async score(id, score, timed = false, court = null) {
      const { matchVersion } = (await env.board()).matches.find(m => m.id === id)
      return env.host('setResult', { matchId: id, score, timed, court, matchVersion })
    },
    async correct(id, score, reason = '核对纸质记录') {
      const board = await env.board()
      const { matchVersion } = board.matches.find(m => m.id === id)
      const payload = {
        matchId: id,
        score,
        timed: false,
        matchVersion,
        reason,
        expectedVersion: board.revision,
      }
      const res = await env.host('previewCorrection', payload)
      if (!res.ok) return res
      return env.host('correctResult', { ...payload, token: res.data.token })
    },
    async play(n = 12) {
      await env.pair()
      ensure(await env.step('startGroups'))
      for (const { id, score } of fixture.matches.slice(0, n)) {
        ensure(await env.score(id, score))
        if (id === 'G-D-3') ensure(await env.step('confirmGroups'))
      }
      return env.board()
    },
  }
  return env
}
