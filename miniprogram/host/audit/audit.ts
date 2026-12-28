import type { AuditEntry } from '../../shared/types'
import { api, message, stale } from '../../services/api'
import { dateTime, Tap } from '../../services/ui'
const actions: Record<string, string> = {
  createEvent: '创建',
  saveRoster: '导入',
  pairOnce: '配对',
  issueCode: '发码',
  rebindPlayer: '重绑',
  startGroups: '开赛',
  resolveTie: '裁决',
  confirmGroups: '晋级',
  setResult: '录分',
  correctResult: '更正',
}
Page({
  data: {
    loading: true,
    error: '',
    page: 0,
    last: 0,
    rows: [] as (AuditEntry & { time: string })[],
    actions,
    corrections: false,
  },
  onShow() {
    this.load()
  },
  load() {
    this.read()
  },
  async read(page?: number) {
    this.setData({ loading: true, error: '' })
    try {
      const data = await api<{ page: number; last: number; rows: AuditEntry[] }>(
        'getAudit',
        page === undefined ? {} : { page },
      )
      this.setData({
        loading: false,
        page: data.page,
        last: data.last,
        rows: data.rows.map(r => ({ ...r, time: dateTime(r.at) })),
      })
    } catch (e) {
      if (!stale(e)) this.setData({ loading: false, error: message(e), rows: [] })
    }
  },
  change(e: Tap) {
    this.read(this.data.page + Number(e.currentTarget.dataset.delta))
  },
  filter(e: Tap) {
    this.setData({ corrections: e.currentTarget.dataset.filter === 'corrections' })
  },
})
