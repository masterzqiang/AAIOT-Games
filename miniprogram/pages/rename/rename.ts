import { api, ApiError, message, stale, unauthorized, unavailable } from '../../services/api'
import { Input, back, paths, replace, toast } from '../../services/ui'
import { displayName, visibleLength } from '../../shared/inputs'
import type { Partner } from '../../shared/types'
Page({
  data: {
    p: null as Partner | null,
    members: [] as Partner['me'][],
    loading: true,
    error: '',
    name: '',
    count: 0,
    version: 0,
    conflict: '',
    notice: '',
    saving: false,
    locked: false,
  },
  dirty: false,
  onShow() {
    return this.load(true)
  },
  clearForm(error: string) {
    this.dirty = false
    this.setData({
      p: null,
      members: [],
      name: '',
      count: 0,
      version: 0,
      conflict: '',
      notice: '',
      loading: false,
      saving: false,
      error,
    })
  },
  async load(resume: unknown = false) {
    if (this.data.saving) return
    try {
      const p = await api<Partner>('getPartner')
      if (
        resume === true &&
        this.dirty &&
        this.data.p?.me.no === p.me.no &&
        this.data.p.team.teamId === p.team.teamId &&
        p.phase === 'PAIRED'
      ) {
        const conflict =
          this.data.version !== p.team.nameVersion
            ? displayName(p.team.teamId, p.team.name)
            : this.data.conflict
        this.setData({ p, version: p.team.nameVersion, conflict, loading: false, error: '', notice: '' })
        return
      }
      this.dirty = false
      this.setData({
        p,
        loading: false,
        error: '',
        name: p.team.name,
        count: visibleLength(p.team.name),
        version: p.team.nameVersion,
        members: [p.me, p.mate],
        locked: p.phase !== 'PAIRED',
        conflict: '',
        notice: '',
      })
    } catch (e) {
      if (unavailable(e) && this.data.p) this.setData({ notice: message(e) })
      else if (!stale(e)) this.clearForm(message(e))
    }
  },
  input(e: Input) {
    this.dirty = true
    this.setData({ name: e.detail.value, count: visibleLength(e.detail.value.trim()), notice: '' })
  },
  async save() {
    const { saving, name, version, count } = this.data
    if (saving || this.data.locked || !this.data.p) return
    if (!name.trim() || count > 8) {
      this.setData({ notice: '请输入 1 至 8 个可见字符' })
      return
    }
    this.setData({ saving: true, notice: '' })
    try {
      await api('renameTeam', { name, nameVersion: version })
      replace(paths.teams)
      toast('队名已同步')
    } catch (e) {
      if (unauthorized(e)) {
        this.clearForm(message(e))
        return
      }
      if (e instanceof ApiError && e.code === 'STALE_VERSION') {
        this.setData({
          version: e.latestVersion!,
          conflict: e.currentName || displayName(this.data.p!.team.teamId, ''),
          saving: false,
        })
      } else
        this.setData({
          notice: message(e),
          saving: false,
          locked: e instanceof ApiError && e.code === 'LOCKED',
        })
    }
  },
  back,
})
