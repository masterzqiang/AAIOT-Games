import { deck, Finger, quietDevice, swipe, tabs, types } from '../deck'
import { filmRoot } from '../films'
import { paths, Tap, toast } from '../../services/ui'

const pageSize = 6
// 横版便签优先在最后一个逗号处折行，短台词仍排在一行。
const memos = deck.map(({ id, number, category, name, targetLabel, paper, tape, quote, film }) => {
  const cut = quote.lastIndexOf('，') + 1
  const phrases = cut ? ['“' + quote.slice(0, cut), quote.slice(cut) + '”'] : ['“' + quote + '”']
  return { id, number, category, name, targetLabel, paper, tape, phrases, film }
})

Page({
  data: {
    selected: 0,
    tabs,
    total: deck.length,
    items: memos.slice(0, pageSize),
    end: false,
    quiet: false,
    hasFilms: false,
    opening: '',
    reverse: false,
  },
  finger: null as Finger | null,
  openingTimer: 0,
  blockTapUntil: 0,
  onLoad() {
    this.setData({ quiet: quietDevice(), hasFilms: !!filmRoot() })
  },
  onShow() {
    if (this.data.opening) this.setData({ opening: '' })
  },
  onHide() {
    this.reset()
  },
  onUnload() {
    this.reset()
  },
  reset() {
    this.finger = null
    this.blockTapUntil = 0
    clearTimeout(this.openingTimer)
  },
  showPage(selected: number, end = false) {
    if (this.data.opening || (selected === this.data.selected && end === this.data.end)) return
    const items = selected
      ? memos.filter(c => c.category === types[selected])
      : end ? memos.slice(pageSize) : memos.slice(0, pageSize)
    this.setData({ selected, end, items, reverse: selected < this.data.selected || this.data.end })
  },
  filter(e: Tap) {
    this.showPage(Number(e.currentTarget.dataset.i))
  },
  change() {
    this.showPage(0, !this.data.end && !this.data.selected)
  },
  startMove(e: Tap) {
    if (e.touches.length !== 1) return this.cancelMove()
    const t = e.touches[0]
    this.blockTapUntil = 0
    this.finger = { x: t.clientX, y: t.clientY, time: Date.now() }
  },
  cancelMove() {
    this.finger = null
    this.blockTapUntil = Date.now() + 180
  },
  endMove(e: Tap) {
    const start = this.finger, end = e.changedTouches[0]
    this.finger = null
    if (!start || !end || e.touches.length) return this.cancelMove()
    if (Math.hypot(end.clientX - start.x, end.clientY - start.y) > 10) this.cancelMove()
    const by = swipe(start, end, Date.now())
    if (!by) return
    const { selected } = this.data
    if (!selected) this.showPage(0, by > 0)
    else this.showPage((selected - 1 + by + tabs.length - 1) % (tabs.length - 1) + 1)
  },
  flip(e: Tap) {
    if (this.data.opening || Date.now() < this.blockTapUntil) return
    const no = String(e.currentTarget.dataset.no)
    const watch = !!e.currentTarget.dataset.play
    this.setData({ opening: no })
    const enter = () => wx.navigateTo({
      url: paths.detail + '?n=' + no + (watch ? '&play=1' : ''),
      fail: () => {
        this.setData({ opening: '' })
        toast('页面未能打开，请返回后重试')
      },
    })
    if (this.data.quiet) enter()
    else this.openingTimer = setTimeout(enter, 125)
  },
})
