import type { Directory, EventInfo } from '../../shared/types'
import { api, activate, eventId, message, requestId, stale } from '../../services/api'
import { go, paths, root, Tap, Input, ChangeEvent } from '../../services/ui'
import { chinaDate } from '../../shared/inputs'
Page({
  data: {
    loading: true,
    error: '',
    notice: '',
    events: [] as Directory['events'],
    active: '',
    canCreate: false,
    title: 'AAIOT 羽毛球双打赛',
    date: '',
    today: chinaDate(),
    saving: false,
  },
  pending: '',
  go,
  onShow() {
    this.load()
  },
  async load() {
    try {
      const d = await api<Directory>('listMine')
      this.setData({ ...d, active: eventId(), loading: false, error: '' })
    } catch (e) {
      if (!stale(e)) this.setData({ loading: false, error: message(e) })
    }
  },
  input(e: Input) {
    this.pending = ''
    this.setData({ title: e.detail.value, notice: '' })
  },
  date(e: ChangeEvent) {
    this.pending = ''
    this.setData({ date: e.detail.value })
  },
  clearDate() {
    this.pending = ''
    this.setData({ date: '' })
  },
  async create() {
    if (this.data.saving) return
    if (!this.data.title.trim()) {
      this.setData({ notice: '请填写赛事名称' })
      return
    }
    this.setData({ saving: true, notice: '' })
    this.pending = this.pending || requestId()
    try {
      const e = await api<EventInfo>(
        'createEvent',
        { title: this.data.title, eventDate: this.data.date },
        this.pending,
      )
      activate(e.eventId)
      root(paths.manage)
    } catch (e) {
      this.setData({ saving: false, notice: message(e) })
    }
  },
  select(e: Tap) {
    const row = this.data.events[Number(e.currentTarget.dataset.i)]
    activate(row.eventId, true)
    root(row.owner ? paths.manage : paths.index)
  },
})
