import { build } from 'esbuild'
import { lstat, readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { resolve, join, basename, dirname } from 'node:path'
import './assets.mjs'
import './icons.mjs'
import { buildVideoBase } from './skill-videos.mjs'
import { origin } from './selfhost-config.mjs'
const selfhost = process.argv.includes('--selfhost')
const filmRoot = buildVideoBase()
const template = await readFile('project.config.example.json', 'utf8')
// 只在首次构建时生成，保留开发者工具写回的个人设置。
await writeFile('project.config.json', template, { flag: 'wx' }).catch(error => {
  if (error.code !== 'EEXIST') throw error
})
const preview = process.env.WX_SKILL_VIDEO_BASE === 'local'

await writeFile(
  'miniprogram/book/video-base.ts',
  '// scripts/build.mjs 生成。公开的 HTTPS 视频目录，不存放签名或密钥。\n' +
    'export const videoBase = ' + JSON.stringify(filmRoot) + '\n' +
    'export const localPreview = ' + preview + '\n',
)
console.log(filmRoot ? '技能视频目录 ' + filmRoot : preview ? '已启用本机视频预览' : '图鉴使用离线图解')
const bundle = async (entry, out, extra = {}) =>
  build({
    entryPoints: [entry],
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    charset: 'utf8',
    legalComments: 'inline',
    ...extra,
  })
await Promise.all([
  bundle('server/cloud.ts', 'cloudfunctions/event/index.js', { external: ['wx-server-sdk'] }),
  bundle('simulator/local.ts', 'miniprogram/dev/engine.js', {
    platform: 'browser',
    define: { process: 'undefined' },
    target: 'es2018',
    minify: true,
  }),
  ...[
    'domain/tournament',
    'miniprogram/shared/inputs',
    'server/service',
    'server/cloud',
    'server/selfhost/api',
    'simulator/memory',
  ].map(source =>
    bundle(source + '.ts', '.build/' + basename(source) + '.cjs', { external: ['wx-server-sdk'] }),
  ),
])
console.log('已构建本地演示、共享规则、图鉴素材和云函数')
if (selfhost) {
  await bundle('server/selfhost/main.ts', '.build/baota/server.cjs', { target: 'node24' })
  await writeFile('.build/baota/package.json', JSON.stringify({
    name: 'aaiot-ball', private: true, scripts: { start: 'node server.cjs --panel' }
  }, null, 2) + '\n')
  await writeFile('.build/baota/backup.cjs', await readFile('deploy/baota/backup.cjs'))
  if (!process.env.WX_APPID || !process.env.WX_API_ORIGIN)
    console.warn('当前为自建版检查包。发布前需同时指定 WX_APPID 和 WX_API_ORIGIN。')
}
if (process.argv.includes('--cloud') || selfhost)
  for (const v2 of selfhost ? [false] : [false, true]) {
    const output = selfhost ? 'wechat-server' : v2 ? 'wechat-v2' : 'wechat'
    const dir = resolve('dist', output)
    if (dir !== join(process.cwd(), 'dist', output)) throw new Error('输出位置异常')
    const env = selfhost ? '' : process.env.WX_CLOUD_ENV || ''
    if (env && !/^[\w-]{3,96}$/.test(env)) throw Error('请核对 WX_CLOUD_ENV')
    const cfg = JSON.parse(template)
    if (process.env.WX_APPID) {
      if (!/^wx[a-zA-Z0-9]{16}$/.test(process.env.WX_APPID)) throw Error('请核对 WX_APPID')
      cfg.appid = process.env.WX_APPID
    }
    // 在内存生成完整云包。先过滤调试代码，避免已打开的微信工具自动编译到半成品。
    const files = new Map()
    const put = (name, content) => files.set(name, Buffer.isBuffer(content) ? content : Buffer.from(content))
    const json = (name, value) => put(name, JSON.stringify(value, null, 2) + '\n')
    put('.aaiot-output', 'generated\n')
    if (selfhost) delete cfg.cloudfunctionRoot
    json('project.config.json', { ...cfg, projectname: selfhost ? 'AAIOT-Games-server' : v2 ? 'AAIOT-Games-cloud-v2' : 'AAIOT-Games-cloud' })
    if (!selfhost) for (const f of ['index.js', 'package.json', 'package-lock.json', 'config.json']) {
      const base = v2 && f.startsWith('package') ? 'cloud/v2/' : 'cloudfunctions/event/'
      put('cloudfunctions/event/' + f, await readFile(base + f))
    }
    const app = JSON.parse(await readFile('miniprogram/app.json', 'utf8'))
    app.pages = app.pages.filter(p => !p.includes('sandbox'))
    json('miniprogram/app.json', app)
    put(
      'miniprogram/services/runtime.ts',
      selfhost
        ? (await readFile('scripts/selfhost-runtime.txt', 'utf8')).replace('__ORIGIN__', origin)
        : (await readFile('scripts/cloud-runtime.txt', 'utf8')).replace('__ENV__', env),
    )
    async function walk(folder, start, skip, handle) {
      for (const entry of await readdir(join(folder, start), { withFileTypes: true })) {
        const name = start + entry.name
        if (skip.has(name)) continue
        if (entry.isSymbolicLink()) throw Error('构建目录不能包含符号链接 ' + name)
        if (entry.isDirectory()) await walk(folder, name + '/', skip, handle)
        else if (entry.isFile()) await handle(name)
        else throw Error('不支持的文件 ' + name)
      }
    }
    await walk(
      'miniprogram',
      '',
      new Set(['dev', 'pages/sandbox', 'services/runtime.ts', 'app.json']),
      async name => {
        const path = 'miniprogram/' + name
        const data = await readFile(path)
        if (/\.(ts|wxml|wxss)$/.test(name))
          put(
            path,
            data
              .toString('utf8')
              .replace(/<!-- demo:start -->[\s\S]*?<!-- demo:end -->/g, '')
              .replace(/\/\* demo:start \*\/[\s\S]*?\/\* demo:end \*\/,?/g, ''),
          )
        else put(path, data)
      },
    )
    put('miniprogram/book/video-base.ts', 'export const videoBase = ' + JSON.stringify(filmRoot) + '\n')
    if (selfhost) {
      put('miniprogram/app.ts', files.get('miniprogram/app.ts').toString('utf8')
        .replace('import { start }', 'import { start, organizerId }')
        .replace('App({', 'App({\n  organizerId,'))
    }
    // Windows 上 IDE 持有工程目录。按文件更新，保留私有设置及本地依赖，不递归删除目标。
    for (const root of [resolve('dist'), dir]) {
      const stat = await lstat(root).catch(err => {
        if (err.code !== 'ENOENT') throw err
      })
      if (stat?.isSymbolicLink()) throw Error('请勿将构建目录指向其他位置')
      if (!stat) await mkdir(root)
    }
    const old = await readdir(dir)
    const present = new Set()
    if (old.length) {
      if (
        !old.includes('.aaiot-output') ||
        (await lstat(join(dir, '.aaiot-output'))).isSymbolicLink() ||
        (await readFile(join(dir, '.aaiot-output'), 'utf8')).trim() !== 'generated'
      )
        throw Error('dist/' + output + ' 中有其他文件，请换干净目录构建')
      await walk(
        dir,
        '',
        new Set(['project.private.config.json', 'cloudfunctions/event/node_modules']),
        async name => {
          if (!files.has(name))
            throw Error('云工程存在旧文件或自定义内容，请先备份并移走 dist/' + output + '/' + name)
          present.add(name)
        },
      )
    }
    for (const [name, content] of files) {
      const target = join(dir, name)
      if (present.has(name) && (await readFile(target)).equals(content)) continue
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, content)
    }
    if (selfhost) console.log('已构建宝塔后端和 dist/wechat-server，赛事接口 ' + origin + '，技能视频 ' + (filmRoot || '使用离线图解'))
    else console.log(
      '云开发工程已输出到 dist/' +
        output +
        '。' +
        (v2 ? 'V2 使用 beta 版 SDK。' : '') +
        (env ? '已注入环境 ID。' : '尚未指定 WX_CLOUD_ENV，云请求会提示配置，不切换到演示。'),
    )
  }
