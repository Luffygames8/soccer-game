// Shared by the browser checks: what makes a screen acceptable, and the career stored on the device.

/** Everything wrong with the screen now showing: overflow, cut or broken text, and controls a thumb cannot use. */
export const faults=page=>page.evaluate(()=>{
  const main=document.querySelector('.screen'), bad=[]
  // Not innerWidth: a phone browser widens that to fit whatever sticks out.
  const {clientWidth:wide,clientHeight:tall}=document.documentElement
  const text=el=>(el.getAttribute('aria-label')||el.textContent||el.tagName).trim().replace(/\s+/g,' ').slice(0,40)
  if(main.scrollWidth>main.clientWidth+1||document.documentElement.scrollWidth>wide+1)bad.push('sideways overflow')
  if(!main.querySelector('h1'))bad.push('no heading')
  const words=main.innerText
  if(/\b(undefined|NaN|Infinity|null)\b|\[object /.test(words))bad.push('broken text: '+/.{0,30}(\b(undefined|NaN|Infinity|null)\b|\[object ).{0,20}/.exec(words)[0])
  if(/\b(professionalism|impulsiveness|outspokenness|resilience|ceiling \d+)\b/i.test(words))bad.push('hidden trait shown')
  for(const el of main.querySelectorAll('button, .col, dd, h1, h2, b, td, th')){
    if(getComputedStyle(el).display!=='inline'&&el.scrollWidth>el.clientWidth+1)bad.push('cut off: '+text(el))
  }
  // A name broken in the middle of a word is there but cannot be read at a glance.
  for(const el of main.querySelectorAll('.who b, h1, h2, h3, button, dt')){
    for(const node of el.childNodes)if(node.nodeType===3)for(const m of node.data.matchAll(/[\p{L}\d]+/gu)){
      const range=document.createRange()
      range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length)
      const lines=new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top)))
      if(lines.size>1){bad.push('word split across lines in '+(el.closest('.row')?'a player or list row':text(el)));break}
    }
  }
  const top=main.scrollTop
  for(const el of [...document.querySelectorAll('.screen button, .screen select, .screen input, nav button')]){
    const label=el.closest('label'), target=el.matches('input[type=checkbox]')&&label?label:el
    if(!el.checkVisibility())continue
    const named=(el.getAttribute('aria-label')||el.textContent||'').trim()
    if((el.matches('button')&&!named)||(el.matches('select, input')&&!label&&!el.getAttribute('aria-label')))bad.push('no name: '+el.outerHTML.slice(0,60))
    if(main.contains(el)){
      const r=target.getBoundingClientRect(), box=main.getBoundingClientRect()
      main.scrollTop+=r.top-box.top-(box.height-r.height)/2
    }
    const r=target.getBoundingClientRect()
    // Links beside a section title are the one agreed exception to the 44 pixel target.
    if((r.width<44||r.height<44)&&!el.closest('.section-head'))bad.push(`small target ${Math.round(r.width)}x${Math.round(r.height)}: ${text(el)}`)
    if(r.left<-1||r.right>wide+1||r.top<-1||r.bottom>tall+1){
      // Something taller than the screen can still be used if its middle shows.
      if(r.height<tall*0.6||r.left<-1||r.right>wide+1){bad.push('out of reach: '+text(el));continue}
    }
    const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
    if(!hit||!(target.contains(hit)||hit.contains(target)&&hit===label))bad.push(`covered by ${hit?.tagName}.${hit?.className}: ${text(el)}`)
  }
  main.scrollTop=top
  return [...new Set(bad)]
})

const open=`new Promise((resolve,reject)=>{const q=indexedDB.open('football-annual',1);q.onupgradeneeded=()=>q.result.createObjectStore('career');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})`
/** The career text exactly as stored. */
export const stored=page=>page.evaluate(`${open}.then(db=>new Promise(resolve=>{const tx=db.transaction('career');const q=tx.objectStore('career').get('current');tx.oncomplete=()=>{db.close();resolve(q.result)}}))`)
/** Put a career on the device as if it had been saved there, before the game is opened. */
export const store=(page,text)=>page.evaluate(`${open}.then(db=>new Promise((resolve,reject)=>{const tx=db.transaction('career','readwrite');tx.objectStore('career').clear();tx.objectStore('career').put(${JSON.stringify(text)},'current');tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}))`)
