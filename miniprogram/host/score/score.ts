import { api, ApiError, message, stale, unauthorized } from '../../services/api'
import { back, Input, Tap, confirm, toast, courtLabel } from '../../services/ui'
import { GameView, present } from '../../services/board'
import type { Board, Change } from '../../shared/types'
import { isScoreValid } from '../../shared/inputs'

Page({
  data: {
    loading: true,
    error: '',
    notice: '',
    saving: false,
    needsCheck: false,
    game: null as GameView | null,
    scores: ['', ''],
    timed: false,
    court: 0,
    courts: ['待通知', '1 号场', '2 号场'],
    reason: '',
    version: 0,
    changedOpponents: false,
  },
  matchId: '',
  onLoad(q) {
    this.matchId = q.id || ''
  },
  onShow() {
    this.load()
  },
  async load() {
    if (this.data.saving) return
    const old = this.data.game,
      warned = this.data.needsCheck
    try {
      const board = await api<Board>('getBoard', { manage: true })
      const game = present(board).games.find(m => m.id === this.matchId)
      if (!game || (!game.canScore && !game.score)) {
        this.setData({ loading: false, error: '暂不能录入该场比赛，请返回核对赛程', game: null })
        return
      }
      const changed = !!old && old.matchVersion !== game.matchVersion
      const replaced = !!old && old.teams.join() !== game.teams.join()
      this.setData({
        loading: false,
        error: '',
        version: board.revision,
        game,
        needsCheck: false,
        changedOpponents: replaced,
        ...(old && !changed
          ? {}
          : {
              scores: game.score ? game.score.map(String) : ['', ''],
              timed: game.timed,
              court: game.court || 0,
              reason: '',
            }),
        notice: changed
          ? replaced
            ? '上游赛果已更正，对手已变化。已清空旧输入，请重新核对。'
            : '已取得最新比分。请先核对，确需更正时填写原因。'
          : warned
            ? '已刷新，未自动重提。请重新核对双方和比分。'
            : '',
      })
    } catch (e) {
      if (stale(e)) return
      if (!old || unauthorized(e)) this.setData({ error: message(e), game: null, loading: false })
      else this.setData({ needsCheck: true, notice: '未提交。' + message(e) })
    }
  },
  input(e: Input) {
    if (this.data.saving || this.data.needsCheck) return
    const value = e.detail.value.replace(/[^0-9]/g, '').slice(0, 2)
    this.setData({ ['scores[' + e.currentTarget.dataset.i + ']']: value, notice: '' })
    return value
  },
  adjust(e: Tap) {
    if (this.data.saving || this.data.needsCheck) return
    const { i, by } = e.currentTarget.dataset,
      v = this.data.scores[Number(i)]
    const n = Math.max(0, Math.min(11, Number(v || 0) + Number(by)))
    this.setData({ ['scores[' + i + ']']: String(n), notice: '' })
  },
  setCourt(e: Tap) {
    if (!this.data.saving && !this.data.needsCheck)
      this.setData({ court: Number(e.currentTarget.dataset.i), notice: '' })
  },
  switchTimed(e: WechatMiniprogram.CustomEvent<{ value: boolean }>) {
    if (!this.data.saving && !this.data.needsCheck) this.setData({ timed: e.detail.value, notice: '' })
  },
  inputReason(e: Input) {
    if (!this.data.saving && !this.data.needsCheck) this.setData({ reason: e.detail.value, notice: '' })
  },
  async submit() {
    const { game: g, scores, timed, court, reason, saving, needsCheck, version } = this.data
    if (!g || saving || needsCheck) return
    const score = scores.map(Number)
    if (scores.some(s => !s) || !isScoreValid(score, timed)) {
      this.setData({
        notice: '未提交。请填写双方终场比分。常规一方 11 分，另一方 0–10 分，限时也不能平局或超过 11 分。',
      })
      return
    }
    if (g.score && !reason.trim()) {
      this.setData({ notice: '未提交。更正前请填写原因。' })
      return
    }
    this.setData({ saving: true, notice: '' })
    const payload = { matchId: g.id, score, timed, court: court || null, matchVersion: g.matchVersion }
    const names = g.sides.map(s => s.id + ' ' + s.title).join(' 对 ')
    const summary = names + '\n' + score.join(' : ') + '　' + courtLabel(court) + (timed ? ' · 限时结束' : '')
    try {
      if (g.score) {
        const data = { ...payload, reason: reason.trim(), expectedVersion: version }
        const preview = await api<{ change: Change; token: string }>('previewCorrection', data)
        const impact = preview.change.impacts.join('\n')
        if (
          !(await confirm(
            '确认更正 ' + g.id + '？',
            '原比分 ' + g.result + '，更正为\n' + summary + '\n' + impact + '\n原因：' + data.reason,
            '确认更正',
          ))
        )
          return
        await api('correctResult', { ...data, token: preview.token })
      } else {
        if (
          !(await confirm(
            '核对 ' + g.id + ' 终场比分',
            summary + '\n胜方　' + g.sides[score[0] > score[1] ? 0 : 1].title,
            '确认提交',
          ))
        )
          return
        await api('setResult', payload)
      }
      back()
      toast(g.score ? '已更正并留存记录' : '终场比分已提交')
    } catch (e) {
      const needsCheck =
        !(e instanceof ApiError) || !['INVALID_SCORE', 'INVALID_INPUT', 'DEPENDENCY_LOCKED'].includes(e.code)
      this.setData({
        notice: '未提交或尚未确认。' + message(e),
        needsCheck,
        ...(unauthorized(e) ? { game: null, error: message(e) } : {}),
      })
    } finally {
      this.setData({ saving: false })
    }
  },
  back,
})
