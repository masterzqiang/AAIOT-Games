import { cards, categories } from './catalog'
import { filmFor } from './films'

// 卡背按动作分三行速记，正面始终直接使用技能卡中的规则原文。
const notes: Record<string, string[]> = {
  '01': ['整回合换用乒乓球拍', '第一拍必须自己接', '之后搭档可以补位'],
  '02': ['换到平时不拿拍的手', '左撇子换右手', '打完这回合才能换回来'],
  '03': ['双手握同一支拍的拍柄', '每次击球都得双手握', '单手击球就输掉本回合'],
  '04': ['一人去场外当解说', '搭档独守单打宽度', '出牌方仍守双打全场'],
  '05': ['出牌方指定对方谁先接', '两人必须轮流回球', '同一人连打两拍就输掉本回合'],
  '06': ['出牌方给对方分左右半场', '击球点越过中线延长线就输', '线上球两人都能接'],
  '07': ['纸杯里放一只羽毛球', '空手托杯底，不能捏杯壁', '杯或球掉落就输掉本回合'],
  '08': ['每次击球时腾出空手', '在肩旁比打电话的手势', '同时说「好的老师」'],
  '09': ['每次回球都要一问一答', '击球人喊「能过吗？」', '搭档马上接「再改！」'],
  '10': ['把球拍当锅铲', '等球落到腰部以下再向上托', '不能在高处拦截'],
  '11': ['出牌方指定己方左或右半场', '回球落地限指定区，中线算进', '出牌方接起就继续打'],
  '12': ['持拍侧腋下夹一张折好的纸', '夹着纸接球，掉纸就输本回合', '等停球再捡纸'],
}

const papers: Record<string, string> = { 装备: 'blue', 配合: 'mint', 演技: 'rose', 特训: 'lilac' }
const tapes = ['check', 'candy', 'stripe', 'green', 'sun', 'lattice']

export const types = ['全部', ...categories.map(c => c.name)]
export const tabs = types.map(name => ({ name, paper: papers[name] || 'ivory' }))
export const deck = cards.map((c, index) => ({
  ...c,
  paper: papers[c.category],
  tape: tapes[index % tapes.length],
  notes: notes[c.number],
  film: filmFor(c.number),
}))

export function quietDevice() {
  const level = wx.getDeviceInfo().benchmarkLevel
  return level > 0 && level < 8
}

export type Finger = { x: number; y: number; time: number }

// 轻快短划或有意拖动都能翻页。斜向、纵向和抖动留给原生滚动。
export function swipe(start: Finger, end: WechatMiniprogram.TouchDetail, time: number) {
  const dx = end.clientX - start.x
  const dy = end.clientY - start.y
  const min = time - start.time < 230 ? 30 : 48
  return Math.abs(dx) >= min && Math.abs(dx) > Math.abs(dy) * 1.4 ? (dx < 0 ? 1 : -1) : 0
}
