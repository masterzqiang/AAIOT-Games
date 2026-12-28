import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join, dirname, posix } from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import ts from 'typescript'
import { buildVideoBase } from './skill-videos.mjs'
import { origin } from './selfhost-config.mjs'
const selfhost = process.argv.includes('--selfhost')
const json = file => JSON.parse(readFileSync(file, 'utf8'))
const size = n => n + ' B / ' + (n / 1024).toFixed(1) + ' KiB'
const allFiles = dir =>
  readdirSync(dir, { recursive: true })
    .filter(f => statSync(join(dir, f)).isFile())
    .map(f => f.replaceAll('\\', '/'))
const source = 'examples/'
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const screens = new Set(allFiles('docs/images').map(f => digest('docs/images/' + f)))
const privateNames = json(source + 'data/demo.json').players.map(p => p.name)
const collections = json('cloud/collections.json').collections
assert.deepEqual(json('cloud/database.rules.json'), { read: false, write: false })

function handlers(source, path, component) {
  const tree = ts.createSourceFile(path + '.ts', source, ts.ScriptTarget.Latest, true)
  const registration = tree.statements.find(
    statement =>
      ts.isExpressionStatement(statement) &&
      ts.isCallExpression(statement.expression) &&
      statement.expression.expression.getText(tree) === (component ? 'Component' : 'Page'),
  )
  const conf = registration?.expression.arguments[0]
  assert.ok(conf && ts.isObjectLiteralExpression(conf), path + ' 没有原生页面或组件声明')
  const block = component ? conf.properties.find(p => p.name?.getText(tree) === 'methods')?.initializer : conf
  return new Set(
    (block?.properties || [])
      .filter(
        p =>
          ts.isMethodDeclaration(p) ||
          ts.isShorthandPropertyAssignment(p) ||
          (ts.isPropertyAssignment(p) &&
            (ts.isArrowFunction(p.initializer) ||
              ts.isIdentifier(p.initializer) ||
              ts.isFunctionExpression(p.initializer))),
      )
      .map(p => p.name.getText(tree)),
  )
}
for (const [variant, root] of selfhost ? [
  ['宝塔自建服务', 'dist/wechat-server'],
] : [
  ['本地', '.'],
  ['正式 V1', 'dist/wechat'],
  ['正式 V2', 'dist/wechat-v2'],
]) {
  const prod = variant !== '本地'
  const config = json(join(root, 'project.config.json'))
  const mini = join(root, config.miniprogramRoot)
  const filmConfig = readFileSync(join(mini, 'book/video-base.ts'), 'utf8').split('\n').find(line => line.startsWith('export const videoBase = '))
  assert.equal(filmConfig, 'export const videoBase = ' + JSON.stringify(buildVideoBase()), variant + ' 技能视频地址与构建配置不一致')
  const app = json(join(mini, 'app.json'))
  const bundles = app.subPackages || []
  const sizes = { main: 0, ...Object.fromEntries(bundles.map(s => [s.root, 0])) }
  const pages = [...app.pages, ...bundles.flatMap(s => s.pages.map(route => s.root + '/' + route))]
  assert.equal(new Set(pages).size, pages.length)
  assert.ok(config.setting.useCompilerPlugins.includes('typescript'))
  assert.equal(pages.includes('pages/sandbox/sandbox'), !prod)
  const files = allFiles(mini)
  const components = new Set()
  const ui = readFileSync(join(mini, 'services/ui.ts'), 'utf8')
  const routes = new Map(
    [...ui.matchAll(/\b(\w+):\s*['"]\/((?:pages|book|host)\/[\w/-]+)['"]/g)].map(([, name, url]) => [
      name,
      url,
    ]),
  )
  assert.deepEqual(
    [...routes.values()].sort(),
    pages.filter(p => !p.includes('sandbox')).sort(),
    '路由表与 app.json 不一致',
  )
  let bindings = 0
  function verifyUnit(path, component = false) {
    for (const ext of ['json', 'ts', 'wxml', 'wxss'])
      assert.ok(files.includes(path + '.' + ext), '缺少 ' + path + '.' + ext)
    const declaration = json(join(mini, path + '.json'))
    if (component) assert.equal(declaration.component, true)
    for (const value of Object.values(declaration.usingComponents || {})) visit(value, path)
    const markup = readFileSync(join(mini, path + '.wxml'), 'utf8')
    const methods = handlers(readFileSync(join(mini, path + '.ts'), 'utf8'), path, component)
    for (const [, name] of markup.matchAll(/\b(?:bind|catch):?[\w-]+="([^"]+)"/g)) {
      assert.ok(methods.has(name), path + ' 缺少事件方法 ' + name)
      bindings++
    }
    for (const [, value] of markup.matchAll(/\bdata-to="([^"]+)"/g)) {
      const names = value.startsWith('{{')
        ? [...value.matchAll(/'(\w+)'/g)].map(a => a[1]).filter(k => !k.match(/^[A-Z_]+$/))
        : [value]
      for (const name of names) assert.ok(routes.has(name), path + ' 路由不存在 ' + name)
    }
    if (markup.includes('open-type="share"'))
      assert.ok(methods.has('onShareAppMessage'), path + ' 缺少自定义安全分享')
    if (methods.has('onShareAppMessage'))
      assert.ok(['pages/index/index', 'host/manage/manage'].includes(path), '未授权的页面分享 ' + path)
    assert.ok(!/<(?:web-view|live-player)\b/.test(markup), path + ' 不应接入网页或直播')
    const players = markup.match(/<video\b/g) || []
    assert.equal(players.length, path === 'book/player/player' ? 1 : 0, path + ' 只允许技能图鉴播放器按需播放一个视频')
    for (const [, asset] of markup.matchAll(/\bsrc="(\/[^"{]+)"/g))
      assert.ok(files.includes(asset.slice(1)), path + ' 缺少资源 ' + asset)
  }
  function visit(path, from = 'app') {
    const key = path.startsWith('/')
      ? path.slice(1)
      : posix.normalize(posix.join(dirname(from).replaceAll('\\', '/'), path))
    if (components.has(key)) return
    components.add(key)
    verifyUnit(key, true)
  }
  Object.values(app.usingComponents || {}).forEach(path => visit(path))
  pages.forEach(p => verifyUnit(p))
  assert.equal(files.filter(f => f.endsWith('.wxml')).length, pages.length + components.size)
  const portraits = files.filter(f => /^assets\/avatars\/\d\d\.jpg$/.test(f)).sort()
  assert.deepEqual(portraits, Array.from({ length: 48 }, (_, i) => 'assets/avatars/' + String(i + 1).padStart(2, '0') + '.jpg'))
  assert.equal(new Set(portraits.map(file => digest(join(mini, file)))).size, 48, '头像素材重复')
  assert.equal(files.filter(f => /^book\/art\/skill-\d\d\.jpg$/.test(f)).length, 12)
  assert.deepEqual(files.filter(f => f.startsWith('book/tactics/')).sort(),
    ['04', '05', '06', '11'].map(n => 'book/tactics/skill-' + n + '.jpg'))
  assert.ok(files.includes('assets/hero.jpg'))
  const text = []
  for (const f of files) {
    const absolute = join(mini, f)
    assert.ok(!/(\.(mp4|webm|gif|mov|psd|tsv|map|html)$|^reference\/|screens\/|bracket\.png)/i.test(f), f)
    assert.ok(!screens.has(digest(absolute)), '参考原图不可入运行包 ' + f)
    const bundle = bundles.find(s => f.startsWith(s.root + '/'))?.root || 'main'
    sizes[bundle] += statSync(absolute).size
    if (prod) assert.doesNotMatch(f, /^(dev\/|pages\/sandbox\/)|demo\.json|players\.tsv/)
    if (/\.(wxml|wxss|ts|js|json)$/.test(f)) text.push(readFileSync(absolute, 'utf8'))
  }
  const client = text.join('\n')
  console.log('  已核对 ' + bindings + ' 处原生事件绑定、' + routes.size + ' 条业务路由及分享入口')
  assert.doesNotMatch(client, /EVENT_SECRET|EVENT_ADMINS|wx\.cloud\.database\(|reference\/screens|reveal\.mp4/)
  const dir = selfhost ? '.build/baota' : join(root, config.cloudfunctionRoot, 'event')
  const entry = join(dir, selfhost ? 'server.cjs' : 'index.js')
  const service = readFileSync(entry, 'utf8')
  assert.doesNotMatch(client + '\n' + service, /\bgreet\b|greetedAt|pendingGreeting|回应搭档|搭档在等你|打个招呼/)
  if (selfhost) {
    assert.ok(!config.cloudfunctionRoot && !existsSync(join(root, 'cloudfunctions')))
    assert.equal(config.setting.urlCheck, true)
    assert.equal(config.appid, process.env.WX_APPID || 'touristappid')
    assert.doesNotMatch(client, /wx\.cloud\b|WX_APP_SECRET|AppSecret|wx-server-sdk|__ORIGIN__|\/aaiot\/videos/i)
    assert.ok(client.includes(origin) && client.includes('wx.login(') && client.includes('wx.request('))
    assert.match(readFileSync(join(mini, 'app.ts'), 'utf8'), /organizerId,/)
    assert.match(service, /node:sqlite/)
    assert.match(service, /jscode2session/)
    assert.match(service, /msg_sec_check/)
    assert.doesNotMatch(service, /wx-server-sdk|wx\.cloud\b/)
    for (const [, dep] of service.matchAll(/require\(["']([^"']+)["']\)/g))
      assert.ok(dep.startsWith('node:'), '存在未打包的服务依赖 ' + dep)
  } else {
  const sdk = json(join(dir, 'package.json')).dependencies['wx-server-sdk']
  assert.equal(sdk, root.endsWith('-v2') ? '5.0.1-beta.2' : '4.0.3')
  assert.equal(json(join(dir, 'package-lock.json')).packages['node_modules/wx-server-sdk'].version, sdk)
  for (const file of ['config.json', 'package.json', 'package-lock.json']) json(join(dir, file))
  assert.deepEqual(json(join(dir, 'config.json')).permissions.openapi, ['security.msgSecCheck'])
  assert.match(service, /getWXContext\(/)
  assert.match(service, /runTransaction\(/)
  for (const c of collections) assert.ok(service.includes('"' + c + '"'), '集合契约不一致 ' + c)
  for (const [, dep] of service.matchAll(/require\(["']([^"']+)["']\)/g))
    assert.ok(dep.startsWith('node:') || dep === 'wx-server-sdk', '云函数依赖未打包 ' + dep)
  assert.equal(digest(join(dir, 'index.js')), digest('cloudfunctions/event/index.js'))
  }
  if (prod) {
    assert.doesNotMatch(client, /127\.0\.0\.1:18765|localhost:18765/)
    assert.doesNotMatch(
      client + '\n' + service,
      /演示数据|填入示例|local_demo|aaiot:practice|practice-only|simulator\(|fixedTeams|guest2|demo:start|pages\/sandbox|require\(['"]\.\.\/dev|__ENV__/,
    )
    // “高远”同时是样例人名和规范打法“打高远球”的一部分，仅剔除完整打法后检查。
    const searchable = (client + '\n' + service).replaceAll('打高远球', '')
    assert.doesNotMatch(client, /--sample-state|--seek|invitePreview|hideShare:true/)
    for (const person of privateNames) assert.ok(!searchable.includes(person), '出现示例活动人员')
    if (!selfhost) {
      assert.match(client, /wx\.cloud\.init\(/)
      assert.match(client, /wx\.cloud\.callFunction\(/)
    }
    const result = spawnSync(
      process.execPath,
      [
        resolve('node_modules/typescript/bin/tsc'),
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'ES2020',
        '--lib',
        'ES2020',
        '--types',
        'miniprogram-api-typings',
        '--module',
        'commonjs',
        '--noUnusedLocals',
        '--noUnusedParameters',
        ...files.filter(f => f.endsWith('.ts')).map(f => join(mini, f)),
      ],
      { encoding: 'utf8', windowsHide: true },
    )
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr + result.stdout)
  } else assert.ok(existsSync(join(mini, 'dev/engine.js')))
  console.log(
    '✓ ' + variant + ' ' + pages.length + ' 页 / ' + components.size + ' 组件 / ' + files.length + ' 文件',
  )
  for (const [bucket, n] of Object.entries(sizes)) {
    assert.ok(n < 2 * 1024 * 1024, '工程单包预算超出 2 MiB ' + bucket)
    console.log('  ' + bucket + ' ' + size(n))
  }
  console.log(
    '  小程序合计 ' +
      size(Object.values(sizes).reduce((n, v) => n + v, 0)) +
      (selfhost ? '，宝塔服务入口 ' : '，云函数入口 ') +
      size(statSync(entry).size),
  )
}
console.log('目录实测为构建产物原始字节，不含云端依赖。上传前请另查账号限制和微信代码依赖分析。')
