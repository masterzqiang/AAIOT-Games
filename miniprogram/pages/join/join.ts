import { api, claimInvite, eventId, message, stale } from '../../services/api'
import { Input, paths, root } from '../../services/ui'
import type { InvitePreview } from '../../shared/types'

const empty = {
  code: '',
  preview: null as InvitePreview | null,
  checking: false,
  focusCode: false,
  notice: '',
}
Page({
  data: {
    ...empty,
    digits: [0, 1, 2, 3, 4, 5],
    saving: false,
  },
  attempt: 0,
  visible: false,
  disposed: false,
  joined: null as { id: string; path: string } | null,
  onShow() {
    this.visible = true
    this.enterJoined()
  },
  onHide() {
    this.visible = false
    this.attempt++
    this.setData(empty)
  },
  onUnload() {
    this.disposed = true
    this.visible = false
    this.attempt++
  },
  reset() {
    if (this.data.saving) return
    this.attempt++
    this.setData({ ...empty, focusCode: true })
  },
  mine() {
    root(paths.events)
  },
  codeInput(e: Input) {
    if (!this.visible || this.data.checking || this.data.saving || this.data.preview) return this.data.code
    const code = e.detail.value.replace(/[^0-9]/g, '').slice(0, 6)
    this.setData({ code, notice: '' })
    if (code.length === 6) this.resolveCode()
    return code
  },
  focus() {
    if (this.visible && !this.data.checking) this.setData({ focusCode: true })
  },
  blur() {
    this.setData({ focusCode: false })
  },
  async resolveCode() {
    const { code, checking, saving, preview } = this.data
    if (!this.visible || checking || saving || preview) return
    if (code.length !== 6) {
      this.setData({ notice: '请输入完整的 6 位邀请码' })
      return
    }
    const attempt = ++this.attempt
    this.setData({ checking: true, focusCode: false, notice: '' })
    try {
      const match = await api<InvitePreview>('resolveCode', { code })
      // 离开页面、切到后台或重新输入后，旧请求不能再次显示选手资料。
      if (this.attempt === attempt) this.setData({ preview: match, checking: false })
    } catch (e) {
      if (this.attempt === attempt) this.setData({ ...empty, notice: stale(e) ? '' : message(e) })
    }
  },
  async claim() {
    const { code, preview, saving } = this.data
    if (!this.visible || !preview || saving) return
    this.setData({ saving: true })
    try {
      await claimInvite(preview, code, () => !this.disposed)
      if (this.disposed) return
      this.setData({ ...empty, saving: false })
      this.joined = { id: preview.eventId, path: preview.phase === 'PAIRED' ? paths.reveal : paths.board }
      this.enterJoined()
    } catch (e) {
      if (!this.disposed) this.setData({ ...empty, saving: false, notice: stale(e) ? '' : message(e) })
    }
  },
  enterJoined() {
    if (!this.visible || !this.joined) return
    const { id, path } = this.joined
    this.joined = null
    if (eventId() === id) root(path)
  },
})
