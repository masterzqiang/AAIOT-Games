import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHmac, randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { build } from 'esbuild'
import { tsv, fixture, ensure, fail } from './fixture.mjs'
import backend from '../.build/api.cjs'
import { origin } from '../scripts/selfhost-config.mjs'

// Only the upstream HTTPS service is simulated. The local HTTP parser, sessions,
// SQLite files, login exchange, roster, scoring and restart use the deployed logic.
async function host(t) {
  const dir = await mkdtemp(join(tmpdir(), 'aaiot-baota-'))
  const env = { WX_APPID: 'wx' + '01'.repeat(8), WX_APP_SECRET: 'x'.repeat(32),
    EVENT_SECRET: randomBytes(32).toString('hex') }
  const config = backend.settings(env, join(dir, 'events.sqlite'))
  let now = Date.now(), count = 0, app, root
  const state = { reviewed: [], tokens: 0, verdict: 'pass', invalid: false }
  async function upstream(url, opts) {
    assert.equal(url.origin, 'https://api.weixin.qq.com')
    assert.equal(opts.redirect, 'error')
    if (url.pathname === '/sns/jscode2session') {
      assert.equal(url.searchParams.get('appid'), config.appid)
      assert.equal(url.searchParams.get('secret'), config.appSecret)
      assert.equal(url.searchParams.get('grant_type'), 'authorization_code')
      const code = url.searchParams.get('js_code')
      if (code === 'bad_code') return Response.json({ errcode: 40029, errmsg: 'private' })
      if (code === 'offline') throw Error('private')
      return Response.json({ openid: 'fake_openid_user_' + code, session_key: 'private' })
    }
    const body = JSON.parse(opts.body)
    if (url.pathname === '/cgi-bin/stable_token') {
      assert.equal(body.secret, config.appSecret)
      assert.equal(body.appid, config.appid)
      assert.equal(body.force_refresh, false)
      state.tokens++
      return Response.json({ access_token: 'fake_token_' + state.tokens, expires_in: 7200 })
    }
    assert.equal(url.pathname, '/wxa/msg_sec_check')
    assert.equal(url.searchParams.get('access_token'), 'fake_token_' + state.tokens)
    assert.equal(body.version, 2)
    state.reviewed.push(body)
    if (state.invalid) return Response.json({ errcode: 42001, result: { suggest: 'pass' } })
    if (state.verdict === 'error') throw Error('private')
    return Response.json({ errcode: 0, result: { suggest: state.verdict } })
  }
  async function start(admin = '') {
    if (app) await app.close()
    app = backend.createApi({ ...config, admin }, upstream, () => now)
    app.server.listen(0, '127.0.0.1')
    await once(app.server, 'listening')
    root = 'http://127.0.0.1:' + app.server.address().port + '/aaiot/'
  }
  t.after(async () => {
    await app.close()
    await rm(dir, { recursive: true, force: true })
  })
  await start()
  async function post(path, data, token, status = 200) {
    const res = await fetch(root + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    })
    assert.equal(res.status, status)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const text = await res.text()
    assert.doesNotMatch(text, /private|fake_openid|session_key|fake_token_|access_token|WX_APP_SECRET|EVENT_SECRET/)
    return JSON.parse(text)
  }
  const h = {
    config, state, start, post, env, id: '',
    get root() { return root },
    tick(ms) { now += ms },
    login: code => post('v1/login', { code }),
    async admin() {
      const first = await h.login('owner00')
      assert.equal(ensure(await h.call(first, 'listMine')).canCreate, false)
      await start(first.accountId)
      const user = await h.login('owner00')
      assert.equal(user.accountId, first.accountId)
      assert.equal(ensure(await h.call(user, 'listMine')).canCreate, true)
      return user
    },
    call(user, action, payload = {}, requestId = 'req_test_' + ++count) {
      return post('v1/event', { action, eventId: h.id, requestId, payload }, user.token)
    },
    preview(user, code) {
      return post('v1/event', { action: 'resolveCode', payload: { code } }, user.token)
    },
  }
  return h
}

test('宝塔服务只接受微信换取的会话；首个登录者和伪造的管理字段都不能建赛', async t => {
  const h = await host(t)
  const healthy = await fetch(h.root + 'health')
  assert.deepEqual(await healthy.json(), { ok: true, service: 'aaiot-ball' })
  assert.equal((await fetch(h.root + 'v1/event')).status, 405)
  assert.equal((await fetch(h.root + 'events.sqlite')).status, 404)
  await h.post('v1/login', '{"code":', null, 400)
  await h.post('v1/login', { code: 'owner00', openid: 'owner' }, null, 400)
  await h.post('v1/login', { code: 'bad_code' }, null, 401)
  await h.post('v1/login', { code: 'offline' }, null, 503)
  await h.post('v1/login', { code: 'x'.repeat(3072) }, null, 400)
  const first = await h.login('owner00')
  assert.match(first.token, /^[a-zA-Z0-9_-]{43}$/)
  assert.match(first.accountId, /^[a-f0-9]{64}$/)
  await h.post('v1/event', { action: 'listMine' }, first.accountId, 401)
  await h.post('v1/event', { action: 'createEvent', canCreate: true }, first.token, 400)
  fail(await h.call(first, 'createEvent', { title: '测试', canCreate: true }), 'FORBIDDEN')
  assert.equal(h.state.reviewed.length, 0)
  h.tick(backend.sessionSeconds * 1000 + 1)
  await h.post('v1/event', { action: 'listMine' }, first.token, 401)
  assert.throws(() => backend.settings({ ...h.env, WX_APP_SECRET: '' }, 'unused'))
  assert.throws(() => backend.settings({ ...h.env, EVENT_ADMIN_ID: '*' }, 'unused'))
  assert.throws(() => backend.createApi({ ...h.config, eventSecret: 'wrong' }), /不匹配/)
})

test('宝塔私有配置热加载，未配置时拒绝登录，指定建赛权限并在更换密钥后注销原会话', async t => {
  let secret = '', owner = ''
  const opts = { appid: 'wx' + '01'.repeat(8), eventSecret: randomBytes(32).toString('hex'),
    database: ':memory:', get appSecret() { return secret }, get admin() { return owner } }
  const app = backend.createApi(opts, async () => Response.json({ openid: 'fake_openid_user_01' }))
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  t.after(() => app.close())
  const post = async (path, data, token = '') => {
    const r = await fetch('http://127.0.0.1:' + app.server.address().port + '/aaiot/v1/' + path, {
      method: 'POST', body: JSON.stringify(data),
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    })
    return { status: r.status, value: await r.json() }
  }
  const login = () => post('login', { code: 'owner01' })
  assert.equal((await login()).status, 503)
  secret = randomBytes(16).toString('hex')
  const { value: user } = await login()
  const mine = () => post('event', { action: 'listMine' }, user.token)
  assert.equal((await mine()).value.data.canCreate, false)
  owner = user.accountId
  assert.equal((await mine()).value.data.canCreate, true)
  owner = ''
  assert.equal((await mine()).value.data.canCreate, false)
  secret = randomBytes(16).toString('hex')
  assert.equal((await mine()).status, 401)
})

test('微信审核异常会阻止写入；令牌失效后重新取用；请求重放不重复送审', async t => {
  const h = await host(t), admin = await h.admin()
  const create = () => h.call(admin, 'createEvent', { title: '双打赛' }, 'create_0001')
  for (const v of ['review', 'risky', undefined, 'error']) {
    h.state.verdict = v
    fail(await create(), v === 'risky' || v === 'review' ? 'CONTENT_REJECTED' : 'REVIEW_UNAVAILABLE')
  }
  h.state.invalid = true
  fail(await create(), 'REVIEW_UNAVAILABLE')
  assert.equal(ensure(await h.call(admin, 'listMine')).events.length, 0)
  h.state.invalid = false
  h.state.verdict = 'pass'
  ensure(await create())
  const reviews = h.state.reviewed.length
  assert.equal((await create()).replay, true)
  assert.equal(h.state.reviewed.length, reviews)
  assert.equal(h.state.tokens, 2)
})

test('旧版 SQLite 无索引邀请码可直接预览，跨场重码和历史重码均拒绝，限流跨重启有效', async t => {
  const h = await host(t), owner = await h.admin()
  async function prepareEvent(title) {
    h.id = ensure(await h.call(owner, 'createEvent', { title })).eventId
    ensure(await h.call(owner, 'saveRoster', { rows: tsv, rosterVersion: 0 }))
    ensure(await h.call(owner, 'pairOnce', { rosterVersion: 1 }))
    return h.id
  }
  const first = await prepareEvent('第一场')
  const second = await prepareEvent('第二场')
  // Recreate 1.1.1 admission documents directly, independent of the current issuer.
  const digest = parts => createHmac('sha256', h.config.eventSecret).update(JSON.stringify(parts)).digest('hex')
  const legacy = (id, no, ...codes) => ({
    verifier: digest(['admission', id, no, codes.length, codes.at(-1)]),
    history: codes.map(code => digest(['issued-before', id, no, code])),
    generation: codes.length,
    expiresAt: Date.now() + 86_400_000,
    usedAt: null,
  })
  const db = new DatabaseSync(h.config.database)
  try {
    const insert = db.prepare("INSERT INTO records(category,id,body) VALUES ('admissions',?,?)")
    insert.run(first, JSON.stringify({ list: {
      '01': legacy(first, '01', '003111'),
      '02': legacy(first, '02', '003112'),
      '03': legacy(first, '03', '003113'),
      '04': { ...legacy(first, '04', '003114'), expiresAt: 0 },
    } }))
    insert.run(second, JSON.stringify({ list: {
      '05': legacy(second, '05', '003112'),
      '06': legacy(second, '06', '003113', '003116'),
    } }))
  } finally { db.close() }
  await h.start(owner.accountId)
  const user = await h.login('user_legacy')
  await h.post('v1/event', { action: 'resolveCode', payload: { code: '003111' } }, null, 401)
  for (const code of ['003112', '003113', '003114', '009998', '009999'])
    fail(await h.preview(user, code), code === '009999' ? 'RATE_LIMITED' : 'INVALID_CREDENTIAL')
  await h.start(owner.accountId)
  const again = await h.login('user_legacy')
  fail(await h.preview(again, '003111'), 'RATE_LIMITED')
  h.tick(600_000)
  const shown = ensure(await h.preview(again, '003111'))
  assert.deepEqual([shown.eventId, shown.title, shown.no], [first, '第一场', '01'])
  assert.equal(ensure(await h.preview(again, '003116')).eventId, second)
  assert.deepEqual(ensure(await h.call(again, 'listMine')).events, [])
  h.id = shown.eventId
  ensure(await h.call(again, 'claim', { no: shown.no, code: '003111' }))
  const admin = await h.login('owner00')
  const fresh = ensure(await h.call(admin, 'issueCode', { playerId: '02', generation: 1 }))
  await h.start(owner.accountId)
  const another = await h.login('user_other')
  fail(await h.preview(another, '003111'), 'INVALID_CREDENTIAL')
  fail(await h.preview(another, '003112'), 'INVALID_CREDENTIAL')
  assert.equal(ensure(await h.preview(another, fresh.code)).no, '02')
  assert.equal(ensure(await h.call(await h.login('user_legacy'), 'getHome')).me.no, '01')
})

test('真实 HTTP 与 SQLite：24 人并发发码、首页单码预览、认领、揭晓，打完 16 场并重启读取', async t => {
  const h = await host(t), owner = await h.admin()
  const users = [owner, ...await Promise.all(Array.from({ length: 23 }, (_, i) => h.login('user_' + (i+10))))]
  const call = (action, payload, id) => h.call(owner, action, payload, id).then(ensure)
  h.id = (await call('createEvent', { title: '本地联调赛' })).eventId
  fail(await h.call(users[1], 'getHost'), 'FORBIDDEN')
  await call('saveRoster', { rows: tsv, rosterVersion: 0 })
  await call('pairOnce', { rosterVersion: 1, reserveInvites: true })
  const board = () => call('getBoard', { manage: true })
  const checkReservations = new DatabaseSync(h.config.database, { readOnly: true })
  try {
    const reserved = checkReservations.prepare("SELECT id FROM records WHERE category='inviteCodes'").all()
    assert.equal(reserved.length, 24)
    assert.ok(reserved.every(item => /^[a-f0-9]{64}$/.test(item.id)))
  } finally { checkReservations.close() }
  assert.ok((await call('getHost')).statuses.every(s => s.state === 'NONE'))
  const players = (await board()).players
  const issue = i => call('issueCode', { playerId: players[i].no, generation: 0 }, 'single_issue_' + i)
  const codes = await Promise.all(users.map((_, i) => issue(i)))
  assert.equal(codes.length, 24)
  assert.equal(new Set(codes.map(c => c.code)).size, 24)
  assert.equal((await issue(0)).code, undefined)
  const previews = await Promise.all(users.map((u, i) => h.preview(u, codes[i].code).then(ensure)))
  for (const [i, p] of previews.entries()) {
    assert.equal(p.eventId, h.id)
    assert.equal(p.no, players[i].no)
    assert.ok(p.name && !p.name.includes(players[i].name))
  }
  assert.ok((await call('getHost')).statuses.every(s => s.state === 'ISSUED'))
  const claim = (u, i) => h.call(u, 'claim', { no: previews[i].no, code: codes[i].code })
  const race = await Promise.all([claim(users[0], 0), claim(users[0], 0)])
  assert.equal(race.filter(v => v.ok).length, 1)
  const joined = await Promise.all(users.slice(1).map((u, i) => claim(u, i+1)))
  assert.equal(joined.filter(v => v.ok).length, 23)
  for (const v of await Promise.all(users.map(u => h.call(u, 'revealMine')))) ensure(v)
  const cards = await Promise.all(users.map(u => h.call(u, 'getPartner').then(ensure)))
  assert.equal(new Set(cards.map(c => c.team.teamId)).size, 12)
  for (const c of cards) assert.equal(cards.find(x => x.me.no === c.mate.no).mate.no, c.me.no)
  assert.equal((await call('getHost')).statuses.filter(s => s.state === 'CLAIMED').length, 24)
  ensure(await h.call(users[1], 'savePreference', { tags: [], intro: '周末见', version: 0 }))
  assert.equal(h.state.reviewed.at(-1).scene, 1)
  assert.equal(h.state.reviewed.at(-1).openid, 'fake_openid_user_user_10')
  await call('startGroups', { expectedVersion: (await board()).revision })
  for (const { id, score } of fixture.matches) {
    const matchVersion = (await board()).matches.find(m => m.id === id).matchVersion
    await call('setResult', { matchId: id, matchVersion, score, timed: false, court: null })
    if (id === 'G-D-3') await call('confirmGroups', { expectedVersion: (await board()).revision })
  }
  const result = await board()
  assert.equal(result.phase, 'DONE')
  assert.equal(result.matches.length, 16)
  await h.start(owner.accountId)
  await h.post('v1/event', { action: 'listMine' }, owner.token, 401)
  const again = await h.login('owner00')
  assert.deepEqual(ensure(await h.call(again, 'getBoard', { manage: true })), result)
  const db = new DatabaseSync(h.config.database, { readOnly: true })
  try {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    const rows = db.prepare('SELECT * FROM records').all()
    const saved = JSON.stringify(rows.map(r => ({ ...r, body: JSON.parse(r.body) })))
    assert.doesNotMatch(saved, /fake_openid|session_key|fake_token_/)
    assert.ok(!saved.includes(owner.token))
    for (const { code } of codes) assert.ok(!saved.includes(JSON.stringify(code)))
  } finally { db.close() }
  const backupPath = h.config.database + '.backup'
  execFileSync(process.execPath, ['deploy/baota/backup.cjs', h.config.database, backupPath])
  const restored = backend.createApi({ ...h.config, database: backupPath })
  await restored.close()
  const backup = new DatabaseSync(backupPath, { readOnly: true })
  try {
    const row = backup.prepare("SELECT body FROM records WHERE category='events' AND id=?").get(h.id)
    assert.equal(JSON.parse(row.body).phase, 'DONE')
  } finally { backup.close() }
})

test('小程序运行时同一批请求共用一次登录，过期只重试读取，写入断线不重发', async t => {
  const h = await host(t)
  const src = (await readFile('scripts/selfhost-runtime.txt', 'utf8')).replace('__ORIGIN__', origin)
  const code = await build({ stdin: { contents: src, loader: 'ts' }, write: false, format: 'cjs' })
  let logins = 0, sent = 0, disconnected = false, client = 'devtools'
  const wx = {
    getDeviceInfo: () => ({ platform: client }),
    login: o => { logins++; o.success({ code: 'owner00' }) },
    request: async o => {
      assert.ok(o.url.startsWith(origin + '/aaiot/v1/'))
      if (o.url.endsWith('/event')) sent++
      if (disconnected) return o.fail()
      const r = await fetch(o.url.replace(origin + '/aaiot/', h.root), {
        method: o.method, headers: o.header, body: JSON.stringify(o.data),
      })
      o.success({ statusCode: r.status, data: await r.json() })
    },
  }
  const m = { exports: {} }
  new Function('wx', 'module', code.outputFiles[0].text)(wx, m)
  const api = m.exports
  api.start()
  const read = () => api.send({ action: 'listMine' })
  const write = () => api.send({ action: 'createEvent', requestId: 'aaiot_test_00', payload: { title: '试赛' } })
  for (const v of await Promise.all(Array.from({ length: 6 }, read))) ensure(v)
  assert.equal(logins, 1)
  const organizer = api.organizerId()
  assert.match(organizer, /^[0-9a-f]{64}$/)
  client = 'ios'
  assert.equal(api.organizerId(), '')
  await h.start(organizer)
  assert.equal(ensure(await read()).canCreate, true)
  assert.equal(logins, 2)
  await h.start(organizer)
  const before = sent
  fail(await write(), 'UNAVAILABLE')
  assert.equal(sent, before + 1)
  ensure(await read())
  disconnected = true
  await assert.rejects(write, /NETWORK/)
  assert.equal(sent, before + 3)
})
