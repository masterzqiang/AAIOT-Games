// 把示例中的比分逐场写入规则引擎，在小组赛结束时确认四强。
import { randomInt } from 'node:crypto'
import engine from '../.build/tournament.cjs'
export const pair = players => engine.pair(players, n => randomInt(n))
export const isScoreValid = engine.isScoreValid
export const rankGroup = engine.rankGroup
export function project({ teamIds, results }) {
  if ([...teamIds].sort().join() !== engine.ids.join()) throw new Error('队号无效')
  const game = engine.schedule()
  for (const { id, score, timed } of results) {
    const match = engine.findMatch(game, id)
    engine.setResult(game, { matchId: id, score, timed, matchVersion: match.matchVersion })
    if (!game.confirmed && engine.preview(game)) engine.confirm(game)
  }
  return {
    matches: game.matches.map(({ id, teams }) => ({ id, teams })),
    qualifiers: game.confirmed?.qualifiers ?? null,
    drawEligible: game.confirmed?.drawEligible ?? null,
    placements: game.placements,
    directConsolation: game.placements?.[3] ?? null,
  }
}
