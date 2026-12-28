import { detailTitle, detailFooter } from '../catalog'
import { deck, Finger, quietDevice, swipe } from '../deck'
import { filmRoot } from '../films'
import { Tap } from '../../services/ui'

const ruler = deck.map(({ number, name }) => ({ number, name }))
const wrap = (n: number) => (n + deck.length) % deck.length
const clamp = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v))

Page({
  data: {
    ruler,
    index: 0,
    card: deck[0],
    stack: [deck[0]],
    detailTitle,
    detailFooter,
    back: false,
    oldBack: false,
    motion: 'open',
    preview: false,
    drag: '',
    release: '',
    curl: '',
    quiet: false,
    hasFilms: false,
    watching: false,
  },
  timer: 0,
  finger: null as Finger | null,
  corner: false,
  width: 390,
  lastMove: 0,
  blockTapUntil: 0,
  onLoad(q) {
    const n = Number(q.n) - 1
    const index = deck[n] ? n : 0
    this.width = wx.getWindowInfo().windowWidth
    const hasFilms = !!filmRoot()
    const watching = q.play === '1' && !!deck[n] && (hasFilms || !!deck[index].film.topic)
    this.setData({ quiet: quietDevice(), index, card: deck[index], stack: [deck[index]], hasFilms, watching })
  },
  onResize() {
    this.width = wx.getWindowInfo().windowWidth
    this.cancelMove()
  },
  onHide() {
    this.cancelMove()
    this.settle()
  },
  onUnload() {
    clearTimeout(this.timer)
  },
  settle() {
    clearTimeout(this.timer)
    if (this.data.stack.length > 1) this.setData({ stack: [this.data.card], preview: false, release: '' })
  },
  turn() {
    if (!this.data.watching && Date.now() >= this.blockTapUntil) this.setData({ back: !this.data.back })
  },
  watch() {
    if (Date.now() < this.blockTapUntil || this.data.watching) return
    this.settle()
    this.setData({ watching: true })
  },
  closeFilm() {
    this.setData({ watching: false, motion: 'return' })
  },
  change(e: Tap) {
    this.step(Number(e.currentTarget.dataset.by))
  },
  jump(e: Tap) {
    this.step(Number(e.currentTarget.dataset.i) - this.data.index)
  },
  startMove(e: Tap) {
    if (e.touches.length !== 1) return this.cancelMove()
    const t = e.touches[0]
    this.blockTapUntil = this.lastMove = 0
    this.finger = { x: t.clientX, y: t.clientY, time: Date.now() }
    this.corner = !!e.target?.dataset?.corner
  },
  fraction(dx: number, dy: number) {
    return Math.max(0, Math.min(1, (-dx - .45 * dy) / (.56 * this.width)))
  },
  move(e: Tap) {
    const start = this.finger
    if (!start) return
    if (e.touches.length !== 1) return this.cancelMove()
    const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y
    const now = Date.now()
    if (Math.hypot(dx, dy) < 8 && !this.lastMove) return
    this.blockTapUntil = now + 180
    if (!this.corner && Math.abs(dy) > Math.abs(dx) && !this.data.drag) return this.cancelMove()
    if (this.data.quiet || now - this.lastMove < 16) return
    this.lastMove = now

    // 从折角揭开时让转角跟着手指，其余区域仍是横向换卡。
    if (this.corner) {
      const progress = this.fraction(dx, dy)
      const angle = Math.round((this.data.back ? 1 - progress : progress) * 180)
      this.setData({ curl: 'transform:rotateY(-' + angle + 'deg);--depth:' + (angle / 180).toFixed(3) })
      return
    }

    // 回弹尚未结束就再次拖动时，保留手指下的底页。
    if (!this.data.drag) clearTimeout(this.timer)
    // 只在首次拖动或方向改变时换底页。每帧只传位移。
    const x = Math.round(clamp(dx * .86, this.width * .7)), y = Math.round(clamp(dy * .14, 14))
    const other = deck[wrap(this.data.index + (dx < 0 ? 1 : -1))]
    const drag = '--x:' + x + 'px;--y:' + y + 'px;--lean:' + x / 25 + 'deg;--slip:' + -x / 16 + 'px;'
    if (this.data.preview && this.data.stack[0].id === other.id) this.setData({ drag })
    else this.setData({ stack: [other, this.data.card], preview: true, oldBack: false, drag, release: '' })
  },
  cancelMove() {
    this.blockTapUntil = Date.now() + 180
    this.finger = null
    if (this.data.drag || this.data.curl) this.setData({ drag: '', curl: '' })
    if (this.data.preview) {
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.settle(), 360)
    }
  },
  endMove(e: Tap) {
    const start = this.finger, end = e.changedTouches[0]
    this.finger = null
    if (!start || !end || e.touches.length) return this.cancelMove()
    const dx = end.clientX - start.x, dy = end.clientY - start.y
    if (!this.lastMove && Math.hypot(dx, dy) < 9) return
    this.blockTapUntil = Date.now() + 180
    if (this.corner) {
      const turn = this.fraction(dx, dy) > .35
      this.setData({ back: turn ? !this.data.back : this.data.back, curl: '' })
      return
    }
    const by = swipe(start, end, Date.now())
    if (by) this.step(by)
    else this.cancelMove()
  },
  step(by: number) {
    const index = wrap(this.data.index + by)
    if (index === this.data.index || !deck[index]) return
    const { card, back, drag, quiet } = this.data
    const next = deck[index]
    clearTimeout(this.timer)
    this.finger = null
    if (this.data.watching) {
      // 手动切换才播放下一条。按卡号卸载旧播放器，老片的事件不会写入新片。
      this.setData({ index, card: next, stack: [next], back: false, motion: 'return',
        watching: this.data.hasFilms || !!next.film.topic })
      return
    }
    // 按 id 复用正在移出的纸页，最多保留两张。连点时新选择立刻生效。
    this.setData({
      index, card: next, back: false, oldBack: back,
      stack: quiet ? [next] : [card, next],
      release: drag, drag: '', preview: false, curl: '',
      motion: (by > 0 ? 'to-next' : 'to-prev') + (drag ? ' commit' : ''),
    })
    if (!quiet) this.timer = setTimeout(() => this.settle(), 430)
  },
})
