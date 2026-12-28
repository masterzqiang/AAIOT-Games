import { practice } from '../../services/runtime'
import { activate, eventId } from '../../services/api'
import { confirm, root, paths, Tap } from '../../services/ui'

Page({
  data: {
    current: practice.role,
    roles: [
      { key: '07', label: '07 · 林小满' },
      { key: '16', label: '16 · 陈宇' },
      { key: '02', label: '02 · 王浩然' },
      { key: '06', label: '06 · 李可' },
      { key: '19', label: '19 · 林杉' },
      { key: 'guest', label: '访客甲' },
      { key: 'guest2', label: '访客乙' },
      { key: 'host', label: '组织者' },
    ],
    states: [
      { n: 0, label: '赛前 · 等待揭晓' },
      { n: 11, label: '11 场 · 核对小组赛' },
      { n: 12, label: '12 场 · 四强已确认' },
      { n: 14, label: '14 场 · 两场名次赛' },
      { n: 16, label: '16 场 · 最终赛果' },
      { n: -1, label: '清空并自行建赛' },
    ],
    inSample: eventId() === practice.fixture,
  },
  onShow() {
    this.setData({ current: practice.role, inSample: eventId() === practice.fixture })
  },
  change(e: Tap) {
    const role = e.currentTarget.dataset.role as string
    practice.change(role)
    activate(eventId(), true)
    root(role === 'host' && !eventId() ? paths.events : paths.index)
  },
  async reset(e: Tap) {
    const n = Number(e.currentTarget.dataset.count)
    if (!(await confirm('重置本地演示？', '将清空本机所有演示赛事、认领和比分。正式云环境不受影响。', '重置')))
      return
    practice.reset(n)
    activate(n < 0 ? '' : practice.fixture, true)
    root(n < 0 ? paths.events : paths.index)
  },
})
