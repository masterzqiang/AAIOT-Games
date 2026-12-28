import { api, message, stale, unauthorized, unavailable } from '../../services/api'
import { Input, Tap, back, toast } from '../../services/ui'
import { positions, shots, visibleLength } from '../../shared/inputs'
import type { Partner } from '../../shared/types'
Page({
  data: {
    p: null as Partner | null,
    loading: true,
    error: '',
    notice: '',
    position: '',
    positions,
    skills: shots.map(v => ({ value: v, on: false })),
    intro: '',
    count: 0,
    saving: false,
    readonly: false,
  },
  dirty: false,
  onShow() {
    return this.load(true)
  },
  clearForm(error: string) {
    this.dirty = false
    this.setData({
      p: null,
      position: '',
      skills: shots.map(value => ({ value, on: false })),
      intro: '',
      count: 0,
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
        p.phase !== 'DONE'
      ) {
        if (this.data.p.mine.version !== p.mine.version)
          this.setData({ notice: '你的偏好有更新。请重新读取已保存的偏好后再编辑。' })
        return
      }
      this.dirty = false
      const tags = p.mine.tags
      this.setData({
        p,
        loading: false,
        error: '',
        notice: '',
        readonly: p.phase === 'DONE',
        intro: p.mine.intro,
        count: visibleLength(p.mine.intro),
        position: tags.find(t => positions.includes(t)) || '',
        skills: shots.map(value => ({ value, on: tags.includes(value) })),
      })
    } catch (e) {
      if (unavailable(e) && this.data.p) this.setData({ notice: message(e) })
      else if (!stale(e)) this.clearForm(message(e))
    }
  },
  positionTap(e: Tap) {
    this.dirty = true
    const v = e.currentTarget.dataset.v
    this.setData({ position: this.data.position === v ? '' : v })
  },
  shotTap(e: Tap) {
    const i = Number(e.currentTarget.dataset.i),
      skills = this.data.skills
    if (!skills[i].on && skills.filter(t => t.on).length === 2) {
      toast('打法最多选两个')
      return
    }
    this.dirty = true
    this.setData({ ['skills[' + i + '].on']: !skills[i].on })
  },
  input(e: Input) {
    this.dirty = true
    this.setData({ intro: e.detail.value, count: visibleLength(e.detail.value), notice: '' })
  },
  async save() {
    if (!this.data.p || this.data.saving || this.data.readonly) return
    if (this.data.count > 60) {
      this.setData({ notice: '留言最多 60 个字' })
      return
    }
    const { position, skills, intro, p } = this.data
    const tags = [position, ...skills.filter(x => x.on).map(x => x.value)].filter(Boolean)
    this.setData({ saving: true })
    try {
      await api('savePreference', { intro: intro.trim(), tags, version: p.mine.version })
      back()
      toast('偏好已保存')
    } catch (e) {
      if (unauthorized(e)) this.clearForm(message(e))
      else this.setData({ saving: false, notice: message(e) })
    }
  },
  back,
})
