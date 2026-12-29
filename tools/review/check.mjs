import * as fc from 'fast-check'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {mkdirSync,writeFileSync} from 'node:fs'
const out='tools/review/reports'
mkdirSync(out,{recursive:true})
const options={numRuns:500,seed:Number(process.env.FC_SEED??20261228)}
assert.ok(Number.isSafeInteger(options.seed),'FC_SEED must be a whole number')
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:'custom'})
try {
  const {makeFixtures,table}=await vite.ssrLoadModule('/src/sim/table.ts')
  const fixtureClubs=Array.from('ABCDEFGH')
  // Low scores make level points, goals and wins common, so every tie-break is reached.
  const goal=fc.oneof(fc.integer({min:0,max:2}),fc.integer({min:0,max:12}))
  const lotOrder=fc.shuffledSubarray([0,1,2,3,4,5,6,7],{minLength:8,maxLength:8})
  await fc.assert(fc.property(fc.integer(),fc.integer({min:0,max:14}),lotOrder,
    fc.array(fc.tuple(goal,goal),{minLength:56,maxLength:56}),(seed,cut,order,scores)=>{
    const lots=Object.fromEntries(fixtureClubs.map((x,i)=>[x,order[i]]))
    const fixtures=makeFixtures(seed,1,fixtureClubs)
    assert.equal(fixtures.length,56)
    assert.equal(new Set(fixtures.map(f=>f.home+f.away)).size,56)
    for(let round=0;round<14;round++){
      const playing=fixtures.filter(f=>f.round===round).flatMap(f=>[f.home,f.away])
      assert.deepEqual(playing.sort(),fixtureClubs,'one match per club in round '+round)
    }
    fixtures.forEach((f,i)=>{
      assert.notEqual(f.home,f.away)
      const [h,a]=scores[i]
      f.result={home:{goals:h},away:{goals:a}}
    })
    // An older season's results must not count.
    const old=makeFixtures(seed,0,fixtureClubs).map(f=>({...f,result:{home:{goals:5},away:{goals:0}}}))
    const rows=table({fixtureClubs,lots,fixtures:[...old,...fixtures],season:1},cut)
    // Tally each club separately from the raw fixtures and compare the whole table, in order.
    const expected=fixtureClubs.map(clubId=>{
      const r={clubId,played:0,won:0,drawn:0,lost:0,gf:0,ga:0,gd:0,points:0,form:[]}
      for(const f of fixtures){
        if(f.round>=cut||(f.home!==clubId&&f.away!==clubId))continue
        const home=f.home===clubId
        const gf=(home?f.result.home:f.result.away).goals, ga=(home?f.result.away:f.result.home).goals
        const mark=gf>ga?'W':gf<ga?'L':'D'
        r.played++; r.gf+=gf; r.ga+=ga; r.gd+=gf-ga; r.form.push(mark)
        r[{W:'won',D:'drawn',L:'lost'}[mark]]++
        r.points+={W:3,D:1,L:0}[mark]
      }
      return r
    }).sort((a,b)=>b.points-a.points||b.gd-a.gd||b.gf-a.gf||b.won-a.won||lots[a.clubId]-lots[b.clubId])
    assert.deepEqual(rows,expected)
  }),options)
  console.log('Properties passed',options)
  writeFileSync(out+'/properties.json',JSON.stringify(options))
} finally {await vite.close()}
await import('./images.mjs')
await import('./inputs.mjs')
