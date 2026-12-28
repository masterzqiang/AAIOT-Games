import { api, message, stale, unavailable, unauthorized } from '../../services/api'
import { dateTime, go, open, paths } from '../../services/ui'
import type { Partner } from '../../shared/types'
import { displayName } from '../../shared/inputs'

Page({
  data: {
    p: null as Partner | null,
    loading: true,
    error: '',
    offline: '',
    team: '',
    finished: false,
  },
  timer: 0,
  version: 0,
  fetching: false,
  updated: '',
  onShow() {
    this.load()
    clearInterval(this.timer)
    this.timer = setInterval(() => {
      if (!this.fetching) this.load()
    }, 10000)
  },
  onHide() {
    this.stop()
  },
  onUnload() {
    this.stop()
  },
  stop() {
    this.version++
    clearInterval(this.timer)
    this.fetching = false
  },
  revoke(error: string) {
    this.stop()
    this.setData({ p: null, offline: '', team: '', error, loading: false })
  },
  async load() {
    const version = ++this.version
    this.fetching = true
    try {
      const p = await api<Partner>('getPartner')
      if (version !== this.version) return
      this.updated = dateTime()
      this.setData({
        p,
        loading: false,
        error: '',
        offline: '',
        team: displayName(p.team.teamId, p.team.name),
        finished: p.phase === 'DONE',
      })
    } catch (e) {
      if (version !== this.version || stale(e)) return
      if (unavailable(e) && this.data.p) this.setData({ offline: '连接中断，显示 ' + this.updated + ' 的快照' })
      else if (unauthorized(e)) this.revoke(message(e))
      else this.setData({ p: null, error: message(e), loading: false })
    } finally {
      if (version === this.version) this.fetching = false
    }
  },
  replay() {
    open(paths.reveal + '?replay=1')
  },
  go,
})
