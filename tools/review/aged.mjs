// Do very old careers survive real browser storage? Careers of 30, 45 and 60 seasons are played out by the game's own
// rules, put in a browser profile on disk, and then changed, reloaded, killed, refused space, damaged, exported and imported.
//   node tools/review/aged.mjs [--both] [--reuse]     AGES=30,45,60,100  SEED=1  ONLY='killed mid-save'
// --reuse takes the careers of the last run from test-output/. After every step the whole career is compared with what it
// was, part by part, so a lost retired player, season, award or honour is named. Sizes and times are reported, never judged.
import {chromium,webkit} from 'playwright'
import {createServer,preview} from 'vite'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {closeSync,existsSync,mkdirSync,mkdtempSync,openSync,readFileSync,readdirSync,rmSync,writeFileSync,writeSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {store} from './lib.mjs'
import {rowOf,listed,shownPlayer} from '../../scripts/players.mjs'
const port=Number(process.env.AGED_PORT??4180), seed=Number(process.env.SEED??1)
const ages=(process.env.AGES??'30,45,60').split(',').map(Number).sort((a,b)=>a-b)
const out='tools/review/reports', url=`http://127.0.0.1:${port}/`
mkdirSync(out,{recursive:true})
mkdirSync('test-output',{recursive:true})
const rows=[], traces=[], losses=[]
/** Problems and timings are printed as they happen, so that a run which is cut off still says where it was. */
const problems={found:[],push(what){this.found.push(what);console.log('  problem: '+what)}}
/** Nothing in the browser may wait for ever: a page asked about storage that has died never answers. */
const within=(ms,what,work)=>{
  let timer
  return Promise.race([work,new Promise((_,no)=>{timer=setTimeout(()=>no(Error(`${what} did not finish in ${ms/1000} s`)),ms)})]).finally(()=>clearTimeout(timer))
}
const bytes=text=>Buffer.byteLength(text)
const mb=n=>Math.round(n/1e4)/100
const median=v=>Math.round([...v].sort((a,b)=>a-b)[Math.floor(v.length/2)])

/** One career, kept at each age. */
async function grow(){
  const file=age=>`test-output/aged-${seed}-${age}.json`
  if(!(process.argv.includes('--reuse')&&ages.every(a=>existsSync(file(a))))){
    const sim=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom',logLevel:'error'})
    try{
      const {createCareer,fullSeason}=await sim.ssrLoadModule('/tests/helpers.ts'), {serialize}=await sim.ssrLoadModule('/src/sim/save.ts')
      let s=createCareer(seed)
      for(let year=1;year<=ages.at(-1);year++){s=fullSeason(s);if(ages.includes(year))writeFileSync(file(year),serialize(s))}
    }finally{await sim.close()}
  }
  return ages.map(age=>({age,text:readFileSync(file(age),'utf8')}))
}

/** The career in parts, without the one plan these checks change. */
function parts(text,person){
  const s=JSON.parse(text)
  delete s.rev
  const p=s.people[person]
  if(p){delete p.focus;delete p.planOwn}
  const {people,...rest}=s, of=v=>createHash('sha1').update(JSON.stringify(v)).digest('hex')
  const found=Object.fromEntries(Object.entries(rest).map(([k,v])=>[k,of(v)]))
  for(const [id,p] of Object.entries(people))found[`player ${id} (${p.squad})`]=of(p)
  return found
}
const differs=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k])

/** A small disk of its own for the browser profile, so that it can really be filled. Null where this may not mount one. */
const DISK=400
const root=(...args)=>execFileSync(process.getuid()===0?args[0]:'sudo',process.getuid()===0?args.slice(1):['-n',...args],{stdio:['ignore','ignore','ignore']})
function disk(dir){try{root('mount','-t','tmpfs','-o',`size=${DISK}m,mode=1777`,'tmpfs',dir);return true}catch{return false}}
function fill(dir){
  const file=openSync(join(dir,'filler'),'w')
  try{for(let size=1<<20;size>=512;)try{writeSync(file,Buffer.alloc(size,1))}catch(e){if(e.code!=='ENOSPC')throw e;size>>=1}}finally{closeSync(file)}
}

/** Every process started for this profile, so that a kill leaves nothing behind to finish the write. */
function family(dir){
  const all=readdirSync('/proc').filter(d=>/^\d+$/.test(d)).flatMap(pid=>{
    try{return [{pid:+pid,parent:+/\) \S (\d+)/.exec(readFileSync(`/proc/${pid}/stat`,'utf8'))[1],args:readFileSync(`/proc/${pid}/cmdline`,'utf8')}]}catch{return []}
  })
  const mine=new Set(all.filter(p=>p.args.includes(dir)).map(p=>p.pid))
  for(let grew=true;grew;){grew=false;for(const p of all)if(!mine.has(p.pid)&&mine.has(p.parent)){mine.add(p.pid);grew=true}}
  return [...mine]
}

async function check(engine,{age,text}){
  const tag=engine.name(), row={engine:tag,seasons:age,MB:mb(bytes(text))}
  const original=JSON.parse(text)
  const dir=mkdtempSync(join(tmpdir(),'aged-')), small=disk(dir)
  let context, page, person, before
  const launch=async()=>{
    context=await engine.launchPersistentContext(dir,{viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',acceptDownloads:true,
      ...(engine===chromium&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})})
    page=context.pages()[0]??await context.newPage()
    page.setDefaultTimeout(Number(process.env.WAIT??30_000))
    page.on('dialog',d=>d.accept())
    page.on('pageerror',e=>problems.push(`${tag} ${age} page error ${e.message}`))
    // A store with no room, for an engine whose quota cannot be set from outside.
    await page.addInitScript(()=>{
      addEventListener('pagehide',()=>{
        sessionStorage.setItem('left',document.querySelector('[data-save]')?.getAttribute('data-save')??'nothing')
        sessionStorage.setItem('shown',String([...document.querySelectorAll('.choice')].findIndex(c=>c.getAttribute('aria-pressed')==='true')))
      })
      // The order the save's transactions were made and ended in, written synchronously so that a reload keeps it.
      // Only while `trace` is set: each line says when (ms), which transaction of this page, and what.
      let made=0
      const tracing=()=>sessionStorage.getItem('trace')
      const note=line=>{if(tracing())localStorage.setItem('trace',(localStorage.getItem('trace')??'')+`${Math.round(performance.now())} ${line}\n`)}
      addEventListener('click',()=>note('tap'),true)
      addEventListener('pagehide',()=>note('page hidden'))
      const transaction=IDBDatabase.prototype.transaction
      IDBDatabase.prototype.transaction=function(...a){
        const tx=transaction.apply(this,a), n=++made
        tx.__n=n
        if(!tracing())return tx
        note(`t${n} made ${a[1]??'readonly'}`)
        for(const type of ['complete','abort','error'])tx.addEventListener(type,()=>note(`t${n} ${type}`))
        return tx
      }
      for(const what of ['get','getAllKeys','put','delete']){
        const real=IDBObjectStore.prototype[what]
        IDBObjectStore.prototype[what]=function(...a){
          if(!tracing())return real.apply(this,a)
          const n=this.transaction.__n, key=what==='put'?a[1]:a[0]??''
          note(`t${n} ${what} ${String(key)}`)
          const request=real.apply(this,a)
          request.addEventListener('success',()=>note(`t${n} ${what} ${String(key)} done`))
          return request
        }
      }
      const put=IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put=function(...a){if(window.__full||sessionStorage.getItem('full'))throw new DOMException('no room','QuotaExceededError');return put.apply(this,a)}
    })
  }
  /** Stop the browser dead, as a phone does to an app it needs the memory of. */
  const end=async()=>{
    for(const pid of family(dir))try{process.kill(pid,'SIGKILL')}catch{}
    await within(5_000,'closing',context.close()).catch(()=>{})
  }
  const ready=()=>page.locator('.clubbar').waitFor()
  const open=async()=>{await page.goto(url);await ready()}
  const records=(change)=>page.evaluate(change=>new Promise((resolve,reject)=>{
    const q=indexedDB.open('football-annual',1)
    q.onerror=()=>reject(q.error)
    q.onsuccess=()=>{
      const db=q.result, tx=db.transaction('career',change?'readwrite':'readonly'), s=tx.objectStore('career'), found={}
      for(const [k,v] of Object.entries(change??{}))s.put(v,k)
      s.openCursor().onsuccess=e=>{const c=e.target.result;if(c){found[c.key]=c.value;c.continue()}}
      tx.oncomplete=()=>{db.close();resolve(found)}
      tx.onabort=()=>reject(tx.error)
    }
  }),change)
  const mark=()=>page.evaluate(()=>document.querySelector('[data-save]')?.getAttribute('data-save'))
  const until=async(want,ms=Number(process.env.WAIT??30_000))=>{await page.locator(`[data-save="${want}"]`).waitFor({timeout:ms,state:'attached'})}
  const plan=async()=>{
    await page.locator('nav').getByRole('button',{name:'Academy',exact:true}).tap()
    await page.getByRole('tab',{name:'Prospects',exact:true}).tap()
    await page.locator('.screen button.row:has(.portrait)').first().waitFor()
    person??=(await listed(page))[0]
    await (await rowOf(page,person)).tap()
    if(await shownPlayer(page)!==person)throw Error('opened the wrong player')
    await page.locator('.choice').first().waitFor()
  }
  const focus=text=>JSON.parse(text).people[person].focus??null
  let families
  const same=(name,text,what='the stored career')=>{
    if(typeof text!=='string')return fault(name,what+' is missing')
    const lost=differs(before,parts(text,person))
    if(lost.length)fault(name,`${what} differs in ${lost.length} parts: ${lost.slice(0,4).join(', ')}`)
  }
  const fault=(name,what)=>problems.push(`${tag}, ${age} seasons, ${name}: ${what}`)
  const step=async(name,body)=>{
    if(process.env.ONLY&&process.env.ONLY!==name)return
    const from=Date.now()
    try{await within(150_000*Math.ceil(Number(process.env.TRIES??6)/6),name,body(name));console.log(`  ${tag}, ${age} seasons, ${name}: ${Math.round((Date.now()-from)/1000)} s`)}catch(e){
      fault(name,'could not finish: '+e.message.split('\n').slice(0,3).join(' ')+(/aged\.mjs:(\d+)/.exec(e.stack.split('\n').filter(l=>l.includes('aged.mjs')).join(' '))?.[0]??''))
      await within(5_000,'picture',page.screenshot({path:`${out}/${tag}-aged-${age}-failure.png`})).catch(()=>{})
      rmSync(join(dir,'filler'),{force:true})
      await end()
      await launch();await page.goto(url);await store(page,text);await open();await plan()
      for(const n of [1,2]){await page.locator('.choice').nth(n).tap();await until('saved')}
    }
  }
  try{
    await launch()
    await page.goto(url)
    await ready()
    await until('saved')
    await store(page,text)
    const opening=[]
    for(let i=0;i<3;i++){await open();opening.push(await page.evaluate(()=>performance.now()))}
    row.openMs=median(opening)
    if((await records()).current!==text)fault('open','opening the career changed it')
    await plan()
    // A slower processor, as on the busy machines where a loss has been seen. Chromium only.
    if(process.env.SLOW&&engine===chromium)await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.SLOW)})
    before=parts(text,person)
    await page.locator('nav').getByRole('button',{name:'Home',exact:true}).tap()
    const club=await page.locator('.clubbar').innerText()
    await plan()
    families=[]
    /** Tap a plan and time it from the touch to the Saved mark. */
    const timed=async n=>{
      await page.evaluate(()=>{window.__took=new Promise(done=>{
        let from
        addEventListener('click',()=>{from=performance.now()},{capture:true,once:true})
        const seen=new MutationObserver(()=>{if(from!==undefined&&document.querySelector('[data-save="saved"]')&&window.__pending){seen.disconnect();window.__pending=false;done(performance.now()-from)}
          else if(document.querySelector('[data-save="pending"]'))window.__pending=true})
        seen.observe(document.documentElement,{subtree:true,childList:true,attributes:true})
      })})
      await page.locator('.choice').nth(n).tap()
      return page.evaluate(()=>window.__took)
    }
    const took=[]
    for(const n of [1,2,3,1,2,3]){took.push(await timed(n));families[n]=focus((await records()).current)}
    if(new Set(families.slice(1)).size!==3)throw Error('the three focus buttons did not save three different plans')
    row.saveMs=median(took);row.slowestSaveMs=Math.round(Math.max(...took))
    if(engine===chromium){
      const cdp=await context.newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:4})
      row.save4xSlowerMs=median([await timed(1),await timed(2),await timed(3)])
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:1})
      await cdp.detach()
    }
    const held=await records()
    row.storedMB=mb(Object.values(held).reduce((a,v)=>a+bytes(v),0))
    row.reportedUseMB=mb(await page.evaluate(async()=>(await navigator.storage?.estimate?.())?.usage??0))
    same('change',held.current);same('change',held.backup,'the backup')

    /**
     * Reload with no wait at all. `left` is what the screen said as the page went: a change lost while it said
     * Saved is a false promise, one lost while it said Saving is a change the browser dropped.
     */
    const reloads=(label,quick,traced=false)=>step(label,async name=>{
      const lost=[], tries=Number(process.env.TRIES??6)
      for(let i=0;i<tries;i++){
        const n=i%3+1, first=n%3+1
        await page.evaluate(traced=>{localStorage.removeItem('trace');if(traced)sessionStorage.setItem('trace','1')},traced)
        if(quick)await page.locator('.choice').nth(first).tap()
        await page.locator('.choice').nth(n).tap()
        await page.reload();await ready()
        const {trace,shown}=await page.evaluate(()=>{sessionStorage.removeItem('trace');return {trace:localStorage.getItem('trace')??'',shown:Number(sessionStorage.getItem('shown'))}})
        // The page that opens next writes to the trace too, so only what the old page did is kept.
        const before_=trace.split('page hidden')[0].trim().split('\n')
        const now=await records(), left=await page.evaluate(()=>sessionStorage.getItem('left')), f=focus(now.current)
        const kept=f===families[n]
        if(traced)traces.push({engine:tag,seasons:age,seed,step:name,try:i+1,kept,screenShowedNewest:shown===n,lines:before_})
        if(traced&&(!kept||process.env.TRACE==='all'))console.log(`  trace, ${tag}, ${age} seasons, ${name}, try ${i+1}, ${kept?'kept':'LOST'}, newest on screen at leaving: ${shown===n}\n    ${before_.join(' | ')}`)
        if(!kept)lost.push(`${quick&&f===families[first]?'the change before it is stored':'an older change is stored'}, ${shown===n?'newest choice on screen':'newest choice NOT on screen'}, screen said ${left}`)
        // What was on screen as the page went tells a tap that never landed from a change the browser dropped.
        if(!kept){
          const screen=shown===n?'the newest choice was on screen':quick&&shown===first?'the screen still showed the first choice':'the screen showed neither choice'
          losses.push({engine:tag,seasons:age,seed,step:name,try:i+1,wanted:n,shown,left})
          console.log(`  lost, ${tag}, ${age} seasons, ${name}, try ${i+1}: ${screen}, save mark ${left}`)
        }
        same(name,now.current);same(name,now.backup,'the backup')
        await plan()
        await until('saved')
      }
      row[(quick?'lostAfterTwoQuickChanges':'lostOnReload')+(traced?'Traced':'')]=`${lost.length}/${tries}`
      if(lost.length)fault(name,`last change lost, ${lost.length} of ${tries} (${[...new Set(lost)].join('; ')})`)
    })
    await reloads('reload at once',false)
    await reloads('two quick changes, reload at once',true)
    // Writing the trace takes time of its own, so it has a lane to itself and the checks above run without it.
    await reloads('two quick changes, traced',true,true)
    await step('killed mid-save',async name=>{
      let kept=0
      for(const wait of [0,20,50,100,200,400]){
        // Whatever plan is not chosen now, so that a kept change can be told from a lost one.
        const was=focus((await records()).current), n=families.findIndex((f,i)=>i&&f!==was)
        await page.locator('.choice').nth(n).tap()
        await new Promise(r=>setTimeout(r,wait))
        const said=await mark().catch(()=>null)
        await end()
        await launch();await open()
        const now=await records()
        same(name,now.current)
        if(now.backup)same(name,now.backup,'the backup');else fault(name,'no backup')
        const f=focus(now.current)
        if(f===families[n])kept++
        else if(f!==was)fault(name,'neither the old plan nor the new one is stored')
        else if(said==='saved')fault(name,`marked saved, then lost when the browser was killed ${wait} ms after the tap`)
        await plan()
      }
      row.keptWhenKilled=`${kept}/6`
    })
    await step('no room to save',async name=>{
      const ways=[['refused writes',()=>page.evaluate(()=>{window.__full=true;sessionStorage.setItem('full','1')}),()=>page.evaluate(()=>{window.__full=false;sessionStorage.removeItem('full')})]]
      if(small)ways.push(['full disk',()=>fill(dir),()=>rmSync(join(dir,'filler'))])
      row.disk=small?'really filled':'not tried'
      for(const [way,full,free] of ways){
        await until('saved')
        const was=await records(), n=families.findIndex((f,i)=>i&&f!==focus(was.current))
        await full()
        await page.locator('.choice').nth(n).tap()
        await until('failed')
        if(way==='refused writes'){
          const now=await records()
          if(now.current!==was.current||now.backup!==was.backup)fault(name,`${way}: a refused save changed what was stored`)
        }
        // Still no room when the career is next opened. It may open or refuse to, but must not start another.
        await page.reload()
        const refused=page.getByRole('heading',{name:'Your save was left untouched'})
        await page.locator('.clubbar').or(refused).first().waitFor()
        let showed
        row[way]=await refused.count()?'would not open until there was room':'still opened'
        // A career that would not open must not be answered with a new one.
        if(row[way]==='still opened'&&(showed=await page.locator('.clubbar').innerText())!==club)fault(name,`${way}: another career was shown (${showed})`)
        await free()
        await page.reload();await ready()
        const after=await records()
        same(name,after.current);same(name,after.backup,'the backup')
        if(after.current!==was.current&&focus(after.current)!==families[n])fault(name,`${way}: something else is stored after a reload`)
        await plan()
        const next=families.findIndex((f,i)=>i&&f!==focus(after.current))
        await page.locator('.choice').nth(next).tap()
        await until('saved')
        if(focus((await records()).current)!==families[next])fault(name,`${way}: nothing is stored once there is room again`)
        await full()
        const last=families.findIndex((f,i)=>i&&i!==next)
        await page.locator('.choice').nth(last).tap()
        await until('failed')
        await free()
        await page.getByRole('button',{name:'Try again'}).tap()
        await until('saved')
        const end=await records()
        if(focus(end.current)!==families[last])fault(name,`${way}: trying again did not store the change`)
        same(name,end.current)
      }
    })
    await step('previous save recovered',async name=>{
      const was=await records(), torn=was.current.slice(0,Math.floor(was.current.length*0.6))
      await records({current:torn})
      await page.reload();await ready()
      if(!/Restored the previous save/.test(await page.locator('.app').innerText()))fault(name,'nothing says the previous save was opened')
      if(await page.locator('.toast').count())await page.locator('.toast').tap()
      await plan()
      const n=families.findIndex((f,i)=>i&&f!==focus(was.backup))
      await page.locator('.choice').nth(n).tap()
      await until('saved')
      const now=await records()
      same(name,now.current)
      if(focus(now.current)!==families[n])fault(name,'a change to the recovered career was not stored')
      if(now.damaged!==torn)fault(name,'the damaged save was not set aside')
      if(now.backup!==was.backup)fault(name,'the good backup was replaced by the damaged save')
    })
    await step('export and import',async name=>{
      const settings=async()=>{
        await page.locator('nav').getByRole('button',{name:'Club',exact:true}).tap()
        await page.getByRole('button',{name:'Settings'}).tap()
      }
      await settings()
      const from=Date.now()
      const [file]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export career'}).tap()])
      const path=join(dir,'..',`aged-export-${tag}-${age}-${process.pid}.json`)
      try{
        await file.saveAs(path)
        row.exportMs=Date.now()-from
        const exported=readFileSync(path,'utf8'), was=(await records()).current
        if(exported!==was)fault(name,`the exported file (${bytes(exported)} bytes) is not the stored career (${bytes(was)} bytes)`)
        await page.getByRole('button',{name:'New career'}).tap()
        await until('saved')
        await page.waitForFunction(()=>document.querySelector('.clubbar'))
        for(let i=0;i<50&&JSON.parse((await records()).current).history.length;i++)await page.waitForTimeout(100)
        const fresh=JSON.parse((await records()).current)
        if(fresh.history.length)fault(name,'the new career did not replace the old one')
        await settings()
        const start=Date.now()
        await page.locator('input[type=file]').setInputFiles(path)
        await ready();await until('saved')
        let now
        for(let i=0;i<100&&(now=(await records()).current)!==exported;i++)await page.waitForTimeout(100)
        row.importMs=Date.now()-start
        if(now!==exported)fault(name,'the imported career is not the exported one')
        same(name,now)
        await page.reload();await ready()
        if((await records()).current!==exported)fault(name,'the imported career changed on reload')
      }finally{rmSync(path,{force:true})}
    })
    const s=JSON.parse((await records()).current)
    row.records=`${Object.keys(s.people).length} players, ${s.history.length} seasons, ${s.awards.length} awards, ${s.inductions.length} honours`
    for(const k of ['history','awards','inductions'])if(s[k].length!==original[k].length)fault('end',`${k} went from ${original[k].length} to ${s[k].length}`)
    rows.push(row);console.log(JSON.stringify(row))
  }finally{
    if(context)await end()
    if(small)root('umount','-l',dir)
    rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
  }
}

const engines=process.argv.includes('--both')?[chromium,webkit]:[chromium]
const server=await preview({preview:{host:'127.0.0.1',port,strictPort:true,open:false}})
/** A build from before the save fix has no mark to wait for, and saves.mjs already says what it loses. */
async function marks(){
  const browser=await engines[0].launch(engines[0]===chromium&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})
  try{const page=await browser.newPage();await page.goto(url);await page.locator('.clubbar').waitFor();return await page.locator('[data-save]').count()>0}finally{await browser.close()}
}
let ran=false
try{
  ran=await marks()
  if(ran){const careers=await grow();console.log(`Careers ready: ${careers.map(c=>`${c.age} seasons, ${mb(bytes(c.text))} MB`).join('; ')}`);for(const engine of engines)for(const career of careers)await within(900_000,`${engine.name()}, ${career.age} seasons`,check(engine,career)).catch(e=>problems.push(e.stack.split('\n').slice(0,3).join(' ')))}
}catch(e){problems.push('stopped: '+e.stack)}
finally{await new Promise(done=>server.httpServer.close(done))}
writeFileSync(out+'/aged.json',JSON.stringify({seed,problems:problems.found,rows,losses,traces},null,2))
if(problems.found.length){console.error('FAIL\n  '+problems.found.join('\n  '));process.exitCode=1}
else if(!ran)console.log('NOT RUN: this build does not mark a change as saved, so it is from before the save fix')
else console.log(`PASS: careers of ${ages.join(', ')} seasons, ${engines.map(e=>e.name()).join(' and ')}`)
process.exit()
