import type { Action, Call, InvitePreview, Response } from '../shared/types'
import { initialEvent, storageKey, send } from './runtime'

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly latestVersion?: number,
    readonly currentName?: string,
  ) {
    super(message)
  }
}
let active: string = wx.getStorageSync(storageKey)
if (typeof active !== 'string') active = initialEvent
if (!active && wx.getStorageSync(storageKey + ':init') !== true) active = initialEvent
let epoch = 0,
  latest = -1,
  sequence = 0
export function eventId() {
  return active
}
export function session() {
  return epoch
}
export function activate(id: string, force = false) {
  if (active !== id || force) {
    epoch++
    latest = -1
    active = id
    wx.setStorageSync(storageKey, id)
    wx.setStorageSync(storageKey + ':init', true)
  }
}
export function requestId() {
  return (
    'm' +
    Date.now().toString(36) +
    '_' +
    (++sequence).toString(36) +
    '_' +
    Math.random().toString(36).slice(2, 12)
  )
}
const readOnly: Action[] = [
  'listMine',
  'resolveCode',
  'getHome',
  'getHost',
  'previewRoster',
  'getLobby',
  'getPartner',
  'getBoard',
  'previewCorrection',
  'getAudit',
]
export function api<T = unknown>(
  action: Action,
  payload: Record<string, unknown> = {},
  id?: string,
): Promise<T> {
  return request<T>(action, payload, id, active)
}
/** 跨赛事认领不改动当前页面的赛事。只有服务端确认成功才能切换。 */
export async function claimInvite(preview: InvitePreview, code: string, canActivate = () => true) {
  await request('claim', { no: preview.no, code }, undefined, preview.eventId)
  if (canActivate()) activate(preview.eventId, true)
}
async function request<T>(
  action: Action,
  payload: Record<string, unknown>,
  id: string | undefined,
  target: string,
): Promise<T> {
  const at = epoch,
    read = readOnly.includes(action),
    scoped = action !== 'createEvent' && action !== 'listMine' && action !== 'resolveCode',
    currentEvent = scoped && target === active
  if (scoped && !target) throw new ApiError('NO_EVENT', '请先加入赛事，或选择已有赛事')
  const call: Call = {
    action,
    payload,
    ...(scoped ? { eventId: target } : {}),
    ...(read ? {} : { requestId: id || requestId() }),
  }
  const ensureCurrent = () => {
    if (at !== epoch) throw new ApiError('STALE_RESPONSE', '已切换赛事或身份')
  }
  // 同一赛事的其他页面可能先收到更新。仅对读请求重取一次，写请求绝不自动重复。
  for (let attempt = 0; attempt < 2; attempt++) {
    let r: Response
    try {
      r = await send(call)
    } catch {
      ensureCurrent()
      throw new ApiError('NETWORK', '网络连接中断，请检查网络后刷新核对')
    }
    ensureCurrent()
    if (!r.ok) throw new ApiError(r.code, r.message, r.latestVersion, r.currentName)
    if (currentEvent) {
      if (read && r.revision < latest) continue
      latest = Math.max(r.revision, latest)
    }
    return r.data as T
  }
  throw new ApiError('UNAVAILABLE', '页面数据已更新，请刷新核对')
}
export const message = (e: unknown) => (e instanceof ApiError ? e.message : '操作未完成，请稍后重试')
export const stale = (e: unknown) => e instanceof ApiError && e.code === 'STALE_RESPONSE'
export const unavailable = (e: unknown) => e instanceof ApiError && ['NETWORK', 'UNAVAILABLE'].includes(e.code)
export const unauthorized = (e: unknown) =>
  e instanceof ApiError && ['FORBIDDEN', 'NO_EVENT', 'NOT_FOUND'].includes(e.code)
