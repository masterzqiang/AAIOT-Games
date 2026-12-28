import { deck } from '../deck'
import { chapterAt, filmRoot, timeCode } from '../films'

type Phase = 'loading' | 'playing' | 'paused' | 'ended' | 'error' | 'offline'
type Meta = WechatMiniprogram.CustomEvent<{ duration: number }>

// 每次只挂载当前一张。进度和缓冲消息留在组件内，不重绘底下的整叠卡。
Component({
  options: { pureDataPattern: /^_/ },
  properties: { number: String, quiet: Boolean },
  data: {
    _timeout: 0,
    _expandTimer: 0,
    _hidden: false,
    _dragging: false,
    card: deck[0],
    source: '',
    phase: 'loading' as Phase,
    tick: 0,
    position: '0:00',
    total: '',
    diagram: false,
    full: false,
    expanded: false,
    map: false,
    message: '',
  },
  lifetimes: {
    attached() {
      const card = deck.find(c => c.number === this.properties.number) || deck[0]
      this.setData({ card, total: timeCode(card.film.duration) })
      this.openFilm()
    },
    detached() {
      this.data._hidden = true
      clearTimeout(this.data._timeout)
      clearTimeout(this.data._expandTimer)
    },
  },
  pageLifetimes: {
    hide() {
      this.data._hidden = true
      clearTimeout(this.data._timeout)
      clearTimeout(this.data._expandTimer)
      if (this.data.phase === 'playing' || this.data.phase === 'loading') {
        this.player().pause()
        this.setData({ phase: 'paused' })
      }
    },
    show() {
      this.data._hidden = false
    },
  },
  methods: {
    player() {
      return wx.createVideoContext('skill-video', this)
    },
    openFilm() {
      const root = filmRoot()
      if (!root) return this.setData({ phase: 'offline' })
      this.data._dragging = false
      this.setData({
        source: root + '/' + this.data.card.film.file,
        phase: 'loading', message: '', position: '0:00', tick: 0, diagram: false, full: false, expanded: false, map: false,
      })
      this.armTimeout()
    },
    armTimeout() {
      clearTimeout(this.data._timeout)
      this.data._timeout = setTimeout(() => this.fail('视频加载超时'), 15000)
    },
    fail(message: string) {
      if (!this.data.source) return
      clearTimeout(this.data._timeout)
      clearTimeout(this.data._expandTimer)
      if (this.data.full) this.player().exitFullScreen()
      this.setData({ phase: 'error', message, source: '', full: false, expanded: false })
    },
    failed() {
      this.fail('视频暂时无法播放')
    },
    checkDuration(duration: number) {
      // 第三方存储误传短版时，不把没有后半场图解的 8 秒版本当作完整版。
      if (duration > 0 && Math.abs(duration - this.data.card.film.duration) > .4) {
        this.fail('视频版本不符')
        return false
      }
      return true
    },
    metadata(e: Meta) {
      this.checkDuration(e.detail.duration)
    },
    started() {
      if (!this.data.source) return
      if (this.data._hidden || this.data.map) return this.player().pause()
      clearTimeout(this.data._timeout)
      this.setData({ phase: 'playing' })
    },
    paused() {
      clearTimeout(this.data._timeout)
      if (this.data.source && this.data.phase !== 'ended') this.setData({ phase: 'paused' })
    },
    waiting() {
      if (!this.data._hidden && this.data.source && this.data.phase === 'playing') {
        this.setData({ phase: 'loading' })
        this.armTimeout()
      }
    },
    ended() {
      if (!this.data.source) return
      clearTimeout(this.data._timeout)
      this.updateTime(this.data.card.film.duration)
      this.setData({ phase: 'ended' })
    },
    updateTime(seconds: number) {
      const tick = Math.floor(Math.max(0, Math.min(seconds, this.data.card.film.duration)) * 10)
      if (this.data.tick !== tick) this.setData({
        tick, position: timeCode(tick / 10), diagram: !!this.data.card.film.topic && tick >= chapterAt * 10,
      })
    },
    progress(e: WechatMiniprogram.VideoTimeUpdate) {
      if (!this.data.source || this.data._hidden || this.data.map || this.data.phase === 'ended') return
      const { currentTime, duration } = e.detail
      if (!this.checkDuration(duration)) return
      if (this.data.phase === 'loading' && currentTime > this.data.tick / 10) this.started()
      if (!this.data._dragging) this.updateTime(currentTime)
    },
    scrub() {
      this.data._dragging = true
    },
    seek(e: WechatMiniprogram.SliderChange) {
      this.data._dragging = false
      this.jumpTo(Math.min(this.data.card.film.duration - .1, e.detail.value / 10))
    },
    jumpTo(seconds: number) {
      if (!this.data.source || this.data._hidden) return
      this.updateTime(seconds)
      const video = this.player()
      video.seek(seconds)
      video.play()
    },
    fromStart() {
      this.jumpTo(0)
    },
    tactics() {
      if (this.data.card.film.topic) this.jumpTo(chapterAt)
    },
    toggle() {
      if (this.data.full || this.data.map) return
      if (this.data.phase === 'ended') this.fromStart()
      else if (this.data.phase === 'playing') this.player().pause()
      else if (this.data.source) this.player().play()
    },
    enlarge() {
      if (this.data.expanded) return this.collapse()
      // 工具内嵌窗口禁用系统全屏。保留同一个 video，旋转整个取景框，进度不会重置。
      if (wx.getDeviceInfo().platform === 'devtools') return this.setData({ expanded: true })
      clearTimeout(this.data._expandTimer)
      this.data._expandTimer = setTimeout(() => {
        if (!this.data._hidden && !this.data.full && this.data.source) this.setData({ expanded: true })
      }, 1200)
      this.player().requestFullScreen({ direction: 90 })
    },
    resized(e: WechatMiniprogram.VideoFullScreenChange) {
      clearTimeout(this.data._expandTimer)
      this.setData({ full: e.detail.fullScreen, expanded: false })
    },
    showMap() {
      if (!this.data.card.film.topic) return
      if (this.data.map) return this.collapse()
      if (this.data.source && (this.data.phase === 'playing' || this.data.phase === 'loading')) this.player().pause()
      this.setData({ map: true })
    },
    collapse() {
      this.data._dragging = false
      this.setData({ map: false, expanded: false })
    },
    close() {
      if (this.data.source) this.player().pause()
      this.triggerEvent('close')
    },
  },
})
