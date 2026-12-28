import { Feed, View } from '../../services/board'
import { open, paths, root, Tap } from '../../services/ui'
Page({
  data: {
    loading: true,
    error: '',
    offline: '',
    time: '',
    teams: [] as View['teams'],
    myNo: '',
    isOwner: false,
  },
  feed: null as Feed | null,
  onLoad() {
    this.feed = new Feed(
      false,
      (b, v) => this.setData({ teams: v.teams, myNo: b.myNo, isOwner: b.isOwner }),
      (error, offline, time) =>
        this.setData({
          loading: false,
          error,
          offline,
          time: time || this.data.time,
          ...(error ? { teams: [] } : {}),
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
  load() {
    this.feed?.refresh(true)
  },
  pool(e: Tap) {
    open(paths.board + '?group=' + e.currentTarget.dataset.group)
  },
  mine() {
    root(paths.partner)
  },
  manage() {
    root(paths.manage)
  },
})
