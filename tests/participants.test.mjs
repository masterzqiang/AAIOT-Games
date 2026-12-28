import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environment, ensure, fail, fixture } from './fixture.mjs'
import { loadPage } from './page-harness.mjs'

test('T03–T06 赛前 24 人含组织者全部认领，12 对搭档无需额外操作即可互相查看', async () => {
  const app = environment(),
    board = await app.pair()
  const players = board.players.map(({ no }, i) => ({ no, actor: i === 0 ? 'host' : 'player_' + no }))
  const codes = await Promise.all(players.map(p => app.issue(p.no)))
  await Promise.all(
    players.map(async ({ no, actor }, i) => {
      assert.equal(ensure(await app.call(actor, 'claim', { no, code: codes[i] })).me.no, no)
      ensure(await app.call(actor, 'revealMine'))
    }),
  )
  const host = ensure(await app.host('getHost'))
  assert.equal(host.phase, 'PAIRED')
  assert.equal(host.statuses.filter(p => p.state === 'CLAIMED').length, 24)
  const cards = new Map(
    await Promise.all(players.map(async ({ no, actor }) => [no, ensure(await app.call(actor, 'getPartner'))])),
  )
  assert.equal(cards.size, 24)
  for (const { teamId, members: [a, b] } of board.teams) {
    assert.equal(cards.get(a).mate.no, b)
    assert.equal(cards.get(b).mate.no, a)
    assert.equal(cards.get(a).team.teamId, teamId)
    assert.equal(cards.get(b).team.teamId, teamId)
  }
})

// 每人独立的会话，共用同一个事务仓库。模拟分时到场和两片场地分批交错录入。
test('T02–T16 24 个模拟身份贯穿新赛事，跨日认领、私密偏好、两场地与赛后重入', async () => {
  const app = environment(),
    first = await app.pair()
  const people = first.players.map(p => ({
    ...p,
    actor: 'separate_' + p.no,
    team: first.teams.find(t => t.members.includes(p.no)),
  }))
  const credentials = new Map(await Promise.all(people.map(async p => [p.no, await app.issue(p.no)])))
  const entry = async p => {
    const payload = { no: p.no, code: credentials.get(p.no) }
    const r = await app.call(p.actor, 'claim', payload, 'unique_for_user')
    assert.equal(ensure(r).me.no, p.no)
    assert.equal((await app.call(p.actor, 'claim', payload, 'unique_for_user')).replay, true)
    assert.equal(ensure(await app.call(p.actor, 'listMine')).events.length, 1)
    assert.equal(ensure(await app.call(p.actor, 'getHome')).me.no, p.no)
  }
  const firstGroup = first.teams.map(t => people.find(p => p.no === t.members[0]))
  const partners = first.teams.map(t => people.find(p => p.no === t.members[1]))
  await Promise.all(firstGroup.map(entry))
  await Promise.all(
    firstGroup.map(async p => {
      fail(await app.call(p.actor, 'getBoard'), 'FORBIDDEN')
      const lobby = ensure(await app.call(p.actor, 'revealMine'))
      assert.equal(lobby.teamId, p.team.teamId)
      assert.equal(lobby.mate.no, p.team.members[1])
      ensure(
        await app.call(p.actor, 'savePreference', { intro: '约练专属' + p.no, tags: ['守前场'], version: 0 }),
      )
      ensure(await app.call(p.actor, 'renameTeam', { name: '羽球搭档' + p.no, nameVersion: 0 }))
    }),
  )
  app.now += 2 * 86400000
  await Promise.all(partners.slice(0, 8).map(entry))
  await Promise.all(
    partners.slice(0, 8).map(async p => {
      const result = ensure(await app.call(p.actor, 'revealMine'))
      assert.equal(result.mate.no, p.team.members[0])
      assert.equal(ensure(await app.call(p.actor, 'getHome')).teamId, p.team.teamId)
      const other = ensure(await app.call(p.actor, 'getPartner'))
      assert.equal(other.theirs.intro, '约练专属' + p.team.members[0])
      assert.deepEqual(other.theirs.tags, ['守前场'])
      assert.equal(other.mine.version, 0)
    }),
  )
  ensure(await app.step('startGroups'))
  await Promise.all(partners.slice(8, 11).map(entry))
  const record = async index => {
    const m = fixture.matches[index]
    ensure(await app.score(m.id, m.score, false, (index % 2) + 1))
  }
  for (const [left, right] of [
    [5, 0],
    [4, 7],
    [9, 8],
    [10, 1],
    [3, 2],
    [11, 6],
  ])
    await Promise.all([record(left), record(right)])
  ensure(await app.step('confirmGroups'))
  await Promise.all([record(13), record(12)])
  await Promise.all([record(15), record(14)])
  const late = partners[11]
  await entry(late)
  const host = ensure(await app.host('getHost'))
  assert.ok(host.statuses.length === 24 && host.statuses.every(p => p.state === 'CLAIMED'))
  const final = await app.board()
  assert.equal(final.phase, 'DONE')
  assert.deepEqual(final.placements, fixture.expected.placements)
  assert.deepEqual(final.drawEligible, fixture.expected.drawEligible)
  assert.equal(final.matches.filter(m => m.court === 1).length, 8)
  assert.equal(final.matches.filter(m => m.court === 2).length, 8)
  for (const p of people) {
    const own = ensure(await app.call(p.actor, 'getBoard'))
    assert.equal(own.myTeam, p.team.teamId)
    assert.deepEqual(own.placements, final.placements)
    assert.deepEqual(own.matches, final.matches)
    assert.deepEqual(own.teams, final.teams)
    assert.ok(!('drawEligible' in own || 'preview' in own))
    assert.ok(!JSON.stringify(own).includes('约练专属'))
    const home = ensure(await app.call(p.actor, 'getPartner'))
    assert.equal(home.team.name, '羽球搭档' + p.team.members[0])
    assert.equal(
      home.mate.no,
      p.team.members.find(n => n !== p.no),
    )
    assert.equal(home.mine.intro || home.theirs.intro, '约练专属' + p.team.members[0])
    fail(
      await app.call(p.actor, 'savePreference', { version: home.mine.version, intro: '赛后尝试', tags: [] }),
      'LOCKED',
    )
    fail(await app.call(p.actor, 'getAudit'), 'FORBIDDEN')
  }
})
test('T11 同赛事乱序读最多补查一次，写请求失败绝不自动重发，旧身份的网络错误丢弃', async () => {
  let reads = 0
  const { api, replaceTransport } = await loadPage('pages/index/index', async () => {
    reads++
    return { ok: true, revision: reads === 2 ? 1 : 3, data: { title: reads === 2 ? '旧值' : '新值' } }
  })
  await api.api('getHome')
  assert.equal((await api.api('getHome')).title, '新值')
  assert.equal(reads, 3)
  let attempts = 0
  replaceTransport(async () => {
    attempts++
    throw Error('无回执')
  })
  await assert.rejects(api.api('setResult'), e => e.code === 'NETWORK')
  assert.equal(attempts, 1)
  let failNetwork
  replaceTransport(
    () =>
      new Promise((_resolve, reject) => {
        failNetwork = reject
      }),
  )
  const pending = api.api('getHome')
  api.activate('new_event')
  failNetwork(new Error('旧请求'))
  await assert.rejects(pending, e => e.code === 'STALE_RESPONSE')
})
