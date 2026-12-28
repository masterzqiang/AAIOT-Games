/** 微信开发者工具实播。--cos 严格核验全部视频来自指定 HTTPS 目录，绝不把本地预览计作云端成功。 */
import automator from 'miniprogram-automator'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildVideoBase, manifest, version } from '../skill-videos.mjs'

const films = await manifest()
const port = Number(process.env.WX_AUTO_PORT || 9456)
const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + port })
const shots = process.argv.includes('--shots')
const origin = buildVideoBase()
if (process.argv.includes('--cos')) assert.ok(origin.startsWith('https://'), '--cos 需要 HTTPS 目录')
const expectedBase = origin || 'http://127.0.0.1:18765/' + version
const out = process.env.WX_FILM_RESULTS || '.build/film-checks'
await mkdir(out, { recursive: true })
const errors = []
const checks = []
mp.on('exception', e => errors.push(String(e.message || e).slice(0, 180)))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const until = async (fetch, check, why, ms = 12000) => {
  const end = Date.now() + ms
  do {
    const value = await fetch()
    if (check(value)) return value
    await wait(160)
  } while (Date.now() < end)
  throw Error('等待超时 ' + why)
}
async function take(name) {
  if (!shots) return
  for (let i = 0; i < 3; i++) {
    try { await mp.screenshot({ path: join(out, name + '.png') }); return }
    catch (e) { if (i === 2 || !/timeout/i.test(e.message)) throw e }
  }
}
async function press(context, selector, index = 0) {
  // wx:if 切换后 setData 早于视图层提交。等到新控件实际挂载，再发送点击。
  const button = await until(async () => (await context.$$(selector))[index], Boolean, selector + ' ' + index, 4000)
  await button.tap()
}

try {
  const { windowWidth, windowHeight, SDKVersion } = await mp.systemInfo()
  console.log('模拟器', windowWidth, windowHeight, SDKVersion)
  console.log('播放源', expectedBase)
  await mp.reLaunch('/book/shelf/shelf')
  const shelf = await until(() => mp.currentPage(), p => p?.path === 'book/shelf/shelf', '图鉴')
  await wait(800)
  assert.equal(await shelf.data('hasFilms'), true)
  assert.equal((await shelf.$$('.screen-tab')).length, 6)
  await take('shelf')
  await press(shelf, '.screen-tab')
  const page = await until(() => mp.currentPage(), p => p?.path === 'book/detail/detail', '技能播放器')
  for (const [i, clip] of films.entries()) {
    if (i) await press(page, '.controls button', 1)
    await until(() => page.data('card.id'), id => id === clip.id, '卡片 ' + clip.id)
    await wait(280)
    const player = await until(() => page.$('.film-unit'), el => !!el, '播放器组件')
    const read = () => player.data()
    const started = await until(read, d => {
      if (d.phase === 'error') throw Error(clip.id + ' ' + d.message)
      return d.card.id === clip.id && d.phase === 'playing' && d.tick > 0
    }, clip.name, 18500)
    const source = expectedBase + '/' + clip.file
    assert.equal(started.source, source)
    assert.equal(await (await player.$('.projector')).attribute('src'), source)
    assert.equal(started.card.film.duration, clip.duration)
    assert.equal(started.diagram, false)
    assert.equal((await player.$$('.segment-btn')).length, clip.tacticsAt ? 2 : 0)
    assert.equal((await page.$$('.film-unit')).length, 1)
    if (shots && (i === 0 || i === 3 || i === 11)) {
      await until(read, d => d.tick >= 20, '演示字幕')
      await press(player, '.toggle')
      await until(read, d => d.phase === 'paused', '暂停演示')
      await take(clip.id + '-demo')
      if (i === 3) {
        const position = await player.data('tick')
        await press(player, '.enlarge')
        await until(read, d => d.expanded, '页内横屏')
        await take('expanded')
        await press(player, '.enlarge')
        await press(player, '.see-map')
        await until(read, d => d.map, '放大战术图')
        await take('diagram')
        await press(player, '.collapse')
        const restored = await until(read, d => !d.expanded && !d.map, '收起后回到原进度')
        assert.equal(restored.tick, position)
      }
      await press(player, '.toggle')
    }
    if (clip.tacticsAt) {
      const diagram = await until(read, d => d.diagram && d.tick >= 100, '演示连续播放至战术图解', 21000)
      assert.ok(diagram.tick >= 80 && diagram.tick < 160, '未看到战术图解')
      if (shots) {
        await press(player, '.toggle')
        await until(read, d => d.phase === 'paused', '暂停图解')
        await take(clip.id + '-tactics')
        await press(player, '.toggle')
      }
    }
    const end = await until(read, d => d.phase === 'ended', '自然结束 ' + clip.name, 20000)
    assert.equal(end.tick, clip.duration * 10)
    assert.equal(end.source, source)
    if (clip.tacticsAt) {
      await press(player, '.segment-btn', 1)
      await until(read, d => d.phase === 'playing' && d.diagram && d.tick >= 80 && d.tick < 110, '回看图解')
    }
    checks.push({ file: clip.file, name: clip.name, source, seconds: end.tick / 10, diagram: end.diagram, ended: true })
    await writeFile(join(out, 'playback.json'), JSON.stringify({ windowWidth, windowHeight, SDKVersion, checks }, null, 2))
    console.log('✓', clip.id, clip.name, end.position, clip.tacticsAt ? '完整播放、章节切换及图解重播' : '完整播放')
  }
  const lastPlayer = await page.$('.film-unit')
  await press(lastPlayer, '.return-card')
  await until(() => page.data('watching'), v => !v, '回卡面')
  await wait(730)
  await take('front12')
  if (shots) {
    await press(page, '.ruler button', 10)
    await wait(740)
    await press(page, '.watch')
    const player = await until(() => page.$('.film-unit'), el => !!el, '详情进入视频')
    await until(() => player.data(), d => d.phase === 'playing', '启动视频')
    await (await player.$('.projector')).trigger('error', { errMsg: 'test-network-error' })
    await until(() => player.data(), d => d.phase === 'error' && !d.source, '视频异常提示')
    await take('error')
    await press(player, '.see-map')
    await until(() => player.data('map'), Boolean, '断网浏览战术图')
    await take('diagram-offline')
    await press(player, '.collapse')
    await until(() => player.data(), d => !d.map && d.phase === 'error', '收起本地图解')
    await press(player, '.retry')
    await until(() => player.data(), d => d.phase === 'playing' && d.tick > 0, '重试恢复播放')
    assert.equal(await player.data('source'), expectedBase + '/' + films[10].file)
    await take('retry')
    await press(player, '.return-card')
    await until(() => page.data('watching'), value => !value, '重试后回卡面')
    console.log('✓ 横屏、收起、模拟失败、本地战术图及重试恢复')
  }
  await mp.navigateBack()
  await until(() => mp.currentPage(), p => p?.path === shelf.path, '返回图鉴')
  assert.deepEqual(errors, [])
  console.log('12 条共 128 秒，4 条图解，未捕获运行时异常。')
} finally {
  mp.disconnect()
}
