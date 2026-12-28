import assert from 'node:assert/strict'
import test from 'node:test'
import { environment, ensure, fail } from './fixture.mjs'

// No active event or participant number is available on the ordinary home page.
const preview = (app, actor, code) => app.call(actor, 'resolveCode', { code }, undefined, '')
const confirm = (app, actor, { eventId, no }, code) =>
  app.call(actor, 'claim', { no, code }, undefined, eventId)

test('六位邀请码保留前导零，预览仅返回本人脱敏信息，确认前不绑定、不修改赛事', async () => {
  const app = environment()
  const board = await app.pair()
  app.code = 7
  const code = await app.issue('03')
  assert.equal(code, '000007')
  const player = board.players.find(p => p.no === '03')
  const revision = await app.rev()
  const a = ensure(await preview(app, 'a', code))
  const b = ensure(await preview(app, 'b', code))
  assert.deepEqual(a, b)
  const name = Array.from(player.name)
  const masked = name[0] + '*' + (name.length > 2 ? name.at(-1) : '')
  assert.deepEqual(a, { eventId: app.id, title: '双打邀请赛', no: '03', name: masked, phase: 'PAIRED' })
  assert.equal(await app.rev(), revision)
  assert.equal(ensure(await app.call('a', 'getHome')).me, null)
  assert.deepEqual(ensure(await app.call('a', 'listMine')).events, [])
  assert.equal(ensure(await app.host('getHost')).statuses.find(p => p.no === '03').state, 'ISSUED')
  fail(await app.call('a', 'getLobby'), 'FORBIDDEN')

  const claims = await Promise.all([confirm(app, 'a', a, code), confirm(app, 'b', b, code)])
  assert.equal(claims.filter(r => r.ok).length, 1)
  const winner = claims[0].ok ? 'a' : 'b'
  assert.equal(ensure(await app.call(winner, 'getHome')).me.name, player.name)
  assert.deepEqual(ensure(await app.call(winner, 'listMine')).events.map(e => e.eventId), [app.id])
  fail(await preview(app, 'other', code), 'INVALID_CREDENTIAL')
  assert.ok(!JSON.stringify(app.store.snapshot()).includes('"' + code + '"'))
})

test('同一选手重发、不同赛事发码均避开已用、已撤销和有效邀请码', async () => {
  const app = environment()
  await app.pair()
  const firstId = app.id
  app.code = 500
  const revoked = await app.issue('01')
  const used = await app.issue('01', 1)
  const active = await app.issue('02')
  // Unmodified clients can still confirm with their original event, number and code.
  ensure(await app.call('old', 'claim', { no: '01', code: used }))
  await app.start({ title: '第二场比赛' })
  await app.pair()
  app.code = 500
  const next = await app.issue('02')
  assert.equal(new Set([revoked, used, active, next]).size, 4)
  fail(await preview(app, 'new', revoked), 'INVALID_CREDENTIAL')
  fail(await preview(app, 'new', used), 'INVALID_CREDENTIAL')
  const original = ensure(await preview(app, 'new', active))
  assert.equal(original.eventId, firstId)
  const another = ensure(await preview(app, 'new', next))
  assert.equal(another.eventId, app.id)
  assert.equal(another.title, '第二场比赛')
  fail(await confirm(app, 'new', another, active), 'INVALID_CREDENTIAL')
  ensure(await confirm(app, 'new', original, active))
  ensure(await confirm(app, 'new', another, next))
  assert.deepEqual(ensure(await app.call('new', 'listMine')).events.map(e => e.eventId), [app.id, firstId])
})

test('预览后重发或过期，旧码不可再次预览或确认；解除绑定后只能使用新码', async () => {
  const app = environment()
  await app.pair()
  const first = await app.issue('07')
  const before = ensure(await preview(app, 'a', first))
  const second = await app.issue('07', 1)
  fail(await preview(app, 'a', first), 'INVALID_CREDENTIAL')
  fail(await confirm(app, 'a', before, first), 'INVALID_CREDENTIAL')
  const fresh = ensure(await preview(app, 'a', second))
  app.now += 7 * 86_400_000
  fail(await preview(app, 'a', second), 'INVALID_CREDENTIAL')
  fail(await confirm(app, 'a', fresh, second), 'INVALID_CREDENTIAL')
  const third = await app.issue('07', 2)
  ensure(await confirm(app, 'a', ensure(await preview(app, 'a', third)), third))
  ensure(await app.step('rebindPlayer', { playerId: '07', reason: '测试换绑' }))
  fail(await preview(app, 'b', third), 'INVALID_CREDENTIAL')
  const fourth = await app.issue('07', 4)
  ensure(await confirm(app, 'b', ensure(await preview(app, 'b', fourth)), fourth))
  assert.equal(ensure(await app.call('a', 'getHome')).me, null)
  assert.equal(ensure(await app.call('b', 'getHome')).me.no, '07')
})

test('首页验证按账号跨赛事限流，暂停期间不泄露有效码，其他账号不受影响', async () => {
  const app = environment()
  await app.pair()
  const first = await app.issue('01')
  await app.start({ title: '另一场比赛' })
  await app.pair()
  const second = await app.issue('02')
  for (let i = 0; i < 5; i++)
    fail(await preview(app, 'a', String(300000 + i)), i < 4 ? 'INVALID_CREDENTIAL' : 'RATE_LIMITED')
  fail(await preview(app, 'a', first), 'RATE_LIMITED')
  assert.equal(ensure(await preview(app, 'b', first)).no, '01')
  fail(await app.call('a', 'claim', { no: '02', code: second }), 'RATE_LIMITED')
  app.now += 599_999
  fail(await preview(app, 'a', second), 'RATE_LIMITED')
  app.now++
  assert.equal(ensure(await preview(app, 'a', second)).no, '02')
})

test('已锁定的参赛号不能通过邀请码预览，已绑定账号不能认领同场第二人', async () => {
  const app = environment()
  await app.pair()
  const code = await app.issue('12')
  for (let i = 0; i < 5; i++) {
    const failed = await app.call('guest_' + i, 'claim', { no: '12', code: '112233' })
    fail(failed, i === 4 ? 'RATE_LIMITED' : 'INVALID_CREDENTIAL')
  }
  fail(await preview(app, 'new', code), 'RATE_LIMITED')
  app.now += 600_000
  const card = ensure(await preview(app, 'new', code))
  ensure(await confirm(app, 'new', card, code))
  const another = await app.issue('13')
  fail(await preview(app, 'new', another), 'ALREADY_BOUND')
  assert.equal(ensure(await preview(app, 'another', another)).no, '13')
})

test('邀请码严格限定六位数字，关闭的赛事不能通过旧邀请码预览', async () => {
  const app = environment()
  await app.pair()
  const code = await app.issue('08')
  const invalid = [Number(code), code.slice(0, 5), code + '0', ' ' + code, '１２３４５６', [code], null]
  for (const [index, value] of invalid.entries()) {
    const response = await preview(app, 'guest_' + index, value)
    assert.equal(response.ok, false)
    assert.equal(response.data, undefined)
  }
  const card = ensure(await preview(app, 'guest', code))
  await app.store.run(async tx => {
    const event = await tx.get('events', app.id)
    await tx.put('events', app.id, { ...event, closed: true })
  })
  fail(await preview(app, 'guest', code), 'INVALID_CREDENTIAL')
  fail(await confirm(app, 'guest', card, code), 'NOT_FOUND')
  assert.deepEqual(ensure(await app.call('guest', 'listMine')).events, [])
})
