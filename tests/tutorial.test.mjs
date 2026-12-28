import test from 'node:test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

test('第二章的八段代码与可运行示例一致，重放计分和更正得到预期结果', () => {
  const text = readFileSync('docs/02-从配对到计分.md', 'utf8').replaceAll('\r\n', '\n')
  const blocks = [...text.matchAll(/^```js\n([\s\S]*?)^```/gm)].map(m => m[1].trim())
  assert.equal(blocks.length, 8)
  const example = readFileSync('examples/practice.mjs', 'utf8').replaceAll('\r\n', '\n').trim()
  assert.equal(example, blocks.join('\n\n').replaceAll("from './", "from '../"))
  const output = execFileSync(process.execPath, ['examples/practice.mjs'], { encoding: 'utf8' })
  assert.match(output, /false true\s+false\s+true\s+STALE_VERSION/)
  assert.match(output, /PENDING_DECISION/)
  assert.match(output, /DEPENDENCY_LOCKED/)
})
