// Records a save with the build that wrote it, for tests/old-saves.test.ts.
//   node tools/review/record-save.mjs <commit> [...]
// Run it on the last commit before a schema change. A recorded file is evidence of what that build stored:
// add new ones, never record an existing one again.
import {createServer} from 'vite'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {brotliCompressSync} from 'node:zlib'
const dir='tests/fixtures/old-saves'
mkdirSync(dir,{recursive:true})
for(const commit of process.argv.slice(2)){
  const root=mkdtempSync(join(tmpdir(),'old-build-'))
  const tar=execFileSync('git',['archive',commit,'src','tests/helpers.ts'],{maxBuffer:1<<28})
  execFileSync('tar',['x','-C',root],{input:tar})
  const vite=await createServer({root,configFile:false,logLevel:'error',server:{middlewareMode:true,hmr:false,ws:false,watch:null},appType:'custom'})
  try{
    const {createCareer,dispatch,fullSeasonEnd,playMatch}=await vite.ssrLoadModule('/tests/helpers.ts')
    const {parseSave,serialize}=await vite.ssrLoadModule('/src/sim/save.ts')
    const known=execFileSync('git',['show',commit+':src/sim/commands.ts'],{encoding:'utf8'})
    let s=createCareer(16)
    const did=new Set()
    /** A manager's action, if this build has it and allows it. */
    const attempt=command=>{
      if(!known.includes(`case '${command.type}'`))return
      const out=dispatch(s,command)
      if(!out.error&&out.state!==s){s=out.state;did.add(command.type)}
    }
    const mine=squad=>Object.values(s.people).filter(p=>p.clubId===s.userClub&&p.squad===squad).map(p=>p.id)
    // Leave behind the kinds of record that later builds had to migrate.
    const manage=()=>{
      attempt({type:'project',kind:s.season?'desk':'coaching',region:s.season?'Iberia':undefined})
      attempt({type:'coach',personIds:mine('academy').slice(-2)})
      attempt({type:'focus',personId:mine('academy')[0],focus:'P'})
      attempt({type:'focus',personId:mine('senior')[3],focus:'T'})
      attempt({type:'retrain',personId:mine('senior')[5],role:'CM'})
      attempt({type:'promise',personId:mine('senior')[4]})
      attempt({type:'pauseReports',value:true})
      for(const p of Object.keys(s.dossiers).slice(0,2))attempt({type:'shortlist',personId:p})
      for(const x of s.scouts)attempt({type:'scout',scoutId:x.id,personId:null,region:'Iberia'})
      for(const p of mine('academy'))if(!did.has('promote'))attempt({type:'promote',personId:p})
    }
    for(let i=0;i<14;i++){
      if(i===0||i===7)manage()
      s=playMatch(s)
    }
    s=fullSeasonEnd(s)
    for(let i=0;i<5;i++){
      if(i===0||i===4)manage()
      s=playMatch(s)
    }
    const text=serialize(s)
    parseSave(text)
    const file=`${dir}/schema${String(s.schema).padStart(2,'0')}-rules${s.rules}-${commit.slice(0,7)}.json.br`
    if(existsSync(file))throw Error(file+' exists: a recorded save is never replaced')
    const packed=brotliCompressSync(text)
    writeFileSync(file,packed)
    console.log(file,packed.length,[...did].join(' '))
  }finally{
    await vite.close()
    rmSync(root,{recursive:true,force:true})
  }
}
