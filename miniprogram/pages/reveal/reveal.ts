import { api, message, stale, unauthorized } from '../../services/api'
import { go, paths, replace, toast } from '../../services/ui'
import type { Lobby } from '../../shared/types'
import { timing } from '../../shared/static'

function confetti() {
  const colors = ['#ffdf35', '#ff6654', '#fff', '#ffc94e', '#63e6ff']
  return Array.from({ length: 34 }, (_, id) => {
    const angle = ((id + 0.15) * 2 * Math.PI) / 34,
      distance = 260 + Math.random() * 340
    const x = Math.round(Math.cos(angle) * distance),
      y = Math.round(Math.sin(angle) * distance * 0.96 + 90)
    const spin = 180 + Math.round(Math.random() * 520)
    const delay = Math.round(timing.confettiStart + Math.random() * 150)
    return {
      id,
      style:
        '--dx:' +
        x +
        'rpx;--dy:' +
        y +
        'rpx;--turn:' +
        spin +
        'deg;animation-delay:' +
        delay +
        'ms;background:' +
        colors[id % colors.length] +
        ';',
    }
  })
}
Page({
  data: {
    loading: true,
    error: '',
    lobby: null as Lobby | null,
    mode: 'idle',
    busy: false,
    hot: -10,
    particles: confetti(),
    numbers: ['03', '02', '01'],
    cards: [] as Lobby['me'][],
    reduce: false,
    timeline:
      '--wipe-start:' +
      timing.wipeStart +
      'ms;--entry:' +
      timing.cardsStart +
      'ms;--flip:' +
      timing.flipDuration +
      'ms;--badge:' +
      timing.badgeStart +
      'ms;--footer:' +
      timing.footerStart +
      'ms;',
  },
  interval: 0,
  ending: 0,
  hidden: false,
  replayOnLoad: false,
  onLoad(q) {
    this.replayOnLoad = q.replay === '1'
    const level = wx.getDeviceInfo().benchmarkLevel
    this.setData({ reduce: level > 0 && level < 8 })
    wx.setNavigationBarColor({ frontColor: '#ffffff', backgroundColor: '#2352ff' })
  },
  onShow() {
    this.hidden = false
    this.load()
  },
  onHide() {
    this.hidden = true
    this.finish()
  },
  onUnload() {
    this.hidden = true
    this.clear()
  },
  async load() {
    try {
      const lobby = await api<Lobby>('getLobby')
      if (this.hidden) return
      this.setData({
        loading: false,
        error: '',
        lobby,
        mode: lobby.mate ? 'final' : 'idle',
        cards: lobby.mate ? [lobby.me, lobby.mate] : [],
      })
      if (this.replayOnLoad && lobby.mate) this.run()
      this.replayOnLoad = false
    } catch (e) {
      if (!stale(e)) this.setData({ loading: false, error: message(e), lobby: null, cards: [] })
    }
  },
  async discover(skip: boolean) {
    if (this.data.busy || this.data.mode === 'play') return
    this.setData({ busy: true })
    try {
      const lobby = await api<Lobby>('revealMine')
      if (!lobby.mate) throw new Error('INCOMPLETE')
      this.setData({ lobby, cards: [lobby.me, lobby.mate], busy: false })
      if (skip || this.hidden) this.setData({ mode: 'final' })
      else this.run()
    } catch (e) {
      this.setData({ busy: false })
      if (unauthorized(e)) this.setData({ lobby: null, cards: [], mode: 'idle', error: message(e) })
      else if (!stale(e)) toast(message(e))
    }
  },
  reveal() {
    this.discover(false)
  },
  skip() {
    if (this.data.mode === 'play') this.finish()
    else this.discover(true)
  },
  run() {
    this.clear()
    if (!this.data.lobby?.mate) return
    if (this.data.reduce) {
      this.setData({ mode: 'fade' })
      return
    }
    const start = Date.now()
    this.setData({ mode: 'play', hot: 0 })
    // 一次只传一个下标。所有位移、翻面、倒计时与粒子由视图层完成。
    this.interval = setInterval(() => {
      const hot = Math.floor((Date.now() - start) / (timing.wipeStart / 24))
      if (hot >= 24) {
        clearInterval(this.interval)
        return
      }
      if (hot !== this.data.hot) this.setData({ hot })
    }, 60)
    this.ending = setTimeout(() => this.finish(), timing.clipEnd)
  },
  clear() {
    clearInterval(this.interval)
    clearTimeout(this.ending)
  },
  finish() {
    this.clear()
    if (this.data.lobby?.mate) this.setData({ mode: 'final', hot: -10 })
  },
  meet() {
    replace(paths.partner)
  },
  go,
})
