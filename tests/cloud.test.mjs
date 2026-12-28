import { test } from 'node:test'
import assert from 'node:assert/strict'
import exported from '../.build/cloud.cjs'
import { ensure, fail, tsv, fixture } from './fixture.mjs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { invoke } = exported

// 模拟 wx-server-sdk 的未命中、只读 _id、事务先读后写及冲突重试，调用真实云入口。
function cloudFixture() {
  let committed = new Map(),
    serial = 1
  const forbiddenKeys = ['_id', '_openid']
  function connect(map) {
    let writing = false
    return {
      collection(name) {
        return {
          doc(id) {
            assert.ok(id.length <= 32)
            const key = name + '/' + id
            return {
              async get() {
                assert.equal(writing, false, '读操作应先于写入')
                return { data: map.has(key) ? { _id: id, ...structuredClone(map.get(key)) } : null }
              },
              async set({ data }) {
                assert.ok(!forbiddenKeys.some(k => k in data))
                writing = true
                map.set(key, structuredClone(data))
              },
            }
          },
        }
      },
    }
  }
  const env = {
    ALLOWED_APPID: 'wx_test',
    EVENT_SECRET: 'test-only-'.repeat(4),
    EVENT_ADMINS: 'authorized,other',
  }
  const sim = {
    id: '',
    suggest: 'pass',
    retry: false,
    checks: 0,
    reviewInstances: [],
    reviewCalls: [],
    reviewResult: { result: { suggest: 'pass' } },
    read: () => [...committed.values()],
    async request(actor, action, payload = {}, opts = {}) {
      const fake = {
        DYNAMIC_CURRENT_ENV: Symbol.for('test-current-env'),
        createNewInstance(config) {
          sim.reviewInstances.push(config)
          return {
            openapi: {
              security: {
                async msgSecCheck(params) {
                  sim.reviewCalls.push(params)
                  if (sim.reviewResult instanceof Error) throw sim.reviewResult
                  return sim.reviewResult
                },
              },
            },
          }
        },
        getWXContext() {
          return { OPENID: actor, APPID: opts.appid || 'wx_test' }
        },
        database(options) {
          assert.equal(options.throwOnNotFound, false)
          return {
            ...connect(committed),
            async runTransaction(f) {
              if (sim.retry) {
                await f(connect(new Map(committed)))
                sim.retry = false
              }
              const copy = new Map(committed)
              const result = await f(connect(copy))
              committed = copy
              return result
            },
          }
        },
        openapi: {
          security: {
            async msgSecCheck(params) {
              sim.checks++
              assert.equal(params.openid, actor)
              return { result: { suggest: sim.suggest } }
            },
          },
        },
      }
      return invoke(
        fake,
        {
          action,
          payload,
          eventId: sim.id,
          requestId: opts.id || 'cloud_check_' + serial++,
          isAdmin: true,
          openid: 'authorized',
        },
        { ...env, ...opts.env },
      )
    },
    host: (action, payload, opts) => sim.request('authorized', action, payload, opts),
  }
  return sim
}
test('云入口缺少身份、环境密钥、管理员授权或内容审核时关闭写入', async () => {
  const c = cloudFixture()
  fail(await c.request('', 'listMine'), 'FORBIDDEN')
  fail(await c.host('listMine', {}, { appid: 'unrelated' }), 'FORBIDDEN')
  fail(await c.host('listMine', {}, { env: { ALLOWED_APPID: '' } }), 'CONFIG_REQUIRED')
  fail(await c.host('createEvent', { title: '测试' }, { env: { EVENT_SECRET: '' } }), 'CONFIG_REQUIRED')
  fail(await c.host('createEvent', { title: '测试' }, { env: { EVENT_ADMINS: '' } }), 'FORBIDDEN')
  fail(
    await c.request('unknown', 'createEvent', { title: '测试', role: 'admin', ownerId: 'authorized' }),
    'FORBIDDEN',
  )
  c.suggest = 'risky'
  fail(await c.host('createEvent', { title: '测试' }), 'CONTENT_REJECTED')
  assert.equal(c.read().length, 0)
})
test('PG 文字审核只在专用凭据完整时分流，身份与数据库仍走默认实例', async () => {
  const c = cloudFixture()
  const env = { WX_REVIEW_SECRET_ID: 'mock-review-id', WX_REVIEW_SECRET_KEY: 'mock-review-key' }
  const payload = { title: '独立审核' }
  c.suggest = 'risky'
  for (const incomplete of [
    { TCB_SECRET_ID: 'auto-id', TCB_SECRET_KEY: 'auto-key' },
    { WX_REVIEW_SECRET_ID: 'mock-review-id' },
    { ...env, WX_REVIEW_SECRET_ID: ' ' },
  ]) fail(await c.host('createEvent', payload, { env: incomplete }), 'CONTENT_REJECTED')
  assert.equal(c.checks, 3)
  assert.equal(c.reviewInstances.length, 0)
  fail(await c.request('guest', 'createEvent', payload, { env }), 'FORBIDDEN')
  assert.deepEqual(ensure(await c.host('listMine', {}, { env })).events, [])
  assert.equal(c.reviewInstances.length, 0)
  const saved = ensure(await c.host('createEvent', payload, { env }))
  assert.deepEqual(c.reviewInstances, [
    { env: Symbol.for('test-current-env'), secretId: 'mock-review-id', secretKey: 'mock-review-key' },
  ])
  assert.deepEqual(c.reviewCalls, [{ version: 2, scene: 2, openid: 'authorized', content: payload.title }])
  assert.equal(ensure(await c.host('listMine')).events[0].eventId, saved.eventId)
  assert.doesNotMatch(JSON.stringify([saved, c.read()]), /mock-review/)
  assert.equal(c.checks, 3)
})
test('PG 专用审核失败、无结论或拒绝时不降级、不泄漏错误、不写入', async () => {
  const c = cloudFixture()
  const env = { WX_REVIEW_SECRET_ID: 'mock-review-id', WX_REVIEW_SECRET_KEY: 'mock-review-key' }
  for (const [value, code] of [
    [new Error('mock-review-key'), 'REVIEW_UNAVAILABLE'],
    [{}, 'REVIEW_UNAVAILABLE'],
    [{ result: { suggest: 'risky' } }, 'CONTENT_REJECTED'],
  ]) {
    c.reviewResult = value
    const response = await c.host('createEvent', { title: '独立审核' }, { env })
    fail(response, code)
    assert.doesNotMatch(JSON.stringify(response), /mock-review/)
  }
  assert.equal(c.checks, 0)
  assert.equal(c.reviewCalls.length, 3)
  assert.deepEqual(c.read(), [])
})
test('云 SDK 适配器事务重试、权限收据、真实分发器连录 16 场', async () => {
  const c = cloudFixture()
  const first = ensure(await c.host('createEvent', { title: '云测试' }, { id: 'cloud_create_1' }))
  c.id = first.eventId
  assert.equal(ensure(await c.host('createEvent', { title: '云测试' }, { id: 'cloud_create_1' })).eventId, c.id)
  assert.equal(ensure(await c.host('listMine')).events.length, 1)
  fail(await c.request('other', 'getHost'), 'FORBIDDEN')
  const rows = { rows: tsv, rosterVersion: 0 }
  ensure(await c.host('saveRoster', rows, { id: 'test_saved_roster' }))
  c.retry = true
  ensure(await c.host('pairOnce', { rosterVersion: 1 }))
  const reviewed = c.checks
  c.suggest = 'review'
  assert.ok((await c.host('saveRoster', rows, { id: 'test_saved_roster' })).replay)
  assert.equal(c.checks, reviewed)
  fail(await c.host('saveRoster', rows), 'LOCKED')
  c.suggest = 'pass'
  const original = ensure(await c.host('getBoard', { manage: true }))
  assert.equal(original.matches.length, 16)
  const code = ensure(
    await c.host('issueCode', { playerId: '07', generation: 0 }, { id: 'cloud_code_id' }),
  ).code
  assert.match(code, /^\d{6}$/)
  assert.ok(!JSON.stringify(c.read()).includes('"' + code + '"'))
  fail(await c.request('p', 'claim', { no: '07', code: 'invalid' }), 'INVALID_CREDENTIAL')
  ensure(await c.request('p', 'claim', { no: '07', code }))
  fail(await c.request('p', 'getBoard', { manage: true }), 'FORBIDDEN')
  ensure(await c.request('p', 'revealMine'))
  c.suggest = 'review'
  fail(await c.request('p', 'renameTeam', { name: '审核模拟', nameVersion: 0 }), 'CONTENT_REJECTED')
  c.suggest = 'pass'
  ensure(await c.request('p', 'renameTeam', { name: '晴空', nameVersion: 0 }))
  const adminBoard = async () => ensure(await c.host('getBoard', { manage: true }))
  ensure(await c.host('startGroups', { expectedVersion: (await adminBoard()).revision }))
  for (const m of fixture.matches) {
    const match = (await adminBoard()).matches.find(a => a.id === m.id)
    c.retry = true
    ensure(
      await c.host('setResult', {
        matchId: m.id,
        matchVersion: match.matchVersion,
        timed: false,
        score: m.score,
      }),
    )
    if (m.id === 'G-D-3')
      ensure(await c.host('confirmGroups', { expectedVersion: (await adminBoard()).revision }))
  }
  assert.deepEqual((await adminBoard()).placements, fixture.expected.placements)
  const publicBoard = ensure(await c.request('p', 'getBoard'))
  assert.ok(!JSON.stringify(publicBoard).match(/authorized|OPENID|verifier|drawEligible|actor|generation/))
  assert.equal(ensure(await c.host('getAudit')).rows.filter(r => r.action === 'setResult').length, 16)
  assert.ok(c.checks >= 4)
})
test('本地演示重启恢复、隔离身份、清空或重建真实样例最终名次', async () => {
  const { simulator } = require('../miniprogram/dev/engine.js')
  const data = new Map()
  const storage = {
    getStorageSync: key => data.get(key),
    setStorageSync: (key, v) => data.set(key, structuredClone(v)),
  }
  let sim = simulator(storage)
  const request = action => sim.request({ eventId: sim.fixture, action, requestId: 'same_demo_request' })
  assert.equal(ensure(await request('getHome')).revealed, false)
  assert.equal(ensure(await request('revealMine')).mate.no, '16')
  sim = simulator(storage)
  assert.equal(ensure(await request('getHome')).revealed, true)
  sim.change('16')
  assert.equal(ensure(await request('getPartner')).mate.no, '07')
  sim.reset(16)
  assert.deepEqual(ensure(await request('getBoard')).placements, fixture.expected.placements)
  sim.reset(-1)
  assert.equal(ensure(await request('listMine')).events.length, 0)
})
