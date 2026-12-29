// Test comparison against known inputs without touching real review reports.
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {PNG} from 'pngjs'
import assert from 'node:assert/strict'
const cwd=mkdtempSync(join(tmpdir(),'review-'))
function run(script,status,...args){
  const p=spawnSync(process.execPath,[resolve('tools/review/'+script+'.mjs'),...args],{cwd,encoding:'utf8'})
  assert.equal(p.status,status,p.stderr)
  return p.stdout
}
function put(name,data){writeFileSync(join(cwd,name),data)}
try{
  const one=new PNG({width:1,height:1})
  one.data.fill(255)
  put('white.png',PNG.sync.write(one))
  one.data[0]=0
  put('cyan.png',PNG.sync.write(one))
  assert.match(run('diff',0,'white.png','white.png'),/changedPixels: 0/)
  assert.match(run('diff',1,'white.png','cyan.png'),/changedPixels: 1/)
  console.log('Image checks passed')
}finally{rmSync(cwd,{recursive:true,force:true})}
