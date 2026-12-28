import type { Board, Decision } from '../../shared/types'
import { present, View } from '../../services/board'
import { api, message, stale } from '../../services/api'
import { confirm, Tap, toast, back } from '../../services/ui'
Page({
  data: {
    b: null as Board | null,
    v: null as View | null,
    loading: true,
    error: '',
    notice: '',
    saving: false,
    group: '',
    candidates: [] as View['teams'],
    method: '' as Decision['method'] | '',
    order: [] as string[],
    numbers: [1, 2, 3],
  },
  onLoad(q) {
    this.setData({ group: q.group || '' })
    this.load()
  },
  async load() {
    try {
      const b = await api<Board>('getBoard', { manage: true }),
        v = present(b)
      const g = v.pools.find(p => p.group === this.data.group && p.rank.state === 'PENDING_DECISION')
      const candidates = g ? v.teams.filter(t => t.teamId.startsWith(g.group)) : []
      this.setData({
        b,
        v,
        group: g?.group || '',
        candidates,
        loading: false,
        error: '',
        notice: '',
        order: [],
        method: '',
      })
    } catch (e) {
      if (!stale(e)) this.setData({ b: null, v: null, error: message(e), loading: false })
    }
  },
  method(e: Tap) {
    this.setData({ method: e.currentTarget.dataset.method })
  },
  pick(e: Tap) {
    const id = e.currentTarget.dataset.id,
      order = this.data.order
    this.setData({ order: order.includes(id) ? order.filter(t => t !== id) : [...order, id], notice: '' })
  },
  reset() {
    this.setData({ order: [], method: '', notice: '' })
  },
  async submit() {
    const { b, group, method, order, saving } = this.data
    if (!b || saving) return
    if (!method || order.length !== 3) {
      this.setData({ notice: '请选择裁决依据，再按名次点选全部三支队伍。' })
      return
    }
    const how = method === 'SERVICE' ? '发球加赛' : '重发仍平，现场抽签'
    if (
      !(await confirm(
        '确认 ' + group + ' 组现场名次？',
        how + '\n从第一名到第三名　' + order.join(' › '),
        '确认名次',
      ))
    )
      return
    this.setData({ saving: true })
    try {
      await api('resolveTie', { group, method, order, expectedVersion: b.revision })
      back()
      toast('裁决已记录')
    } catch (e) {
      this.setData({ notice: message(e), saving: false })
    }
  },
  async lock() {
    const { b, saving } = this.data
    if (!b || saving || !b.preview || b.phase !== 'GROUP') return
    if (
      !(await confirm(
        '锁定四强和线下资格？',
        '已核对各组完整排名。确认后不能直接更改晋级或抽签资格。请收齐 12 张技能卡后由四强重抽。',
        '确认四强',
      ))
    )
      return
    this.setData({ saving: true })
    try {
      await api('confirmGroups', { expectedVersion: b.revision })
      back()
      toast('四强已锁定')
    } catch (e) {
      this.setData({ notice: message(e), saving: false })
    }
  },
  back,
})
