import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { build } from 'esbuild'
import { loadPage, tap } from './page-harness.mjs'
import { buildVideoBase, defaultVideoBase, manifest, previewServer, videoBase, version } from '../scripts/skill-videos.mjs'

const detail = 'book/detail/detail'
const device = () => ({ benchmarkLevel: 6, platform: 'devtools' })
const films = await manifest()

async function createPlayer(number, platform = 'devtools', base = '') {
  const script = await build({
    entryPoints: ['miniprogram/book/player/player.ts'],
    bundle: true, write: false, format: 'cjs',
    plugins: base === null ? [] : [{
      name: 'video-test-origin',
      setup(b) {
        b.onLoad({ filter: /video-base\.ts$/ }, () => ({
          contents: 'export const videoBase=' + JSON.stringify(base) + ';export const localPreview=true',
        }))
      },
    }],
  })
  const events = []
  const video = {
    play: () => events.push('play'), pause: () => events.push('pause'),
    seek: t => events.push(t), requestFullScreen: e => events.push(e.direction), exitFullScreen: () => events.push('exit'),
  }
  const wx = {
    getDeviceInfo: () => ({ platform }),
    createVideoContext: id => {
      assert.equal(id, 'skill-video')
      return video
    },
  }
  let conf
  new Function('wx', 'Component', script.outputFiles[0].text)(wx, c => { conf = c })
  const c = {
    ...conf.methods, ...conf.lifetimes, ...conf.pageLifetimes,
    properties: { number }, data: conf.data, events,
    setData(patch) { Object.assign(this.data, patch) },
    triggerEvent: name => events.push(name),
  }
  c.attached()
  return c
}

test('默认不访问视频服务，指定目录后使用 HTTPS', () => {
  assert.equal(buildVideoBase(''), '')
  assert.equal(buildVideoBase(''), defaultVideoBase)
  assert.equal(buildVideoBase('https://static.example.com/aaiot-v2/'), 'https://static.example.com/aaiot-v2')
  assert.equal(buildVideoBase('local'), '')
  assert.throws(() => buildVideoBase(defaultVideoBase + '?sign=temporary'))
  assert.throws(() => buildVideoBase(defaultVideoBase + '/skill-01.mp4'))
})

test('从规则页进入图鉴、返回规则只替换当前页，重复点选不重新启动小程序', async () => {
  const result = await build({
    entryPoints: ['miniprogram/components/tab-dock/tab-dock.ts'],
    bundle: true, write: false, format: 'cjs',
    plugins: [{
      name: 'no-event-transport',
      setup(b) {
        b.onLoad({ filter: /services[/\\]runtime\.ts$/ }, () => ({
          contents: 'export const initialEvent="",storageKey="test",send=()=>{throw Error("不应读取赛事")}',
        }))
      },
    }],
  })
  const routes = []
  const wx = {
    getStorageSync: () => '',
    redirectTo: ({ url }) => routes.push(url),
    reLaunch: () => assert.fail('不应重启页面栈'),
  }
  let dock
  new Function('wx', 'Component', result.outputFiles[0].text)(wx, value => { dock = value })
  for (const [active, key] of [['rules', 'book'], ['book', 'book'], ['book', 'rules']]) {
    await dock.methods.choose.call({ data: { active } }, tap(0, { key }))
  }
  assert.deepEqual(routes, ['/book/shelf/shelf', '/pages/rules/rules'])
})

test('按构建配置区分离线、本机预览和 HTTPS，重试保持同一来源', async t => {
  const root = buildVideoBase()
  for (const platform of ['devtools', 'ios', 'android']) {
    const c = await createPlayer('04', platform, null)
    t.after(() => c.detached())
    if (!root) {
      assert.equal(c.data.source, process.env.WX_SKILL_VIDEO_BASE === 'local' && platform === 'devtools' ? 'http://127.0.0.1:18765/' + version + '/skill-04-tactics.mp4' : '')
      continue
    }
    const target = root + '/skill-04-tactics.mp4'
    assert.equal(c.data.source, target)
    c.failed()
    assert.equal(c.data.phase, 'error')
    c.showMap()
    assert.equal(c.data.map, true)
    c.collapse()
    c.openFilm()
    assert.equal(c.data.source, target)
    c.metadata({ detail: { duration: 16 } })
    c.progress({ detail: { currentTime: 8, duration: 16 } })
    assert.ok(c.data.diagram)
  }
})

test('技能视频清单与 12 张卡逐个对应，四个战术片必须关联 16 秒独立文件', async () => {
  const { page, wx } = await loadPage(detail)
  wx.getDeviceInfo = device
  for (const f of films) {
    page.onLoad({ n: f.id.slice(-2), play: '1' })
    const { card, watching } = page.data
    assert.equal(card.id, f.id)
    assert.equal(card.name, f.name)
    assert.equal(card.film.file, f.file)
    assert.equal(card.film.duration, f.duration)
    assert.equal(!!card.film.topic, !!f.tacticsAt)
    const hasFilms = !!buildVideoBase() || process.env.WX_SKILL_VIDEO_BASE === 'local'
    assert.equal(page.data.hasFilms, hasFilms)
    assert.equal(watching, hasFilms || !!f.tacticsAt, f.id + ' 播放入口与图解配置不一致')
    if (f.tacticsAt) {
      const jpg = readFileSync('miniprogram/book/tactics/' + f.id + '.jpg')
      assert.equal(jpg.readUInt16BE(), 0xffd8)
    }
  }
  assert.equal(films.reduce((s, f) => s + f.duration, 0), 128)
  page.onUnload()
})

test('按便签播放键直达对应视频，回卡面保留翻面状态，主动换片不叠放两个播放器', async () => {
  const book = await loadPage('book/shelf/shelf')
  book.wx.getDeviceInfo = device
  book.page.onLoad()
  book.page.flip(tap(0, { no: '04', play: '1' }))
  assert.equal(book.actions[0].url, '/book/detail/detail?n=04&play=1')
  const { page, wx } = await loadPage(detail)
  wx.getDeviceInfo = device
  page.onLoad({ n: '04' })
  assert.equal(page.data.watching, false)
  page.turn()
  page.watch()
  page.turn()
  page.closeFilm()
  assert.equal(page.data.back, true)
  page.watch()
  page.change(tap(0, { by: 1 }))
  assert.equal(page.data.card.number, '05')
  assert.ok(page.data.watching)
  assert.equal(page.data.stack.length, 1)
  page.jump(tap(10))
  assert.equal(page.data.stack[0].number, '11')
  page.closeFilm()
  assert.equal(page.data.back, false)
  page.onLoad({ n: 'bad', play: '1' })
  assert.equal(page.data.watching, false)
  page.onUnload()
  book.page.onUnload()
})

test('第 8 秒同步章节，跳转和重播同一文件，进入后台停播，退出清理定时器', async t => {
  const c = await createPlayer('06')
  t.after(() => c.detached())
  assert.match(c.data.source, /\/aaiot-skills-v1\/skill-06-tactics\.mp4$/)
  c.started()
  const advance = currentTime => c.progress({ detail: { currentTime, duration: 16 } })
  advance(7.99)
  assert.equal(c.data.diagram, false)
  advance(8)
  assert.ok(c.data.diagram)
  c.fromStart()
  assert.equal(c.data.tick, 0)
  c.tactics()
  assert.deepEqual(c.events, [0, 'play', 8, 'play'])
  c.scrub()
  advance(13)
  assert.equal(c.data.tick, 80)
  c.seek({ detail: { value: 123 } })
  assert.equal(c.data.position, '0:12')
  c.enlarge()
  assert.equal(c.data.expanded, true)
  c.enlarge()
  assert.equal(c.data.expanded, false)
  c.ended()
  assert.equal(c.data.position, '0:16')
  c.toggle()
  assert.deepEqual(c.events.slice(-2), [0, 'play'])
  c.started()
  c.hide()
  assert.equal(c.data.phase, 'paused')
  assert.equal(c.events.at(-1), 'pause')
  c.show()
  c.close()
  assert.equal(c.events.at(-1), 'close')
})

test('错误的 8 秒短片被拦截，图解仍能放大，重试回到完整版', async t => {
  const c = await createPlayer('11', 'ios', 'https://static.example.com/videos')
  t.after(() => c.detached())
  const url = 'https://static.example.com/videos/skill-11-tactics.mp4'
  assert.equal(c.data.source, url)
  c.enlarge()
  assert.equal(c.events.at(-1), 90)
  c.resized({ detail: { fullScreen: true } })
  c.metadata({ detail: { duration: 8 } })
  assert.equal(c.events.at(-1), 'exit')
  assert.equal(c.data.phase, 'error')
  assert.equal(c.data.source, '')
  c.showMap()
  assert.ok(c.data.map)
  c.collapse()
  c.openFilm()
  assert.equal(c.data.source, url)
  c.started()
  c.failed()
  assert.equal(c.data.phase, 'error')
  c.openFilm()
  assert.equal(c.data.tick, 0)
})

test('未配置时手机不请求回环地址，仍能读战术图，拒绝临时签名和非 HTTPS 目录', async t => {
  const c = await createPlayer('04', 'android')
  t.after(() => c.detached())
  assert.equal(c.data.phase, 'offline')
  assert.equal(c.data.source, '')
  c.showMap()
  assert.ok(c.data.map)
  c.collapse()
  assert.equal(c.data.map, false)
  assert.equal(videoBase('https://cdn.example.cn/skill-v1/'), 'https://cdn.example.cn/skill-v1')
  for (const bad of ['http://localhost/videos', 'https://user:key@host.cn/video', 'https://cdn.example.cn/a.mp4',
    'https://a.example.cn/test?sign=123', 'https://127.0.0.1/videos', 'https://example.cn/assets#x']) {
    assert.throws(() => videoBase(bad))
  }
})

test('本机预览只服务已登记的文件，能响应 HEAD、分段、尾段和无效范围', async t => {
  const file = '/' + version + '/skill-04-tactics.mp4'
  const server = previewServer(new Map([[file, Buffer.from('0123456789')]]))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = Range => fetch(origin + file, { headers: { Range } })
  const head = await fetch(origin + file, { method: 'HEAD' })
  assert.equal(head.headers.get('content-type'), 'video/mp4')
  assert.equal(head.headers.get('content-length'), '10')
  const response = await get('bytes=2-4')
  assert.equal(response.status, 206)
  assert.equal(response.headers.get('content-range'), 'bytes 2-4/10')
  assert.equal(await response.text(), '234')
  assert.equal(await (await get('bytes=-3')).text(), '789')
  assert.equal(await (await get('bytes=8-')).text(), '89')
  assert.equal((await get('bytes=20-')).status, 416)
  assert.equal((await fetch(origin + '/project.config.json')).status, 404)
})
