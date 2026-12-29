// The benchmark's input check, against a made-up tournament of the right shape.
import assert from 'node:assert/strict'
import {groupStage} from './reference.mjs'
const made=[]
for(let g=0;g<8;g++)for(const [i,j] of [[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]])made.push({
  match_id:made.length+1,competition_stage:{id:10},competition:{competition_id:43},season:{season_id:106},
  match_status:'available',home_score:1,away_score:0,
  home_team:{home_team_id:g*4+i},away_team:{away_team_id:g*4+j}})
assert.equal(groupStage(made).length,48)
const bad={
  competition:m=>{m.competition.competition_id=11},
  season:m=>{m.season.season_id=3},
  completion:m=>{m.match_status='scheduled'},
  score:m=>{m.home_score=null},
  'repeated id':m=>{m.match_id=2},
  pairing:m=>{m.away_team.away_team_id=31},
}
for(const [name,spoil] of Object.entries(bad)){
  const copy=structuredClone(made)
  spoil(copy[0])
  assert.throws(()=>groupStage(copy),assert.AssertionError,name+' was accepted')
}
assert.throws(()=>groupStage(made.slice(1)),assert.AssertionError)
console.log('Benchmark input checks passed')
