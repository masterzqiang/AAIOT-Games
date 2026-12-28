import { Feed, GameView, View } from '../../services/board'
import { Tap, open, paths } from '../../services/ui'
import type { Board } from '../../shared/types'

import { Camera, Point, Size, fit, clampCamera, focusGroup, zoomAt } from '../../shared/viewport'
function center(touches: Point[]): Point {
  const [first, second] = touches
  return second ? { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 } : first
}
function gap(points: Point[]): number {
  return points.length < 2 ? 0 : Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
}
Page({
  data: {
    b: null as Board | null,
    v: null as View | null,
    loading: true,
    error: '',
    offline: '',
    time: '',
    focus: null as GameView | null,
    ready: false,
    scale: 1,
    x: 0,
    y: 0,
    group: -1,
  },
  feed: null as Feed | null,
  box: { width: 0, height: 0 } as Size,
  bounds: { x: 0, y: 0 },
  lastTap: 0,
  startCam: { x: 0, y: 0, scale: 1 } as Camera,
  anchor: [] as Point[],
  dragged: false,
  lastMove: 0,
  onLoad() {
    wx.setNavigationBarColor({ frontColor: '#ffffff', backgroundColor: '#2352ff' })
    this.feed = new Feed(
      false,
      (b, v) => {
        this.setData(
          {
            b,
            v,
            group: v.pools.findIndex(g => g.mine),
            focus: v.games.find(g => g.id === this.data.focus?.id) || null,
          },
          () => {
            if (!this.data.ready) this.measure()
          },
        )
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
  onReady() {
    this.measure()
  },
  onResize() {
    wx.nextTick(() => this.measure())
  },
  measure() {
    wx.createSelectorQuery()
      .in(this)
      .select('#map')
      .boundingClientRect(r => {
        if (!r || !r.width || !r.height) return
        const { width, height } = r
        this.box = { width, height }
        this.bounds = { x: r.left, y: r.top }
        this.setData({ ready: true })
        this.reset()
      })
      .exec()
  },
  refresh() {
    this.feed?.refresh(true)
  },
  apply(cam: Camera) {
    this.setData({ x: cam.x, y: cam.y, scale: cam.scale })
  },
  zoom(factor: number, at?: Point) {
    this.apply(zoomAt(this.box, this.data, factor, at || { x: this.box.width / 2, y: this.box.height / 2 }))
  },
  reset() {
    this.apply(clampCamera(this.box, { scale: fit(this.box), x: 0, y: 0 }))
  },
  plus() {
    this.zoom(1.5)
  },
  minus() {
    this.zoom(1 / 1.5)
  },
  mine() {
    if (this.data.group >= 0) this.apply(focusGroup(this.box, this.data.group))
  },
  points(e: Tap) {
    return Array.from(e.touches).map(t => ({ x: t.clientX - this.bounds.x, y: t.clientY - this.bounds.y }))
  },
  start(e: Tap) {
    const { scale, x, y } = this.data
    this.startCam = { scale, x, y }
    this.anchor = this.points(e)
    this.dragged = this.anchor.length > 1
    this.lastMove = 0
  },
  move(e: Tap) {
    if (!this.anchor.length) return
    const now = Date.now(),
      points = this.points(e)
    if (!points.length) return
    if (points.length !== this.anchor.length) {
      this.start(e)
      this.dragged = true
      return
    }
    const a = center(this.anchor),
      b = center(points),
      distance = gap(this.anchor)
    if (Math.hypot(b.x - a.x, b.y - a.y) > 5 || distance) this.dragged = true
    if (!this.dragged || now - this.lastMove < 15) return
    this.lastMove = now
    this.apply(zoomAt(this.box, this.startCam, distance ? gap(points) / distance : 1, a, b))
  },
  end(e: Tap) {
    if (e.touches.length) {
      this.start(e)
      this.dragged = true
      return
    }
    this.anchor = []
  },
  doubleTap(e: Tap) {
    if (this.dragged) return
    const now = Date.now()
    if (now - this.lastTap < 330) {
      if (this.data.scale > fit(this.box) * 1.1) this.reset()
      else this.zoom(3, { x: e.detail.x - this.bounds.x, y: e.detail.y - this.bounds.y })
      this.lastTap = 0
    } else this.lastTap = now
  },
  inspect(e: Tap) {
    this.match(e.currentTarget.dataset.id)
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
  score() {
    if (this.data.focus && !this.data.offline) open(paths.score + '?id=' + this.data.focus.id)
    this.close()
  },
})
