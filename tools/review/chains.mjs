// Random runs of manager commands. After every command the career must still be one a reload accepts, with its
// money, squads and past intact. Replay a failure exactly with the seed and path it prints:
//   FC_SEED=… FC_PATH=… node tools/review/chains.mjs
import * as fc from 'fast-check'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {mkdirSync,writeFileSync} from 'node:fs'
const out='tools/review/reports'
mkdirSync(out,{recursive:true})
const seed=Number(process.env.FC_SEED??20261229), path=process.env.FC_PATH
const numRuns=Number(process.env.FC_RUNS??40)
assert.ok(Number.isSafeInteger(seed),'FC_SEED must be a whole number')
assert.ok(Number.isSafeInteger(numRuns)&&numRuns>0,'FC_RUNS must be a positive whole number')
const vite=await createServer({configFile:false,logLevel:'error',server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom'})
const load=file=>vite.ssrLoadModule(file)
try{
  const {createCareer,dispatch}=await load('/src/sim/commands.ts')
  const {parseSave,serialize}=await load('/src/sim/save.ts')
  const {pendingDecisions}=await load('/src/sim/decisions.ts')
  const {members}=await load('/src/sim/squad.ts')
  const {FORMATIONS,FAMILIES,ROLES,SENIOR_MAX,ACADEMY_PLACES}=await load('/src/sim/rules.ts')
  const {REGIONS}=await load('/src/sim/data.ts')
  const {playSeason,fullSeasonEnd}=await load('/tests/helpers.ts')
  // Careers to start from: new ones, and one with a season behind it so the season's end is within reach.
  const fresh=[1,2,3].map(n=>createCareer(n))
  const starts=[...fresh,playSeason(fresh[0]),fullSeasonEnd(playSeason(fresh[1]))].map(serialize)

  const at=(list,n)=>list[n%list.length]
  const people=(s,group)=>{
    const all=Object.values(s.people), me=s.userClub
    const found={
      senior:()=>all.filter(p=>p.clubId===me&&p.squad==='senior'),
      academy:()=>all.filter(p=>p.clubId===me&&p.squad==='academy'),
      trial:()=>all.filter(p=>p.squad==='pool'||p.squad==='free'),
      known:()=>all.filter(p=>s.dossiers[p.id]&&p.clubId!==me),
      rival:()=>all.filter(p=>p.clubId&&p.clubId!==me),
      any:()=>all,
    }[group]()
    return found.length?found:all
  }
  // Numbers pick from whatever exists when the command is sent, so shrinking keeps a chain meaningful.
  const n=fc.nat(9999)
  const who=(...groups)=>fc.record({group:fc.constantFrom(...groups),n}).map(x=>s=>at(people(s,x.group),x.n).id)
  const odd=[0,-1,-100_000,0.5,Number.NaN,Number.POSITIVE_INFINITY,Number.MAX_SAFE_INTEGER]
  const money=max=>fc.oneof({weight:6,arbitrary:fc.integer({min:1,max})},{weight:1,arbitrary:fc.constantFrom(...odd)})
  const command=(type,fields={})=>fc.record(fields).map(f=>s=>{
    const c={type}
    for(const [k,v] of Object.entries(f)){
      const x=typeof v==='function'?v(s):v
      if(x!==undefined)c[k]=x
    }
    return c
  })
  const from=(list)=>n.map(i=>s=>at(list(s),i))
  const scout=from(s=>s.scouts.map(x=>x.id))
  const bidOf=from(s=>{const b=s.bids.filter(x=>x.seller===s.userClub);return b.length?b.map(x=>x.id):['none']})
  const talk=from(s=>{const d=s.stories.filter(x=>x.decision);return d.length?d.map(x=>x.id):['none']})
  const step=fc.oneof(
    // Half the presses of Play first answer what is waiting, or few chains would ever reach a season's end.
    {weight:14,arbitrary:fc.constantFrom('settle','play','play').map(k=>k==='settle'?()=>'settle':()=>({type:'play'}))},
    {weight:3,arbitrary:command('endSeason',{letContractsLapse:fc.boolean()})},
    {weight:2,arbitrary:command('advance')},
    {weight:2,arbitrary:command('declineOffers')},
    {weight:3,arbitrary:command('answerBid',{bidId:bidOf,answer:fc.constantFrom('accept','decline','counter'),counter:money(2e9)})},
    {weight:3,arbitrary:command('decide',{storyId:talk,choice:from(s=>s.stories.flatMap(x=>x.decision?.options.map(o=>o.id)??[]).concat('staff'))})},
    {weight:3,arbitrary:command('scout',{scoutId:scout,personId:fc.constant(null),region:fc.constantFrom(...REGIONS)})},
    {weight:2,arbitrary:command('scout',{scoutId:scout,personId:who('trial','rival','any'),region:fc.constant(null)})},
    {weight:2,arbitrary:n.map(i=>s=>{const f=at(s.finds?.length?s.finds:[{id:'none',personIds:['none']}],i);return {type:'followUp',findId:f.id,personId:at(f.personIds,i)}})},
    {weight:1,arbitrary:command('shortlist',{personId:who('known','any')})},
    {weight:1,arbitrary:command('pauseReports',{value:fc.boolean()})},
    {weight:5,arbitrary:command('signTrial',{personId:who('trial','known','any'),to:fc.constantFrom('senior','academy'),wage:fc.option(money(3e6),{nil:undefined})})},
    {weight:5,arbitrary:command('bid',{personId:who('rival','known','any'),fee:money(4e9),wage:fc.option(money(6e6),{nil:undefined})})},
    {weight:3,arbitrary:command('promote',{personId:who('academy','any')})},
    {weight:3,arbitrary:command('release',{personId:who('senior','academy','any')})},
    {weight:3,arbitrary:command('renew',{personId:who('senior','any')})},
    {weight:1,arbitrary:command('register',{personId:who('senior','any')})},
    {weight:2,arbitrary:command('promise',{personId:who('senior','any')})},
    {weight:2,arbitrary:command('focus',{personId:who('senior','academy','any'),focus:fc.constantFrom(null,...FAMILIES)})},
    {weight:2,arbitrary:command('retrain',{personId:who('senior','academy','any'),role:fc.constantFrom(null,...ROLES)})},
    {weight:1,arbitrary:command('staffPlan',{personId:who('senior','academy','any')})},
    {weight:2,arbitrary:command('project',{kind:fc.constantFrom('desk','coaching'),region:fc.option(fc.constantFrom(...REGIONS),{nil:undefined})})},
    {weight:2,arbitrary:fc.array(who('academy','senior','any'),{maxLength:3}).map(ids=>s=>({type:'coach',personIds:ids.map(f=>f(s))}))},
    {weight:2,arbitrary:command('tactics',{formation:fc.constantFrom(...Object.keys(FORMATIONS),'none'),approach:fc.constantFrom('balanced','attack','defend')})},
    {weight:1,arbitrary:command('autoLineup')},
    {weight:2,arbitrary:fc.array(fc.option(who('senior'),{freq:8}),{minLength:11,maxLength:11}).map(ids=>s=>({type:'lineup',xi:ids.map(f=>f&&f(s))}))},
    {weight:2,arbitrary:command('delegate',{key:fc.constantFrom('lineup','interviews','contracts','training','squad','offers','coaching'),value:fc.boolean()})},
    {weight:1,arbitrary:command('nominate',{personId:who('any')})},
  )

  /** What each club opened with: its cash less everything ever posted to it. No command may change this. */
  const opening=s=>Object.fromEntries(Object.values(s.clubs).map(c=>[c.id,
    s.txns.reduce((t,x)=>x.clubId===c.id?t-x.amount:t,c.cash-(s.ledgerCarry[c.id]??0))]))
  function sound(s,before,first){
    assert.deepEqual(opening(s),first,'cash does not match the ledger')
    // A paid transfer is one debit and one credit of the same fee.
    for(const b of s.bids){
      const fee=s.txns.filter(t=>t.key==='fee:'+b.id), sale=s.txns.filter(t=>t.key==='sale:'+b.id)
      assert.ok(fee.length<=1&&sale.length===fee.length,'fee and sale rows for '+b.id)
      if(fee.length)assert.deepEqual([fee[0].amount,fee[0].clubId,sale[0].amount,sale[0].clubId],[-b.fee,b.buyer,b.fee,b.seller],'fee not conserved for '+b.id)
      else if(b.status==='completed'&&b.fee)assert.ok(s.done['txn:fee:'+b.id],'completed without payment '+b.id)
    }
    for(const c of s.fixtureClubs){
      const places=members(s,c,'senior').filter(p=>!p.temporary).length
      const was=members(before,c,'senior').filter(p=>!p.temporary).length
      assert.ok(places<=Math.max(SENIOR_MAX,was),c+' has '+places+' seniors')
      assert.ok(members(s,c,'academy').length<=ACADEMY_PLACES,c+' academy over its places')
    }
    // What has happened stays happened.
    assert.ok(s.day>=before.day&&s.season>=before.season,'time ran backwards')
    assert.deepEqual(s.history.slice(0,before.history.length),before.history,'past seasons changed')
    assert.deepEqual(s.inductions.slice(0,before.inductions.length),before.inductions,'an induction changed')
    const now=new Map(s.awards.map(a=>[a.id,a]))
    for(const a of before.awards)assert.deepEqual(now.get(a.id),a,'a published award changed')
    for(const f of before.fixtures)if(f.season===s.season&&f.result){
      assert.deepEqual(s.fixtures.find(x=>x.id===f.id)?.result,f.result,'a played result changed')
    }
  }

  const seen={sent:0,refused:0,seasons:0,types:{}}
  // Shrinking moves only from one failing chain to a smaller one, so the last failure is the smallest.
  let trail=[], smallest=null
  const property=fc.property(fc.nat(starts.length-1),fc.array(step,{minLength:10,maxLength:45,size:'max'}),(start,steps)=>{
   // Shrinking stops after this long; the first search never does.
   if(smallest&&Date.now()>smallest.until)return
   trail=[]
   try{
    let s=parseSave(starts[start])
    const first=opening(s)
    const send=c=>{
      trail.push(JSON.stringify(c))
      const text=serialize(s)
      const next=dispatch(s,c)
      seen.sent++
      assert.equal(serialize(s),text,c.type+' changed the state it was given')
      // The same command after a reload has the same outcome.
      const again=dispatch(parseSave(text),c)
      assert.equal(again.error,next.error,c.type+' answered differently after a reload')
      const after=serialize(next.state)
      assert.equal(serialize(again.state),after,c.type+' played differently after a reload')
      if(next.error){
        seen.refused++
        assert.ok(typeof next.error==='string')
        assert.equal(after,text,'refused '+c.type+' changed the career')
        return
      }
      assert.equal(next.state.rev,s.rev+1,'revision')
      // A second tap, drawn from the screen before, does nothing.
      assert.equal(dispatch(next.state,c,s.rev).state,next.state,'a stale '+c.type+' was acted on')
      assert.equal(serialize(parseSave(after)),after,'a reload changed the career after '+c.type)
      sound(next.state,s,first)
      seen.types[c.type]=(seen.types[c.type]??0)+1
      if(next.state.season>s.season)seen.seasons++
      s=next.state
    }
    for(const make of steps){
      const c=make(s)
      if(c!=='settle'){send(c);continue}
      if(pendingDecisions(s).some(d=>d.kind==='offer'))send({type:'declineOffers'})
      for(const d of pendingDecisions(s))send({type:'decide',storyId:d.id,choice:'staff'})
      send({type:'play'})
    }
   }catch(e){smallest={until:smallest?.until??Date.now()+90_000,start,commands:trail,error:String(e?.stack??e)};throw e}
  })
  const started=Date.now()
  let failure=null
  try{await fc.assert(property,{seed,path,numRuns})}catch(e){failure=String(e?.message??e)}
  const replay=failure&&/path: "([^"]+)"/.exec(failure)?.[1]
  const report={seed,runs:numRuns,failed:!!failure,seconds:Math.round((Date.now()-started)/1000),...seen,
    ...(failure?{path:replay,...(smallest??{error:failure})}:{})}
  writeFileSync(out+'/chains.json',JSON.stringify(report,null,2))
  console.log(report)
  if(failure){
    console.error(`Replay: FC_SEED=${seed} FC_PATH=${replay} node tools/review/chains.mjs`)
    process.exitCode=1
  }
}finally{await vite.close()}
