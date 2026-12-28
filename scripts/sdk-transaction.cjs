/**
 * 在 sdk-probe 的独立子进程里使用真实 wx-server-sdk 文档和事务实现。
 * 替换最底层的云请求传输和文字审核结果。此脚本不需要云账号、密钥或网络。
 */
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomBytes } = require('node:crypto')
const { invoke } = require('../cloudfunctions/event/index.js')

module.exports = async function verifyTransaction(sdk, db) {
  let records = new Map()
  let staged = null
  let starts = 0,
    conflicts = 0,
    aborts = 0,
    commits = 0,
    conflict = false,
    writeStarted = false
  // V2 的 Node 导出是共享数据库的子类，找到拥有请求类的实际构造器。
  let driver = db._db.constructor
  while (driver && !Object.hasOwn(driver, 'reqClass')) driver = Object.getPrototypeOf(driver)
  assert.ok(driver, '找不到 SDK 请求类')
  assert.equal(typeof driver.reqClass, 'function', 'SDK 升级后请重新核对测试传输适配器')
  const real = driver.reqClass
  const store = {
    getWXContext: () => sdk.getWXContext(),
    database: options => {
      assert.equal(options.throwOnNotFound, false)
      return db
    },
    openapi: { security: { msgSecCheck: async () => ({ result: { suggest: 'pass' } }) } },
  }
  const env = {
    ALLOWED_APPID: 'test-mini',
    EVENT_ADMINS: 'test-operator',
    EVENT_SECRET: randomBytes(32).toString('hex'),
  }
  // 保留 SDK 产生的 EJSON 编码，读取时交还 SDK 解析，覆盖字符串号码、时间戳、0、null、数组及嵌套对象。
  driver.reqClass = class LocalTransport {
    async send(action, p = {}) {
      if (action === 'database.startTransaction') {
        assert.equal(staged, null)
        staged = new Map(records)
        writeStarted = false
        return { transactionId: 'transaction-' + ++starts }
      }
      if (p.transactionId) {
        assert.ok(staged)
        assert.equal(p.transactionId, 'transaction-' + starts)
      }
      if (action === 'database.abortTransaction') {
        staged = null
        aborts++
        return {}
      }
      if (action === 'database.commitTransaction') {
        assert.ok(staged)
        if (conflict) {
          staged = null
          conflict = false
          conflicts++
          return { code: 'DATABASE_TRANSACTION_CONFLICT' }
        }
        records = staged
        staged = null
        commits++
        return {}
      }
      const id = JSON.parse(p.query)._id
      assert.equal(typeof id, 'string')
      const key = p.collectionName + '/' + id
      if (action === 'database.getDocument') {
        if (p.transactionId) assert.equal(writeStarted, false)
        const doc = (p.transactionId ? staged : records).get(key)
        return { data: { list: doc ? [JSON.stringify({ _id: id, ...doc })] : [] } }
      }
      if (action === 'database.modifyDocument') {
        assert.ok(p.transactionId)
        assert.equal(p.upsert, true)
        assert.equal(p.merge, false)
        const body = JSON.parse(p.data)
        assert.ok(!('_id' in body))
        writeStarted = true
        staged.set(key, body)
        return { data: { updated: 1, upsert_id: id } }
      }
      throw Error('未模拟的数据库操作 ' + action)
    }
  }
  let eventId,
    seq = 0
  const request = (action, payload = {}) =>
    invoke(store, { eventId, action, payload, requestId: 'local_sdk_' + ++seq }, env)
  const call = async (action, payload) => {
    const response = await request(action, payload)
    assert.equal(response.ok, true, action + ' ' + (response.code || ''))
    return response.data
  }
  try {
    const missing = await db.collection('events').doc('stub-empty').get()
    assert.equal(missing.data, null)
    assert.deepEqual((await call('listMine')).events, [])
    eventId = (await call('createEvent', { title: 'SDK 文档测试' })).eventId
    const rows = readFileSync('examples/data/players.tsv', 'utf8')
    await call('saveRoster', { rows, rosterVersion: 0 })
    conflict = true
    assert.equal((await call('pairOnce', { rosterVersion: 1 })).pairVersion, 1)
    assert.equal(conflicts, 1)
    const board = await call('getBoard', { manage: true })
    assert.equal(board.teams.length, 12)
    assert.equal(board.matches.length, 16)
    assert.equal(board.matches[0].score, null)
    assert.deepEqual(board.matches[14].teams, [null, null])
    assert.equal((await call('getAudit')).rows.filter(r => r.action === 'pairOnce').length, 1)
    const issued = await call('issueCode', { playerId: '01', generation: 0 })
    assert.ok(issued.expiresAt > Date.now())
    await call('claim', { no: '01', code: issued.code })
    const lobby = await call('revealMine')
    assert.equal(lobby.me.no, '01')
    assert.notEqual(lobby.mate.no, '01')
    await call('savePreference', { intro: '一起练球', tags: ['守前场'], version: 0 })
    assert.deepEqual((await call('getPartner')).mine.tags, ['守前场'])
    await call('startGroups', { expectedVersion: (await call('getHome')).revision })
    const input = {
      matchId: 'G-A-1',
      matchVersion: board.matches[0].matchVersion,
      score: [11, 0],
      timed: false,
      court: 2,
    }
    await call('setResult', input)
    const duplicate = await request('setResult', input)
    assert.equal(duplicate.code, 'STALE_VERSION')
    const last = await call('getBoard', { manage: true })
    assert.deepEqual(last.matches[0].score, [11, 0])
    assert.equal(last.matches[0].court, 2)
    assert.equal(aborts, 1)
    assert.equal(starts, commits + conflicts + aborts)
    return { starts, commits, conflicts, aborts }
  } finally {
    driver.reqClass = real
  }
}
