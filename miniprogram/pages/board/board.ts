import { Feed, GameView, View } from '../../services/board'
import type { Board } from '../../shared/types'
import { open, paths, Tap, toast } from '../../services/ui'
import { groups } from '../../shared/inputs'
Page({
  data: {
    b: null as Board | null,
    v: null as View | null,
    selected: 0,
    loading: true,
    error: '',
    offline: '',
    time: '',
    expanded: false,
    focus: null as GameView | null,
    showRank: false,
  },
  feed: null as Feed | null,
  onLoad(q) {
    const index = groups.findIndex(g => g === q.group)
    this.setData({ selected: index })
    this.feed = new Feed(
      false,
      (b, v) => {
        const selected =
          this.data.selected >= 0
            ? this.data.selected
            : Math.max(
                0,
                v.pools.findIndex(g => g.mine),
              )
        this.setData({ b, v, selected, focus: v.games.find(m => m.id === this.data.focus?.id) || null })
      },
      (error, offline, time) =>
        this.setData({
          loading: false,
          error,
          offline,
          time: time || this.data.time,
          ...(error ? { b: null, v: null, focus: null } : {}),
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
    if (!this.data.error && !this.data.offline) toast('已更新至 ' + this.data.time)
  },
  onPullDownRefresh() {
    this.refresh()
  },
  choose(e: Tap) {
    this.setData({ selected: Number(e.currentTarget.dataset.i) })
  },
  inspect(e: Tap) {
    this.match(String(e.currentTarget.dataset.id))
  },
  tree(e: WechatMiniprogram.CustomEvent<{ id: string }>) {
    this.match(e.detail.id)
  },
  match(id: string) {
    this.setData({ focus: this.data.v?.games.find(g => g.id === id) || null })
  },
  close() {
    this.setData({ focus: null })
  },
  toggleRank() {
    this.setData({ showRank: !this.data.showRank })
  },
  full() {
    open(paths.full)
  },
  score() {
    if (this.data.focus && !this.data.offline) open(paths.score + '?id=' + this.data.focus.id)
    this.close()
  },
  more() {
    open(this.data.b?.isOwner ? paths.console : paths.teams)
  },
})
