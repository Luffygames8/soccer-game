// Is a change kept when the page goes away at once, when the device is slow, and when it refuses to save?
//   node tools/review/saves.mjs [--both]     ONLY='slow write' runs one case
// Unlike the other suites (scripts/patient.mjs), nothing here waits for the save before reloading. The page's own
// IndexedDB is slowed or made to fail; the game itself is the ordinary build. What counts is what is stored afterwards.
// Faults waiting for the save fix are listed in known-save-faults.json, so any other one fails the check, and so
// does a listed one that has stopped happening. `sometimes` marks a race that does not lose on every run.
import {chromium,webkit} from 'playwright'
import {preview} from 'vite'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {brotliDecompressSync} from 'node:zlib'
const port=Number(process.env.SAVES_PORT??4179), trials=Number(process.env.TRIALS??15)
const out='tools/review/reports'
mkdirSync(out,{recursive:true})
const known=JSON.parse(readFileSync('tools/review/known-save-faults.json','utf8')).map(k=>({...k,seen:0}))
const problems=[], notes=[]
/** A career written by the last build of an earlier save version. */
const earlier=brotliDecompressSync(readFileSync('tests/fixtures/old-saves/schema14-rules9-154a666.json.br')).toString()

/** Runs in the page before the game. Each write takes the next entry of `plan`, or `rest` when none is left. */
function meddle(){
  const own=name=>String(name).startsWith('football-annual')
  // A device that is already refusing writes when the page opens, for one load.
  const full=sessionStorage.getItem('save-full')
  sessionStorage.removeItem('save-full')
  const ctl=window.__save={plan:[],rest:full?{fail:true}:{},lateOpen:0,connections:new Set(),person:null,events:[],writes:0}
  const mark=()=>document.querySelector('[data-save]')?.getAttribute('data-save')??null
  const shown=()=>[...document.querySelectorAll('.choice')].findIndex(b=>b.getAttribute('aria-pressed')==='true')
  let last
  // Every state the screen passes through, with the focus it showed and the focus stored at that moment.
  const look=()=>{const now=mark();if(now!==last){last=now;ctl.events.push({mark:now,shown:shown(),stored:ctl.stored??null})}}
  document.addEventListener('DOMContentLoaded',()=>new MutationObserver(look).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['data-save']}))

  const open=IDBFactory.prototype.open
  IDBFactory.prototype.open=function(name,...rest){
    const req=open.call(this,name,...rest)
    if(!own(name)||ctl.quiet)return req
    req.addEventListener('success',()=>ctl.connections.add(req.result))
    if(ctl.lateOpen){
      const ms=ctl.lateOpen
      ctl.lateOpen=0
      const late=fn=>e=>setTimeout(()=>fn.call(req,e),ms), add=req.addEventListener.bind(req)
      Object.defineProperty(req,'onsuccess',{set:fn=>add('success',late(fn))})
      req.addEventListener=(type,fn,...o)=>add(type,type==='success'?late(fn):fn,...o)
    }
    return req
  }
  const transaction=IDBDatabase.prototype.transaction, get=IDBObjectStore.prototype.get, put=IDBObjectStore.prototype.put
  IDBDatabase.prototype.transaction=function(stores,mode,...rest){
    if(!own(this.name)||mode!=='readwrite'||ctl.quiet)return transaction.call(this,stores,mode,...rest)
    // One change may be several transactions started together, such as one that parks it and one that makes it
    // current. They share a fate, and only the first waits.
    const first=!ctl.together
    const how=ctl.together??=ctl.plan.shift()??ctl.rest
    if(first){ctl.writes++;queueMicrotask(()=>{ctl.together=null})}
    if(how.hold&&first){
      const until=performance.now()+how.hold, store=transaction.call(this,stores,mode).objectStore('career')
      const spin=()=>{const q=get.call(store,'nothing');q.onsuccess=()=>{if(performance.now()<until)spin()}}
      spin()
    }
    const tx=transaction.call(this,stores,mode,...rest)
    tx.__how=how
    // The game commits its transaction as soon as it has put, so it cannot be held open from outside. A slow
    // device is one where an earlier transaction on the same store is still busy, and the game's waits behind it.
    tx.addEventListener('complete',()=>{if(tx.__text)ctl.stored=JSON.parse(tx.__text).people[ctl.person]?.focus??null})
    return tx
  }
  IDBObjectStore.prototype.put=function(value,key){
    const tx=this.transaction
    // A failing write is refused by the store when its turn comes, as a full device would: adding over a record.
    const req=key==='current'&&tx.__how?.fail?this.add(value,key):put.apply(this,arguments)
    if(key==='current'&&tx.__how)tx.__text=value
    return req
  }
}

const host=`http://127.0.0.1:${port}/`
async function check(engine){
  const tag=engine.name()
  const browser=await engine.launch(engine===chromium&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})
  const fault=(where,what)=>{
    const k=known.find(k=>k.case===where&&what.startsWith(k.fault)&&(!k.engine||k.engine===tag))
    if(k)k.seen++
    ;(k?notes:problems).push(`${tag} ${where}: ${what}`)
  }
  /** One case, in a browser of its own with a new career. */
  async function run(name,body){
    if(process.env.ONLY&&process.env.ONLY!==name)return
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
    const page=await context.newPage()
    page.setDefaultTimeout(12_000)
    await page.addInitScript(()=>{crypto.getRandomValues=a=>{a[0]=10;return a}})
    await page.addInitScript(meddle)
    page.on('pageerror',e=>fault(name,'page error '+e.message))
    /** Both saves exactly as stored, read past the meddling. */
    const stored=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
      window.__save.quiet=true
      const q=indexedDB.open('football-annual',1)
      window.__save.quiet=false
      q.onerror=()=>reject(q.error)
      q.onsuccess=()=>{
        const db=q.result, tx=db.transaction('career'), of=key=>tx.objectStore('career').get(key), current=of('current'), backup=of('backup')
        tx.oncomplete=()=>{db.close();resolve({current:current.result,backup:backup.result})}
      }
    }))
    const focusIn=text=>JSON.parse(text).people[t.person].focus??null
    const choice=n=>page.locator('.choice').nth(n)
    const t={
      page,stored,person:null,families:null,
      ready:()=>page.locator('.clubbar').waitFor(),
      /** The first academy player's plan, whose focus buttons are the change made here. */
      async plan(){
        await page.locator('nav').getByRole('button',{name:'Academy',exact:true}).tap()
        await page.getByRole('tab',{name:'Prospects',exact:true}).tap()
        await page.locator('.screen button.row:has(.portrait)').first().tap()
        await choice(0).waitFor()
        if(t.person===null){
          const heading=await page.locator('.identity h2').textContent()
          const state=JSON.parse((await stored()).current)
          t.person=Object.values(state.people).find(p=>`${p.first} ${p.last}`===heading&&p.clubId===state.userClub&&p.squad==='academy').id
        }
        await page.evaluate(id=>{window.__save.person=id},t.person)
      },
      tap:n=>choice(n).tap(),
      set:v=>page.evaluate(v=>Object.assign(window.__save,v),v),
      mark:()=>page.evaluate(()=>document.querySelector('[data-save]')?.getAttribute('data-save')??null),
      events:()=>page.evaluate(()=>window.__save.events),
      /** What the buttons mean in the save, learnt from a change that was given all the time it needs. */
      async learn(){
        await t.plan()
        t.families=[]
        for(const n of [1,2,3]){await t.tap(n);await t.quiet();t.families[n]=focusIn((await stored()).current)}
        if(new Set(t.families.slice(1)).size!==3)throw Error('the three focus buttons did not save three different plans')
      },
      /** Long enough for anything still on its way, with nothing asked of the page. */
      quiet:(ms=450)=>page.waitForTimeout(ms),
      kept:async n=>focusIn((await stored()).current)===t.families[n],
      fault:what=>fault(name,what),
      toast:()=>page.locator('.toast').count(),
      /** Every record as stored, with the given ones written or (null) removed first. */
      records:(change={})=>page.evaluate(change=>new Promise((resolve,reject)=>{
        window.__save.quiet=true
        const q=indexedDB.open('football-annual',1)
        q.onerror=()=>reject(q.error)
        q.onsuccess=()=>{
          const db=q.result, tx=db.transaction('career','readwrite'), store=tx.objectStore('career'), found={}
          for(const [key,value] of Object.entries(change))value===null?store.delete(key):store.put(value,key)
          store.openCursor().onsuccess=e=>{const c=e.target.result;if(c){found[c.key]=c.value;c.continue()}}
          tx.oncomplete=()=>{db.close();window.__save.quiet=false;resolve(found)}
        }
      }),change),
      /** The recovery file offered when a career will not open. */
      async download(){
        const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download the stored save'}).tap()])
        return JSON.parse(readFileSync(await file.path(),'utf8'))
      },
      blocked:()=>page.getByRole('heading',{name:'Your save was left untouched'}).waitFor(),
    }
    try{await page.goto(host);await t.ready();await t.quiet();await t.learn();await body(t)}
    catch(e){fault(name,'could not finish: '+e.message.split('\n')[0]);await page.screenshot({path:`${out}/${tag}-saves-failure.png`}).catch(()=>{})}
    finally{await context.close()}
  }

  try{
    await run('reload at once',async t=>{
      let lost=0
      for(let i=0;i<trials;i++){
        const n=i%3+1
        // The three buttons in turn, so every tap changes something even when the one before was lost.
        await t.tap(n)
        await t.page.reload()
        await t.ready()
        if(!await t.kept(n))lost++
        await t.plan()
      }
      if(lost)t.fault(`change lost, ${lost} of ${trials}`)
    })
    await run('three quick changes, reload at once',async t=>{
      let lost=0
      for(let i=0;i<trials;i++){
        for(const n of i%2?[1,2,3]:[3,2,1])await t.tap(n)
        await t.page.reload()
        await t.ready()
        if(!await t.kept(i%2?3:1))lost++
        await t.plan()
      }
      if(lost)t.fault(`last change lost, ${lost} of ${trials}`)
    })
    await run('three quick changes, slow device',async t=>{
      await t.set({rest:{hold:250},events:[]})
      for(const n of [1,2,3])await t.tap(n)
      await t.quiet(1600)
      if(!await t.kept(3))t.fault('an older change is stored')
      if(await t.mark()!=='saved')t.fault('no saved mark after the last write')
      if((await t.events()).some(e=>e.mark==='saved'&&e.stored!==t.families[e.shown]))t.fault('marked saved while the change on screen was not stored')
      const {backup}=await t.stored()
      if(!backup||JSON.parse(backup).people[t.person]===undefined)t.fault('no usable backup')
    })
    await run('slow write',async t=>{
      await t.set({plan:[{hold:900}]})
      await t.tap(1)
      await t.quiet(250)
      if(await t.mark()!=='pending')t.fault('no pending mark while the write was under way')
      await t.quiet(1200)
      if(!await t.kept(1))t.fault('the slow write was not stored')
      if(await t.mark()!=='saved')t.fault('no saved mark once stored')
    })
    await run('reload during a slow write',async t=>{
      const before=(await t.stored()).current
      await t.set({plan:[{hold:3000}],rest:{hold:3000}})
      await t.tap(1)
      await t.quiet(200)
      const said=await t.mark()
      await t.page.reload()
      await t.ready()
      const after=(await t.stored()).current
      // Losing it is allowed here, being told it was saved is not. What is stored is one whole career or the other.
      if(after!==before&&!await t.kept(1))t.fault('neither the old career nor the new one is stored')
      if(after===before&&said==='saved')t.fault('marked saved, then lost')
    })
    await run('older write arrives last',async t=>{
      // Closed first, or a game that keeps its connection would never open the slow one.
      await t.page.evaluate(()=>{for(const db of window.__save.connections)db.close()})
      await t.set({lateOpen:700})
      await t.tap(1)
      await t.quiet(60)
      await t.tap(2)
      await t.quiet(1400)
      if(!await t.kept(2))t.fault('the older change replaced the newer one')
    })
    await run('failed write',async t=>{
      const before=await t.stored()
      await t.set({rest:{fail:true}})
      await t.tap(1)
      await t.quiet(700)
      const after=await t.stored()
      if(after.current!==before.current||after.backup!==before.backup)t.fault('a failed write changed what was stored')
      if(!await t.toast()&&await t.mark()!=='failed')t.fault('nothing on screen says it failed')
      if(await t.mark()!=='failed')t.fault('no failed mark')
      const again=t.page.getByRole('button',{name:'Try again'})
      if(!await again.count())t.fault('no way to try again')
      else{
        await t.set({rest:{}})
        await again.first().tap()
        await t.quiet()
        if(!await t.kept(1))t.fault('trying again did not store the change')
        if(await t.mark()!=='saved')t.fault('no saved mark after trying again')
      }
    })
    await run('next change after a failure',async t=>{
      await t.set({rest:{fail:true}})
      await t.tap(1)
      await t.quiet()
      await t.set({rest:{}})
      await t.tap(2)
      await t.quiet()
      if(!await t.kept(2))t.fault('nothing is stored after a failure')
      if(await t.mark()!=='saved')t.fault('no saved mark after recovering')
      if(await t.toast())t.fault('still says it failed')
    })
    await run('older success after a newer failure',async t=>{
      await t.set({plan:[{hold:500}],rest:{fail:true},events:[]})
      await t.tap(1)
      await t.quiet(60)
      await t.tap(2)
      await t.quiet(1400)
      if(await t.kept(2))t.fault('a write that failed was stored')
      if(!await t.toast()&&await t.mark()!=='failed')t.fault('nothing on screen says the newer change failed')
      if(await t.mark()!=='failed')t.fault('no failed mark for the newer change')
      if((await t.events()).some(e=>e.mark==='saved'&&e.stored!==t.families[e.shown]))t.fault('marked saved while the change on screen was not stored')
    })
    await run('older failure before a newer success',async t=>{
      await t.set({plan:[{hold:500,fail:true}]})
      await t.tap(1)
      await t.quiet(60)
      await t.tap(2)
      await t.quiet(1400)
      if(!await t.kept(2))t.fault('the newer change is not stored')
      if(await t.toast()||await t.mark()==='failed')t.fault('says it failed though the newest change is stored')
      if(await t.mark()!=='saved')t.fault('no saved mark for the newer change')
    })
    await run('connection lost',async t=>{
      await t.page.evaluate(()=>{for(const db of window.__save.connections)db.close()})
      await t.tap(1)
      await t.quiet(700)
      if(!await t.kept(1))t.fault('the change was not stored on a new connection')
      if(await t.toast())t.fault('says it failed')
    })
    await run('newer save on the device',async t=>{
      const text=JSON.stringify({...JSON.parse((await t.stored()).current),schema:9999})
      await t.page.evaluate(text=>new Promise(done=>{
        window.__save.quiet=true
        const q=indexedDB.open('football-annual',1)
        q.onsuccess=()=>{const db=q.result, tx=db.transaction('career','readwrite');tx.objectStore('career').put(text,'current');tx.oncomplete=()=>{db.close();window.__save.quiet=false;done()}}
      }),text)
      await t.tap(1)
      await t.quiet(700)
      if((await t.stored()).current!==text)t.fault('a newer save was written over')
      if(!await t.toast()&&await t.mark()!=='failed')t.fault('nothing on screen says it was not saved')
    })
    await run('newer save on the device, reload at once',async t=>{
      const text=JSON.stringify({...JSON.parse((await t.stored()).current),schema:9999})
      await t.page.evaluate(text=>new Promise(done=>{
        window.__save.quiet=true
        const q=indexedDB.open('football-annual',1)
        q.onsuccess=()=>{const db=q.result, tx=db.transaction('career','readwrite');tx.objectStore('career').put(text,'current');tx.oncomplete=()=>{db.close();window.__save.quiet=false;done()}}
      }),text)
      await t.tap(1)
      await t.page.reload()
      await t.page.getByRole('heading',{name:'Your save was left untouched'}).or(t.page.locator('.clubbar')).first().waitFor()
      if((await t.stored()).current!==text)t.fault('a newer save was lost')
    })
    // A page of an older version can leave a parked change behind after a later build has saved.
    for(const key of ['older','unversioned'])await run(`${key} change left behind`,async t=>{
      const {current}=await t.stored(), name=key==='older'?`pending:${JSON.parse(earlier).schema}`:'pending'
      await t.records({[name]:earlier})
      await t.page.reload()
      await t.ready()
      await t.quiet()
      const found=await t.records()
      if(found.current!==current)t.fault('the older change replaced the later save')
      if(name in found)t.fault('the older change is still parked')
      await t.plan()
      await t.tap(1)
      await t.quiet()
      if(!await t.kept(1))t.fault('the next change was not stored')
      if((await t.stored()).backup!==current)t.fault('the later save did not become the backup')
    })
    await run('newer change parked',async t=>{
      const {current}=await t.stored()
      const theirs=JSON.stringify({...JSON.parse(current),schema:9999})
      await t.records({'pending:9999':theirs})
      await t.page.reload()
      await t.blocked()
      let found=await t.records()
      if(found['pending:9999']!==theirs||found.current!==current)t.fault('a newer parked change was not left as it was')
      if((await t.download()).parked?.['pending:9999']!==theirs)t.fault('the download does not hold the newer change')
      await t.records({current:null,backup:null})
      await t.page.reload()
      await t.blocked()
      if((await t.download()).parked?.['pending:9999']!==theirs)t.fault('nothing to download when only the newer change is stored')
      found=await t.records()
      if(found['pending:9999']!==theirs||found.current!==undefined)t.fault('a career was written beside a newer parked change')
    })
    await run('recovered change that cannot be written',async t=>{
      await t.tap(1)
      await t.quiet()
      const first=(await t.stored()).current
      await t.tap(2)
      await t.quiet()
      const second=(await t.stored()).current
      await t.records({current:first,[`pending:${JSON.parse(second).schema}`]:second})
      await t.page.evaluate(()=>sessionStorage.setItem('save-full','1'))
      await t.page.reload()
      await t.ready()
      await t.quiet()
      if(await t.mark()!=='failed')t.fault('a change still waiting is not marked as not saved')
      if((await t.events()).some(e=>e.mark==='saved'))t.fault('a change still waiting read as saved')
      if((await t.stored()).current!==first)t.fault('the refused write changed what was stored')
      await t.set({rest:{}})
      await t.page.getByRole('button',{name:'Try again'}).tap()
      await t.quiet()
      if((await t.stored()).current!==second)t.fault('trying again did not store the recovered change')
      if(await t.mark()!=='saved')t.fault('no saved mark after trying again')
    })
    await run('slow retry, with a newer change meanwhile',async t=>{
      await t.set({rest:{fail:true}})
      await t.tap(1)
      await t.quiet()
      await t.set({plan:[{hold:900}],rest:{},events:[]})
      const again=t.page.getByRole('button',{name:'Try again'})
      if(!await again.count())return t.fault('no way to try again')
      await again.tap()
      await t.quiet(200)
      if(await t.mark()!=='pending')t.fault('a retry under way is not marked as pending')
      await t.tap(2)
      await t.quiet(200)
      if(await t.mark()!=='pending')t.fault('a change waiting behind a retry is not marked as pending')
      await t.quiet(1300)
      if(!await t.kept(2))t.fault('the newest change is not stored after a retry')
      if(await t.mark()!=='saved')t.fault('no saved mark after a slow retry')
      if((await t.events()).some(e=>e.mark==='saved'&&e.stored!==t.families[e.shown]))t.fault('marked saved while the change on screen was not stored')
    })
    await run('failed save on a turned or small phone',async t=>{
      await t.set({rest:{fail:true}})
      await t.tap(1)
      await t.quiet()
      const again=t.page.getByRole('button',{name:'Try again'})
      if(!await again.count())return t.fault('no way to try again')
      for(const [width,height] of [[844,390],[320,568],[390,844]]){
        await t.page.setViewportSize({width,height})
        await t.quiet(250)
        if(await t.mark()!=='failed')t.fault(`the failure is no longer shown at ${width}x${height}`)
        const wrong=await again.evaluate(el=>{
          const r=el.getBoundingClientRect(), box=el.closest('[data-save]'), {clientWidth,clientHeight}=document.documentElement, bad=[]
          if(r.width<44||r.height<44)bad.push(`target is ${Math.round(r.width)}x${Math.round(r.height)}`)
          if(r.left<0||r.top<0||r.right>clientWidth+1||r.bottom>clientHeight+1)bad.push('out of reach')
          for(const [x,y] of [[r.left+r.width/2,r.top+r.height/2],[r.left+6,r.top+r.height/2],[r.right-6,r.top+r.height/2]])if(!el.contains(document.elementFromPoint(x,y))){bad.push('covered');break}
          if([box,...box.children].some(e=>getComputedStyle(e).display!=='inline'&&e.scrollWidth>e.clientWidth+1))bad.push('message cut off')
          // The bar at the bottom must stay usable while the message is up.
          for(const b of document.querySelectorAll('nav button')){const n=b.getBoundingClientRect();if(!b.contains(document.elementFromPoint(n.left+n.width/2,n.top+n.height/2))){bad.push('the message covers the tab bar');break}}
          return bad
        })
        for(const w of wrong)t.fault(`Try again at ${width}x${height}: ${w}`)
        await t.page.screenshot({path:`${out}/${tag}-saves-failed-${width}.png`})
      }
      await t.set({rest:{}})
      await again.tap()
      await t.quiet()
      if(!await t.kept(1)||await t.mark()!=='saved')t.fault('trying again after turning the phone did not store the change')
    })
  }finally{await browser.close()}
}

const engines=process.argv.includes('--both')?[chromium,webkit]:[chromium]
const server=await preview({preview:{host:'127.0.0.1',port,strictPort:true,open:false}})
try{for(const engine of engines)await check(engine)}
finally{await new Promise(done=>server.httpServer.close(done))}
if(!process.env.ONLY)for(const k of known)if(!k.seen&&!k.sometimes&&(!k.engine||engines.some(e=>e.name()===k.engine)))problems.push(`known fault no longer happens, remove it from known-save-faults.json: ${k.case}: ${k.fault}`)
writeFileSync(out+'/saves.json',JSON.stringify({problems,known:notes},null,2))
if(notes.length)console.log(`Known faults, waiting for the save fix (${notes.length}):\n  `+notes.join('\n  '))
if(problems.length){console.error('FAIL\n  '+problems.join('\n  '));process.exitCode=1}
else console.log(`PASS: saving, ${engines.map(e=>e.name()).join(' and ')}`)
