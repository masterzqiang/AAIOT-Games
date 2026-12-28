import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { loadPage, input, tap } from './page-harness.mjs'
import { environment, ensure } from './fixture.mjs'

const read = name => JSON.parse(readFileSync('examples/data/' + name + '.json', 'utf8'))
const transport =
  (app, actor = 'host') =>
  ({ action, payload, requestId }) =>
    app.call(actor, action, payload, requestId)
const offline = () => {
  throw Error('模拟链路中断')
}

test('T05 原生揭晓页取当前队伍，回放、切后台、低性能降级、失败恢复均不重新配对', async () => {
  const app = environment(),
    board = await app.pair()
  const [a, b] = board.teams[8].members
  await app.bind('a', a, false)
  const { page, wx, replaceTransport, actions } = await loadPage('pages/reveal/reveal', transport(app, 'a'))
  page.onLoad({})
  await page.load()
  assert.equal(page.data.mode, 'idle')
  assert.equal(page.data.lobby.mate, null)
  replaceTransport(offline)
  await page.discover(false)
  assert.equal(page.data.mode, 'idle')
  assert.match(actions.at(-1).title, /网络/)
  replaceTransport(transport(app, 'a'))
  await page.discover(false)
  try {
    assert.equal(page.data.mode, 'play')
    assert.equal(page.data.lobby.teamId, 'C3')
    assert.deepEqual(
      page.data.cards.map(p => p.no),
      [a, b],
    )
    assert.equal(page.data.particles.length, 34)
    const revision = await app.rev()
    page.onHide()
    assert.equal(page.data.mode, 'final')
    page.hidden = false
    await page.load()
    page.run()
    page.skip()
    assert.equal(page.data.mode, 'final')
    wx.getDeviceInfo = () => ({ benchmarkLevel: 3 })
    page.onLoad({ replay: '1' })
    await page.load()
    assert.equal(page.data.mode, 'fade')
    assert.equal(await app.rev(), revision)
    assert.deepEqual((await app.board()).teams, board.teams)
  } finally {
    page.onUnload()
  }
})
test('T04/T06 表单切后台保留输入，重新显示或写入时发现撤权立即清空私密信息', async () => {
  const app = environment(),
    board = await app.pair()
  const [a, b] = board.teams[5].members
  await app.bind('a', a)
  await app.bind('b', b)
  const { page: name } = await loadPage('pages/rename/rename', transport(app, 'a'))
  const { page: profile } = await loadPage('pages/profile/profile', transport(app, 'a'))
  const { page: mate } = await loadPage('pages/partner/partner', transport(app, 'a'))
  await Promise.all([name.onShow(), profile.onShow(), mate.load()])
  assert.equal(mate.data.p.mate.no, b)
  assert.equal(mate.greet, undefined)
  profile.input(input('尚未提交的约练话'))
  name.input(input('队名草稿'))
  ensure(await app.call('b', 'renameTeam', { name: '搭档改名', nameVersion: 0 }))
  await Promise.all([name.onShow(), profile.onShow()])
  assert.equal(name.data.conflict, '搭档改名')
  assert.equal(name.data.name, '队名草稿')
  assert.equal(profile.data.intro, '尚未提交的约练话')
  ensure(await app.step('rebindPlayer', { playerId: a, reason: '人工核对' }))
  await Promise.all([name.save(), profile.onShow(), mate.load()])
  for (const p of [name, profile, mate]) {
    assert.ok(p.data.error)
    assert.equal(p.data.p, null)
  }
  assert.deepEqual(name.data.members, [])
  assert.equal(name.data.name, '')
  assert.equal(profile.data.intro, '')
  assert.equal(mate.data.team, '')
})
test('T07 编辑队名冲突显示对方最新名称，保留本人输入并需再次确认', async () => {
  const app = environment(),
    board = await app.pair()
  const [a, b] = board.teams[1].members
  await app.bind('a', a)
  await app.bind('b', b)
  const { page, actions } = await loadPage('pages/rename/rename', transport(app, 'a'))
  await page.load()
  page.input(input(' 轻羽出击 '))
  ensure(await app.call('b', 'renameTeam', { name: '羽林军', nameVersion: 0 }))
  await page.save()
  assert.equal(page.data.conflict, '羽林军')
  assert.equal(page.data.name, ' 轻羽出击 ')
  assert.equal(actions.length, 0)
  await page.save()
  assert.equal((await app.board()).teams[1].name, '轻羽出击')
  assert.ok(actions.some(a => a.url === '/pages/teams/teams'))
})
test('T08 三种屏宽和横屏下完整图可复位，双指缩放中心、四组定位与边界有效', async () => {
  const { viewport: v } = await loadPage('pages/full/full')
  for (const [w, h] of [
    [320, 435],
    [390, 645],
    [430, 737],
    [844, 249],
  ]) {
    const box = { width: w, height: h }
    const home = v.clampCamera(box, { scale: 0, x: 500, y: -900 })
    assert.equal(home.scale, v.fit(box))
    assert.ok(home.x >= 3.99 && home.y >= 3.99)
    for (const group of [0, 1, 2, 3]) {
      const cam = v.focusGroup(box, group)
      const left = 34 + group * (290 + 32 / 3)
      assert.ok(cam.x + left * cam.scale >= -0.01)
      assert.ok(cam.x + (left + 290) * cam.scale <= w + 0.01)
      assert.ok(cam.y + 160 * cam.scale >= -0.01 && cam.y + 350 * cam.scale <= h + 0.01)
    }
    const center = { x: w / 2, y: h / 2 }
    const enlarged = v.zoomAt(box, home, 3, center)
    assert.ok(Math.abs((center.x - enlarged.x) / enlarged.scale - 630) < 1e-4)
    assert.ok(Math.abs((center.y - enlarged.y) / enlarged.scale - 450) < 1e-4)
    const far = v.zoomAt(box, enlarged, 99, center, { x: 9999, y: -9999 })
    assert.equal(far.scale, 6 * home.scale)
    assert.ok(far.x + v.PAPER_W * far.scale >= w / 2 && far.y + v.PAPER_H * far.scale >= h / 2)
    const reset = v.zoomAt(box, far, 0.0001, center)
    assert.deepEqual(reset, home)
  }
})
test('T09/T11 原生比分页断网与回执丢失均显示未提交，恢复后核对，禁止自动重记', async () => {
  const app = environment()
  await app.play(0)
  const ok = transport(app)
  const { page, replaceTransport, actions } = await loadPage('host/score/score', ok)
  page.onLoad({ id: 'G-A-1' })
  await page.load()
  page.input(input('8'))
  page.input(input('7', 1))
  await page.submit()
  assert.match(page.data.notice, /未提交/)
  page.input(input('11'))
  page.input(input('0', 1))
  assert.equal(page.data.notice, '')
  replaceTransport(offline)
  await page.submit()
  assert.equal(page.data.needsCheck, true)
  assert.match(page.data.notice, /未提交/)
  assert.deepEqual(page.data.scores, ['11', '0'])
  assert.equal((await app.board()).matches[0].score, null)
  replaceTransport(ok)
  await page.submit()
  await page.load()
  assert.match(page.data.notice, /未自动重提/)
  assert.equal(page.data.needsCheck, false)
  assert.equal((await app.board()).matches[0].score, null)
  replaceTransport(async c => {
    await ok(c)
    return offline()
  })
  await page.submit()
  assert.equal(page.data.needsCheck, true)
  assert.ok(!actions.some(a => a.action === 'back' || a.action === 'toast'))
  replaceTransport(ok)
  await page.load()
  assert.deepEqual(page.data.game.score, [11, 0])
  assert.equal(ensure(await app.host('getAudit')).rows.filter(v => v.action === 'setResult').length, 1)
  assert.match(page.data.notice, /最新比分/)
})
test('T11 对战图保留最近授权快照和时间，撤权后清空，迟到的旧响应不回填', async () => {
  const app = environment()
  await app.pair()
  await app.bind('p', '01')
  const ok = transport(app, 'p')
  const { page, replaceTransport, saved } = await loadPage('pages/board/board', ok)
  page.onLoad({})
  const feed = page.feed
  await feed.refresh()
  const old = page.data.b,
    time = page.data.time
  assert.equal(page.data.selected, old.myTeam.charCodeAt(0) - 65)
  assert.ok(time)
  replaceTransport(offline)
  await feed.refresh()
  assert.equal(old, page.data.b)
  assert.equal(time, page.data.time)
  assert.match(page.data.offline, /快照/)
  let release
  replaceTransport(
    () =>
      new Promise(resolve => {
        release = resolve
      }),
  )
  const pending = feed.refresh(true)
  await app.step('startGroups')
  replaceTransport(ok)
  await feed.refresh()
  assert.equal(page.data.b.phase, 'GROUP')
  release({ ok: true, data: old, revision: old.revision })
  await pending
  assert.equal(page.data.b.phase, 'GROUP')
  assert.deepEqual(saved, {})
  ensure(await app.step('rebindPlayer', { playerId: '01', reason: '核对旧绑定' }))
  await feed.refresh()
  assert.equal(page.data.b, null)
  assert.equal(page.data.v, null)
  assert.ok(page.data.error)
  page.onUnload()
})
test('T13 半决赛翻转后旧决赛表单失效，刷新显示新对手并丢弃旧输入', async () => {
  const app = environment()
  await app.play(14)
  const { page } = await loadPage('host/score/score', transport(app))
  page.onLoad({ id: 'F' })
  await page.load()
  page.input(input('11'))
  page.input(input('5', 1))
  ensure(await app.correct('SF-1', [11, 7]))
  await page.submit()
  assert.equal(page.data.needsCheck, true)
  await page.load()
  assert.deepEqual(page.data.game.teams, ['A1', 'B2'])
  assert.deepEqual(page.data.scores, ['', ''])
  assert.match(page.data.notice, /对手已变化/)
  assert.equal((await app.board()).matches[14].score, null)
})
test('T15 离线规则逐字段一致，四类各三张，12 张详情共用原始说明且前后翻页保留筛选', async () => {
  const skills = read('skills'),
    rules = read('rules')
  const { page: shelf } = await loadPage('book/shelf/shelf')
  const { page: detail } = await loadPage('book/detail/detail')
  const { page: guide } = await loadPage('pages/rules/rules')
  assert.equal(skills.schemaVersion, 2)
  const expected = [...rules.ruleTabs, { tab: rules.thirdTab.tab, ...skills.rules }].map(
    ({ referenceImage, ...content }) => content,
  )
  assert.deepEqual(guide.data.tabs, expected)
  const ids = new Set()
  for (let i = 1; i <= 4; i++) {
    shelf.filter(tap(i))
    assert.equal(shelf.data.items.length, 3)
    for (const item of shelf.data.items) {
      assert.equal(item.category, skills.categories[i - 1].name)
      ids.add(item.id)
    }
  }
  assert.equal(ids.size, 12)
  for (const { id, name, quote, rule } of skills.cards) {
    assert.ok(existsSync('miniprogram/book/art/' + id + '.jpg'))
    const { card, detailTitle, detailFooter } = detail.data
    assert.deepEqual([card.id, card.name, card.quote, card.rule], [id, name, quote, rule])
    assert.equal(detailTitle, skills.rules.detailTitle)
    assert.equal(detailFooter, skills.rules.detailFooter)
    assert.ok(!('referenceImage' in card))
    detail.step(1)
  }
  assert.equal(detail.data.index, 0)
  detail.step(-1)
  assert.equal(detail.data.index, 11)
  detail.onUnload()
  assert.equal(shelf.data.selected, 4)
  const template = readFileSync('miniprogram/book/detail/detail.wxml', 'utf8')
  for (const value of ['{{detailTitle}}', '{{detailFooter}}', '{{card.rule}}'])
    assert.ok(template.includes(value))
})
test('T16 分享只带活动号和通用封面，换活动清空旧页面，迟到响应被拒绝', async () => {
  let release
  const { api, ui, page, actions, saved } = await loadPage(
    'pages/index/index',
    () =>
      new Promise(resolve => {
        release = resolve
      }),
  )
  const pending = api.api('getHome')
  page.onLoad({ eventId: 'event_two' })
  release({ ok: true, revision: 50, data: { title: '旧活动' } })
  await assert.rejects(pending, e => e.code === 'STALE_RESPONSE')
  assert.equal(actions.at(-1).action, 'root')
  assert.deepEqual(ui.share(), {
    path: '/pages/index/index?eventId=event_two',
    title: '好球搭档！一起参加羽毛球双打赛',
    imageUrl: '/assets/hero.jpg',
  })
  assert.deepEqual(saved, { test: 'event_two', 'test:init': true })
})
test('组织者可复制本场体验路径，不带参赛号、入场码和个人资料', async () => {
  const { page, wx } = await loadPage('host/manage/manage')
  const copied = []
  wx.setClipboardData = ({ data }) => copied.push(data)
  page.setData({ canCopyPath: true, h: { phase: 'DRAFT', eventId: 'e011abc' } })
  page.copyPath()
  assert.equal(copied.length, 0)
  page.setData({ h: { phase: 'PAIRED', eventId: 'e011abc', title: '私有赛事', statuses: [{ no: '24' }] } })
  page.copyPath()
  assert.deepEqual(copied, ['pages/index/index?eventId=e011abc'])
  page.setData({ hideShare: true })
  page.copyPath()
  assert.equal(copied.length, 1)
})
