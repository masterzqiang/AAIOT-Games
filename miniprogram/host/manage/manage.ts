import { api, message, stale, requestId } from '../../services/api'
import type { Home, Host } from '../../shared/types'
import { portraitFor } from '../../shared/portraits'
import { go, open, paths, share, confirm, toast, phaseLabel } from '../../services/ui'
Page({
  data: {
    h: null as Host | null,
    hideShare: false,
    canCopyPath: typeof wx.getAccountInfoSync === 'function' && wx.getAccountInfoSync().miniProgram.envVersion !== 'release',
    loading: true,
    error: '',
    notice: '',
    busy: false,
    checkingSelf: false,
    unclaimed: 0,
    status: '',
    pairs: [] as { label: string; n: number }[],
    portraits: [] as string[],
  },
  pairing: '',
  /* demo:start */
  onLoad() {
    this.setData({ hideShare: true })
  },
  preview() {
    open(paths.index + '?invitePreview=1')
  },
  /* demo:end */
  onShow() {
    this.load()
  },
  async load() {
    try {
      const h = await api<Host>('getHost'),
        r = h.roster
      const pairs = [
        { label: '混双', n: r.mixed },
        { label: '男双', n: r.malePairs },
        { label: '女双', n: r.femalePairs },
      ].filter(t => t.n > 0)
      this.setData({
        h,
        loading: false,
        error: '',
        pairs,
        // 兼容尚未返回头像的旧服务。
        portraits: r.rows.map(row => row.avatar ?? portraitFor(row.no, row.sex)),
        status: phaseLabel[h.phase],
        unclaimed: h.statuses.filter(p => p.state !== 'CLAIMED').length,
      })
      if (h.phase !== 'DRAFT') this.pairing = ''
    } catch (e) {
      if (!stale(e)) this.setData({ loading: false, h: null, error: message(e) })
    }
  },
  async pair() {
    const { h, busy } = this.data
    if (!h || busy || !h.roster.valid) return
    if (
      !(await confirm(
        '锁定 24 人并配对？',
        '名单将锁定，未上线选手也会配对。生成 12 支队伍后不能重新抽取。',
        '锁定配对',
      ))
    )
      return
    this.setData({ busy: true, notice: '' })
    this.pairing = this.pairing || requestId()
    try {
      await api('pairOnce', { rosterVersion: h.rosterVersion, reserveInvites: true }, this.pairing)
      await this.load()
      wx.pageScrollTo({ scrollTop: 0, duration: 0 })
      toast('配对已保存')
    } catch (e) {
      this.pairing = ''
      this.setData({ notice: message(e) })
      await this.load()
    } finally {
      this.setData({ busy: false })
    }
  },
  control() {
    open(paths.console)
  },
  async participate() {
    if (this.data.checkingSelf) return
    this.setData({ checkingSelf: true })
    try {
      const h = await api<Home>('getHome')
      if (h.me) open(h.phase === 'PAIRED' ? (h.revealed ? paths.partner : paths.reveal) : paths.board)
      else open(paths.join)
    } catch (e) {
      if (!stale(e)) toast(message(e))
    } finally {
      this.setData({ checkingSelf: false })
    }
  },
  copyPath() {
    const { h, canCopyPath, hideShare } = this.data
    if (!canCopyPath || hideShare || !h || h.phase === 'DRAFT' || !h.eventId) return
    wx.setClipboardData({
      data: paths.index.slice(1) + '?eventId=' + encodeURIComponent(h.eventId),
      fail: () => toast('复制失败，请重新操作'),
    })
  },
  go,
  onShareAppMessage: share,
})
