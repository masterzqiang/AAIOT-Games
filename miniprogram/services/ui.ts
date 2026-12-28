import { chinaDate, two } from '../shared/inputs'
import type { Phase } from '../shared/types'
import { eventId } from './api'

export type Tap = WechatMiniprogram.TouchEvent
export type Input = WechatMiniprogram.Input
export type ChangeEvent = WechatMiniprogram.CustomEvent<{ value: string }>
export const phaseLabel: Record<Phase, string> = {
  DRAFT: '名单草稿',
  PAIRED: '赛前准备',
  GROUP: '小组赛',
  SEMI: '半决赛',
  MEDALS: '决赛与季军赛',
  DONE: '已完赛',
}
export const phaseNames: Record<string, string> = {
  ...phaseLabel,
  F: '决赛',
  BR: '季军赛',
  'SF-1': '半决赛一',
  'SF-2': '半决赛二',
}
export function dateTime(ms = Date.now()) {
  const d = new Date(ms + 8 * 3600000)
  return chinaDate(ms).slice(5) + ' ' + two(d.getUTCHours()) + ':' + two(d.getUTCMinutes())
}
export const toast = (title: string) => wx.showToast({ title, icon: 'none', duration: 2000 })
export const confirm = (title: string, content: string, confirmText = '确认') =>
  new Promise<boolean>(resolve => {
    wx.showModal({
      title,
      content,
      confirmText,
      confirmColor: '#2352FF',
      success: r => resolve(r.confirm),
      fail: () => resolve(false),
    })
  })
export const open = (url: string) => wx.navigateTo({ url, fail: () => toast('页面未能打开，请返回后重试') })
export const replace = (url: string) => wx.redirectTo({ url, fail: () => wx.reLaunch({ url }) })
export const root = (url = '/pages/index/index') => wx.reLaunch({ url })
export const back = () => (getCurrentPages().length > 1 ? wx.navigateBack({ delta: 1 }) : root())
export const paths: Record<string, string> = {
  index: '/pages/index/index',
  events: '/pages/events/events',
  join: '/pages/join/join',
  reveal: '/pages/reveal/reveal',
  partner: '/pages/partner/partner',
  profile: '/pages/profile/profile',
  rename: '/pages/rename/rename',
  teams: '/pages/teams/teams',
  board: '/pages/board/board',
  full: '/pages/full/full',
  rules: '/pages/rules/rules',
  book: '/book/shelf/shelf',
  detail: '/book/detail/detail',
  manage: '/host/manage/manage',
  import: '/host/import/import',
  codes: '/host/codes/codes',
  console: '/host/console/console',
  score: '/host/score/score',
  ranking: '/host/ranking/ranking',
  audit: '/host/audit/audit',
}
export function go(e: Tap) {
  const key = e.currentTarget.dataset.to as string
  if (paths[key]) open(paths[key])
}
export function share() {
  const id = eventId()
  // 群分享使用无人员信息的独立主视觉，禁止用截图当封面。
  return {
    title: '好球搭档！一起参加羽毛球双打赛',
    path: paths.index + (id ? '?eventId=' + encodeURIComponent(id) : ''),
    imageUrl: '/assets/hero.jpg',
  }
}
export const courtLabel = (c: number | null) => (c ? c + ' 号场' : '场地待通知')
export function windowMetrics() {
  const w = wx.getWindowInfo()
  let menu: ReturnType<typeof wx.getMenuButtonBoundingClientRect> | null = null
  try {
    menu = wx.getMenuButtonBoundingClientRect()
  } catch {
    /* 模拟环境可能没有胶囊 */
  }
  const top = menu && menu.top > 0 ? menu.top : (w.statusBarHeight || 0) + 6
  const height = menu && menu.height > 0 ? menu.height : 32
  const bottom = top + height + Math.max(5, top - (w.statusBarHeight || 0))
  return {
    top,
    height,
    bottom,
    width: w.windowWidth,
    screen: w.windowHeight,
    left: menu?.left || w.windowWidth - 100,
  }
}
