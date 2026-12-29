import * as fc from 'fast-check'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {mkdirSync,writeFileSync} from 'node:fs'
const out='tools/review/reports'
mkdirSync(out,{recursive:true})
const options={numRuns:500,seed:Number(process.env.FC_SEED??20261228)}
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},appType:'custom'})
try {
  const {makeFixtures,table}=await vite.ssrLoadModule('/src/sim/table.ts')
  const fixtureClubs=Array.from('ABCDEFGH')
  const lots=Object.fromEntries(fixtureClubs.map((x,i)=>[x,i]))
  const goal=fc.integer({min:0,max:12})
  fc.assert(fc.property(fc.integer(),fc.integer({min:0,max:14}),
    fc.array(fc.tuple(goal,goal),{minLength:56,maxLength:56}),(seed,cut,scores)=>{
    const fixtures=makeFixtures(seed,1,fixtureClubs)
    assert.equal(fixtures.length,56)
    assert.equal(new Set(fixtures.map(f=>f.home+f.away)).size,56)
    let points=0
    fixtures.forEach((f,i)=>{
      assert.notEqual(f.home,f.away)
      const [h,a]=scores[i]
      f.result={home:{goals:h},away:{goals:a}}
      if(f.round<cut) points+=h===a?2:3
    })
    const rows=table({fixtureClubs,lots,fixtures,season:1},cut)
    for(const r of rows){
      assert.equal(r.played,cut)
      assert.equal(r.won+r.drawn+r.lost,cut)
      assert.equal(r.points,r.won*3+r.drawn)
    }
    assert.equal(rows.reduce((a,r)=>a+r.gd,0),0)
    assert.equal(rows.reduce((a,r)=>a+r.points,0),points)
  }),options)
  console.log('Properties passed',options)
  writeFileSync(out+'/properties.json',JSON.stringify(options))
} finally {await vite.close()}
await import('./images.mjs')
