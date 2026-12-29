// Before-and-after pictures of the same screens, drawn by one browser on one machine.
//   node tools/review/visual.mjs [reference commit] [--gate]
// The reference is a commit, not stored images: it is built here and photographed with the same engine, fonts and
// career as the current build, so a difference comes from the game. Each build is photographed twice first, and a
// frame that does not repeat exactly is reported as unstable, never compared.
// It reports differences. With --gate it also fails on them; leave that off until the reviewer accepts the frames.
import {chromium} from 'playwright'
import {preview} from 'vite'
import pixelmatch from 'pixelmatch'
import {PNG} from 'pngjs'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
const accepted=JSON.parse(readFileSync('tools/review/visual-reference.json','utf8'))
const args=process.argv.slice(2), gate=args.includes('--gate')
const reference=args.find(a=>!a.startsWith('--'))??accepted.commit
const out='tools/review/reports/visual'
rmSync(out,{recursive:true,force:true})
mkdirSync(out,{recursive:true})
const sha=execFileSync('git',['rev-parse','--verify',reference+'^{commit}'],{encoding:'utf8'}).trim()
const work=mkdtempSync(join(tmpdir(),'visual-'))
const port=Number(process.env.VISUAL_PORT??4176)

function build(){
  execFileSync('tar',['x','-C',work],{input:execFileSync('git',['archive',sha],{maxBuffer:1<<29})})
  const lock=root=>readFileSync(join(root,'package-lock.json'),'utf8')
  if(lock(work)===lock('.'))symlinkSync(resolve('node_modules'),join(work,'node_modules'))
  else execFileSync('npm',['ci'],{cwd:work,stdio:'inherit'})
  execFileSync(process.execPath,[resolve('node_modules/vite/bin/vite.js'),'build'],{cwd:work,stdio:['ignore','ignore','inherit']})
}
/** The frames of the reviewed run, and the first screen of every tab, all from one fixed new career. */
async function photograph(browser,root){
  const server=await preview({root,configFile:false,base:'./',logLevel:'error',preview:{host:'127.0.0.1',port,strictPort:true,open:false}})
  const frames={}
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
    page.setDefaultTimeout(12_000)
    await page.addInitScript(()=>{crypto.getRandomValues=a=>{a[0]=10;return a}})
    const shoot=async name=>{
      await page.evaluate(()=>document.fonts.ready)
      await page.waitForTimeout(300)
      frames[name]=await page.screenshot({animations:'disabled'})
    }
    const tab=name=>page.locator('nav').getByRole('button',{name,exact:true}).tap()
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.locator('.clubbar').waitFor()
    await shoot('home')
    for(const name of ['Squad','Scout','Academy','Club']){await tab(name);await shoot(name.toLowerCase())}
    await page.setViewportSize({width:844,height:390});await shoot('club-side')
    await page.getByRole('tab',{name:'Projects',exact:true}).tap();await shoot('projects-side')
    await page.setViewportSize({width:390,height:844});await shoot('projects-back')
    // Unbuilt above, built here: the two are separate frames, so neither can stand in for the other.
    await page.getByRole('button',{name:'Review regional scouting desk'}).tap()
    await page.waitForTimeout(520) // an answer within half a second counts as the same double tap
    await page.getByRole('button',{name:/^Spend £/}).tap()
    await page.getByText('✓ Built').first().waitFor();await shoot('projects-built')
    await page.setViewportSize({width:844,height:390});await shoot('projects-built-side')
    await page.setViewportSize({width:390,height:844})
    await tab('Scout')
    await page.locator('.screen button.row:has(.portrait)').first().tap();await shoot('scout-report')
    await page.close()
  }finally{await new Promise(done=>server.httpServer.close(done))}
  return frames
}
const pixels=(a,b,file)=>{
  const [x,y]=[a,b].map(d=>PNG.sync.read(d))
  if(x.width!==y.width||x.height!==y.height)return -1
  const diff=new PNG({width:x.width,height:x.height})
  const count=pixelmatch(x.data,y.data,diff.data,x.width,x.height,{threshold:0,includeAA:true})
  if(count&&file)writeFileSync(file,PNG.sync.write(diff))
  return count
}
let browser
try{
  if(!existsSync('dist/index.html'))throw Error('run npm run build first')
  build()
  browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})
  const before=[await photograph(browser,work),await photograph(browser,work)]
  const after=[await photograph(browser,'.'),await photograph(browser,'.')]
  const frames=Object.keys(after[0]).map(name=>{
    writeFileSync(`${out}/${name}-before.png`,before[0][name])
    writeFileSync(`${out}/${name}-after.png`,after[0][name])
    const stable=!pixels(before[0][name],before[1][name])&&!pixels(after[0][name],after[1][name])
    return {name,stable,changedPixels:stable?pixels(before[0][name],after[0][name],`${out}/${name}-diff.png`):null}
  })
  const report={reference:sha,engine:'chromium '+browser.version(),frames}
  writeFileSync(out+'/report.json',JSON.stringify(report,null,2))
  console.log(`Reference ${sha.slice(0,7)}, ${report.engine}`)
  console.table(frames)
  const unstable=frames.filter(f=>!f.stable), changed=frames.filter(f=>f.changedPixels)
  if(unstable.length){console.error('Not repeatable: '+unstable.map(f=>f.name).join(', '));process.exitCode=1}
  if(changed.length){
    console.log(`Changed: ${changed.map(f=>f.name).join(', ')}. Look at the before, after and diff pictures.`)
    if(gate)process.exitCode=1
  }
}finally{
  await browser?.close()
  rmSync(work,{recursive:true,force:true})
}
