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
const KINDS=['play','advance','endSeason','declineOffers','answerBid','decide','scout','followUp','shortlist','pauseReports','signTrial','bid','promote','release','renew',
  'register','promise','focus','retrain','staffPlan','project','coach','tactics','autoLineup','lineup','delegate','nominate',
  'plan','captain','recall','pass','reopen']
const load=file=>vite.ssrLoadModule(file)
try{
  const {createCareer,dispatch}=await load('/src/sim/commands.ts')
  const {parseSave,serialize}=await load('/src/sim/save.ts')
  const {pendingDecisions}=await load('/src/sim/decisions.ts')
  const {members}=await load('/src/sim/squad.ts')
  const {FORMATIONS,FAMILIES,ROLES,SENIOR_MAX,ACADEMY_PLACES}=await load('/src/sim/rules.ts')
  const {bidWage,promoteError,sellerFloor}=await load('/src/sim/market.ts')
  const {REGIONS}=await load('/src/sim/data.ts')
  const {playSeason,fullSeason,playMatch,settle,must}=await load('/tests/helpers.ts')
  // Careers to start from: new ones, one at a season's end, and others that hold what the rarer
  // commands need: a coaching project, a search to follow up, match-day cover to register, and retired players to nominate.
  const fresh=[1,2,3].map(n=>createCareer(n))
  const searched=()=>{
    let s=must(fresh[0],{type:'project',kind:'desk',region:REGIONS[1]})
    s=must(s,{type:'scout',scoutId:s.scouts[0].id,personId:null,region:REGIONS[1]})
    for(let i=0;i<9&&!s.finds?.length;i++)s=must(settle(s),{type:'advance'})
    assert.ok(s.finds?.length,'no search to follow up')
    return s
  }
  const covered=()=>{
    let s=fresh[0]
    for(const p of members(s,s.userClub,'academy'))if(!promoteError(s,p))s=must(s,{type:'promote',personId:p.id})
    s=structuredClone(s)
    // Every keeper hurt with the squad full: the staff bring one in for the match.
    for(const p of members(s,s.userClub,'senior')){
      p.contract={wage:p.contract.wage,until:2}
      if(p.role==='GK')p.injuredUntil=60
    }
    s=playMatch(s)
    assert.ok(members(s,s.userClub,'senior').some(p=>p.temporary),'no match-day cover')
    const spare=members(s,s.userClub,'senior').find(p=>!p.temporary&&p.role!=='GK'&&!dispatch(s,{type:'release',personId:p.id}).error)
    return must(s,{type:'release',personId:spare.id})
  }
  const later=()=>{
    let s=fresh[2]
    const old=()=>Object.values(s.people).some(p=>p.squad==='retired'&&!dispatch(s,{type:'nominate',personId:p.id}).error)
    for(let i=0;i<10&&!old();i++)s=fullSeason(s)
    assert.ok(old(),'nobody to nominate')
    return s
  }
  const coached=must(fresh[1],{type:'project',kind:'coaching'})
  const starts=[...fresh.slice(1),playSeason(fresh[0]),fullSeason(coached),coached,searched(),covered(),covered(),later()].map(serialize)

  const at=(list,n)=>list[n%list.length]
  const people=(s,group)=>{
    const all=Object.values(s.people), me=s.userClub
    const found={
      senior:()=>all.filter(p=>p.clubId===me&&p.squad==='senior'),
      academy:()=>all.filter(p=>p.clubId===me&&p.squad==='academy'),
      trial:()=>all.filter(p=>p.squad==='pool'||p.squad==='free'),
      known:()=>all.filter(p=>s.dossiers[p.id]&&p.clubId!==me),
      rival:()=>all.filter(p=>p.clubId&&p.clubId!==me),
      cover:()=>all.filter(p=>p.clubId===me&&p.temporary),
      retired:()=>all.filter(p=>p.squad==='retired'),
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
    // Rules 12: watches, calling a scout home, and passing on a player or taking them up again.
    {weight:3,arbitrary:command('scout',{scoutId:scout,personId:who('trial','rival','known'),region:fc.constant(null),watch:fc.constant(true)})},
    {weight:2,arbitrary:command('recall',{scoutId:scout})},
    {weight:2,arbitrary:command('pass',{personId:who('known','known','any')})},
    {weight:2,arbitrary:command('reopen',{personId:from(s=>{const d=Object.values(s.dossiers).filter(x=>x.passed!==undefined);return d.length?d.map(x=>x.personId):['none']})})},
    // Match orders and the armband.
    {weight:2,arbitrary:command('plan',{when:fc.constantFrom('behind','ahead'),approach:fc.constantFrom(null,'balanced','attack','defend')})},
    {weight:3,arbitrary:command('captain',{personId:who('senior','senior','any')})},
    {weight:4,arbitrary:n.map(i=>s=>{const f=at(s.finds?.length?s.finds:[{id:'none',personIds:['none']}],i);return {type:'followUp',findId:f.id,personId:at(f.personIds,i)}})},
    {weight:1,arbitrary:command('shortlist',{personId:who('known','any')})},
    {weight:1,arbitrary:command('pauseReports',{value:fc.boolean()})},
    {weight:5,arbitrary:command('signTrial',{personId:who('trial','known','any'),to:fc.constantFrom('senior','academy'),wage:fc.option(money(3e6),{nil:undefined})})},
    {weight:5,arbitrary:command('bid',{personId:who('rival','known','any'),fee:money(4e9),wage:fc.option(money(6e6),{nil:undefined})})},
    {weight:3,arbitrary:command('promote',{personId:who('academy','any')})},
    {weight:3,arbitrary:command('release',{personId:who('senior','academy','any')})},
    {weight:3,arbitrary:command('renew',{personId:who('senior','any')})},
    {weight:5,arbitrary:command('register',{personId:who('cover','cover','senior')})},
    {weight:2,arbitrary:command('promise',{personId:who('senior','any')})},
    {weight:2,arbitrary:command('focus',{personId:who('senior','academy','any'),focus:fc.constantFrom(null,...FAMILIES)})},
    {weight:2,arbitrary:command('retrain',{personId:who('senior','academy','any'),role:fc.constantFrom(null,...ROLES)})},
    {weight:1,arbitrary:command('staffPlan',{personId:who('senior','academy','any')})},
    {weight:2,arbitrary:command('project',{kind:fc.constantFrom('desk','coaching'),region:fc.option(fc.constantFrom(...REGIONS),{nil:undefined})})},
    {weight:5,arbitrary:fc.array(who('academy','academy','academy','senior'),{maxLength:3}).map(ids=>s=>({type:'coach',personIds:ids.map(f=>f(s))}))},
    {weight:2,arbitrary:command('tactics',{formation:fc.constantFrom(...Object.keys(FORMATIONS),'none'),approach:fc.constantFrom('balanced','attack','defend')})},
    {weight:1,arbitrary:command('autoLineup')},
    {weight:2,arbitrary:fc.array(fc.option(who('senior'),{freq:8}),{minLength:11,maxLength:11}).map(ids=>s=>({type:'lineup',xi:ids.map(f=>f&&f(s))}))},
    {weight:2,arbitrary:command('delegate',{key:fc.constantFrom('lineup','interviews','contracts','training','squad','offers','coaching','scouting'),value:fc.boolean()})},
    {weight:5,arbitrary:command('nominate',{personId:who('retired','retired','any')})},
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
  /** A career played command by command, each one checked. */
  function career(text){
    let s=parseSave(text)
    const first=opening(s)
    const send=c=>{
      // JSON alone would print NaN and Infinity as null.
      trail.push(JSON.stringify(c,(_,v)=>typeof v==='number'&&!Number.isFinite(v)?String(v):v))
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
    return {send,now:()=>s}
  }
  const property=fc.property(fc.nat(starts.length-1),fc.array(step,{minLength:10,maxLength:45,size:'max'}),(start,steps)=>{
    // Shrinking stops after this long; the first search never does.
    if(smallest&&Date.now()>smallest.until)return
    trail=[]
    try{
      const {send,now}=career(starts[start])
      for(const make of steps){
        const c=make(now())
        if(c!=='settle'){send(c);continue}
        if(pendingDecisions(now()).some(d=>d.kind==='offer'))send({type:'declineOffers'})
        for(const d of pendingDecisions(now()))send({type:'decide',storyId:d.id,choice:'staff'})
        send({type:'play'})
      }
    }catch(e){smallest={until:smallest?.until??Date.now()+90_000,start,commands:trail,error:String(e?.stack??e)};throw e}
  })
  /** Commands that chance seldom gets accepted: each is sent once where it can succeed, under the same checks. */
  function rare(){
    const once=(text,options)=>{
      const {send,now}=career(text)
      const c=options(now()).find(c=>!dispatch(now(),c).error)
      if(c)send(c)
    }
    const each=(s,type,ids,extra={})=>ids.map(id=>({type,personId:id,...extra}))
    once(serialize(searched()),s=>s.finds.flatMap(f=>f.personIds.map(id=>({type:'followUp',findId:f.id,personId:id}))))
    once(serialize(covered()),s=>each(s,'register',people(s,'cover').map(p=>p.id)))
    once(serialize(later()),s=>each(s,'nominate',people(s,'retired').map(p=>p.id)))
    once(serialize(coached),s=>[{type:'coach',personIds:people(s,'academy').slice(-2).map(p=>p.id)}])
    once(serialize(settle(playSeason(fresh[0]))),()=>[{type:'endSeason',letContractsLapse:true}])
    once(serialize(fresh[1]),s=>people(s,'rival').filter(p=>p.squad==='senior').map(p=>({type:'bid',personId:p.id,fee:Math.ceil(sellerFloor(s,p)/1e7)*1e7,wage:bidWage(s,p)})))
  }
  const started=Date.now()
  let failure=null
  if(!path)try{rare()}catch(e){smallest={commands:trail,error:String(e?.stack??e)};failure='a scripted command failed'}
  if(!failure)try{await fc.assert(property,{seed,path,numRuns})}catch(e){failure=String(e?.message??e)}
  const replay=failure&&/path: "([^"]+)"/.exec(failure)?.[1]
  // A command that is only ever refused is hardly tested.
  const never=KINDS.filter(k=>!seen.types[k])
  if(!failure&&!path&&numRuns>=40&&never.length)failure='never accepted: '+never.join(', ')
  const report={seed,runs:numRuns,failed:!!failure,seconds:Math.round((Date.now()-started)/1000),...seen,
    ...(failure?{path:replay,...(smallest??{error:failure})}:{}),never}
  writeFileSync(out+'/chains.json',JSON.stringify(report,null,2))
  console.log(report)
  if(failure){
    console.error(!replay?failure:`Replay: FC_SEED=${seed} FC_PATH=${replay} node tools/review/chains.mjs`)
    process.exitCode=1
  }
}finally{await vite.close()}
