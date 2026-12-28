import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** 由微信原生视图层逐帧渲染。只改变动画的采样时间，卡片、号码、搭档和队伍都来自当次 getLobby。 */
export async function collect({ mp, page, dir, pause, sample = false, fps = 25 }) {
  if (!dir) throw Error('需要通过 --out 指定采样目录')
  const lobby = await page.data('lobby')
  assert.ok(lobby?.mate && lobby.teamId, '必须已在本地揭晓')
  const { revealMs: t } = JSON.parse(await readFile('examples/data/theme.json', 'utf8'))
  const timeline = await page.data('timeline'),
    particles = await page.data('particles')
  assert.ok(timeline?.includes('--entry:'))
  const folder = join(dir, sample ? 'keyframes' : 'frames')
  await mkdir(folder, { recursive: true })
  assert.ok([25, 50].includes(fps))
  const total = (t.clipEnd * fps) / 1000
  const moments = sample
    ? [470, 1410, 2340, 2810, 3150, 3210, 3270, 3430, 3740, 4800, 5510]
    : Array.from({ length: total }, (_, n) => (n * 1000) / fps)
  try {
    const start = Date.now()
    for (const [i, ms] of moments.entries()) {
      const clock =
        '--sample-state:paused;--seek:' +
        ms +
        'ms;' +
        timeline.replace(
          /(--(?:entry|wipe-start|badge|footer):)(\d+)ms/g,
          (_, name, n) => name + (Number(n) - ms) + 'ms',
        )
      const bits = particles.map(p => ({
        ...p,
        style: p.style.replace(
          /animation-delay:(\d+)ms/,
          (_, n) => 'animation-delay:' + (Number(n) - ms) + 'ms',
        ),
      }))
      await page.setData({
        mode: 'play',
        hot: Math.min(23, Math.floor(ms / (t.wipeStart / 24))),
        timeline: clock,
        particles: bits,
      })
      await pause(i === 0 ? 400 : 85)
      await mp.screenshot({ path: join(folder, String(sample ? ms : i).padStart(4, '0') + '.png') })
      if (sample || i % 20 === 19)
        console.log(
          '✓ 已采样',
          i + 1,
          '/',
          moments.length,
          '用时',
          Math.round((Date.now() - start) / 1000),
          's',
        )
    }
    await writeFile(
      join(folder, 'capture.json'),
      JSON.stringify(
        {
          source: '微信开发者工具原生 WXML / WXSS 时间轴采样，非真机帧率测试',
          fps,
          moments,
          logicalWidth: (await mp.systemInfo()).windowWidth,
        },
        null,
        2,
      ),
    )
  } finally {
    await page.setData({ mode: 'final', timeline, hot: -10, particles })
  }
}
