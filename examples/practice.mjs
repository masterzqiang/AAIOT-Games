import rules from '../.build/tournament.cjs'
const picks = [1, 0, 1]
console.log(rules.shuffle(['01', '02', '03', '04'], () => picks.shift()))

import { environment, ensure } from '../tests/fixture.mjs'
const app = environment()
const board = await app.pair()
const team = board.teams.find(t => t.members.includes('07'))
console.log(team.teamId, team.members)

const code = await app.issue('07')
const preview = ensure(await app.call('guest', 'resolveCode', { code }))
console.log(preview.no, preview.name)
ensure(await app.call('guest', 'claim', { no: preview.no, code }))
console.log(ensure(await app.call('guest', 'getLobby')).mate)
const shown = ensure(await app.call('guest', 'revealMine'))
console.log(shown.mate.no, shown.teamId === team.teamId)

console.log(rules.isScoreValid([8, 7], false), rules.isScoreValid([8, 7], true))
console.log(rules.isScoreValid([8, 8], true))

ensure(await app.step('startGroups'))
const first = { matchId: 'G-A-1', score: [11, 8], timed: false, court: 1, matchVersion: 0 }
ensure(await app.host('setResult', first, 'score_A_01'))
console.log((await app.host('setResult', first, 'score_A_01')).replay)
console.log((await app.host('setResult', { ...first, score: [8, 11] })).code)

ensure(await app.score('G-A-2', [11, 7]))
ensure(await app.score('G-A-3', [11, 9]))
console.table((await app.board()).rankings.A.standings)

console.log(rules.rankGroup({ group: 'A', scores: [[11, 9], [11, 9], [11, 9]] }).state)

const finals = environment()
const before = await finals.play(14)
const sides = b => b.matches.slice(-2).map(m => [m.id, ...m.teams])
console.table(sides(before))
ensure(await finals.correct('SF-1', [11, 7], '核对纸质记录，左右记反'))
console.table(sides(await finals.board()))
ensure(await finals.score('BR', [11, 4]))
console.log((await finals.correct('SF-1', [8, 11])).code)
