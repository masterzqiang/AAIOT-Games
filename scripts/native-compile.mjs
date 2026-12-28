/** 选配。通过本机微信开发者工具附带的 wcc / wcsc 验证原生模板和样式，不上传。 */
import { spawnSync } from 'node:child_process'
import { mkdir, readdir, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
const { WX_COMPILER_DIR, WECHAT_DEVTOOLS } = process.env
if (!WX_COMPILER_DIR && !WECHAT_DEVTOOLS)
  throw Error('请将 WECHAT_DEVTOOLS 设为微信开发者工具安装目录，或指定 WX_COMPILER_DIR')
const base = resolve(
  WX_COMPILER_DIR || join(WECHAT_DEVTOOLS, 'resources/app.asar.unpacked/node_modules/wcc-exec'),
)
const out = resolve('.build/native')
await mkdir(out, { recursive: true })
for (const [name, root] of process.argv.includes('--selfhost') ? [
  ['server', 'dist/wechat-server/miniprogram'],
] : [
  ['demo', 'miniprogram'],
  ['cloud', 'dist/wechat/miniprogram'],
  ['cloud-v2', 'dist/wechat-v2/miniprogram'],
]) {
  const files = (await readdir(root, { recursive: true })).map(file => './' + file.replaceAll('\\', '/')).sort()
  const wxml = files.filter(f => f.endsWith('.wxml'))
  const styles = files.filter(f => f.endsWith('.wxss'))
  const roots = styles.filter(f => f === './app.wxss' || wxml.includes(f.replace('.wxss', '.wxml')))
  for (const [binary, args] of [
    ['wcc', wxml],
    ['wcsc', ['-pc', String(roots.length), ...roots, ...styles.filter(s => !roots.includes(s))]],
  ]) {
    const path = join(out, name + '-' + binary + '.js')
    const result = spawnSync(
      join(base, binary + (process.platform === 'win32' ? '.exe' : '')),
      ['-o', relative(root, path), ...args],
      { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
    )
    if (result.error) throw result.error
    if (result.status || !(await stat(path)).size)
      throw Error(binary + ' 编译失败 ' + result.stderr + result.stdout)
    console.log('✓ ' + root + ' ' + binary + ' ' + (binary === 'wcc' ? wxml.length : styles.length) + ' 个文件')
  }
}
