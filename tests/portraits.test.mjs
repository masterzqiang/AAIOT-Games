import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { environment, ensure, fail } from './fixture.mjs'
import { loadPage } from './page-harness.mjs'

const original = JSON.parse(readFileSync('examples/data/demo.json', 'utf8')).players
const catalog = new Map(original.map(p => [p.no, p.sex]))
for (let n = 25; n <= 48; n++) catalog.set(String(n), n <= 34 ? 'M' : 'F')
const manage = app => loadPage('host/manage/manage', c => app.host(c.action, c.payload, c.requestId))
const sample = sexes => sexes.map((sex, i) => ({ name: '选手' + (i + 1), sex }))

test('四行草稿按规范化性别显示，编辑一人不换其他头像，缺失和非法性别均留空', async () => {
  const app = environment()
  await app.start()
  const { page, actions } = await manage(app)
  const rows = sample(['男', ' m ', 'Ｆ', '男'])
  rows[0].avatar = '01'
  ensure(await app.host('saveRoster', { rows, rosterVersion: 0 }))
  await page.load()
  assert.deepEqual(page.data.portraits, ['25', '02', '03', '04'])
  assert.deepEqual(page.data.h.roster.rows.map(p => p.avatar), page.data.portraits)
  const oldClient = await loadPage('host/manage/manage', async c => {
    const res = await app.host(c.action, c.payload, c.requestId)
    for (const row of res.data.roster.rows) delete row.avatar
    return res
  })
  await oldClient.page.load()
  assert.deepEqual(oldClient.page.data.portraits, page.data.portraits)
  await page.pair()
  assert.equal(actions.length, 0)
  rows[0].sex = '女'
  rows.push({ name: '缺项', sex: '' }, { name: '无效', sex: 'x' })
  ensure(await app.host('saveRoster', { rows, rosterVersion: 1 }))
  await page.load()
  assert.deepEqual(page.data.portraits, ['01', '02', '03', '04', '', ''])
  assert.equal(page.data.h.roster.valid, false)
  fail(await app.host('pairOnce', { rosterVersion: 2 }), 'INVALID_ROSTER')
  const markup = readFileSync('miniprogram/host/manage/manage.wxml', 'utf8')
  assert.match(markup, /<portrait avatar="{{portraits\[index\]}}"/)
  assert.doesNotMatch(markup, /avatar="{{item.no}}"/)
})

test('25 种男女比例下，24 个头像不重复且从草稿到发码、公开对阵保持一致', async () => {
  const seen = new Set()
  const app = environment()
  const { page } = await manage(app)
  for (let male = 0; male <= 24; male++) {
    await app.start()
    const rows = sample(Array.from({ length: 24 }, (_, i) => (i * 7) % 24 < male ? 'M' : 'F'))
    ensure(await app.host('saveRoster', { rows, rosterVersion: 0 }))
    await page.load()
    const before = page.data.portraits
    assert.equal(new Set(before).size, 24)
    before.forEach((id, i) => {
      assert.equal(catalog.get(id), rows[i].sex)
      seen.add(id)
    })
    ensure(await app.host('pairOnce', { rosterVersion: 1 }))
    const b = await app.board()
    assert.deepEqual(b.players.map(p => p.avatar), before)
    assert.deepEqual(ensure(await app.host('getHost')).statuses.map(p => p.avatar), before)
    assert.equal(b.teams.filter(({ members: [a, c] }) => rows[+a-1].sex !== rows[+c-1].sex).length, Math.min(male, 24 - male))
    for (const player of b.players) assert.deepEqual(Object.keys(player).sort(), ['avatar', 'name', 'no'])
  }
  assert.equal(seen.size, 48)
})

test('已配对的旧版赛事只更正展示，认领、揭晓、重播、搭档卡和对阵图一致', async () => {
  const app = environment()
  await app.start()
  const rows = sample(Array.from({ length: 24 }, (_, i) => i % 2 ? '女' : '男'))
  ensure(await app.host('saveRoster', { rows, rosterVersion: 0 }))
  ensure(await app.host('pairOnce', { rosterVersion: 1 }))
  const paired = await app.board()
  await app.store.run(async tx => {
    const old = await tx.get('events', app.id)
    delete old.portraitVersion
    for (const p of old.players) p.avatar = p.no
    await tx.put('events', app.id, old)
  })
  const saved = app.store.snapshot()
  const expected = paired.players.map(p => p.avatar)
  assert.equal(expected[0], '25')
  assert.deepEqual(await app.board(), paired)
  assert.deepEqual(ensure(await app.host('getHost')).statuses.map(p=>p.avatar), expected)
  assert.deepEqual(app.store.snapshot(), saved)
  const account = 'guest'
  const claim = ensure(await app.call(account, 'claim', { no: '01', code: await app.issue('01') }))
  assert.deepEqual(claim.me, paired.players[0])
  assert.deepEqual(ensure(await app.call(account, 'getHome')).me, claim.me)
  const lobby = ensure(await app.call(account, 'getLobby'))
  assert.deepEqual(lobby.avatars, expected)
  assert.equal(lobby.mate, null)
  const reveal = () => app.call(account, 'revealMine', {}, 'reveal_legacy')
  const first = ensure(await reveal())
  assert.deepEqual(ensure(await reveal()), first)
  const card = ensure(await app.call(account, 'getPartner'))
  assert.deepEqual(card.me, claim.me)
  assert.deepEqual(first.mate, card.mate)
  assert.equal(card.mate.avatar, expected[Number(card.mate.no) - 1])
  assert.deepEqual(ensure(await app.call(account, 'getBoard')).players, paired.players)
  const doc = await app.store.get('events', app.id)
  assert.deepEqual(doc.players, saved['events/' + app.id].players)
  assert.deepEqual(doc.teams, paired.teams)
  assert.equal(doc.pairVersion, 1)
})
