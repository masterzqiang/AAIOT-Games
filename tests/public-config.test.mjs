import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { apiOrigin } from '../scripts/selfhost-config.mjs'

test('示例项目不带真实 AppID，自建服务地址必须是独立的 HTTPS 域名', () => {
  const example = JSON.parse(readFileSync('project.config.example.json', 'utf8'))
  assert.equal(example.appid, 'touristappid')
  assert.equal(example.setting.urlCheck, true)
  assert.equal(apiOrigin(''), 'https://sport.example.invalid')
  assert.equal(apiOrigin('https://SPORT.example.org/'), 'https://sport.example.org')
  for (const s of ['http://example.com', 'https://user:pass@example.com', 'https://example.com/aaiot',
    'https://example.com?sig=demo', 'https://example.com:8888', 'https://127.0.0.1',
    "https://example.com/'", 'https://example.com#frag']) assert.throws(() => apiOrigin(s))
})
