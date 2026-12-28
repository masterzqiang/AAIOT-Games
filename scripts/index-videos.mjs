// 将自备的 12 个文件登记到清单。时长由卡片章节决定，播放时再核对视频元数据。
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { manifest, version } from './skill-videos.mjs'

const files = await manifest()
for (const entry of files) {
  const source = join('media', version, entry.file)
  const data = await readFile(source)
  if (data.subarray(4, 8).toString('ascii') !== 'ftyp') throw Error('请检查 MP4 文件 ' + entry.file)
  entry.bytes = data.length
  entry.sha256 = createHash('sha256').update(data).digest('hex')
}
await writeFile(join('media', version + '.json'), JSON.stringify({ folder: version, files }, null, 2) + '\n')
console.log('已登记 12 个文件的大小与 SHA-256。请在播放器中核对实际时长和战术章节。')
