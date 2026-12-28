import { check, valid } from '../domain/errors'
import { parseRoster, cleanText, positions, shots, dateStart, normalize } from '../miniprogram/shared/inputs'
import type { RosterRow } from '../miniprogram/shared/types'

export type Payload = Record<string, unknown>
export function textField(value: unknown, max: number, label: string, empty = false): string {
  const s = cleanText(value, max, empty)
  valid(s !== null, label + '应为 ' + (empty ? '0' : '1') + '–' + max + ' 个可见字符')
  return s
}
export function readRows(p: Payload): RosterRow[] {
  const input = typeof p.rows === 'string' ? parseRoster(p.rows) : p.rows
  check(
    Array.isArray(input) && input.length <= 100,
    'INVALID_ROSTER',
    '请粘贴姓名、性别两列，草稿最多保留 100 行',
  )
  return input.map((r, i) => {
    check(
      r &&
        typeof r.name === 'string' &&
        r.name.length <= 128 &&
        typeof r.sex === 'string' &&
        r.sex.length <= 64 &&
        (r.extra === undefined || (typeof r.extra === 'string' && r.extra.length <= 256)),
      'INVALID_ROSTER',
      '第 ' + (i + 1) + ' 行内容过长或格式异常，请检查分列',
    )
    return {
      line: Number.isSafeInteger(r.line) && r.line > 0 && r.line <= 99999 ? r.line : i + 1,
      name: r.name,
      sex: r.sex,
      ...(r.extra ? { extra: r.extra } : {}),
    }
  })
}
export function readDate(value: unknown) {
  if (!value) return ''
  valid(
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dateStart(value)),
    '比赛日期格式有误',
  )
  return value
}
export function readTags(input: unknown): string[] {
  valid(
    Array.isArray(input) &&
      input.length <= 3 &&
      new Set(input).size === input.length &&
      input.every(t => typeof t === 'string' && (positions.includes(t) || shots.includes(t))) &&
      input.filter(t => positions.includes(t)).length <= 1 &&
      input.filter(t => shots.includes(t)).length <= 2,
    '请选择一个位置和最多两个打法标签',
  )
  return input
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map(k => JSON.stringify(k) + ':' + canonical((value as Payload)[k]))
        .join(',') +
      '}'
    )
  return JSON.stringify(value)
}
export function content(action: string, p: Payload) {
  switch (action) {
    case 'createEvent':
      return textField(p.title, 28, '赛事名称')
    case 'saveRoster':
      return readRows(p)
        .map(r => normalize(r.name))
        .filter(Boolean)
        .join('\n')
    case 'savePreference':
      return textField(p.intro, 60, '留言', true)
    case 'renameTeam':
      return textField(p.name, 8, '队名')
    default:
      return ''
  }
}
