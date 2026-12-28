import { api, activate, eventId, message, stale } from '../../services/api'
import { go, open, paths, phaseLabel, root, share, windowMetrics } from '../../services/ui'
import type { Directory, Home } from '../../shared/types'
import { chinaDate, dateStart, day } from '../../shared/inputs'
Page({
  data: {
    /* demo:start */ isPractice: true,
    /* demo:end */ home: null as Home | null,
    loading: true,
    error: '',
    days: 0,
    canCreate: false,
    button: '加入赛事',
    status: '',
    top: 0,
  },
  redirecting: false,
  badLink: false,
  /* demo:start */
  preview: false,
  /* demo:end */
  onLoad(q) {
    /* demo:start */
    this.preview = q.invitePreview === '1'
    /* demo:end */
    if (q.eventId !== undefined) {
      if (!/^[A-Za-z0-9_-]{6,32}$/.test(q.eventId)) this.badLink = true
      else if (q.eventId !== eventId()) {
        activate(q.eventId)
        // 热启动从另一个分享进入时清除原活动页面，防止返回旧表单向新活动提交。
        if (getCurrentPages().length > 1) {
          this.redirecting = true
          root(paths.index)
          return
        }
      }
    }
    const { bottom, width } = windowMetrics()
    this.setData({ top: Math.max(0, bottom - width * 0.166) })
  },
  onShow() {
    this.load()
  },
  async load() {
    if (this.redirecting) return
    if (this.badLink) {
      this.setData({ home: null, error: '活动链接有误，可点下方「加入赛事」输入邀请码', loading: false })
      return
    }
    try {
      this.setData({ error: '', loading: true })
      if (!eventId()) {
        const directory = await api<Directory>('listMine')
        if (directory.events[0]) activate(directory.events[0].eventId)
        else {
          this.setData({
            home: null,
            canCreate: directory.canCreate,
            loading: false,
            button: directory.canCreate ? '创建我的赛事' : '加入赛事',
          })
          return
        }
      }
      const h = await api<Home>('getHome')
      /* demo:start */
      if (this.preview) Object.assign(h, { isOwner: false, me: null, canCreate: false })
      /* demo:end */
      const days = h.eventDate ? Math.ceil((dateStart(h.eventDate) - dateStart(chinaDate())) / day) : 0
      const button =
        h.phase === 'DRAFT'
          ? h.isOwner
            ? '管理参赛名单'
            : '查看比赛规则'
          : h.me
            ? h.phase === 'PAIRED'
              ? h.revealed
                ? '查看我的搭档'
                : '去找我的搭档'
              : h.phase === 'DONE'
                ? '查看比赛结果'
                : '查看我的对手'
            : h.isOwner
              ? '进入赛事管理'
              : '加入赛事'
      this.setData({
        home: h,
        canCreate: h.canCreate,
        days,
        button,
        loading: false,
        status: phaseLabel[h.phase],
      })
    } catch (e) {
      if (!stale(e)) this.setData({ home: null, loading: false, error: message(e) })
    }
  },
  primary() {
    const { home: h, canCreate, error } = this.data
    if (error) {
      this.load()
      return
    }
    if (!h) {
      open(canCreate ? paths.events : paths.join)
      return
    }
    if (h.phase === 'DRAFT') {
      open(h.isOwner ? paths.manage : paths.rules)
      return
    }
    if (!h.me) {
      open(h.isOwner ? paths.manage : paths.join)
      return
    }
    open(h.phase === 'PAIRED' ? (h.revealed ? paths.partner : paths.reveal) : paths.board)
  },
  go,
  onShareAppMessage: share,
})
