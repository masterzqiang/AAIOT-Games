import type { Host, Issued } from '../../shared/types'
import { api, message, stale } from '../../services/api'
import { dateTime, confirm, Tap, Input, toast } from '../../services/ui'
const labels = { NONE: '未发码', EXPIRED: '已过期', ISSUED: '待认领', CLAIMED: '已认领' }
Page({
  data: {
    h: null as Host | null,
    loading: true,
    error: '',
    notice: '',
    busy: false,
    labels,
    filter: 'all',
    search: '',
    people: [] as Host['statuses'],
    claimed: 0,
    issued: null as Issued | null,
    expiration: '',
    selected: null as Host['statuses'][number] | null,
    reason: '',
    modalError: '',
  },
  visible: false,
  onShow() {
    this.visible = true
    this.load()
  },
  onHide() {
    this.visible = false
    this.clear()
  },
  onUnload() {
    this.visible = false
  },
  async load() {
    try {
      const h = await api<Host>('getHost')
      if (!this.visible) return
      this.setData({
        h,
        loading: false,
        error: '',
        claimed: h.statuses.filter(x => x.state === 'CLAIMED').length,
      })
      this.filterList()
    } catch (e) {
      if (!stale(e)) this.setData({ h: null, people: [], loading: false, error: message(e) })
    }
  },
  filterList() {
    const { search, h, filter } = this.data
    const people = (h?.statuses || []).filter(
      p =>
        (p.no + p.name).includes(search.trim()) &&
        (filter === 'all' || (filter === 'claim') === (p.state === 'CLAIMED')),
    )
    this.setData({ people })
  },
  input(e: Input) {
    this.setData({ search: e.detail.value })
    this.filterList()
  },
  choose(e: Tap) {
    this.setData({ filter: e.currentTarget.dataset.filter })
    this.filterList()
  },
  async issue(e: Tap) {
    const p = this.data.people[Number(e.currentTarget.dataset.i)]
    if (!p || this.data.busy) return
    if (p.state === 'CLAIMED') {
      this.setData({ selected: p, reason: '', modalError: '' })
      return
    }
    if (
      p.state === 'ISSUED' &&
      !(await confirm('重发给 ' + p.name + '？', '先前的邀请码会立即失效。', '作废重发'))
    )
      return
    this.setData({ busy: true, notice: '' })
    try {
      const issued = await api<Issued>('issueCode', { playerId: p.no, generation: p.generation })
      if (this.visible && issued.code)
        this.setData({ issued, selected: p, expiration: dateTime(issued.expiresAt - 1) })
      else if (this.visible) this.setData({ notice: '邀请码已生成，如未保留请重新发码。' })
    } catch (e) {
      this.setData({ notice: message(e) })
    } finally {
      this.setData({ busy: false })
      if (this.visible) await this.load()
    }
  },
  copy() {
    const { issued } = this.data
    if (!issued) return
    wx.setClipboardData({
      data: issued.code,
      fail: () => toast('复制失败，请手动记下邀请码'),
    })
  },
  reason(e: Input) {
    this.setData({ reason: e.detail.value, modalError: '' })
  },
  async rebind() {
    const { reason, selected, h, busy } = this.data
    if (!h || !selected || busy) return
    if (!reason.trim()) {
      this.setData({ modalError: '请填写人工核验的原因' })
      return
    }
    if (
      !(await confirm(
        '确认解除 ' + selected.no + ' 号的绑定？',
        '原账号将失去访问权限，个人偏好会清除，原队号与比分保留。',
        '确认解除',
      ))
    )
      return
    this.setData({ busy: true })
    try {
      await api('rebindPlayer', { playerId: selected.no, reason, expectedVersion: h.revision })
      this.clear()
      toast('原绑定已解除，请重新发码')
      await this.load()
    } catch (e) {
      this.setData({ modalError: message(e) })
      await this.load()
    } finally {
      this.setData({ busy: false })
    }
  },
  stay() {},
  clear() {
    this.setData({ selected: null, issued: null, reason: '', modalError: '' })
  },
})
