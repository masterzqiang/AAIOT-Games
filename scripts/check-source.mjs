/** 检查 Git 暂存内容，即使工作区稍后改动也以即将提交的版本为准。 */
import { execFileSync } from 'node:child_process'
import { posix } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 64 * 1024 * 1024 })
assert.equal(git(['rev-parse', '--show-prefix']).toString().trim(), '', '请在独立仓库根目录运行')
const records = git(['ls-files', '--stage', '-z']).toString().split('\0').filter(Boolean).map(row => {
  const [mode, id, stage] = row.slice(0, row.indexOf('\t')).split(' ')
  return { mode, id, stage, name: row.slice(row.indexOf('\t') + 1) }
})
const paths = new Set(records.map(f => f.name))
const errors = []
for (const required of ['README.md', '.gitignore', 'project.config.example.json', 'examples/data/players.tsv',
  'miniprogram/book/paper/OFL-kalam.txt', 'miniprogram/book/paper/OFL-mashanzheng.txt',
  'domain/tournament.ts', 'server/service.ts', 'package-lock.json', 'examples/practice.mjs', 'scripts/demo-hashes.json']) {
  if (!paths.has(required)) errors.push('遗漏文件 ' + required + '，请先 git add')
}
const blocked = /(^|\/)(\.env(?:$|\.)|\.npmrc$|(?:dist|private|backup|backups|node_modules|\.build|output|tmp|secrets)\/|project\.(private\.)?config\.json$|wx-app-secret\.txt$|organizer-id\.txt$)|\.(?:sqlite.*|db.*|key|pem|pfx|p12|env|log|zip|tar|gz|mp4|csv|xlsx?|har)$/i
const generated = /^(?:miniprogram\/(?:dev\/|assets\/ui\/|book\/(?:catalog|video-base)\.ts$|shared\/static\.ts$)|cloudfunctions\/event\/index\.js$)/
const checks = [
  ['AppID', /\bwx[0-9a-z]{16}\b/i],
  ['私钥', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['访问令牌', /\b(?:gh[pousr]_|github_pat_|AKID|AKIA|sk-)[a-zA-Z0-9_-]{16,}/],
  ['硬编码密钥', /(?:WX_APP_SECRET|EVENT_SECRET|WX_REVIEW_SECRET_KEY|appSecret)\s*[:=]\s*['"]?[A-Za-z0-9_-]{24,}/i],
  ['签名链接或对象存储地址', /(?:[?&](?:q-signature|x-amz-signature|access_token)=|https:\/\/[\w-]+\.cos\.[\w-]+\.myqcloud\.com)/i],
  ['个人目录', /(?:[A-Z]:[\\/]Users[\\/]|\/Users\/[a-z0-9_-]+\/|\/home\/[a-z0-9_-]+\/)/i],
]
const hashes = JSON.parse(git(['show', ':scripts/demo-hashes.json']).toString())
const bytes = git(['cat-file', '--batch'], records.map(r => r.id).join('\n') + '\n')
let at = 0
for (const { mode, id, stage, name } of records) {
  const end = bytes.indexOf(10, at)
  const [object, type, size] = bytes.toString('utf8', at, end).split(' ')
  assert.ok(object === id && type === 'blob' && Number.isSafeInteger(+size), '不支持的 Git 对象 ' + name)
  const data = bytes.subarray(end + 1, end + 1 + Number(size))
  at = end + 2 + Number(size)
  if (stage !== '0' || !/^100(644|755)$/.test(mode) || blocked.test(name) || generated.test(name) ||
    (name.endsWith('.tsv') && name !== 'examples/data/players.tsv')) errors.push('不应提交 ' + name)
  if (/\.jpe?g$|\.png$/i.test(name)) continue
  if (data.includes(0)) { errors.push('未识别的二进制文件 ' + name); continue }
  const text = data.toString('utf8').replace(/\r\n/g, '\n')
  if (hashes[name] && createHash('sha256').update(text).digest('hex') !== hashes[name])
    errors.push(name + ' 示例数据已变化，请核对是否仍为虚构数据')
  for (const [reason, pattern] of checks) if (pattern.test(text)) errors.push(name + ' 疑似包含' + reason)
  if (name.endsWith('.md')) {
    for (const [, link, image] of text.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)|<img[^>]*src="([^"]+)"/g)) {
      const href = link || image
      if (!href || /^https?:\/\//.test(href)) continue
      const file = posix.join(posix.dirname(name), decodeURIComponent(href))
      if (!paths.has(file) && ![...paths].some(p => p.startsWith(file.replace(/\/$/, '') + '/'))) errors.push(name + ' 链接缺失 ' + file)
    }
  }
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
} else console.log('已检查 Git 暂存区的 ' + records.length + ' 个文件、示例名单与文档链接。')
