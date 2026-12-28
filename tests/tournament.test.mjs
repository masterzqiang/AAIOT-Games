import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environment, ensure, fail, fixture, tsv } from './fixture.mjs'
import engine from '../.build/tournament.cjs'

test('T08 16 个位置、每队恰有两个不同对手、非 A 组定位与按版本刷新', async () => {
  const app = environment(),
    board = await app.pair()
  const all = board.matches
  assert.equal(all.length, 16)
  for (const { teamId } of board.teams) {
    const vs = all.filter(m => m.teams.includes(teamId))
    assert.equal(vs.length, 2)
    assert.equal(new Set(vs.flatMap(m => m.teams)).size, 3)
  }
  const t = board.teams[9]
  await app.bind('d', t.members[0], false)
  ensure(await app.step('startGroups'))
  const b = ensure(await app.call('d', 'getBoard'))
  assert.equal(b.myTeam, 'D1')
  assert.deepEqual(ensure(await app.call('d', 'getBoard', { sinceRevision: b.revision })), { unchanged: true })
  assert.equal(b.drawEligible, undefined)
})
test('T09 计分接口拒绝假限时、越界与平局，保留零分和场地', async () => {
  const app = environment()
  await app.play(0)
  for (const [s, t] of [
    [[10, 10], false],
    [[12, 10], false],
    [[8, 7], false],
    [[8, 7], 'true'],
    [[8, 8], true],
    [['11', 0], false],
  ]) {
    fail(await app.score('G-A-1', s, t), 'INVALID_SCORE')
  }
  fail(await app.score('G-A-1', [11, 7], false, 3), 'INVALID_INPUT')
  ensure(await app.score('G-A-1', [11, 0], false, 1))
  ensure(await app.score('G-A-2', [8, 7], true, 2))
  ensure(await app.score('G-A-3', [11, 10]))
  const b = await app.board()
  assert.deepEqual(
    b.matches.slice(0, 3).map(x => x.court),
    [1, 2, null],
  )
  assert.equal(b.matches[0].score[1], 0)
})
test('T10 循环同分、现场裁决、撤销重算，禁止覆盖正常名次', async () => {
  const app = environment()
  await app.play(0)
  const order = ['A2', 'A1', 'A3']
  for (const { id, score } of fixture.matches.slice(0, 12))
    ensure(await app.score(id, id.startsWith('G-A') ? [11, 9] : score))
  assert.equal((await app.board()).rankings.A.state, 'PENDING_DECISION')
  fail(await app.step('confirmGroups'), 'PENDING_DECISION')
  for (const [method, invalid] of [
    ['SERVICE', ['A2', 'A1']],
    ['SERVICE', ['A3', 'A3', 'A2']],
    ['RANDOM', order],
  ])
    fail(await app.step('resolveTie', { group: 'A', method, order: invalid }), 'INVALID_INPUT')
  fail(await app.step('resolveTie', { group: 'B', method: 'SERVICE', order: ['B1', 'B2', 'B3'] }), 'LOCKED')
  ensure(await app.step('resolveTie', { group: 'A', method: 'SERVICE', order }))
  assert.deepEqual((await app.board()).rankings.A.order, order)
  ensure(await app.correct('G-A-2', [11, 7]))
  assert.equal((await app.board()).rankings.A.decision, null)
  ensure(await app.correct('G-A-2', [11, 9]))
  assert.equal((await app.board()).preview, null)
  ensure(await app.step('resolveTie', { group: 'A', method: 'ONSITE_LOT', order }))
  ensure(await app.step('confirmGroups'))
  assert.equal((await app.board()).qualifiers.A, 'A2')
})
test('T11 同场拒绝覆盖，双场并发均保留，断线后同请求只写一次', async () => {
  const app = environment()
  await app.play(0)
  const one = { matchId: 'G-A-1', score: [11, 0], matchVersion: 0, timed: false, court: 1 }
  const other = { ...one, matchId: 'G-B-1', court: 2 }
  const [a, b, c] = await Promise.all([
    app.host('setResult', one, 'first_score_01'),
    app.host('setResult', other),
    app.host('setResult', { ...one, score: [7, 11] }),
  ])
  ensure(a)
  ensure(b)
  fail(c, 'STALE_VERSION')
  const r = await app.host('setResult', one, 'first_score_01')
  assert.equal(r.replay, true)
  assert.equal((await app.board()).matches.filter(m => m.score).length, 2)
  fail(await app.host('setResult', { ...one, score: [3, 11] }, 'first_score_01'), 'REQUEST_REUSED')
  assert.equal(ensure(await app.host('getAudit')).rows.filter(x => x.action === 'setResult').length, 2)
})
test('T12 四组核定前无正式资格，先录半决赛二，裁判可核对 8 队', async () => {
  const app = environment(),
    b = await app.play(11)
  assert.equal(b.preview, null)
  assert.equal(b.qualifiers, null)
  assert.equal(b.drawEligible, null)
  ensure(await app.score('G-D-3', [11, 6]))
  const ready = await app.board()
  assert.deepEqual(ready.preview.qualifiers, fixture.expected.qualifiers)
  assert.equal(ready.qualifiers, null)
  fail(await app.score('SF-1', [11, 8]), 'LOCKED')
  ensure(await app.step('confirmGroups'))
  await app.bind('late', '22', false)
  const player = ensure(await app.call('late', 'getBoard'))
  assert.equal(player.preview, undefined)
  assert.equal(player.drawEligible, undefined)
  ensure(await app.score('SF-2', [11, 9]))
  const half = await app.board()
  assert.equal(half.phase, 'SEMI')
  assert.deepEqual(half.drawEligible, fixture.expected.drawEligible)
  assert.deepEqual(half.matches.find(m => m.id === 'F').teams, [null, 'B2'])
  fail(await app.score('F', [11, 9]), 'LOCKED')
})
test('T13 更正须核对影响和原因；翻转半决赛使两场旧版失效；名次赛开打后拒绝变更上游', async () => {
  const app = environment(),
    medals = await app.play(14)
  const p = {
    expectedVersion: medals.revision,
    matchId: 'SF-1',
    matchVersion: medals.matches[12].matchVersion,
    timed: false,
    score: [11, 7],
    reason: '记录反了',
  }
  fail(await app.host('correctResult', p), 'PREVIEW_REQUIRED')
  fail(await app.host('previewCorrection', { ...p, reason: ' ' }), 'INVALID_INPUT')
  const { token } = ensure(await app.host('previewCorrection', p))
  fail(await app.host('correctResult', { ...p, token, score: [11, 8] }), 'PREVIEW_REQUIRED')
  ensure(await app.host('correctResult', { ...p, token }))
  const next = await app.board()
  assert.deepEqual(next.matches[14].teams, ['A1', 'B2'])
  assert.deepEqual(next.matches[15].teams, ['C3', 'D3'])
  for (const i of [14, 15]) {
    assert.equal(next.matches[i].matchVersion, medals.matches[i].matchVersion + 1)
    fail(
      await app.host('setResult', {
        matchId: next.matches[i].id,
        matchVersion: medals.matches[i].matchVersion,
        timed: false,
        score: [11, 4],
      }),
      'STALE_VERSION',
    )
  }
  ensure(await app.score('BR', [11, 4]))
  fail(await app.correct('SF-1', [8, 11]), 'DEPENDENCY_LOCKED')
  // 11:5 将 D3 的净胜分提高到 +3，保留原排名。11:7 会把 D1 推到第一。
  ensure(await app.correct('G-D-3', [11, 5]))
  fail(await app.correct('G-D-3', [11, 7]), 'DEPENDENCY_LOCKED')
  ensure(await app.correct('G-A-1', [11, 9]))
  assert.equal((await app.board()).placements, null)
  const history = ensure(await app.host('getAudit')).rows
  assert.equal(history.find(r => r.action === 'correctResult' && r.target === 'SF-1').reason, '记录反了')
})
test('T14 先季军再决赛，前四和未晋级队互斥，赛后更正重算', async () => {
  const app = environment()
  await app.play(14)
  ensure(await app.score('BR', [7, 11]))
  assert.equal((await app.board()).placements, null)
  ensure(await app.score('F', [11, 10]))
  const done = await app.board()
  assert.equal(done.phase, 'DONE')
  assert.deepEqual(done.placements, fixture.expected.placements)
  assert.equal(new Set(done.placements.concat(done.drawEligible)).size, 12)
  ensure(await app.correct('F', [9, 11]))
  ensure(await app.correct('BR', [11, 8]))
  const amended = await app.board()
  assert.deepEqual(amended.placements, ['B2', 'C3', 'A1', 'D3'])
  assert.deepEqual(amended.drawEligible, done.drawEligible)
})
test('T16 管理资格、跨赛事写入、伪造目标与角色均不能越权', async () => {
  const app = environment()
  const board = await app.pair()
  fail(await app.call('u', 'createEvent', { title: '越权', isAdmin: true }), 'FORBIDDEN')
  for (const action of [
    'getHost',
    'issueCode',
    'pairOnce',
    'startGroups',
    'setResult',
    'resolveTie',
    'correctResult',
    'confirmGroups',
    'rebindPlayer',
    'saveRoster',
    'getAudit',
  ])
    fail(await app.call('host_b', action, { role: 'owner', ownerId: 'host' }), 'FORBIDDEN')
  await app.bind('u', board.teams[0].members[0])
  fail(await app.call('u', 'getBoard', { manage: true }), 'FORBIDDEN')
  fail(await app.call('u', 'renameTeam', { teamId: 'A2', name: '越权', nameVersion: 0 }), 'FORBIDDEN')
  fail(await app.call('u', 'setResult', { role: 'admin', score: [11, 6] }), 'FORBIDDEN')
  assert.equal(ensure(await app.call('u', 'listMine')).events.length, 1)
  const other = ensure(await app.call('host_b', 'createEvent', { title: '新场地' }))
  fail(
    await app.call('host', 'saveRoster', { rows: tsv, rosterVersion: 0 }, 'test_other', other.eventId),
    'FORBIDDEN',
  )
  fail(await app.call('u', 'getPartner', {}, 'test_other', other.eventId), 'FORBIDDEN')
})
test('全部 22³ 种正常比分排列检查胜场、净胜分、同分交锋或待裁决', () => {
  const pairs = Array.from({ length: 11 }, (_, i) => [
    [11, i],
    [i, 11],
  ]).flat()
  for (const a of pairs)
    for (const b of pairs)
      for (const c of pairs) {
        const scores = [a, b, c]
        const { state, order, standings } = engine.rankGroup({ group: 'B', scores })
        assert.equal(
          standings.reduce((n, x) => n + x.diff, 0),
          0,
        )
        assert.equal(
          standings.reduce((n, x) => n + x.wins, 0),
          3,
        )
        if (standings.every(s => s.diff === 0)) {
          assert.equal(state, 'PENDING_DECISION')
          continue
        }
        assert.equal(state, 'RANKED')
        for (const [i, j] of [
          [0, 1],
          [1, 2],
        ]) {
          const [x, y] = [standings[i], standings[j]]
          assert.ok(x.wins >= y.wins)
          if (x.wins === y.wins) {
            assert.ok(x.diff >= y.diff)
            if (x.diff === y.diff) {
              const l = Number(order[i][1]) - 1,
                r = Number(order[j][1]) - 1
              assert.ok((l + 1) % 3 === r ? scores[l][0] > scores[l][1] : scores[r][1] > scores[r][0])
            }
          }
        }
      }
})
