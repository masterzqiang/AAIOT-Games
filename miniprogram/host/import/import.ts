import { api, message, stale } from '../../services/api'
import type { Host, RosterPreview, RosterRow } from '../../shared/types'
import { parseRoster, previewRoster } from '../../shared/inputs'
import { back, confirm, Input, Tap, toast, ChangeEvent } from '../../services/ui'
/* demo:start */
import { practice } from '../../services/runtime'
/* demo:end */
Page({
  data: {
    loading: true,
    error: '',
    notice: '',
    raw: '',
    preview: previewRoster([]),
    version: 0,
    edit: false,
    saving: false,
    options: ['男', '女'],
    dirty: false,
  },
  onLoad() {
    this.load()
  },
  async load() {
    try {
      const h = await api<Host>('getHost')
      if (h.phase !== 'DRAFT') {
        this.setData({ loading: false, error: '名单已经锁定，请返回赛事管理' })
        return
      }
      this.setData({
        preview: h.roster,
        version: h.rosterVersion,
        loading: false,
        error: '',
        edit: h.roster.count > 0,
      })
    } catch (e) {
      if (!stale(e)) this.setData({ error: message(e), loading: false })
    }
  },
  update(rows: RosterRow[]) {
    const preview = previewRoster(rows)
    // 在输入中保留原始空格和光标位置，保存与锁定时仍以服务端规范化结果为准。
    preview.rows.forEach((r, i) => {
      r.name = rows[i].name
    })
    this.setData({ preview, notice: '', dirty: true })
  },
  paste(e: Input) {
    this.setData({ raw: e.detail.value })
    this.update(parseRoster(e.detail.value))
  },
  /* demo:start */
  sample() {
    const raw = '姓名\t性别\n' + practice.roster
    this.setData({ raw, edit: true })
    this.update(parseRoster(raw))
  },
  /* demo:end */
  async repaste() {
    if (this.data.dirty && !(await confirm('重新粘贴？', '未保存的逐行编辑将被放弃。', '重贴'))) return
    this.setData({ raw: '', edit: false, notice: '', preview: previewRoster([]) })
  },
  edit() {
    this.setData({ edit: true })
  },
  editName(e: Input) {
    const rows = this.data.preview.rows.slice()
    const i = Number(e.currentTarget.dataset.i)
    rows[i] = { ...rows[i], name: e.detail.value }
    this.update(rows)
  },
  sex(e: ChangeEvent) {
    const i = Number(e.currentTarget.dataset.i)
    const rows = this.data.preview.rows.slice()
    rows[i] = { ...rows[i], sex: this.data.options[Number(e.detail.value)] }
    this.update(rows)
  },
  add() {
    const rows = this.data.preview.rows
    if (rows.length >= 100) {
      toast('草稿最多 100 人')
      return
    }
    this.setData({ edit: true })
    this.update([...rows, { line: rows.reduce((n, r) => Math.max(n, r.line), 0) + 1, name: '', sex: '' }])
  },
  remove(e: Tap) {
    const i = Number(e.currentTarget.dataset.i)
    this.update(this.data.preview.rows.filter((_, j) => j !== i))
  },
  dropExtra(e: Tap) {
    const rows = this.data.preview.rows.slice(),
      i = Number(e.currentTarget.dataset.i)
    rows[i] = { ...rows[i], extra: '' }
    this.update(rows)
  },
  async save() {
    if (this.data.saving) return
    this.setData({ saving: true, notice: '' })
    const { preview, version } = this.data
    const rows = preview.rows.map(r => ({ line: r.line, name: r.name, sex: r.sex, extra: r.extra || '' }))
    try {
      const pre = await api<RosterPreview>('previewRoster', { rows })
      if (pre.valid !== preview.valid) {
        this.setData({ preview: pre, notice: '校验结果已变化，请重新核对', edit: true, saving: false })
        return
      }
      await api('saveRoster', { rows, rosterVersion: version })
      back()
      toast(pre.valid ? '名单已保存，核对后再配对' : '草稿已保存')
    } catch (e) {
      this.setData({ saving: false, notice: message(e) })
    }
  },
  async leave() {
    if (!this.data.dirty || (await confirm('离开名单？', '未保存的修改将丢失。', '离开'))) back()
  },
})
