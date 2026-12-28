/** 微信开发者工具本地预览、COS 文件校验。仅提供清单内的 MP4。 */
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

export const version = 'aaiot-skills-v1'
// 源码和两个云工程共享同一个媒体目录。只保存不带签名的公开地址。
export const defaultVideoBase = ''
const dir = join('media', version)
const hash = data => createHash('sha256').update(data).digest('hex')

export function videoBase(input) {
  if (!input) return ''
  const url = new URL(input.trim())
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !/^[a-z0-9.-]+\.[a-z]+$/i.test(url.hostname) || url.port ||
      /\.mp4\/?$/i.test(url.pathname) || /[?#]/.test(input)) {
    throw Error('请使用视频所在的 HTTPS 目录地址，不含文件名、账号或临时签名')
  }
  return url.href.replace(/\/+$/, '')
}

export function buildVideoBase(input = process.env.WX_SKILL_VIDEO_BASE) {
  return input === 'local' ? '' : videoBase(input || defaultVideoBase)
}

export async function manifest() {
  const { files, folder } = JSON.parse(await readFile(dir + '.json', 'utf8'))
  assert.equal(folder, version)
  assert.equal(files.length, 12)
  for (const [i, f] of files.entries()) {
    const id = 'skill-' + String(i + 1).padStart(2, '0')
    const tactics = [4, 5, 6, 11].includes(i + 1)
    assert.equal(f.id, id)
    assert.equal(f.file, id + (tactics ? '-tactics' : '') + '.mp4')
    assert.equal(f.duration, tactics ? 16 : 8)
    assert.equal(f.tacticsAt, tactics ? 8 : null)
    assert.match(f.sha256, /^[a-f0-9]{64}$/)
    assert.ok(Number.isSafeInteger(f.bytes) && f.bytes > 0)
  }
  return files
}

// 读到错误页时只报告状态和对象名，不记录腾讯云请求细节、签名或响应正文。
async function remoteFilm(base, file, bytes) {
  const get = async (headers, status) => {
    const response = await fetch(base + '/' + file, { headers, redirect: 'error', signal: AbortSignal.timeout(45000) })
    if (response.status !== status) {
      await response.body?.cancel()
      const reason = response.status === 403 ? '拒绝读取，请检查对象读权限和防盗链'
        : response.status === 404 ? '未找到文件，请检查路径和大小写'
        : status === 206 ? '不能分段读取' : '读取失败'
      throw Error('HTTP ' + response.status + ' ' + reason)
    }
    return response
  }
  const part = await get({ Range: 'bytes=0-15' }, 206)
  assert.equal(part.headers.get('content-range'), 'bytes 0-15/' + bytes)
  const prefix = Buffer.from(await part.arrayBuffer())
  assert.equal(prefix.length, 16)
  const full = await get({}, 200)
  assert.match(full.headers.get('content-type') || '', /^video\/mp4\b/i)
  if (full.headers.has('content-length')) assert.equal(Number(full.headers.get('content-length')), bytes)
  const data = Buffer.from(await full.arrayBuffer())
  assert.ok(prefix.equals(data.subarray(0, 16)), '分段与完整文件内容不符')
  return data
}

export async function readFilms(base = '') {
  const films = new Map()
  const errors = []
  const entries = await manifest()
  for (let i = 0; i < entries.length; i += 3) {
    await Promise.all(entries.slice(i, i + 3).map(async ({ file, sha256, bytes, duration }) => {
      try {
        const data = base ? await remoteFilm(base, file, bytes) : await readFile(join(dir, file))
        assert.equal(data.length, bytes, '文件大小不一致')
        assert.equal(hash(data), sha256, '与核验版本不一致')
        films.set('/' + version + '/' + file, data)
        if (base) console.log('✓', file, duration + 's', '206 / 200', bytes + ' B', 'SHA-256 一致')
      } catch (error) {
        errors.push(file + '  ' + error.message)
      }
    }))
  }
  if (errors.length) throw Error(errors.sort().join('\n') + '\n通过 ' + films.size + '/12')
  return films
}

export function previewServer(films) {
  return createServer((req, res) => {
    const data = films.get(req.url)
    if (!data || !['HEAD', 'GET'].includes(req.method)) return res.writeHead(404).end()
    const size = data.length
    const range = req.headers.range
    let start = 0, last = size - 1
    if (range) {
      const span = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (!span || !(span[1] || span[2])) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
      start = span[1] ? Number(span[1]) : Math.max(0, size - Number(span[2]))
      if (span[1] && span[2]) last = Math.min(last, Number(span[2]))
      if (start > last) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
      res.setHeader('Content-Range', 'bytes ' + start + '-' + last + '/' + size)
    }
    res.writeHead(range ? 206 : 200, {
      'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': last - start + 1,
      'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : data.subarray(start, last + 1))
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const online = process.argv.includes('--cos')
  const check = online || process.argv.includes('--check')
  const configured = process.env.WX_SKILL_VIDEO_BASE
  const selected = process.argv[3] || (configured === 'local' ? '' : configured)
  const base = check ? videoBase(selected || (online ? defaultVideoBase : '')) : ''
  if (online && !base) throw Error('请指定 WX_SKILL_VIDEO_BASE')
  const films = await readFilms(base).catch(error => { console.error(error.message); process.exit(1) })
  console.log((base || dir) + ' · 12 条视频与核验清单一致，含 4 条 16 秒战术图解。')
  if (!check) {
    const server = previewServer(films)
    server.listen(18765, '127.0.0.1', () => console.log('微信开发者工具预览 http://127.0.0.1:18765/' + version + '/（Ctrl+C 停止）'))
  }
}
