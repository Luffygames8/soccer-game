// Accept only the whole, finished group stage of the 2022 World Cup as StatsBomb publishes it.
import assert from 'node:assert/strict'
export function groupStage(data){
  assert.ok(Array.isArray(data),'reference must be a list of matches')
  const group=data.filter(m=>m.competition_stage?.id===10)
  assert.equal(group.length,48,'group stage must hold 48 matches')
  assert.equal(new Set(group.map(m=>m.match_id)).size,48,'repeated match id')
  const opponents=new Map(), pairs=new Set()
  for(const m of group){
    assert.equal(m.competition?.competition_id,43,'not the World Cup')
    assert.equal(m.season?.season_id,106,'not the 2022 season')
    assert.equal(m.match_status,'available','unfinished match')
    assert.ok([m.home_score,m.away_score].every(x=>Number.isSafeInteger(x)&&x>=0),'missing score')
    const h=m.home_team?.home_team_id, a=m.away_team?.away_team_id
    assert.ok(Number.isSafeInteger(h)&&Number.isSafeInteger(a)&&h!==a,'bad teams')
    pairs.add([h,a].sort((x,y)=>x-y).join('-'))
    for(const [x,y] of [[h,a],[a,h]])opponents.set(x,(opponents.get(x)??new Set()).add(y))
  }
  // Eight groups of four: 32 teams, no repeated pairing, and each team's three opponents play each other.
  assert.equal(pairs.size,48,'repeated pairing')
  assert.equal(opponents.size,32,'group stage must hold 32 teams')
  for(const [team,others] of opponents){
    assert.equal(others.size,3,'each team plays three others')
    for(const o of others)for(const p of others)if(o!==p)assert.ok(opponents.get(o).has(p),'pairings do not form groups of four')
  }
  return group
}
