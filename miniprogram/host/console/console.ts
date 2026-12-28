import { Feed, View } from '../../services/board'
import { api, message } from '../../services/api'
import { go, open, paths, Tap, phaseLabel, confirm, toast } from '../../services/ui'
import type { Board } from '../../shared/types'
import { groups } from '../../shared/inputs'
Page({
  data: {
    b: null as Board | null,
    v: null as View | null,
    loading: true,
    error: '',
    status: '',
    offline: '',
    time: '',
    notice: '',
    selected: 0,
    groups,
    busy: false,
    pending: [] as string[],
    progress: 0,
  },
  feed: null as Feed | null,
  onLoad() {
    this.feed = new Feed(
      true,
      (b, v) => {
        const phaseChanged = this.data.b?.phase !== b.phase
        const selected = phaseChanged
          ? b.phase === 'GROUP'
            ? Math.max(
                0,
                v.pools.findIndex(g => g.done < 3),
              )
            : 4
          : this.data.selected
        const pending = v.pools.filter(g => g.rank.state === 'PENDING_DECISION').map(g => g.group)
        this.setData({
          b,
          v,
          pending,
          selected,
          status: phaseLabel[b.phase],
          progress: (v.completed / 16) * 100,
        })
      },
      (error, offline, time) =>
        this.setData({
          error,
          loading: false,
          offline,
          time: time || this.data.time,
          ...(error ? { b: null, v: null } : {}),
        }),
    )
  },
  onShow() {
    this.feed?.start()
  },
  onHide() {
    this.feed?.stop()
  },
  onUnload() {
    this.feed?.stop()
  },
  async refresh() {
    await this.feed?.refresh(true)
    wx.stopPullDownRefresh()
  },
  onPullDownRefresh() {
    this.refresh()
  },
  select(e: Tap) {
    this.setData({ selected: Number(e.currentTarget.dataset.i), notice: '' })
  },
  go,
  async start() {
    const { b, busy, offline } = this.data
    if (!b || busy || offline) return
    if (
      !(await confirm(
        '锁定队名，开始小组赛？',
        '确认已核对 12 支队伍，并完成第一轮现场盲抽。开始后所有队名只读，无需等待全员认领。',
        '锁名开赛',
      ))
    )
      return
    this.setData({ busy: true, notice: '' })
    try {
      await api('startGroups', { expectedVersion: b.revision })
      toast('小组赛已开始')
    } catch (e) {
      this.setData({ notice: message(e) })
    } finally {
      this.setData({ busy: false })
      await this.refresh()
      wx.pageScrollTo({ scrollTop: 0, duration: 0 })
    }
  },
  score(e: Tap) {
    const game = this.data.v?.games.find(g => g.id === e.currentTarget.dataset.id)
    if (game && (game.canScore || game.score) && !this.data.offline) open(paths.score + '?id=' + game.id)
  },
  rank(e: Tap) {
    open(paths.ranking + '?group=' + (e.currentTarget.dataset.group || ''))
  },
})
