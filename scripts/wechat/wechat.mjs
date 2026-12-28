/** 通过官方自动化接口在当前工程运行。默认只读，--tour/--flow 仅用于可重置的本地样例。 */
import automator from 'miniprogram-automator'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
const args = process.argv.slice(2)
const port = Number(
  args.includes('--port') ? args[args.indexOf('--port') + 1] : process.env.WX_AUTO_PORT || 9456,
)
const dir = args.includes('--out') ? args[args.indexOf('--out') + 1] : ''
if (dir) await mkdir(dir, { recursive: true })
const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + port })
const exceptions = []
const checks = []
mp.on('exception', e => {
  exceptions.push(e)
  console.log('exception', String(e.message || e).slice(0, 250))
})
mp.on('console', e => {
  if (e.type === 'error') console.log('console error:', String(e.args?.[0] || '').slice(0, 140))
})
const pause = ms => new Promise(r => setTimeout(r, ms))
const deadline = setTimeout(
  () => {
    console.error('自动化运行超时')
    mp.disconnect()
    process.exit(1)
  },
  args.includes('--frames') ? 1800000 : 600000,
)
let page
async function waitFor(test, why = '界面就绪', ms = 20000) {
  const end = Date.now() + ms
  do {
    try {
      if (await test()) return
    } catch (err) {
      if (!/No context found|no such page|Page is not found|getPageMetaByWebviewId/i.test(err.message))
        throw err
    }
    await pause(120)
  } while (Date.now() < end)
  throw Error('超时 ' + why + ' ' + page?.path)
}
async function at(path) {
  await waitFor(async () => {
    page = await mp.currentPage()
    return page?.path === path && !(await page.data('loading'))
  }, path)
  await pause(220)
  const error = await page.data('error')
  if (args.includes('--cloud-empty') && page.path === 'pages/index/index')
    assert.match(error, /请配置微信云环境/)
  else assert.ok(!error, page.path + ' ' + error)
}
async function route(path) {
  await mp.reLaunch('/' + path)
  await at(path.split('?')[0])
}
async function el(sel, i = 0) {
  const item = (await page.$$(sel))[i]
  assert.ok(item, page.path + ' 缺少控件 ' + sel + ' #' + i)
  return item
}
async function tap(sel, i = 0) {
  await (await el(sel, i)).tap()
}
async function snap(name, delay = 220) {
  if (delay) await pause(delay)
  if (dir) await mp.screenshot({ path: join(dir, name + '.png') })
  const item = '✓ ' + name + '  ' + page.path
  checks.push(item)
  console.log(item)
}
async function demo() {
  assert.equal(await page.data('isPractice'), true, '仅允许本地开发工程执行本流程')
}
// 仅浏览图鉴。可单独验证全部卡面、卡背和手势，无需重置演示赛事。
async function book() {
  const shelf = 'book/shelf/shelf'
  const { cards } = JSON.parse(await readFile(new URL('../../examples/data/skills.json', import.meta.url), 'utf8'))
  await route(shelf)
  await snap('book', 680)
  assert.equal((await page.$$('.skill')).length, 6)
  await tap('.pager')
  await snap('page2', 680)
  assert.equal(await page.data('end'), true)
  for (const i of [4, 3, 2, 1]) {
    await tap('.tab', i)
    await snap('cat' + i, 600)
    assert.equal((await page.$$('.skill')).length, 3)
    assert.equal(await page.data('selected'), i)
  }
  await tap('.skill')
  await at('book/detail/detail')
  for (const card of cards) {
    await snap('front' + card.number, 700)
    assert.equal(await page.data('card.id'), card.id)
    assert.equal(await page.data('back'), false)
    assert.equal((await page.$$('.leaf')).length, 1)
    assert.equal(await (await el('.desc')).text(), card.rule)
    await tap('.stage')
    await snap('back' + card.number, 760)
    assert.equal(await page.data('back'), true)
    assert.equal((await page.$$('.cue')).length, 3)
    await tap('.controls button', 1)
  }
  await waitFor(async () => await page.data('index') === 0, '末张回到首张')
  await tap('.controls button')
  await waitFor(async () => await page.data('index') === 11, '首张回到末张')
  await pause(490)
  assert.ok((await (await el('.stage')).size()).width > (await page.size()).width * .8)
  await tap('.ruler button', 0)
  await waitFor(async () => await page.data('index') === 0, '刻度跳转')
  await pause(530)
  const { width } = await page.size()
  async function drag(selector, dx, dy, name) {
    const target = await el(selector)
    const size = await target.size(), offset = await target.offset()
    const point = (x, y) => ({ identifier: 1, clientX: x, clientY: y, pageX: x, pageY: y })
    const from = point(offset.left + size.width / 2, offset.top + size.height / 2)
    const to = point(from.clientX + dx, from.clientY + dy)
    await target.touchstart({ touches: [from], changedTouches: [from] })
    await target.touchmove({ touches: [to], changedTouches: [to] })
    if (name) await snap(name, 100)
    await target.touchend({ touches: [], changedTouches: [to] })
    await pause(650)
    assert.equal((await page.$$('.leaf')).length, 1)
  }
  await drag('.current .turn-grab', -width * .20, -width * .11, 'fold')
  assert.equal(await page.data('back'), true)
  await drag('.stage', -15, 0)
  assert.equal(await page.data('back'), true)
  await drag('.stage', -width * .34, 4, 'drag')
  assert.equal(await page.data('index'), 1)
  assert.equal(await page.data('back'), false)
  await drag('.stage', width * .34, -4)
  assert.equal(await page.data('index'), 0)
  assert.ok((await (await el('.stage')).size()).width > width * .8)
  await mp.navigateBack()
  await at(shelf)
  assert.equal(await page.data('selected'), 1)
  await tap('.pager')
  await waitFor(async () => await page.data('selected') === 0, '恢复全部图鉴')
  await snap('restored', 720)
}
async function tour() {
  await demo()
  assert.equal(await page.data('home.me.no'), '07', '请将本地演示重置到赛前')
  if (await page.data('home.revealed')) await route('pages/reveal/reveal')
  else {
    await tap('.action')
    await at('pages/reveal/reveal')
  }
  await snap('lobby')
  if ((await page.data('mode')) === 'idle') await tap('.action')
  else await tap('.skip')
  const start = Date.now()
  for (const [t, name] of [
    [420, 'three'],
    [1350, 'two'],
    [2320, 'one'],
    [2840, 'wipe'],
    [3110, 'entry'],
    [3360, 'flip'],
    [3800, 'burst'],
    [5050, 'match'],
  ]) {
    await snap(name, Math.max(0, t - (Date.now() - start)))
  }
  await waitFor(async () => ['final', 'fade'].includes(await page.data('mode')), '揭晓完成')
  assert.equal(await page.data('lobby.mate.no'), '16')
  await tap('.result .action')
  await at('pages/partner/partner')
  await snap('partner')
  await tap('.edit')
  await at('pages/profile/profile')
  await snap('profile')
  await mp.navigateBack()
  await at('pages/partner/partner')
  await tap('.action')
  await at('pages/rename/rename')
  await snap('rename')
  await route('pages/teams/teams')
  assert.equal((await page.$$('.pair')).length, 12)
  await snap('teams')
  await tap('.pair', 6)
  await at('pages/board/board')
  assert.equal(await page.data('selected'), 2)
  await tap('.pool-tabs button', 0)
  await snap('board')
  await tap('.game')
  await snap('match-info')
  await route('pages/board/board')
  await tap('.expand')
  await at('pages/full/full')
  await snap('full')
  await tap('.jump')
  await snap('focus', 650)
  await tap('.toolbar button', 1)
  await route('pages/rules/rules')
  for (let i = 0; i < 3; i++) {
    await tap('.segment button', i)
    await snap('rules' + i)
    assert.equal((await page.$$('.rule')).length, 4)
  }
  await route('book/shelf/shelf')
  await snap('book')
  await tap('.pager')
  await snap('second')
  for (let i = 1; i <= 4; i++) {
    await tap('.segment button', i)
    await pause(130)
    assert.equal((await page.$$('.skill')).length, 3)
  }
  await snap('category')
  await tap('.skill')
  await at('book/detail/detail')
  for (let i = 0; i < 12; i++) {
    await pause(240)
    assert.equal(await page.data('index'), (9 + i) % 12)
    if (i === 0 || i === 3 || i === 11) await snap('detail' + i)
    await tap('.controls button', 1)
  }
  await mp.navigateBack()
  await at('book/shelf/shelf')
  assert.equal(await page.data('selected'), 4)
  await route('pages/index/index')
}
try {
  const { windowWidth: w, windowHeight: h, SDKVersion } = await mp.systemInfo()
  console.log('微信模拟器', w, h, SDKVersion)
  await waitFor(async () => !!(await mp.currentPage())?.path, '模拟器初始页面')
  await route('pages/index/index')
  assert.ok(await page.$('.hero'))
  await snap('welcome')
  if (args.includes('--cloud-empty')) {
    assert.ok(!(await page.data('isPractice')))
    assert.ok(!(await page.data('home')))
    await route('pages/rules/rules')
    await tap('.segment button', 2)
    await snap('offline-rules')
    await route('book/shelf/shelf')
    await tap('.skill')
    await at('book/detail/detail')
    await snap('offline-card')
    await route('pages/index/index')
    console.log('✓ 无环境时明确提示配置，规则与图鉴可用，无角色开关或演示数据')
  }
  const capture =
    args.includes('--frames') || args.includes('--sample')
      ? async () => {
          const { collect } = await import('./wechat-frames.mjs')
          await collect({
            mp,
            page,
            dir,
            pause,
            sample: args.includes('--sample'),
            fps: args.includes('--smooth') ? 50 : 25,
          })
        }
      : undefined
  if (args.includes('--flow')) {
    await demo()
    const { flow } = await import('./wechat-flow.mjs')
    await flow({
      mp,
      route,
      at,
      el,
      tap,
      snap,
      pause,
      waitFor,
      current: () => page,
      capture,
      allScores: args.includes('--all-scores'),
    })
  } else if (capture) {
    await demo()
    assert.equal(await page.data('home.eventId'), 'local_demo')
    await route('pages/reveal/reveal')
    if ((await page.data('mode')) === 'idle') {
      await snap('lobby')
      await tap('.skip')
      await waitFor(async () => (await page.data('mode')) === 'final')
    }
    await capture()
    await route('pages/index/index')
  }
  if (args.includes('--tour')) {
    await tour()
    if (args.includes('--flow')) {
      await demo()
      assert.equal(await page.data('home.eventId'), 'local_demo')
      await mp.mockWxMethod('showModal', { confirm: true, cancel: false, errMsg: 'showModal:ok' })
      try {
        await route('pages/sandbox/sandbox')
        await tap('.choice', 0)
        await at('pages/index/index')
        assert.equal(await page.data('home.revealed'), false)
        await snap('home-reset')
      } finally {
        await mp.restoreWxMethod('showModal')
      }
    }
  }
  if (args.includes('--book')) await book()
  assert.equal(exceptions.length, 0, '模拟器有运行时异常')
  if (dir)
    await writeFile(
      join(dir, 'checks.txt'),
      [
        'AAIOT 微信开发者工具模拟器 · 本地验收',
        new Date().toISOString() + '  ' + w + ' × ' + h + '  基础库 ' + SDKVersion,
        'node scripts/wechat/wechat.mjs ' +
          args.filter(a => a.startsWith('--') && !['--port', '--out'].includes(a)).join(' '),
        ...checks,
        '断言均通过，未捕获运行时异常。',
        '',
      ].join('\n'),
    )
} catch (e) {
  console.error(String(e), page?.path, e.stack?.split('\n').find(line => line.includes('scripts/wechat')) || '')
  process.exitCode = 1
} finally {
  clearTimeout(deadline)
  mp.disconnect()
}
