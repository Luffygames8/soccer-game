import {chromium,webkit} from 'playwright'
import {preview} from 'vite'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const out='tools/review/reports'
mkdirSync(out,{recursive:true})
const host='127.0.0.1'
const server=await preview({preview:{host,port:4174,strictPort:true,open:false}})
const errors=[]
try {
 for(const engine of process.argv.includes('--both')?[chromium,webkit]:[chromium]){
  const browser=await engine.launch(engine===chromium&&process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})
  const tag=engine.name()
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
    page.setDefaultTimeout(12000)
    // A fixed career, as scripts/e2e.mjs does, so a failure can be reproduced.
    await page.addInitScript(()=>{crypto.getRandomValues=a=>{a[0]=10;return a}})
    page.on('console',m=>{if(m.type()==='error'&&!m.location().url.endsWith('/favicon.ico'))errors.push(tag+' console '+m.text()+' '+m.location().url)})
    page.on('pageerror',e=>errors.push(tag+' '+e.message))
    // A control counts only if a thumb can use it: wholly on screen, not cut off by a
    // scrolling box, and on top at its centre and near each edge.
    async function usable(name,locator,{scroll=true}={}){
      await locator.waitFor({state:'visible'})
      // Scroll only the boxes a thumb can scroll. scrollIntoView would also move hidden-overflow
      // ones and make a clipped control look reachable.
      if(scroll)await locator.evaluate(el=>{
        for(let p=el.parentElement;p;p=p.parentElement){
          if(!/auto|scroll/.test(getComputedStyle(p).overflowY))continue
          const r=el.getBoundingClientRect(), box=p.getBoundingClientRect()
          p.scrollTop+=r.top-box.top-(box.height-r.height)/2
        }
      })
      const problem=await locator.evaluate(el=>{
        const r=el.getBoundingClientRect()
        const outside=b=>r.left<b.left-1||r.right>b.right+1||r.top<b.top-1||r.bottom>b.bottom+1
        if(outside({left:0,top:0,right:document.documentElement.clientWidth,bottom:document.documentElement.clientHeight}))return 'off screen'
        for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){
          const s=getComputedStyle(p)
          if((s.overflowX!=='visible'||s.overflowY!=='visible')&&outside(p.getBoundingClientRect()))return 'clipped by .'+p.className
        }
        const x=r.left+r.width/2, y=r.top+r.height/2
        for(const [px,py] of [[x,y],[x,r.top+4],[x,r.bottom-4],[r.left+8,y],[r.right-8,y]]){
          const hit=document.elementFromPoint(px,py)
          if(!hit||!el.contains(hit))return 'covered by '+(hit?hit.tagName+'.'+hit.className:'nothing')
        }
        return null
      })
      assert.equal(problem,null,name+' control '+problem)
    }
    async function capture(name,locator,options){
      await locator.waitFor({state:'visible'})
      await page.evaluate(()=>document.fonts.ready)
      await page.waitForTimeout(400)
      await usable(name,locator,options)
      await page.screenshot({path:out+'/'+tag+'-'+name+'.png',animations:'disabled'})
      // .screen hides its own sideways overflow, so the document width alone never shows it.
      assert.ok(await page.evaluate(()=>{
        const main=document.querySelector('.screen')
        return !!main&&main.scrollWidth<=main.clientWidth+1&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+1
      }),name+' horizontal overflow')
    }
    /** The stored career, exactly as it sits on the device. */
    const stored=()=>page.evaluate(()=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('football-annual',1)
      req.onerror=()=>reject(req.error)
      req.onsuccess=()=>{
        const db=req.result
        const tx=db.transaction('career')
        const current=tx.objectStore('career').get('current')
        tx.oncomplete=()=>{db.close();resolve(current.result)}
      }
    }))
    const bought=raw=>{
      const s=JSON.parse(raw)
      return {projects:s.projects?.length??0,payments:s.txns.filter(t=>t.kind==='project').length}
    }
    const button=name=>page.getByRole('button',{name}).first()
    const nav=async when=>{
      for(const name of ['Home','Squad','Scout','Academy','Club'])
        await usable(when+' '+name,page.locator('nav').getByRole('button',{name,exact:true}),{scroll:false})
    }
    try{
      await page.goto('http://127.0.0.1:4174/')
      // Play match must be usable without any scrolling.
      await capture('portrait',button(/Play match/),{scroll:false})
      await page.locator('nav').getByRole('button',{name:'Club',exact:true}).tap()
      const projects=page.getByRole('tab',{name:'Projects'})
      await capture('landscape-ready',projects,{scroll:false})
      await page.setViewportSize({width:844,height:390})
      await capture('landscape',projects,{scroll:false})
      await nav('landscape')
      await projects.tap()
      const review=button('Review regional scouting desk')
      // The reviewed return frame shows the project unbuilt. Built, further down, is a frame of its own.
      await page.setViewportSize({width:390,height:844})
      await capture('return',review,{scroll:false})
      await page.setViewportSize({width:844,height:390})
      await capture('projects-landscape',review)
      const before=await stored()
      await review.tap()
      const keep=button('Keep the money')
      await capture('confirm-landscape',keep)
      await keep.tap()
      assert.equal(await stored(),before,'cancelling a project changed the career')
      await usable('review again',review)
      await review.tap()
      const spend=button(/^Spend £/)
      await usable('spend',spend)
      // Answers within half a second of opening are ignored as part of the same double tap.
      await page.waitForTimeout(520)
      await spend.tap()
      const built=page.getByText('✓ Built').first()
      await built.waitFor()
      for(let i=0;i<20&&!bought(await stored()).projects;i++)await page.waitForTimeout(100)
      assert.deepEqual(bought(await stored()),{projects:1,payments:1},'project not saved exactly once')
      await page.setViewportSize({width:390,height:844})
      await nav('portrait')
      await page.reload()
      await page.locator('.clubbar').waitFor()
      await page.locator('nav').getByRole('button',{name:'Club',exact:true}).tap()
      await projects.tap()
      await built.waitFor()
      assert.deepEqual(bought(await stored()),{projects:1,payments:1},'project lost or doubled on reload')
      await capture('return-built',projects,{scroll:false})
    }catch(e){
      errors.push(tag+' '+e.message)
      await page.screenshot({path:out+'/'+tag+'-failure.png'}).catch(()=>{})
    }
  }finally{await browser.close()}
 }
 assert.deepEqual(errors,[])
}catch(e){
 if(!errors.length)errors.push(e.message)
 throw e
}finally{
 writeFileSync(out+'/browser.json',JSON.stringify({errors},null,2))
 await new Promise(resolve=>server.httpServer.close(resolve))
}
