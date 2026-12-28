import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environment, ensure, fail, tsv } from './fixture.mjs'
import inputs from '../.build/inputs.cjs'
const { parseRoster, previewRoster, visibleLength, day, expiresOn } = inputs

test('T01 Excel 行号、空行、表头、中英文性别、编辑与无效草稿', async () => {
  const preview = s => previewRoster(parseRoster(s))
  const valid = preview('\uFEFF姓名\t性别\n\n' + tsv.split('\n').slice(1).join('\r\n'))
  assert.equal(valid.valid, true)
  assert.deepEqual([valid.males, valid.females, valid.mixed, valid.malePairs], [14, 10, 10, 2])
  const bad = preview('姓名\t性别\n\n陈宇\tM\n\t女\n陈宇\t\nR\t女\t组长')
  assert.equal(bad.issues, 4)
  assert.equal(bad.rows[0].line, 3)
  assert.match(bad.rows[3].error, /组长/)
  const app = environment()
  await app.start()
  const rows = parseRoster(tsv)
  for (const [i, list] of [rows.slice(0, -1), [...rows, { name: '候补', sex: '男' }]].entries()) {
    const saved = ensure(await app.host('saveRoster', { rows: list, rosterVersion: i }))
    assert.equal(saved.preview.valid, false)
    assert.equal(ensure(await app.host('getHost')).roster.rows.length, list.length)
    fail(await app.host('pairOnce', { rosterVersion: i + 1 }), 'INVALID_ROSTER')
  }
  fail(await app.host('saveRoster', { rows, rosterVersion: 0 }), 'STALE_VERSION')
})
test('T02 并发锁名单、相同请求重放、换参数拒绝、配对后禁止回改', async () => {
  const app = environment()
  await app.start()
  ensure(await app.host('saveRoster', { rows: tsv, rosterVersion: 0 }))
  const calls = await Promise.all(
    Array.from({ length: 12 }, (_, i) => app.host('pairOnce', { rosterVersion: 1 }, 'parallel_' + i)),
  )
  calls.forEach(r => assert.equal(ensure(r).pairVersion, 1))
  const board = await app.board()
  assert.equal(board.teams.length, 12)
  assert.equal(board.matches.length, 16)
  assert.equal(new Set(board.teams.flatMap(t => t.members)).size, 24)
  assert.equal((await app.host('pairOnce', { rosterVersion: 1 }, 'parallel_0')).replay, true)
  fail(await app.host('pairOnce', { rosterVersion: 3 }, 'parallel_0'), 'REQUEST_REUSED')
  fail(await app.host('saveRoster', { rows: tsv, rosterVersion: 1 }), 'LOCKED')
  assert.deepEqual(await app.board(), board)
})
test('T03 匿名字段白名单、前导零、过期/重发、失败重试幂等、两路限流实写', async () => {
  const app = environment()
  await app.pair()
  assert.equal(ensure(await app.call('stranger', 'getHome')).me, null)
  for (const action of ['getBoard', 'getLobby', 'getPartner', 'getHost', 'getAudit'])
    fail(await app.call('stranger', action), 'FORBIDDEN')
  app.code = 7
  const first = ensure(await app.host('issueCode', { playerId: '03', generation: 0 }, 'same_issue'))
  assert.equal(first.code, '000007')
  assert.equal(first.expiresAt, app.now + 7 * day)
  const again = await app.host('issueCode', { playerId: '03', generation: 0 }, 'same_issue')
  assert.equal(ensure(again).code, undefined)
  assert.ok(!JSON.stringify(app.store.snapshot()).includes('"000007"'))
  app.now += 7 * day
  const expired = await app.call('person', 'claim', { no: '03', code: first.code }, 'same_failed_attempt')
  fail(expired, 'INVALID_CREDENTIAL')
  for (let k = 0; k < 7; k++)
    fail(
      await app.call('person', 'claim', { no: '03', code: first.code }, 'same_failed_attempt'),
      'INVALID_CREDENTIAL',
    )
  const second = await app.issue('03', 1)
  fail(await app.call('person', 'claim', { no: '03', code: first.code }), 'INVALID_CREDENTIAL')
  for (const no of ['00', '27'])
    assert.deepEqual(await app.call('person', 'claim', { no, code: '233333' }), expired)
  fail(await app.call('person', 'claim', { no: '01', code: '233333' }), 'RATE_LIMITED')
  fail(await app.call('person', 'claim', { no: '03', code: second }), 'RATE_LIMITED')
  for (let i = 0; i < 3; i++)
    fail(
      await app.call('stranger' + i, 'claim', { no: '03', code: '111111' }),
      i === 2 ? 'RATE_LIMITED' : 'INVALID_CREDENTIAL',
    )
  fail(await app.call('another', 'claim', { no: '03', code: second }), 'RATE_LIMITED')
  app.now += 600000
  ensure(await app.call('person', 'claim', { no: '03', code: second }))
  fail(await app.call('other', 'claim', { no: '03', code: second }), 'INVALID_CREDENTIAL')
  assert.equal(expiresOn('2026-01-11', app.now), Date.parse('2026-01-11T16:00:00Z'))
})
test('T04 争抢同一身份、跨账号重放和人工重绑后撤权', async () => {
  const app = environment()
  await app.pair()
  const code = await app.issue('01')
  const results = await Promise.all(
    ['first', 'second'].map(u => app.call(u, 'claim', { no: '01', code }, 'claim_001')),
  )
  assert.equal(results.filter(r => r.ok).length, 1)
  const winner = results[0].ok ? 'first' : 'second'
  fail(await app.call(winner, 'claim', { no: '02', code: await app.issue('02') }), 'ALREADY_BOUND')
  const first = ensure(await app.call(winner, 'revealMine', {}, 'reveal_001'))
  ensure(await app.call(winner, 'savePreference', { intro: '私密', tags: [], version: 0 }))
  ensure(await app.step('rebindPlayer', { playerId: '01', reason: '线下核对' }))
  fail(await app.call(winner, 'revealMine', {}, 'reveal_001'), 'FORBIDDEN')
  fail(await app.call(winner, 'claim', { no: '01', code }, 'claim_001'), 'FORBIDDEN')
  assert.equal(ensure(await app.call(winner, 'getHome')).me, null)
  assert.equal(ensure(await app.call(winner, 'listMine')).events.length, 0)
  ensure(await app.call('new', 'claim', { no: '01', code: await app.issue('01', 2) }))
  assert.equal(ensure(await app.call('new', 'revealMine')).teamId, first.teamId)
  assert.equal(ensure(await app.call('new', 'getPartner')).mine.intro, '')
})
test('T04 同一账号重领同一号码也会废止上次认领、揭晓和偏好收据', async () => {
  const app = environment()
  await app.pair()
  const credentials = { no: '07', code: await app.issue('07') }
  const preference = { intro: '下次再约', tags: [], version: 0 }
  ensure(await app.call('same', 'claim', credentials, 'claim_first'))
  const first = ensure(await app.call('same', 'revealMine', {}, 'reveal_first'))
  assert.deepEqual(ensure(await app.call('same', 'revealMine', {}, 'reveal_first')), first)
  ensure(await app.call('same', 'savePreference', preference, 'intro_first'))
  ensure(await app.step('rebindPlayer', { playerId: '07', reason: '重新核验' }))
  ensure(await app.call('same', 'claim', { no: '07', code: await app.issue('07', 2) }))
  fail(await app.call('same', 'claim', credentials, 'claim_first'), 'FORBIDDEN')
  fail(await app.call('same', 'revealMine', {}, 'reveal_first'), 'FORBIDDEN')
  assert.equal(ensure(await app.call('same', 'getLobby')).mate, null)
  assert.deepEqual(ensure(await app.call('same', 'revealMine')), first)
  fail(await app.call('same', 'savePreference', preference, 'intro_first'), 'FORBIDDEN')
  assert.equal(ensure(await app.call('same', 'getPartner')).mine.intro, '')
})
test('T05/T06 异步认领、揭晓前保护、回放与默契卡隔离', async () => {
  const app = environment(),
    board = await app.pair()
  const [a, b] = board.teams[4].members
  await app.bind('a', a, false)
  for (const action of ['getBoard', 'getPartner', 'savePreference', 'renameTeam'])
    fail(await app.call('a', action), 'FORBIDDEN')
  const before = ensure(await app.call('a', 'getLobby'))
  assert.equal(before.mate, null)
  assert.equal(before.teamId, '')
  assert.equal(before.avatars.length, 24)
  const left = ensure(await app.call('a', 'revealMine'))
  assert.equal(left.mate.no, b)
  assert.deepEqual(ensure(await app.call('a', 'revealMine')), left)
  const preference = { intro: '明天约练', tags: ['守前场', '打高远球'], version: 0 }
  ensure(await app.call('a', 'savePreference', preference))
  app.now += 2 * day
  const right = await app.bind('b', b)
  assert.equal(right.teamId, left.teamId)
  assert.equal(right.mate.no, a)
  const card = ensure(await app.call('b', 'getPartner'))
  assert.deepEqual(card.mine, { tags: [], intro: '', version: 0 })
  assert.deepEqual(card.theirs, { ...preference, version: 1 })
  const second = { intro: '我站后场', tags: ['守后场'], version: 0 }
  ensure(await app.call('b', 'savePreference', second))
  assert.deepEqual(ensure(await app.call('a', 'getPartner')).theirs, { ...second, version: 1 })
  await app.bind('outsider', board.teams[0].members[0])
  fail(await app.call('outsider', 'getPartner', { teamId: 'B2' }), 'FORBIDDEN')
  fail(await app.call('host', 'getPartner'), 'FORBIDDEN')
  for (const c of [
    app.call('outsider', 'getPartner'),
    app.call('b', 'getBoard'),
    app.host('getAudit'),
    app.host('getHost'),
  ])
    assert.doesNotMatch(JSON.stringify(ensure(await c)), /明天约练|我站后场/)
  assert.ok(
    !JSON.stringify(ensure(await app.call('b', 'getBoard'))).match(
      /"sex"|verifier|boundAt|greetedAt|generation/,
    ),
  )
})
test('T06 旧版问候请求不能写入，历史默契卡只返回偏好并可继续编辑', async () => {
  const app = environment(),
    board = await app.pair()
  const [a, b] = board.teams[0].members
  await app.bind('a', a)
  await app.bind('b', b)
  const preference = { tags: ['守前场'], intro: '我来接网前球', version: 2 }
  await app.store.run(tx =>
    tx.put('preferences', app.id, { list: { [a]: { ...preference, greetedAt: app.now } } }),
  )
  const snapshot = app.store.snapshot()
  fail(await app.call('b', 'greet'), 'INVALID_INPUT')
  assert.deepEqual(app.store.snapshot(), snapshot)
  assert.ok(!('pendingGreeting' in ensure(await app.call('b', 'getHome'))))
  assert.deepEqual(ensure(await app.call('a', 'getPartner')).mine, preference)
  assert.deepEqual(ensure(await app.call('b', 'getPartner')).theirs, preference)
  const edit = { ...preference, intro: '前场交给我' }
  ensure(await app.call('a', 'savePreference', edit))
  assert.deepEqual((await app.store.get('preferences', app.id)).list[a], { ...edit, version: 3 })
})
test('T07 队名规范化、可见字符、并发版本与锁名', async () => {
  const app = environment(),
    board = await app.pair()
  const [a, b] = board.teams[0].members
  await app.bind('a', a)
  await app.bind('b', b)
  await app.bind('o', board.teams[1].members[0])
  assert.equal(visibleLength('🏸👨‍👩‍👧‍👧'), 2)
  for (const name of ['九个字符不能保存呀', ' ', '\u200b', 'a\u0002', '\uDB40\uDD00', '\u1160', '\u034F'])
    fail(await app.call('a', 'renameTeam', { name, nameVersion: 0 }), 'INVALID_INPUT')
  for (const name of [' B1 队 ', 'ｂ１队', ' C1', 'B\u200D1队', 'C1\uFE0F队', 'D1\uDB40\uDD00队'])
    fail(await app.call('a', 'renameTeam', { name, nameVersion: 0 }), 'NAME_TAKEN')
  const [r1, r2] = await Promise.all(
    ['a', 'b'].map((u, i) =>
      app.call(u, 'renameTeam', { name: i ? '换个名字' : ' 八个字符队名测试 ', nameVersion: 0 }),
    ),
  )
  assert.equal(ensure(r1).name, '八个字符队名测试')
  fail(r2, 'STALE_VERSION')
  assert.equal(r2.currentName, r1.data.name)
  fail(await app.call('o', 'renameTeam', { name: r1.data.name, nameVersion: 0 }), 'NAME_TAKEN')
  const after = await app.board()
  assert.deepEqual(after.matches, board.matches)
  assert.equal(ensure(await app.call('b', 'getPartner')).team.name, r1.data.name)
  ensure(await app.step('startGroups'))
  fail(await app.call('a', 'renameTeam', { name: '再试一次', nameVersion: 1 }), 'LOCKED')
})
