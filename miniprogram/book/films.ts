import { videoBase } from './video-base'
/* demo:start */
import { localPreview } from './video-base'
/* demo:end */

// 图解与演示在同一个 MP4 中。独立文件名避免命中早期 8 秒短版缓存。
const tactics: Record<string, string> = {
  '04': '单打与双打边线',
  '05': '轮流接球顺序',
  '06': '左右半场分工',
  '11': '指定落点区域',
}

export function filmFor(number: string) {
  const topic = tactics[number] || ''
  return {
    topic,
    duration: topic ? 16 : 8,
    file: 'skill-' + number + (topic ? '-tactics' : '') + '.mp4',
  }
}

export function filmRoot(): string {
  if (videoBase) return videoBase
  /* demo:start */
  if (localPreview && wx.getDeviceInfo().platform === 'devtools') return 'http://127.0.0.1:18765/aaiot-skills-v1'
  /* demo:end */
  return ''
}

export const chapterAt = 8
export const timeCode = (s: number) => '0:' + String(Math.floor(s)).padStart(2, '0')
