import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { input, loadPage, tap } from './page-harness.mjs'

const code = '000123'
const match = { eventId: 'event_new', no: '02', name: '周*', title: '体验赛', phase: 'PAIRED' }
const ok = (data = {}, revision = 0) => ({ ok: true, data, revision })
const invalid = { ok: false, code: 'INVALID_CREDENTIAL', message: '邀请码已失效' }
const template = name => readFileSync(new URL('../miniprogram/pages/' + name + '/' + name + '.wxml', import.meta.url), 'utf8')

async function joinPage(send) {
  const ctx = await loadPage('pages/join/join', send)
  ctx.page.onShow()
  return ctx
}

test('普通首页无赛事时直接加入，组织者保留创建入口，已有赛事也能进入邀请码页', async () => {
  for (const canCreate of [false, true]) {
    const calls = []
    const { api, page, actions, ui } = await loadPage('pages/index/index', call => {
      calls.push(call)
      return ok({ events: [], canCreate })
    })
    api.activate('', true)
    await page.load()
    assert.deepEqual(calls.map(c => c.action), ['listMine'])
    assert.equal(page.data.button, canCreate ? '创建我的赛事' : '加入赛事')
    page.primary()
    assert.equal(actions.at(-1).url, canCreate ? ui.paths.events : ui.paths.join)
  }
  for (const name of ['index', 'events']) {
    const { page, actions, ui } = await loadPage('pages/' + name + '/' + name)
    assert.match(template(name), /bindtap="go" data-to="join"[^>]*>加入赛事/)
    page.go(tap(0, { to: 'join' }))
    assert.equal(actions.at(-1).url, ui.paths.join)
  }
  const inputs = template('join').match(/<input\b[^>]+>/g)
  assert.equal(inputs.length, 1)
  assert.match(inputs[0], /type="number"/)
  assert.match(inputs[0], /maxlength="6"/)
  assert.match(inputs[0], /bindinput="codeInput"/)
})

test('原分享卡片保留赛事入口，已认领选手及参赛组织者仍可直接查看搭档或对战图', async () => {
  const ctx = await loadPage('pages/index/index', () => ok({ phase: 'PAIRED', me: null }))
  ctx.page.onLoad({ eventId: match.eventId })
  assert.equal(ctx.api.eventId(), match.eventId)
  assert.deepEqual(ctx.page.onShareAppMessage(), {
    path: '/pages/index/index?eventId=event_new',
    title: '好球搭档！一起参加羽毛球双打赛',
    imageUrl: '/assets/hero.jpg',
  })
  // 模拟器里分享页热启动时会重启首页，再加载已保存的赛事。
  ctx.page.redirecting = false
  await ctx.page.load()
  assert.equal(ctx.page.data.button, '加入赛事')
  ctx.page.primary()
  assert.equal(ctx.actions.at(-1).url, ctx.ui.paths.join)
  for (const [home, target] of [
    [{ phase: 'PAIRED', me: null }, 'join'],
    [{ phase: 'PAIRED', me: { no: '02' }, revealed: false }, 'reveal'],
    [{ phase: 'PAIRED', me: { no: '02' }, revealed: true }, 'partner'],
    [{ phase: 'GROUP', me: { no: '02' } }, 'board'],
  ]) {
    ctx.replaceTransport(() => ok(home))
    await ctx.page.load()
    ctx.page.primary()
    assert.equal(ctx.actions.at(-1).url, ctx.ui.paths[target])
    const host = await loadPage('host/manage/manage', () => ok({ ...home, isOwner: true }))
    await host.page.participate()
    assert.equal(host.actions.at(-1).url, host.ui.paths[target])
  }
})

test('组织者只复制六位邀请码，保留前导零，隐藏后无法再次复制', async () => {
  const { page, wx } = await loadPage('host/codes/codes')
  const copied = []
  wx.setClipboardData = ({ data }) => copied.push(data)
  page.setData({ issued: { code, no: '02' }, selected: { name: '测试选手', no: '02' } })
  page.copy()
  page.onHide()
  page.copy()
  assert.deepEqual(copied, [code])
  assert.equal(page.data.issued, null)
  assert.equal(page.data.selected, null)
})

test('未选赛事时只填一个码，输入满六位自动预览，重输后只确认最后一次，双击不重复提交', async () => {
  const calls = []
  const { api, page, actions, saved, ui } = await joinPage(call => {
    calls.push(call)
    return ok(call.action === 'resolveCode' ? match : {})
  })
  api.activate('', true)
  await page.claim()
  page.codeInput(input('0001'))
  await page.resolveCode()
  assert.match(page.data.notice, /完整/)
  assert.equal(calls.length, 0)
  page.codeInput(input('923456'))
  await flush()
  assert.deepEqual(page.data.preview, match)
  page.reset()
  assert.equal(page.data.code, '')
  assert.equal(page.data.preview, null)
  page.codeInput(input(code))
  page.codeInput(input('000124'))
  await page.resolveCode()
  await flush()
  assert.deepEqual(calls, [
    { action: 'resolveCode', payload: { code: '923456' } },
    { action: 'resolveCode', payload: { code } },
  ])
  assert.deepEqual(page.data.preview, match)
  assert.equal(saved.test, '')
  assert.deepEqual(actions, [])
  await Promise.all([page.claim(), page.claim()])
  assert.equal(calls.length, 3)
  assert.equal(calls[2].action, 'claim')
  assert.equal(calls[2].eventId, match.eventId)
  assert.deepEqual(calls[2].payload, { no: match.no, code })
  assert.ok(calls[2].requestId)
  assert.deepEqual(saved, { test: match.eventId, 'test:init': true })
  assert.equal(page.data.preview, null)
  assert.equal(page.data.code, '')
  assert.deepEqual(actions, [{ action: 'root', url: ui.paths.reveal }])
})

test('已选其他场次时独立预览，新码无效或确认失败均保留当前场次', async () => {
  const calls = []
  const { api, page, actions, saved, ui } = await joinPage(call => {
    calls.push(call)
    if (call.action === 'getHome') return ok({}, 999)
    if (call.action === 'resolveCode' && call.payload.code === code) return ok(match)
    return invalid
  })
  api.activate('event_old')
  await api.api('getHome')
  page.codeInput(input('200000'))
  await flush()
  assert.equal(page.data.notice, invalid.message)
  assert.equal(page.data.code, '')
  assert.equal(api.eventId(), 'event_old')
  page.codeInput(input(code))
  await flush()
  assert.deepEqual(page.data.preview, match)
  assert.equal(saved.test, 'event_old')
  await page.claim()
  assert.equal(page.data.notice, invalid.message)
  assert.equal(page.data.preview, null)
  assert.equal(page.data.saving, false)
  assert.equal(api.eventId(), 'event_old')
  assert.equal(saved.test, 'event_old')
  assert.deepEqual(actions, [])
  assert.deepEqual(calls.map(c => c.eventId), ['event_old', undefined, undefined, match.eventId])
  page.mine()
  assert.equal(actions.at(-1).url, ui.paths.events)
})

test('预览迟到时不能覆盖新输入，隐藏和卸载后不再显示个人信息', async () => {
  for (const mode of ['reset', 'hide', 'unload']) {
    let reply
    const { page, actions } = await joinPage(() => new Promise(resolve => { reply = resolve }))
    page.codeInput(input(code))
    if (mode === 'unload') page.onUnload()
    if (mode === 'reset') page.reset()
    if (mode === 'hide') {
      page.onHide()
      page.onShow()
    }
    if (mode !== 'unload') page.codeInput(input('55'))
    reply(ok(match))
    await flush()
    assert.equal(page.data.preview, null)
    if (mode !== 'unload') assert.equal(page.data.code, '55')
    assert.deepEqual(actions, [])
  }
})

test('赛中加入清空旧栈，确认后切后台仅在回前台跳转，退出或主动换场不会被迟到的确认覆盖', async () => {
  for (const mode of ['success', 'hide', 'unload', 'switch']) {
    let reply
    const { page, api, actions, ui } = await joinPage(call => call.action === 'resolveCode'
      ? ok({ ...match, phase: 'GROUP' })
      : new Promise(resolve => { reply = resolve }))
    page.codeInput(input(code))
    await flush()
    const pending = page.claim()
    if (mode === 'hide') page.onHide()
    if (mode === 'unload') page.onUnload()
    if (mode === 'switch') api.activate('event_other')
    reply(ok())
    await pending
    if (mode === 'hide') {
      assert.deepEqual(actions, [])
      assert.equal(page.data.preview, null)
      assert.equal(page.data.code, '')
      page.onShow()
      page.onShow()
    }
    if (mode === 'unload' || mode === 'switch') {
      assert.equal(api.eventId(), mode === 'switch' ? 'event_other' : 'event_test')
      assert.deepEqual(actions, [])
    } else {
      assert.equal(api.eventId(), match.eventId)
      assert.deepEqual(actions, [{ action: 'root', url: ui.paths.board }])
    }
  }
})
