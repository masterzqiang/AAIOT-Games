// 用同一份赛果检查六种人员构成、并列排名和不同录分顺序。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as api from '../tests/engine-adapter.mjs'
const load=n=>JSON.parse(readFileSync(new URL('../examples/data/'+n+'.json',import.meta.url),'utf8'))
const fixture=load('tournament'),demo=load('demo')
const teamIds=Object.keys(fixture.teams).sort(),nos=demo.players.map(p=>p.no).sort()
const expected=fixture.expected
const copy=x=>structuredClone(x)
for(const males of [14,13,12,9,24,0]){
  const people=nos.map((no,i)=>({no,sex:i<males?'M':'F'}))
  const sex=Object.fromEntries(people.map(p=>[p.no,p.sex]))
  for(let i=0;i<20;i++){
    const teams=await api.pair(copy(people))
    assert.ok(Array.isArray(teams))
    assert.deepEqual(teams.map(t=>t.teamId).sort(),teamIds,'队号不完整')
    assert.ok(teams.every(t=>Array.isArray(t.members)&&t.members.length===2),'每队应为两人')
    assert.deepEqual(teams.flatMap(t=>t.members).sort(),nos,'重复分配或遗漏了选手')
    assert.equal(teams.filter(t=>sex[t.members[0]]!==sex[t.members[1]]).length,Math.min(males,24-males),'混双未最大化')
  }
}
console.log('通过 · 6 种人数构成，120 次配对结构校验。随机分布与事务幂等性需另测。')
for(const c of fixture.scoreCases)assert.equal(await api.isScoreValid(copy(c.score),c.timed),c.valid,JSON.stringify(c.score))
for(const c of fixture.groupCases){
  const r=await api.rankGroup({group:'A',scores:copy(c.scores),decision:copy(c.decision??null)})
  assert.deepEqual({state:r.state,order:r.order},c.expected,c.id)
}
console.log('通过 · 比分与并列裁决案例')
const results=fixture.matches.map(m=>({id:m.id,score:m.score,timed:false}))
const project=items=>api.project({teamIds:[...teamIds],results:copy(items)})
const a=await project(results.slice(0,11))
assert.equal(a.qualifiers,null,'未完赛不能锁定整份四强名单')
assert.equal(a.drawEligible,null,'未完赛不能宣告抽签资格')
const b=await project(results.slice(0,12))
assert.deepEqual(b.qualifiers,expected.qualifiers)
assert.deepEqual([...b.drawEligible].sort(),[...expected.drawEligible].sort())
assert.equal(b.placements,null)
const requireMatch=(board,id)=>{
  const x=board.matches.find(m=>m.id===id)
  assert.ok(x,id+' 对阵缺失')
  return x.teams
}
for(const id of ['SF-1','SF-2'])assert.deepEqual(requireMatch(b,id),fixture.matches.find(m=>m.id===id).teams)
const c=await project(results.slice(0,14))
for(const id of ['F','BR'])assert.deepEqual(requireMatch(c,id),fixture.matches.find(m=>m.id===id).teams)
assert.equal(c.placements,null)
for(const order of [results,[...results.slice(0,12)].reverse().concat(results.slice(12,14).reverse(),results.slice(14).reverse())]){
  const board=await project(order)
  assert.equal(board.matches.length,16)
  for(const m of fixture.matches)assert.deepEqual(requireMatch(board,m.id),m.teams,m.id)
  assert.deepEqual(board.qualifiers,expected.qualifiers)
  assert.deepEqual(board.placements,expected.placements)
  assert.equal(board.directConsolation,expected.directConsolation)
  assert.deepEqual([...board.drawEligible].sort(),[...expected.drawEligible].sort())
}
console.log('通过 · 11/12/14/16 场快照、组内乱序录分、半决赛及名次赛逆序录入、前四和线下抽签资格。')
