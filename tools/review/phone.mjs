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
    async function capture(name,locator){
      await locator.waitFor({state:'visible'})
      await page.evaluate(()=>document.fonts.ready)
      await page.waitForTimeout(400)
      await page.screenshot({path:out+'/'+tag+'-'+name+'.png',animations:'disabled'})
      // .screen hides its own sideways overflow, so the document width alone never shows it.
      assert.ok(await page.evaluate(()=>{
        const main=document.querySelector('.screen')
        return !!main&&main.scrollWidth<=main.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1
      }),name+' horizontal overflow')
      const b=await locator.boundingBox()
      const {width,height}=page.viewportSize()
      assert.ok(b&&b.x>=-1&&b.x+b.width<=width+1&&b.y<height&&b.y+b.height>0,name+' control off screen')
    }
    try{
      await page.goto('http://127.0.0.1:4174/')
      const club=page.locator('nav').getByRole('button',{name:'Club',exact:true})
      await capture('portrait',page.getByRole('button',{name:/Play match/}).first())
      await club.tap()
      const projects=page.getByRole('tab',{name:'Projects'})
      await capture('landscape-ready',projects)
      await page.setViewportSize({width:844,height:390})
      await capture('landscape',projects)
      await projects.tap()
      await page.setViewportSize({width:390,height:844})
      await capture('return',page.getByRole('button',{name:/Review regional scouting desk/}).first())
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
