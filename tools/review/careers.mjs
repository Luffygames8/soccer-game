// Careers at the points a phone check needs, played out by the game's own rules. Each is found by what it must
// contain, not by a remembered seed, so a deliberate rule change does not break the check.
import {brotliDecompressSync} from 'node:zlib'
import {readdirSync,readFileSync} from 'node:fs'
export async function careers(load){
  const {createCareer,dispatch,playMatch,playSeason,fullSeason,fullSeasonEnd,settle,must}=await load('/tests/helpers.ts')
  const {serialize}=await load('/src/sim/save.ts')
  const {renewError}=await load('/src/sim/market.ts')
  const {clubsOf}=await load('/src/sim/legacy.ts')
  const {pendingDecisions}=await load('/src/sim/decisions.ts')
  const mine=(s,squad)=>Object.values(s.people).filter(p=>p.clubId===s.userClub&&p.squad===squad)
  const retiredHere=s=>new Set(Object.values(s.people).filter(p=>p.squad==='retired'&&clubsOf(p).includes(s.userClub)).map(p=>p.id))
  const found={}
  const keep=(name,s,about={})=>{found[name]??={text:serialize(s),...about}}
  keep('new',createCareer(5))
  for(let seed=1;seed<=12&&!(found.retiring&&found.honoured&&found.expiring&&found.offer);seed++){
    let s=createCareer(seed)
    for(let season=0;season<14;season++){
      for(let round=0;round<14;round++){
        // Look for an offer waiting on the manager.
        const next=dispatch(settle(s),{type:'play'}).state
        if(!found.offer&&season>0&&pendingDecisions(next).some(d=>d.kind==='offer'))keep('offer',next)
        s=playMatch(s)
        if(!found.expiring&&season>0&&round===8){
          const p=mine(s,'senior').find(x=>!x.temporary&&x.contract.until<=s.season&&!renewError(s,x))
          if(p)keep('expiring',s,{personId:p.id})
        }
      }
      s=settle(s)
      const over=fullSeasonEnd(s), before=retiredHere(s)
      const gone=[...retiredHere(over)].filter(id=>!before.has(id))
      const honour=over.inductions.find(i=>i.clubId===over.userClub&&gone.includes(i.personId))
      if(gone.length)keep('retiring',s,{personId:gone[0]})
      if(honour)keep('honoured',s,{personId:honour.personId})
      s=over
      if(found.retiring&&found.honoured&&found.expiring&&found.offer)break
    }
  }
  for(const name of ['retiring','honoured','expiring','offer'])if(!found[name])throw Error('no career found with: '+name)
  const dir='tests/fixtures/old-saves/'
  found.old=readdirSync(dir).map(f=>({name:f.split('-')[0],text:brotliDecompressSync(readFileSync(dir+f)).toString()}))
  return found
}
