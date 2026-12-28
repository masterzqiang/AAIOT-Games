/** 在隔离进程中以本地替身模拟云请求，不访问云资源、不读取真实调用账号。 */
const { spawnSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
if (!process.argv[2]) {
  for (const dir of ['cloudfunctions/event', 'cloud/v2']) {
    const result = spawnSync(process.execPath, [__filename, dir], {
      timeout: 20000,
      encoding: 'utf8',
      windowsHide: true,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        TMP: process.env.TMP,
        TEMP: process.env.TEMP,
        TCB_ENV: 'example-qa',
        SCF_NAMESPACE: 'example-qa',
        WX_CONTEXT_KEYS: 'WX_OPENID,WX_APPID',
        WX_OPENID: 'test-operator',
        WX_APPID: 'test-mini',
      },
    })
    if (result.error) throw result.error
    if (result.status) throw Error('请核对 ' + dir + ' 的依赖与接口。' + result.stderr.slice(-800))
    console.log(result.stdout.trim())
  }
} else {
  const dir = process.argv[2]
  assert.ok(['cloudfunctions/event', 'cloud/v2'].includes(dir))
  // 在加载 SDK 前就锁定离线模式，SDK 升级后也不能把本地用例发送到网络。
  function refuseNetwork() {
    throw Error('离线 SDK 验收禁止联网，请更新本地传输适配器')
  }
  globalThis.fetch = refuseNetwork
  require('node:net').Socket.prototype.connect = refuseNetwork
  require('node:dns').lookup = refuseNetwork
  const lib = resolve(dir, 'node_modules/wx-server-sdk')
  const sdk = require(lib)
  sdk.init({ env: sdk.DYNAMIC_CURRENT_ENV, throwOnNotFound: false })
  assert.equal(sdk.getWXContext().OPENID, 'test-operator')
  assert.equal(sdk.getWXContext().APPID, 'test-mini')
  const db = sdk.database({ throwOnNotFound: false })
  assert.equal(typeof db.runTransaction, 'function')
  const doc = db.collection('events').doc('fake-doc')
  for (const name of ['get', 'set']) assert.equal(typeof doc[name], 'function')
  assert.equal(typeof sdk.openapi.security.msgSecCheck, 'function')
  require('./sdk-transaction.cjs')(sdk, db)
    .then(({ commits, conflicts, aborts }) => {
      console.log(
        '✓ wx-server-sdk ' +
          require(lib + '/package.json').version +
          ' 本地上下文、审核接口、文档读写与事务。模拟传输提交 ' +
          commits +
          ' 次、冲突重试 ' +
          conflicts +
          ' 次、业务回滚 ' +
          aborts +
          ' 次',
      )
      process.exit(0)
    })
    .catch(err => {
      console.error(err)
      process.exit(1)
    })
}
