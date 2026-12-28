import { tabs } from '../../shared/static'
import type { Tap } from '../../services/ui'
Page({
  data: { tabs, selected: 0, current: tabs[0], more: false },
  onLoad(q) {
    if (q.tab === 'skills') this.setData({ selected: 2, current: tabs[2] })
  },
  choose(e: Tap) {
    const selected = Number(e.currentTarget.dataset.i)
    this.setData({ selected, current: tabs[selected], more: false })
  },
  toggle() {
    this.setData({ more: !this.data.more })
  },
})
