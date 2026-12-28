import type { Group, RosterPreview, RosterRow, Score } from './types'
import { portraitFor } from './portraits'

export const groups: Group[] = ['A', 'B', 'C', 'D']
export const positions = ['守前场', '守后场', '都可以']
export const shots = ['网前轻放', '打高远球', '平抽快挡', '扣杀', '多拍防守', '来回跑动']
export const two = (n: number) => String(n).padStart(2, '0')
export const displayName = (id: string, name: string) => name || id + ' 队'
export const normalize = (v: string) => (v.normalize ? v.normalize('NFKC') : v).trim()
// 保留表情的连字与字形选择符供显示，比较重名时忽略不可见差异。
export const compareKey = (v: string) =>
  normalize(v)
    .toLowerCase()
    .replace(/[\s\u200D\uFE00-\uFE0F]|\uDB40[\uDD00-\uDDEF]/g, '')
export const hasControl = (s: string) =>
  /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200C\u200E-\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0]|\uDB40[\uDC00-\uDC7F]/.test(
    s,
  )

// Unicode 组合音标、肤色、旗帜和 ZWJ 表情按可见字素计数。老基础库没有 Intl.Segmenter。
export function visibleLength(input: string): number {
  const intl =
    typeof Intl === 'undefined'
      ? null
      : (Intl as unknown as {
          Segmenter?: new (
            locale: string,
            options: { granularity: string },
          ) => { segment(s: string): Iterable<unknown> }
        })
  if (intl && intl.Segmenter)
    return Array.from(new intl.Segmenter('zh', { granularity: 'grapheme' }).segment(input)).length
  let count = 0,
    joining = false,
    region = false
  for (const c of Array.from(input)) {
    const n = c.codePointAt(0)!
    if (n === 0x200d) {
      joining = true
      continue
    }
    if (
      (n >= 0xfe00 && n <= 0xfe0f) ||
      (n >= 0xe0100 && n <= 0xe01ef) ||
      (n >= 0x0300 && n <= 0x036f) ||
      (n >= 0x1f3fb && n <= 0x1f3ff)
    )
      continue
    const flag = n >= 0x1f1e6 && n <= 0x1f1ff
    if (!joining && !(region && flag)) count++
    region = flag && !region
    joining = false
  }
  return count
}
export function cleanText(raw: unknown, max: number, empty = false): string | null {
  if (typeof raw !== 'string' || raw.length > max * 16 || hasControl(raw)) return null
  const s = normalize(raw)
  if (!s && empty) return ''
  if (hasControl(s) || !compareKey(s).replace(/[\u0300-\u036F]/g, '') || visibleLength(s) > max) return null
  if (/(^|\s)\u200D|\u200D(\s|$)|\u200D\u200D/.test(s)) return null
  return s
}
export function parseRoster(raw: string): RosterRow[] {
  const rows: RosterRow[] = []
  let first = true
  raw
    .replace(/^\uFEFF/, '')
    .split(/\r\n?|\n/)
    .forEach((line, i) => {
      if (!line.trim()) return
      const cols = (line.includes('\t') ? line.split('\t') : line.trim().split(/[,， ]+/)).map(c => c.trim())
      if (
        first &&
        cols.length === 2 &&
        /^(姓名|名字|name)$/i.test(cols[0]) &&
        /^(性别|sex|gender)$/i.test(cols[1])
      ) {
        first = false
        return
      }
      first = false
      rows.push({
        line: i + 1,
        name: cols[0] || '',
        sex: cols[1] || '',
        ...(cols.length > 2 ? { extra: cols.slice(2).join(' | ') || '空列' } : {}),
      })
    })
  return rows
}
export function previewRoster(input: RosterRow[]): RosterPreview {
  const frequencies = new Map<string, number>()
  for (const r of input) {
    const k = compareKey(r.name)
    frequencies.set(k, (frequencies.get(k) || 0) + 1)
  }
  let males = 0,
    females = 0,
    issues = 0
  const rows = input.map((r, i) => {
    const name = normalize(r.name)
    const sex = normalize(r.sex).toUpperCase()
    const errors: string[] = []
    if (!name) errors.push('缺姓名')
    else if (cleanText(r.name, 16) === null) errors.push('姓名需为 1–16 个可见字符')
    else if (frequencies.get(compareKey(name))! > 1) errors.push('重名，请加后缀')
    const m = sex === '男' || sex === 'M',
      f = sex === '女' || sex === 'F'
    if (m) males++
    else if (f) females++
    else errors.push(sex ? '性别应为男或女' : '缺性别')
    if (r.extra) errors.push('多余列：' + r.extra)
    if (errors.length) issues++
    const no = two(i + 1)
    const normalizedSex = m ? '男' : f ? '女' : sex
    return {
      line: r.line,
      name,
      sex: normalizedSex,
      ...(r.extra ? { extra: r.extra } : {}),
      no,
      avatar: portraitFor(no, normalizedSex),
      error: errors.join(' · '),
    }
  })
  const mixed = Math.min(males, females)
  return {
    rows,
    count: rows.length,
    males,
    females,
    mixed,
    malePairs: Math.floor((males - mixed) / 2),
    femalePairs: Math.floor((females - mixed) / 2),
    issues,
    valid: rows.length === 24 && issues === 0,
  }
}

export function isScoreValid(score: unknown, timed: unknown): score is Score {
  if (!Array.isArray(score) || score.length !== 2 || typeof timed !== 'boolean') return false
  const [a, b] = score
  return (
    Number.isInteger(a) &&
    Number.isInteger(b) &&
    a >= 0 &&
    b >= 0 &&
    a !== b &&
    Math.max(a, b) <= 11 &&
    (timed || Math.max(a, b) === 11)
  )
}
export const day = 86_400_000
export function chinaDate(time = Date.now()): string {
  return new Date(time + 8 * 3600_000).toISOString().slice(0, 10)
}
export function dateStart(value: string): number {
  const t = Date.parse(value + 'T00:00:00+08:00')
  return Number.isFinite(t) && chinaDate(t) === value ? t : NaN
}
export function expiresOn(date: string, now: number): number {
  if (!date || dateStart(date) + day <= now) return now + 7 * day
  return dateStart(date) + day
}
