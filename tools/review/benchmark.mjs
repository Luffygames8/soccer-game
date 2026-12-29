// Research only. Never change gameplay parameters or store match records.
import {createServer} from 'vite'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const source='https://raw.githubusercontent.com/hudl/open-data/4b73468fc5b0f1950f9f66fada70ad3a4f9327cb/data/matches/43/106.json'
const data=process.argv[2]?JSON.parse(readFileSync(process.argv[2],'utf8')):
  await fetch(source,{signal:AbortSignal.timeout(30000)}).then(r=>{
    if(!r.ok)throw Error('StatsBomb download failed '+r.status)
    return r.json()
  })
const group=data.filter(m=>m.competition_stage.id===10)
assert.equal(group.length,48)
assert.equal(new Set(group.map(m=>m.match_id)).size,48)
function metrics(scores){
  let goals=0,draws=0,blank=0
  for(const [h,a] of scores){
    assert.ok([h,a].every(x=>Number.isSafeInteger(x)&&x>=0))
    goals+=h+a
    draws+=Number(h===a)
    blank+=Number(h+a===0)
  }
  return {matches:scores.length,goalsPerMatch:goals/scores.length,drawRate:draws/scores.length,nilNilRate:blank/scores.length}
}
const reference=metrics(group.map(m=>[m.home_score,m.away_score]))
const v=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:'custom'})
try{
  const {createCareer,playSeason}=await v.ssrLoadModule('/tests/helpers.ts')
  const matches=[]
  for(let seed=1;seed<=10;seed++){
    const s=playSeason(createCareer(seed))
    const fixtures=s.fixtures.filter(f=>f.season===s.season&&f.result)
    assert.equal(fixtures.length,56)
    for(const {result:r} of fixtures)matches.push([r.home.goals,r.away.goals])
  }
  const simulation=metrics(matches)
  const delta=Object.fromEntries(['goalsPerMatch','drawRate','nilNilRate'].map(k=>[k,simulation[k]-reference[k]]))
  const report={source:process.argv[2]?'local file supplied by the runner':source,credit:'StatsBomb Open Data, 2022 World Cup group stage',note:'Private research only. Tournament and fictional league populations differ. No tuning thresholds.',reference,simulation,delta}
  console.log(report)
  mkdirSync('tools/review/reports',{recursive:true})
  writeFileSync('tools/review/reports/benchmark.json',JSON.stringify(report,null,2))
}finally{await v.close()}
