import { test } from 'node:test'
import assert from 'node:assert/strict'
import { environment, ensure, fail } from './fixture.mjs'
import { loadPage } from './page-harness.mjs'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'

test('T03/T04 旧码消费、解除绑定后不会重发过去用过的六位串', async () => {
  const app = environment()
  await app.pair()
  app.code = 123
  const code = await app.issue('11')
  ensure(await app.call('one', 'claim', { no: '11', code }))
  ensure(await app.step('rebindPlayer', { playerId: '11', reason: '现场核对' }))
  app.code = 123
  const second = await app.issue('11', 2)
  assert.equal(second, '000124')
  app.code = 123
  const third = await app.issue('11', 3)
  assert.equal(third, '000125')
  for (const old of [code, second])
    fail(await app.call('new', 'claim', { no: '11', code: old }), 'INVALID_CREDENTIAL')
  ensure(await app.call('new', 'claim', { no: '11', code: third }))
  const data = JSON.stringify(app.store.snapshot())
  for (const c of [code, second, third]) assert.ok(!data.includes('"' + c + '"'))
})
test('T16 赛事关闭后的读、写、旧请求重放均拒绝，不能拼接过长 ID', async () => {
  const app = environment()
  await app.pair()
  const issued = { playerId: '12', generation: 0 }
  const id = 'save_record_12'
  ensure(await app.host('issueCode', issued, id))
  const long = app.id + 'x'.repeat(20)
  fail(await app.call('host', 'getBoard', {}, 'safe_request', long), 'INVALID_INPUT')
  await app.store.run(async tx => {
    const doc = await tx.get('events', app.id)
    await tx.put('events', app.id, { ...doc, closed: true })
  })
  for (const action of ['getHome', 'getBoard', 'getHost', 'getAudit', 'pairOnce', 'startGroups'])
    fail(await app.host(action), 'NOT_FOUND')
  fail(await app.host('issueCode', issued, id), 'NOT_FOUND')
})
test('T16 审计分页跨过 40 项，原因、操作者摘要和凭据按权限裁剪', async () => {
  const app = environment()
  await app.pair()
  for (let n = 0; n < 43; n++) await app.issue('10', n)
  const recent = ensure(await app.host('getAudit'))
  const older = ensure(await app.host('getAudit', { page: 0 }))
  assert.equal(recent.last, 1)
  assert.equal(older.rows.length, 40)
  const rows = recent.rows.concat(older.rows)
  assert.equal(rows.length, 46)
  assert.deepEqual(
    rows.map(row => row.revision),
    Array.from({ length: 46 }, (_, i) => 46 - i),
  )
  assert.doesNotMatch(JSON.stringify(rows), /actor|verifier|"code"|generation|expiresAt/)
  fail(await app.call('outsider', 'getAudit'), 'FORBIDDEN')
})
test('T16 建赛资格不授予其他赛事所有权，组织者正常认领后只可访问自己的默契卡', async () => {
  const app = environment(),
    b = await app.pair()
  const [a, mate] = b.teams[2].members
  await app.bind('mate', mate)
  ensure(await app.call('mate', 'savePreference', { version: 0, tags: ['守前场'], intro: '等你练球' }))
  fail(await app.host('getPartner'), 'FORBIDDEN')
  await app.bind('host', a, false)
  fail(await app.host('getPartner'), 'FORBIDDEN')
  ensure(await app.host('revealMine'))
  assert.equal(ensure(await app.host('getPartner')).theirs.intro, '等你练球')
  fail(await app.host('getPartner', { playerId: b.teams[3].members[0] }), 'FORBIDDEN')
  const entries = ensure(await app.host('listMine')).events
  assert.equal(entries.length, 1)
  assert.equal(entries[0].owner, true)
})
test('模拟仓库持久化失败会回滚，不返回虚假成功', async () => {
  const { simulator } = createRequire(import.meta.url)('../miniprogram/dev/engine.js')
  let full = true
  const sim = simulator({
    getStorageSync() {},
    setStorageSync() {
      if (full) throw Error('储存空间不足')
    },
  })
  const call = action => sim.request({ eventId: sim.fixture, action, requestId: 'offline_attempt' })
  fail(await call('revealMine'), 'UNAVAILABLE')
  assert.equal(ensure(await call('getHome')).revealed, false)
  full = false
  ensure(await call('revealMine'))
  assert.equal(ensure(await call('getHome')).revealed, true)
})
test('正式模式未配置环境时不发请求，无演示回退；已配置时只调用 event', async () => {
  const source = readFileSync('scripts/cloud-runtime.txt', 'utf8')
  for (const env of ['', 'qa-placeholder']) {
    const out = await build({
      stdin: { contents: source.replace('__ENV__', env), loader: 'ts' },
      format: 'cjs',
      write: false,
    })
    const mod = { exports: {} },
      calls = []
    const data = { action: 'listMine' }
    const cloud = {
      init(c) {
        calls.push(c)
      },
      async callFunction(c) {
        calls.push(c)
        return { result: { ok: true, revision: 0, data: { events: [] } } }
      },
    }
    new Function('module', 'wx', out.outputFiles[0].text)(mod, { cloud })
    const runtime = mod.exports
    runtime.start()
    assert.equal(runtime.initialEvent, '')
    assert.equal(runtime.practice, undefined)
    const result = await runtime.send(data)
    if (!env) {
      fail(result, 'CONFIG_REQUIRED')
      assert.deepEqual(calls, [])
    } else {
      ensure(result)
      assert.deepEqual(calls, [
        { env, traceUser: false },
        { name: 'event', data },
      ])
      cloud.callFunction = async () => {
        throw Error('通信失败')
      }
      await assert.rejects(runtime.send(data), /通信失败/)
    }
  }
})
test('T01 表格可保留空格和错误行，不丢多余列，姓名修正后再次校验', async () => {
  const { page } = await loadPage('host/import/import')
  page.paste({ detail: { value: '姓名\t性别\n小 王\t女\t额外列\n\n王同学\t男' } })
  page.editName({ currentTarget: { dataset: { i: 0 } }, detail: { value: '张 ' } })
  assert.equal(page.data.preview.rows[0].name, '张 ')
  assert.equal(page.data.preview.rows[1].line, 4)
  page.dropExtra({ currentTarget: { dataset: { i: 0 } } })
  assert.equal(page.data.preview.issues, 0)
  page.add()
  assert.equal(page.data.preview.rows[2].line, 5)
  assert.equal(page.data.preview.issues, 1)
})
