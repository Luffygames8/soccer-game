// Visits every screen on a small phone, a large phone and a phone on its side, and follows the paths a manager
// depends on through a reload. Needs `npm run build`. --both adds WebKit; TOUR_PORT moves it off port 4178.
import {chromium,webkit} from 'playwright'
import {createServer,preview} from 'vite'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {careers} from './careers.mjs'
import {faults,store,stored} from './lib.mjs'
const out='tools/review/reports'
mkdirSync(out,{recursive:true})
const PHONES=[['small',320,568],['large',430,932],['side',740,360]]
const host='127.0.0.1', port=Number(process.env.TOUR_PORT??4178)
const sim=await createServer({configFile:false,logLevel:'error',server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom'})
const made=await careers(file=>sim.ssrLoadModule(file))
await sim.close()
const server=await preview({logLevel:'error',preview:{host,port,strictPort:true,open:false}})
const problems=[], visited={}
// Faults already reported and waiting for a screen change. They are printed on every run, and an entry that no
// longer happens fails the check until it is removed, so the list can only
// shrink. `sometimes` marks one that depends on the browser build.
const known=JSON.parse(readFileSync('tools/review/known-faults.json','utf8')).map(k=>({...k,seen:0}))
const waiting=new Set()
/** The longest any change took to reach the device, to the nearest look: what a reload has to beat. */
let slowestSave=0

async function tour(browser,engine,[phone,width,height]){
  const tag=engine+'-'+phone
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
  const page=await context.newPage()
  page.setDefaultTimeout(10_000)
  let where='start', asked=''
  page.on('dialog',d=>{asked=d.message();void d.accept()})
  page.on('pageerror',e=>problems.push(`${tag} ${where}: ${e.message}`))
  page.on('console',m=>{if(m.type()==='error'&&!m.location().url.endsWith('/favicon.ico'))problems.push(`${tag} ${where}: console ${m.text()}`)})
  const main=page.locator('.screen')
  const tab=name=>page.locator('nav').getByRole('button',{name,exact:true}).tap()
  const view=name=>page.getByRole('tab',{name,exact:true}).tap()
  const button=name=>main.getByRole('button',{name}).first()
  const back=()=>page.getByRole('button',{name:'Back',exact:true}).first().tap()
  const title=()=>main.locator('h1').first().textContent()
  const career=async()=>JSON.parse(await stored(page))
  const short=p=>`${p.first[0]}. ${p.last}`
  const row=p=>main.locator('button.row:has(.portrait)',{hasText:short(p)}).first()
  // Answers within half a second of Play count as part of the same double tap.
  const settle=()=>page.waitForTimeout(520)
  const opened=()=>page.locator('.clubbar').waitFor()
  const reload=async()=>{await page.reload();await opened()}
  async function look(name){
    where=name
    for(const f of await faults(page)){
      const k=known.find(k=>k.fault===f&&k.screen===name&&(!k.phone||k.phone===phone))
      if(k){k.seen++;waiting.add(`${tag} ${name}: ${f}`)}
      else problems.push(`${tag} ${name}: ${f}`)
    }
    await page.screenshot({path:`${out}/${tag}-${name}.png`,animations:'disabled'})
    ;(visited[tag]??=[]).push(name)
  }
  /** Wait for the career on the device to become what the screen has just been told to make it. */
  async function saved(what,test){
    const from=Date.now()
    while(Date.now()-from<4000){
      const s=await career()
      if(test(s)){slowestSave=Math.max(slowestSave,Date.now()-from);return s}
      await page.waitForTimeout(20)
    }
    throw Error(what+' was not saved')
  }
  async function start(text){
    await page.goto(`http://${host}:${port}/robots.txt`)
    await store(page,text)
    await page.goto(`http://${host}:${port}/`)
    await opened()
  }
  async function path(name,run){
    where=name
    try{await run()}catch(e){
      problems.push(`${tag} ${name}: ${e.message.split('\n').slice(0,3).join(' ')}`)
      await page.screenshot({path:`${out}/${tag}-${name}-failure.png`}).catch(()=>{})
    }
  }

  await path('every screen',async()=>{
    // A long career, so that lists, history, awards and alumni are full.
    await start(made.honoured.text)
    const s=await career()
    await look('home-late')
    await button('Full table').tap();await look('table')
    await button(/^League history/).tap()
    for(const v of ['Honours','Records','Legends']){await view(v);await look('world-'+v)}
    await view('Honours')
    await main.locator('.club-link').first().tap();await look('club-history');await back()
    // A second Back before the first has landed counts as a double tap.
    await settle();await back();await settle();await back();await settle()
    if(await button(/^Match preview/).count()){await button(/^Match preview/).tap();await look('preview');await back()}
    await button('Social feed').tap();await look('feed')
    await tab('Squad')
    for(const v of ['Lineup','Fitness','Stats']){await view(v);await look('squad-'+v)}
    await view('Lineup')
    await button(/^Dressing room/).tap();await look('dressing');await back()
    await main.locator('.row:has(.portrait)').first().tap()
    await look('squad-swap')
    await button('Open profile').tap()
    for(const v of ['Overview','Attributes','Career']){await view(v);await look('own-player-'+v)}
    await view('Overview')
    await button('Compare players').tap();await look('compare')
    await tab('Scout')
    for(const v of ['Prospects','League','Released','Shortlist','Passed']){await view(v);await look('scout-'+v)}
    await tab('Academy')
    for(const v of ['Prospects','Training','Competition','Alumni']){await view(v);await look('academy-'+v)}
    await view('Prospects')
    if(await main.locator('button.row:has(.portrait)').count()){await main.locator('button.row:has(.portrait)').first().tap();await look('prospect')}
    await tab('Club')
    for(const v of ['Legacy','Records','Finances','Projects','History']){await view(v);await look('club-'+v)}
    await view('History')
    const award=s.awards.filter(a=>a.kind==='player'&&a.season===s.season-1&&a.candidates.length)[0]
    assert.ok(award,'no award to open')
    await main.getByRole('button',{name:'Player award vote',exact:true}).first().tap()
    await look('award')
    const words=await main.innerText()
    for(const w of award.winners)assert.ok(words.includes(s.people[w].last),'award page does not name its winner')
    await tab('Club')
    await button('Settings').tap();await look('settings')
  })

  await path('scouting',async()=>{
    await start(made.new.text)
    await tab('Scout')
    await main.locator('button.row:has(.portrait)').first().tap()
    await look('dossier')
    const name=await main.locator('.identity h2').textContent()
    await button('Shortlist').tap()
    const s=await saved('the shortlist',x=>Object.values(x.dossiers).some(d=>d.shortlisted))
    const p=s.people[Object.values(s.dossiers).find(d=>d.shortlisted).personId]
    assert.equal(`${p.first} ${p.last}`,name)
    await button(/^Scout again/).tap()
    await saved('the scouting trip',x=>x.assignments.some(a=>a.personId===p.id))
    await reload()
    await tab('Scout');await view('Shortlist')
    assert.equal(await row(p).count(),1,'shortlisted player missing after a reload')
    await look('shortlist')
    await tab('Home')
    await button('Wait for scout report first').tap()
    const after=await saved('the report',x=>!x.assignments.length)
    assert.ok(after.dossiers[p.id].observations.length>s.dossiers[p.id].observations.length,'the trip added nothing to the file')
    await reload()
    await tab('Scout');await view('Shortlist');await row(p).tap()
    assert.ok((await main.locator('.stats').first().innerText()).includes(`~${after.dossiers[p.id].estimate.current}`),'report differs from the save')
    await look('second-opinion')
    await button('Remove from shortlist').tap()
    await saved('leaving the shortlist',x=>!x.dossiers[p.id].shortlisted)
  })

  await path('released players',async()=>{
    await start(made.honoured.text)
    await tab('Scout');await view('Released')
    const s=await career(), rows=main.locator('button.row[data-player]')
    const ids=await rows.evaluateAll(r=>r.map(e=>e.dataset.player))
    assert.ok(ids.length>2,'nobody listed as released')
    assert.ok(ids.every(id=>s.people[id].squad==='free'),'someone listed still has a club')
    const id=ids.find(id=>!s.dossiers[id])
    assert.ok(id,'everyone listed already has a report')
    const own=main.locator(`button.row[data-player="${id}"]`)
    assert.ok(!/~|%/.test(await own.innerText()),'an unscouted player shows an estimate')
    await own.tap()
    await look('released-player')
    // Anyone without a club can be watched and offered terms like any other player without one.
    assert.ok(await main.getByLabel(/^Weekly wage/).count(),'no way to offer them terms')
    await button(/^(Send |Watch|Scout)/).tap()
    const next=await saved('the scouting trip',x=>x.assignments.some(a=>a.personId===id))
    assert.ok(next.dossiers[id],'no file opened')
    await reload()
    await tab('Scout');await view('Released')
    await own.scrollIntoViewIfNeeded()
    assert.ok((await own.innerText()).includes('~'),'the first report is missing from the list')
    await look('released-watched')
  })

  await path('academy focus',async()=>{
    await start(made.new.text)
    const s=await career()
    const kid=Object.values(s.people).find(p=>p.clubId===s.userClub&&p.squad==='academy'&&p.role!=='GK')
    const open=async()=>{await tab('Academy');await view('Prospects');await row(kid).tap()}
    const choices=main.getByRole('group',{name:'Training focus'}).getByRole('button')
    // Change it several times over, reloading after each: every one must be there again.
    for(const i of [1,2,1]){
      await open()
      const label=(await choices.nth(i).locator('b').innerText()).replace(' ✓','')
      const was=(await career()).rev
      await choices.nth(i).tap()
      const next=await saved('the focus',x=>x.rev>was)
      assert.ok(next.people[kid.id].planOwn&&next.people[kid.id].focus,'focus not stored')
      await reload()
      await open()
      const on=main.locator('.choice[aria-pressed=true] b')
      assert.equal(await on.innerText(),label+' ✓','focus lost on reload')
      await tab('Home')
    }
    await open()
    await main.getByRole('group',{name:'Training focus'}).evaluate(e=>e.scrollIntoView())
    await look('focus')
  })

  await path('contract',async()=>{
    await start(made.expiring.text)
    const p=(await career()).people[made.expiring.personId]
    const open=async()=>{
      await tab('Squad');await view('Lineup');await row(p).tap()
      // A starter's row opens the swap list first.
      if(await button('Open profile').count())await button('Open profile').tap()
    }
    await open()
    await look('contract')
    await button(/^Renew two years/).tap()
    const next=await saved('the renewal',x=>x.people[p.id].contract.until>p.contract.until)
    await reload();await open()
    assert.ok((await main.innerText()).includes(`S${next.people[p.id].contract.until+1}`),'new contract not shown after a reload')
    assert.equal(await button(/^Renew two years/).count(),0,'renewal offered twice')
    await look('renewed')
    if(await button('Release').isEnabled()){
      await button('Release').tap()
      assert.ok(asked.startsWith('Release '),'released without asking')
      await saved('the release',x=>x.people[p.id].clubId===null)
    }
  })

  await path('offer',async()=>{
    await start(made.offer.text)
    const bid=(await career()).bids.find(b=>b.status==='open')
    await look('offer')
    await settle()
    await button('Decline').tap()
    await saved('the answer',x=>x.bids.find(b=>b.id===bid.id).status!=='open')
    await reload()
  })

  await path('match',async()=>{
    await start(made.new.text)
    const played=s=>s.fixtures.find(f=>f.result&&[f.home,f.away].includes(s.userClub))
    for(let i=0;i<6&&await title()!=='Full time';i++){
      await settle()
      if(await button('Decline all offers').count()){await button('Decline all offers').tap();await settle()}
      await button('Play match').tap()
      await page.waitForTimeout(150)
    }
    assert.equal(await title(),'Full time')
    await look('match')
    const s=await saved('the result',x=>played(x)), f=played(s)
    const score=`${f.result.home.goals}–${f.result.away.goals}`
    assert.equal(await main.locator('.score strong').innerText(),score)
    await settle()
    await main.locator('.row:has(.portrait)').first().tap();await back()
    assert.equal(await title(),'Full time','Back from a player left the match')
    await button('Continue').tap()
    await reload()
    assert.ok((await button(/^Last match:/).innerText()).includes(score),'result lost on reload')
  })

  await path('retirement and honours',async()=>{
    for(const kind of ['retiring','honoured']){
      await start(made[kind].text)
      const before=await career(), id=made[kind].personId, p=before.people[id]
      if(kind==='retiring')await look('season-over')
      await settle()
      await button(/finish season$/i).tap()
      const s=await saved('the new season',x=>x.season>before.season)
      assert.equal(s.people[id].squad,'retired')
      await look('season-new-'+kind)
      await reload()
      await tab('Club');await view('Legacy')
      const honour=s.inductions.find(i=>i.personId===id&&i.clubId===s.userClub)
      assert.ok(honour||kind!=='honoured','the player due to be honoured was not')
      if(honour){
        const plaque=main.locator('.plaque',{hasText:`${p.first} ${p.last}`})
        assert.equal(await plaque.count(),1,'no plaque for an inducted player')
        assert.ok((await plaque.innerText()).includes(String(honour.snapshot.apps)),'plaque totals differ from the save')
        await look('plaque')
        await plaque.getByRole('button',{name:'View career'}).tap()
      }else await row(p).tap()
      assert.equal(await title(),'Career')
      await look('retired-'+kind)
      assert.equal(await button(/^(Release|Renew|Scout|Sign|Make offer)/).count(),0,'a retired player can still be managed')
    }
  })

  await path('old saves',async()=>{
    // Through the front door: a file from each earlier build, imported in Settings, played and reloaded.
    // Each phone takes every third version, so together they cover them all.
    const share=made.old.filter((_,i)=>i%PHONES.length===PHONES.findIndex(x=>x[0]===phone))
    await start(made.new.text)
    for(const {name,text} of share){
      where='old save '+name
      await tab('Club');await button('Settings').tap()
      asked=''
      await page.locator('input[type=file]').setInputFiles({name:name+'.json',mimeType:'application/json',buffer:Buffer.from(text)})
      await opened()
      assert.ok(asked.startsWith('Replace the current career'),name+' was not accepted')
      const raw=JSON.parse(text)
      const s=await saved(name,x=>x.seed===raw.seed&&x.day===raw.day&&x.schema>raw.schema)
      for(const p of Object.values(raw.people))assert.equal(s.people[p.id].clubId,p.clubId,name+': '+p.id+' changed club')
      await look('old-'+name)
      for(let i=0;i<6&&(await career()).day===s.day;i++){
        await settle()
        while(await button('Decline all offers').count()){await button('Decline all offers').tap();await settle()}
        const talk=main.locator('.card.urgent .options button').first()
        if(await talk.count()){await talk.tap();await settle()}
        await button('Play match').tap()
        await page.waitForTimeout(150)
      }
      const on=await saved(name+' after a match',x=>x.day>s.day)
      await reload()
      assert.equal((await career()).rev,on.rev,name+' changed on reload')
    }
  })
  await context.close()
}

try{
  for(const engine of process.argv.includes('--both')?[chromium,webkit]:[chromium]){
    const browser=await engine.launch(engine===chromium&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})
    try{await Promise.all(PHONES.map(p=>tour(browser,engine.name(),p)))}finally{await browser.close()}
  }
  for(const k of known)if(!k.seen&&!k.sometimes)problems.push(`known fault no longer happens, remove it from known-faults.json: ${k.screen} ${k.fault}`)
}finally{
  const report={problems:[...new Set(problems)],waiting:[...waiting],slowestSaveMs:slowestSave,visited}
  writeFileSync(out+'/tour.json',JSON.stringify(report,null,2))
  await new Promise(resolve=>server.httpServer.close(resolve))
}
if(waiting.size)console.log('Reported, not yet fixed:\n'+[...waiting].join('\n'))
if(problems.length){console.error('FAIL\n'+[...new Set(problems)].join('\n'));process.exitCode=1}
else console.log('Tour passed:',Object.entries(visited).map(([k,v])=>`${k} ${v.length} screens`).join(', ')+`. Slowest save ${slowestSave} ms.`)
