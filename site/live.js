'use strict'
// Photonion Live, web edition. The cover page, the resource loader and the review links.
// The interactive views (3D viewer, clearance study, apartment comparison) are the offline edition's own pages: they run
// in frames and read every resource through embedded(path,type), exactly as before. Only the loader behind it changed:
// one file per resource from a/, fetched when first needed, decompressed in the browser and checked against the
// SHA-256 in manifest.json before use.
const areas=[{"key": "A1", "title": "Garage A1", "points": 36563310, "held": 7315306, "p95": 13.0}, {"key": "A2", "title": "Garage A2", "points": 48263491, "held": 9653277, "p95": 1.737}, {"key": "A3", "title": "Garage A3", "points": 23559704, "held": 4713080, "p95": 1.881}, {"key": "A4", "title": "Garage A4", "points": 45422458, "held": 9083489, "p95": 1.691}, {"key": "A5", "title": "Garage A5", "points": 31292211, "held": 6260083, "p95": 2.199}, {"key": "B3", "title": "Garage B3", "points": 101329851, "held": 20267618, "p95": 2.75}, {"key": "02000", "title": "Station 02000", "points": 10949275, "held": 2190004, "p95": 1.671}, {"key": "02001", "title": "Station 02001", "points": 10978805, "held": 2195343, "p95": 2.21}, {"key": "02002", "title": "Station 02002", "points": 10927801, "held": 2186107, "p95": 3.84}, {"key": "02003", "title": "Station 02003", "points": 10902850, "held": 2179853, "p95": 1.289}, {"key": "02004", "title": "Station 02004", "points": 10963975, "held": 2193185, "p95": 2.079}, {"key": "02005", "title": "Station 02005", "points": 10363392, "held": 2073541, "p95": 5.671}, {"key": "02006", "title": "Station 02006", "points": 10608162, "held": 2121909, "p95": 1.511}, {"key": "02007", "title": "Station 02007", "points": 10395591, "held": 2079638, "p95": 6.57}, {"key": "02008", "title": "Station 02008", "points": 10903957, "held": 2179651, "p95": 1.4}, {"key": "02009", "title": "Station 02009", "points": 10974824, "held": 2194112, "p95": 1.224}, {"key": "02010", "title": "Station 02010", "points": 10854721, "held": 2171846, "p95": 1.537}], tests=[["ApartmentC", 6, 6, 0, 1], ["ApartmentD", 11, 11, 0, 0], ["ClutteredOffice Faro", 1, 1, 0, 0], ["ClutteredOffice Viametris", 1, 1, 0, 0], ["CRASLab", 6, 6, 0, 0], ["L1 C106", 1, 0, 1, 1], ["L1 CR102", 1, 1, 0, 0], ["L1 HW", 24, 13, 11, 2], ["L2 C102", 1, 0, 1, 0], ["L2 HW", 16, 7, 9, 0], ["L3 C102", 1, 0, 1, 0], ["L3 C110", 1, 1, 0, 0], ["L3 HW", 24, 15, 9, 1], ["SimpleCorridor Faro", 9, 9, 0, 0], ["SimpleCorridor Viametris", 9, 8, 1, 0]], el=id=>document.getElementById(id), dialog=el('viewer')

// ---------------------------------------------------------------- resources
const manifest=fetch('manifest.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('the resource list (manifest.json) answered HTTP '+r.status);return r.json()})
const kept=new Map()      // small decoded resources, kept for the session (a copy is handed out every time)
const flying=new Map()    // resources being fetched right now (two callers share one download)
const SMALL=4e6
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const hex=buf=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('')
const net={jobs:new Map(),retrying:0}
function showNet(){
 let got=0,total=0
 for(const j of net.jobs.values()){got+=j.got;total+=j.total}
 const box=el('net')
 if(!box)return
 if(!net.jobs.size||total<1.5e6){box.hidden=true;return}
 box.hidden=false
 box.querySelector('b').style.width=Math.min(100,100*got/total).toFixed(1)+'%'
 box.querySelector('span').textContent=(net.retrying?'Connection interrupted · retrying · ':'Loading survey data · ')+(got/1e6).toFixed(1)+' of '+(total/1e6).toFixed(1)+' MB'
}
async function readAll(res,job){
 if(!res.body)return new Uint8Array(await res.arrayBuffer())
 const reader=res.body.getReader(),parts=[]
 let size=0
 for(;;){
  const {done,value}=await reader.read()
  if(done)break
  parts.push(value);size+=value.length;job.got=Math.min(size,job.total);showNet()
 }
 const out=new Uint8Array(size)
 let at=0
 for(const p of parts){out.set(p,at);at+=p.length}
 return out
}
async function gunzip(bytes){
 return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}
// Repeat visits: verified resource files are kept in the browser's Cache Storage under their content-hash names, so a
// second visit opens the viewers without downloading them again (the ordinary HTTP cache drops large files).
const STORE='photonion-resources-v1'
const store=(async()=>{try{return self.caches?await caches.open(STORE):null}catch{return null}})()
async function fromStore(url){try{const s=await store;return s?await s.match(url):null}catch{return null}}
async function decode(body,entry){
 // The files hold gzip bytes. If a server already undid the compression (Content-Encoding), use the bytes as they are.
 let raw=body
 if(body[0]===0x1f&&body[1]===0x8b)try{raw=await gunzip(body)}catch{throw Error('damaged data (decompression failed)')}
 if(raw.length!==entry.bytes)throw Error('size '+raw.length+' instead of '+entry.bytes)
 if(crypto.subtle&&hex(await crypto.subtle.digest('SHA-256',raw))!==entry.sha256)throw Error('checksum mismatch')
 return raw
}
async function download(path,entry){
 const url=new URL('a/'+entry.file,document.baseURI).href
 const saved=await fromStore(url)
 if(saved){
  try{return await decode(new Uint8Array(await saved.arrayBuffer()),entry)}
  catch{(await store)?.delete(url).catch(()=>{})}
 }
 const job={got:0,total:entry.transfer},key=Symbol(path)
 net.jobs.set(key,job);showNet()
 let last
 try{
  for(let attempt=0;attempt<4;attempt++){
   try{
    const res=await fetch(url,{cache:attempt?'reload':'default'})
    if(!res.ok)throw Error('HTTP '+res.status)
    const body=await readAll(res,job)
    const raw=await decode(body,entry)
    store.then(s=>s?.put(url,new Response(body,{headers:{'Content-Type':'application/octet-stream'}}))).catch(()=>{})
    return raw
   }catch(e){
    last=e;job.got=0
    if(attempt<3){net.retrying++;showNet();await sleep(700*(attempt+1));net.retrying--}
   }
  }
  throw Error('Could not load '+path+' ('+last.message+'). Check the connection and try again.')
 }finally{net.jobs.delete(key);showNet()}
}
async function bytesOf(path){
 if(kept.has(path))return kept.get(path)
 if(flying.has(path))return flying.get(path)
 const m=await manifest,entry=m.assets[path]
 if(!entry)throw Error('Unavailable resource '+path)
 const job=download(path,entry)
 flying.set(path,job)
 try{
  const raw=await job
  if(entry.bytes<SMALL)kept.set(path,job)
  return raw
 }finally{flying.delete(path)}
}
// Same contract as the offline edition: a fresh object per call (callers may change the bytes they receive).
async function embedded(path,type='json'){
 const raw=await bytesOf(path)
 // The verified schedules contain portable fragments. Make the last column clickable outside
 // the browser too, preserving the UTF-8 BOM and avoiding any query or hash from the current visit.
 if(path==='data/garage/Ends.csv'||path==='data/garage/Service-gaps.csv'){
  const base=new URL('./',location.href).href.replaceAll(',','%2C')
  const csv=new TextDecoder('utf-8',{ignoreBOM:true}).decode(raw).replace(/,#\/a1\?/g,()=>','+base+'#/a1?')
  return new Response(csv,{headers:{'Content-Type':'text/csv;charset=utf-8'}})[type]()
 }
 return new Response(raw.slice())[type]()
}
const issue=err=>{console.error(err);el('status').textContent='Unable to open this resource. '+(err?.message||'')+' Use a recent version of Chrome, Edge, Firefox or Safari with WebGL enabled.'}
const object=async(name,mime)=>URL.createObjectURL(new Blob([await embedded(name,'arrayBuffer')],{type:mime}))
async function save(name){
 const a=document.createElement('a')
 a.download=name.split('/').pop()
 a.href=await object(name,'application/octet-stream')
 document.body.append(a);a.click();a.remove()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

window.surveyList=areas
const shots=[
 ['A1','Overview','mode=split'],
 ['pipe','Pipework','view=pipe&mode=split&part=PIP-011&station=28'],
 ['door','Double door','page=openings&opening=DOR-001'],
 ['bay','Ducts','view=inside&camera=6.1,10.1,1.32,12.81,6.38,1.89,69,.45,2.8'],
 ['opening','Passage','page=openings&opening=OPN-003'],
 ['hall','Aisle','view=inside&camera=6.41,17.56,1.4,7.74,5.78,2.23,72,.46,3.1'],
 ['plan','Parking','view=parking&mode=split']
]
const stops=[
 ['Scan and model','mode=split'],
 ['Pipe diameter','view=pipe&mode=split&part=PIP-011&station=28'],
 ['Wall openings','page=openings&opening=DOR-001'],
 ['Clearance','section'],
 ['Model evidence','quality'],
 ['Reference IFC','ApartmentC'],
 ['Review queue','page=review'],
 ['Handoff','page=handover']
]
let glUsable
function graphics(){
 if(glUsable===undefined){
  try{
   const context=document.createElement('canvas').getContext('webgl2')
   glUsable=!!context
   context?.getExtension('WEBGL_lose_context')?.loseContext()
  }catch{glUsable=false}
 }
 return glUsable
}
function safeView(dest){
 const v=el('frame')
 v.innerHTML='<div class="alternative"><div><span>Photonion &nbsp; / &nbsp; Browser presentation</span><h2>3D graphics are unavailable</h2><p>This browser could not start WebGL. The paired views, live section study, printable brief and exports work without it.</p><div class="flex"><button class="cta lime" id="goSection">Open clearance study</button><button data-download="Photonion-Garage-A1.pdf">Meeting brief ↓</button></div></div></div>'
 el('goSection').onclick=()=>{if(tour>=0)step(3);else openViewer('section')}
}
const title=dest=>dest==='section'?'Overhead clearance':dest==='quality'?'Model evidence':dest.startsWith('cloud=')?'Survey explorer':dest.startsWith('Apartment')?'Apartment comparison':'Garage A1'
let position=0,version=0,ticket=0,pairURL,tour=-1,sweepID,stack=[],now,owned=false,shotIndex=0
const range=el('slider'),select=el('area')
function wipe(){
 el('scene').style.setProperty('--cut',range.value+'%')
 el('left').hidden=range.value<16
 el('right').hidden=range.value>84
}
function stopSweep(){cancelAnimationFrame(sweepID);el('wipeRun').lastChild.nodeValue='Reveal'}
function animate(first=false){
 stopSweep()
 const start=performance.now(),value=+range.value
 const ease=x=>.5-.5*Math.cos(x*Math.PI)
 function tick(t){
  const f=Math.min(1,Math.max(0,(t-start)/(first?2050:3900)))
  range.value=first?92-52*ease(f):f<.27?value+(99-value)*ease(f/.27):f<.78?99-98*ease((f-.27)/.51):1+39*ease((f-.78)/.22)
  wipe()
  if(f<1)sweepID=requestAnimationFrame(tick);else stopSweep()
 }
 el('wipeRun').lastChild.nodeValue='Pause';sweepID=requestAnimationFrame(tick)
}
range.onpointerdown=stopSweep
range.oninput=()=>{stopSweep();wipe()}
el('wipeRun').onclick=()=>el('wipeRun').textContent.includes('Pause')?stopSweep():animate()
const cache=new Map()
function cached(name){if(!cache.has(name))cache.set(name,object(name,'image/jpeg'));return cache.get(name)}
const thumbs=[]
for(const [i,[key,label]] of shots.entries()){
 const b=document.createElement('button'),img=new Image()
 img.alt='';b.append(img,document.createTextNode(label));b.dataset.shot=i
 el('filmstrip').appendChild(b);b.onclick=()=>area(0,i,true).catch(issue)
 thumbs.push(()=>cached(key+'-model.jpg').then(url=>img.src=url))
}
async function area(n,shot=0,user=false){
 stopSweep()
 const seq=++version
 position=(n+areas.length)%areas.length
 const c=areas[position],a1=position===0,k=a1?shots[shot][0]:c.key
 select.selectedIndex=position
 el('inspect').disabled=true
 const urls=await Promise.all(['model','scan'].map(mode=>cached(k+'-'+mode+'.jpg')))
 const both=urls.map(url=>{const i=new Image();i.src=url;return i})
 await Promise.all(both.map(i=>i.decode()))
 if(seq!==version)return
 shotIndex=a1?shot:0
 el('scene').classList.toggle('overview',!a1)
 el('scene').classList.toggle('floor',k==='plan')
 el('model').src=urls[0];el('scan').src=urls[1]
 el('filmstrip').hidden=!a1
 for(const b of el('filmstrip').children)b.setAttribute('aria-pressed',+b.dataset.shot===shot)
 el('right').textContent=a1?'IFC model':'Surface mesh'
 el('num').textContent=String(position+1).padStart(2,'0')+' / '+areas.length
 el('info').textContent=c.points.toLocaleString('en-US')+' source points · P95 '+c.p95.toFixed(2)+' mm to '+(a1?'IFC':'mesh')
 document.querySelector('.intro .note').textContent=(c.key.startsWith('0')?'Construction station':'Underground garage')+' / '+c.key
 document.querySelector('.intro p').textContent=a1?'Drag the divider to compare the scan and model. Choose a view below to inspect a different part of the garage.':'Compare the scan and surface mesh, then explore the sampled points in 3D. Use the arrows to switch surveys.'
 const b=el('inspect')
 b.firstChild.nodeValue=!a1?'Orbit scan ':shot===2||shot===4?'Check opening ':'Explore in 3D '
 b.dataset.open=a1?shots[shot][2]:'cloud='+c.key
 b.disabled=false
 el('leafLink').hidden=!['A3','A4','A5'].includes(c.key)
 el('leafLink').dataset.open='page=openings&opening='+c.key+'-L01'
 range.value=a1?40:50;wipe()
 el('scene').dataset.area=c.key;el('scene').dataset.shot=k
 if(user&&!dialog.open)setRoute(coverRoute())
 if(seq===1&&!matchMedia('(prefers-reduced-motion: reduce)').matches)animate(true)
}
function resetFrame(){
 ++ticket;el('frame').replaceChildren()
 if(pairURL)URL.revokeObjectURL(pairURL)
 pairURL=null
}
function gallery(){dialog.close();el('top').scrollIntoView();select.focus()}
function clearStack(){document.querySelectorAll('#cached').forEach(c=>c.remove());stack=[]}
function closeViewer(){
 if(stack.length){
  const entry=stack.pop()
  if(entry.saved){
   resetFrame();now=entry.dest;viewState=entry.state||'';el('frame').remove();entry.saved.parentElement.id='frame'
   entry.saved.hidden=false
   el('heading').textContent=title(now)
   el('back').textContent=stack.length?'← Back':tour>=0?'× Exit tour':'← Back'
   setRoute(viewRoute())
   return
  }
  return openViewer(entry.dest,true,entry.state)
 }
 dialog.close()
}
function cleanup(){
 if(dialog.open)return
 resetFrame();tour=-1;clearStack();now=null;hideNote()
 if(owned&&document.fullscreenElement)document.exitFullscreen().catch(()=>{})
 owned=false
 leaveHistory()
}
dialog.addEventListener('close',cleanup)
el('back').onclick=()=>{if(history.state?.photon==='viewer'&&!stack.length&&!expectPop)history.back();else closeViewer()}
el('full').hidden=!document.fullscreenEnabled
el('full').onclick=async()=>{if(document.fullscreenElement)await document.exitFullscreen();else{await document.documentElement.requestFullscreen();owned=true}}
function step(n){
 if(n>=stops.length){dialog.close();el('handoff').scrollIntoView();return}
 tour=Math.max(0,n);clearStack();openViewer(stops[tour][1],true)
}
el('tour').onclick=()=>step(graphics()?0:3)
el('steps').innerHTML=stops.map(([s],i)=>'<option value="'+i+'">'+(i+1)+' / '+stops.length+' · '+s+'</option>').join('')
el('steps').onchange=()=>step(+el('steps').value)
el('retreat').onclick=()=>step(tour-1)
el('advance').onclick=()=>{if(!graphics()&&tour===3){dialog.close();el('handoff').scrollIntoView();return}step(tour+1)}
function arrow(ev){
 if(glUsable===false)return
 if(!dialog.open||tour<0||ev.defaultPrevented||ev.ctrlKey||ev.metaKey||ev.altKey||['INPUT','TEXTAREA','SELECT','CANVAS'].includes(ev.target.tagName)||ev.target.closest?.('[role=slider]'))return
 if(ev.key==='ArrowRight'||ev.key==='PageDown'){ev.preventDefault();step(tour+1)}
 if((ev.key==='ArrowLeft'||ev.key==='PageUp')&&tour>0){ev.preventDefault();step(tour-1)}
}
document.addEventListener('keydown',arrow)
const activeFrame=()=>el('frame').querySelector('iframe')
async function openViewer(dest,internal=false,state=''){
 stopSweep();hideNote()
 const want=checkAfterLoad;checkAfterLoad=null
 const wasOpen=dialog.open
 if(!dialog.open){clearStack();if(!internal)tour=-1}
 else if(!internal&&now!==dest){
  const saved=activeFrame()
  if(saved&&['quality','section'].includes(now)){
   saved.hidden=true
   el('frame').id='cached'
   const container=document.createElement('div')
   container.id='frame';dialog.append(container)
   stack.push({dest:now,saved,state:viewState})
  }else stack.push({dest:now,state:viewState})
 }
 const active=activeFrame()
 const reuse=dialog.open&&internal&&tour>=0&&active&&title(dest)==='Garage A1'&&title(now)==='Garage A1'&&active.contentDocument?.body?.dataset.ready==='A1'&&typeof active.contentWindow.goToStop==='function'
 now=dest;viewState=state
 if(!reuse)resetFrame()
 const seq=ticket,pairs=dest.startsWith('Apartment'),section=dest==='section'
 if(!dialog.open)dialog.showModal()
 if(wasOpen)setRoute(viewRoute());else enterHistory(viewRoute())
 el('heading').textContent=title(dest)
 el('heading').hidden=tour>=0
 el('back').textContent=stack.length?'← Back':tour>=0?'× Exit tour':'← Back'
 el('steps').hidden=tour<0;el('steps').value=tour
 el('retreat').hidden=tour<=0
 el('advance').textContent=tour<0?'Start tour →':tour===stops.length-1?'Finish':'Next →'
 el('nextLabel').textContent=tour>=0&&tour<stops.length-1?stops[tour+1][0]:''
 el('progress').style.width=(tour+1)/stops.length*100+'%'
 if(tour===3&&!graphics()){el('advance').textContent='Files →';el('retreat').hidden=el('steps').hidden=true;el('nextLabel').textContent='';el('heading').hidden=false}
 if(!section&&!graphics())return safeView(dest)
 if(reuse)return active.contentWindow.goToStop(dest)
 el('frame').innerHTML='<div id="wait" role="status">Opening '+title(dest).toLowerCase()+'…</div>'
 try{
  const iframe=document.createElement('iframe')
  iframe.title=title(dest)
  iframe.allow='fullscreen; clipboard-write'
  const src=await embedded(pairs?'pairs.html':section?'section.html':'app.html','text')
  if(seq!==ticket||!dialog.open)return
  iframe.addEventListener('load',()=>{
   try{iframe.contentDocument?.addEventListener('keydown',arrow)}catch{}
   if(pairs)try{iframe.contentWindow.addEventListener('hashchange',()=>{if(activeFrame()===iframe)takeState(iframe.contentWindow.location.hash.slice(1),iframe.contentWindow)})}catch{}
   // The survey explorer switches surveys inside the frame: follow it so the address names the survey on screen.
   if(kindOf(dest)==='survey')try{
    const body=iframe.contentDocument.body
    new MutationObserver(()=>{
     const k=body.dataset.ready
     if(activeFrame()!==iframe||!k||!areas.some(a=>a.key===k)||now.startsWith('cloud='+k))return
     now='cloud='+k;viewState='';if(tour<0)setRoute(viewRoute())
    }).observe(body,{attributes:true,attributeFilter:['data-ready']})
   }catch{}
  })
  if(pairs){
   pairURL=URL.createObjectURL(new Blob([src],{type:'text/html;charset=utf-8'}))
   iframe.src=pairURL+'#'+(state||dest)
  }else{
   iframe.name=section&&state?'section?'+state:dest;iframe.srcdoc=src
  }
  el('frame').replaceChildren(iframe)
  if(want)confirmRestored(iframe,want,seq)
 }catch(e){
  issue(e)
  el('frame').innerHTML='<div class="alternative"><div><span>Photonion</span><h2>This view could not be opened</h2><p></p><div class="flex"><button class="cta lime" id="retryOpen">Try again</button></div></div></div>'
  el('frame').querySelector('p').textContent=e?.message||String(e)
  el('retryOpen').onclick=()=>openViewer(dest,true,state)
 }
}
document.addEventListener('click',ev=>{
 const btn=ev.target.closest('button')
 if(btn?.dataset.open)openViewer(btn.dataset.open)
 if(btn?.dataset.download)save(btn.dataset.download).catch(issue)
})
for(const c of areas)select.add(new Option(c.title,c.key))
select.onchange=()=>{area(select.selectedIndex,0,true).catch(issue)}
el('prev').onclick=()=>area(position-1,0,true).catch(issue)
el('next').onclick=()=>area(position+1,0,true).catch(issue)
for(const row of tests){
 const tr=el('tests').insertRow()
 for(const value of row)tr.insertCell().textContent=value
}
for(const [file,title,sub] of [
 ['Photonion-A1-detailed.ifc','Detailed IFC','Model and properties'],
 ['Photonion-A1-detailed.glb','3D geometry','GLB model'],
 ['Ends.bcfzip','Coordination issues','14 ends · BCF'],
 ['Diameter-register.csv','Pipe register','124 records · CSV'],
 ['Ends.csv','Open pipe ends','14 review links · CSV'],
 ['Service-gaps.csv','Service gaps','35 review links · CSV'],
 ['Openings.csv','Wall openings','Measurements · CSV'],
 ['Detail-schedule.csv','Detail schedule','Component list · CSV']]){
 const btn=document.createElement('button')
 btn.dataset.download='data/garage/'+file
 btn.innerHTML='<span>'+title+'<small>'+sub+'</small></span><svg class="arrow"><use href="#down"/></svg>'
 el('files').append(btn)
}

// ---------------------------------------------------------------- review links
// The address bar always names what is on screen, so a reload or a shared link reopens the same view:
//   #/a1?part=PIP-011&station=28&camera=...   Garage A1 viewer (any state its own link builder writes)
//   #/clearance?bay=BAY-098&limit=2340        clearance study       #/evidence            model evidence
//   #/survey/A3[?leaf=A3-L01]                 sampled survey        #/apartment/ApartmentC/<opening>[?view]
//   #/tour/4                                  tour stop             #/area/A3, #/area/A1?view=pipe   cover comparison
// A link that names something this edition does not have is refused with a message; it never opens something else.
let viewState='',expectPop=false,pendingPush=null,checkAfterLoad=null,known
const A1_KEYS=['camera','case','class','cloud','end','leaf','mm','mode','only','opening','page','part','point','station','view','zone','locate']
const SECTION_KEYS=['bay','limit','at']
function kindOf(dest){return dest==='section'?'clearance':dest==='quality'?'evidence':dest.startsWith('cloud=')?'survey':dest.startsWith('Apartment')?'apartment':'a1'}
function viewRoute(){
 if(tour>=0)return '#/tour/'+(tour+1)
 const s=viewState.replace(/^[?#]/,'')
 switch(kindOf(now)){
  case 'clearance':return '#/clearance'+(s?'?'+s:'')
  case 'evidence':return '#/evidence'
  case 'survey':{const q=new URLSearchParams(now);return '#/survey/'+encodeURIComponent(q.get('cloud'))+(q.get('leaf')?'?leaf='+encodeURIComponent(q.get('leaf')):'')}
  case 'apartment':return '#/apartment/'+(s||now)
  default:{const q=s||now;return '#/a1'+(q&&q!=='mode=split'?'?'+q:'')}
 }
}
function coverRoute(){
 const c=areas[position]
 return position===0&&shotIndex===0?'#/area/A1':'#/area/'+c.key+(position===0?'?view='+shots[shotIndex][0]:'')
}
const here=route=>location.pathname+location.search+route
function setRoute(route){try{history.replaceState(history.state,'',here(route))}catch(e){console.warn(e)}}
function enterHistory(route){
 if(expectPop){pendingPush=route;return}
 if(history.state?.photon==='viewer')setRoute(route)
 else history.pushState({photon:'viewer'},'',here(route))
}
function leaveHistory(){
 if(history.state?.photon==='viewer'&&!expectPop){expectPop=true;history.back()}
}
addEventListener('popstate',ev=>{
 if(expectPop){
  expectPop=false
  if(pendingPush&&dialog.open)history.pushState({photon:'viewer'},'',here(viewRoute()))
  pendingPush=null
  return
 }
 if(dialog.open){
  closeViewer()
  if(dialog.open)history.pushState({photon:'viewer'},'',here(viewRoute()))
  return
 }
 if(ev.state?.photon==='viewer')openRoute(location.hash)
})
addEventListener('hashchange',()=>{if(history.state===null&&location.hash.startsWith('#/'))openRoute(location.hash)})
let routeTimer
function takeState(state,win){
 const frame=activeFrame()
 if(!dialog.open||!frame||win!==frame.contentWindow)return
 viewState=String(state||'').replace(/^[?#]/,'').replace(/%2C/gi,',')
 // Camera moves report many times a second: write the address at most every 300 ms (browsers throttle history calls).
 if(tour<0&&!routeTimer)routeTimer=setTimeout(()=>{routeTimer=null;if(dialog.open&&tour<0)setRoute(viewRoute())},300)
}
function flushRoute(){if(routeTimer){clearTimeout(routeTimer);routeTimer=null;if(dialog.open&&tour<0)setRoute(viewRoute())}}
window.photonState=(search,win)=>takeState(search,win||activeFrame()?.contentWindow)
window.photonLink=inner=>{
 flushRoute()
 if(inner!==undefined&&now&&kindOf(now)==='apartment')return location.origin+here('#/apartment/'+inner)
 return location.href
}
window.photonLinkError=msg=>showNote('This link could not be restored exactly: '+msg+'.')
function showNote(msg){const n=el('viewNote');n.querySelector('p').textContent=msg;n.hidden=false}
function hideNote(){el('viewNote').hidden=true}
el('viewNote').querySelector('button').onclick=hideNote
function linkProblem(msg){
 const n=el('linkNote')
 n.querySelector('p').textContent='This review link could not be opened: '+msg+'. Nothing was opened.'
 n.hidden=false
 n.scrollIntoView({block:'nearest'})
}
el('linkNote').querySelector('button').onclick=()=>{el('linkNote').hidden=true;setRoute('')}
async function knownIds(){
 if(!known)known=(async()=>{
  const [m,c]=await Promise.all([manifest,embedded('complete.json')])
  const names=Object.keys(m.assets)
  const base=(dir,ext)=>names.filter(n=>n.startsWith(dir)&&n.endsWith(ext)).map(n=>n.slice(dir.length,-ext.length))
  return {
   parts:new Set([...c.parts.map(p=>p.id),...base('data/garage/details/','.json'),...base('data/garage/sections/','.json')]),
   openings:new Set(['DOR-001','DOR-002','OPN-003',...base('data/leaves/','.bin').filter(x=>/^A\d-L\d+$/.test(x))]),
   clouds:new Set(names.filter(n=>/^[A-Z0-9]+\.cloud$/.test(n)).map(n=>n.slice(0,-6))),
   leaves:new Set(base('data/leaves/','.bin')),
   complete:c
  }
 })()
 return known
}
// -> {dest,state,check} | {tour} | {area,shot} | {error} | null (not a review link)
async function parseRoute(hash){
 if(!hash.startsWith('#/'))return null
 let path=hash.slice(2),query=''
 const qi=path.indexOf('?')
 if(qi>=0){query=path.slice(qi+1);path=path.slice(0,qi)}
 const seg=path.split('/').map(s=>{try{return decodeURIComponent(s)}catch{return '\u0000'}})
 const q=new URLSearchParams(query)
 const extra=(allowed)=>[...q.keys()].find(k=>!allowed.includes(k))
 const ids=await knownIds()
 switch(seg[0]){
  case 'a1':{
   if(seg.length>1)return {error:'unknown address /'+path}
   const bad=extra(A1_KEYS);if(bad)return {error:'the setting "'+bad+'" is not part of the 3D viewer'}
   if(q.has('part')&&!ids.parts.has(q.get('part')))return {error:'element '+q.get('part')+' is not in the A1 model'}
   if(q.has('opening')&&!ids.openings.has(q.get('opening')))return {error:'opening '+q.get('opening')+' is not in this edition'}
   if(q.has('page')&&!['viewer','review','handover','openings'].includes(q.get('page')))return {error:'the page "'+q.get('page')+'" does not exist'}
   if(q.has('cloud'))return {error:'use #/survey/<area> for the survey explorer'}
   for(const k of ['station','mm','zone'])if(q.has(k)&&!/^-?\d+(\.\d+)?$/.test(q.get(k)))return {error:k+' must be a number'}
   if(q.has('camera')&&!(q.get('camera').split(',').length===9&&q.get('camera').split(',').every(v=>v!==''&&Number.isFinite(+v))))return {error:'the camera setting is malformed'}
   const dest=query||'mode=split'
   return {dest,state:query,check:['page','opening','part','case','station','end','class','zone'].filter(k=>q.has(k)).map(k=>[k,q.get(k)])}
  }
  case 'clearance':{
   if(seg.length>1)return {error:'unknown address /'+path}
   const bad=extra(SECTION_KEYS);if(bad)return {error:'the setting "'+bad+'" is not part of the clearance study'}
   const d=ids.complete
   if(q.has('limit')){const s=q.get('limit'),v=+s;if(!/^\d+$/.test(s)||v<1800||v>3500||v%10)return {error:'test height '+s+' mm is not available (1,800 to 3,500 mm in 10 mm steps)'}}
   if(q.has('bay')&&q.has('at'))return {error:'a link can name a bay or a grid sample, not both'}
   if(q.has('bay')&&!d.bays.some(b=>b.id===q.get('bay')))return {error:'bay '+q.get('bay')+' is not in the clearance study'}
   if(q.has('at')){const p=q.get('at').split(',').map(Number),inside=(v,o,n)=>v>=o-d.step/2&&v<=o+d.step*(n-.5);if(p.length!==2||!p.every(Number.isFinite)||!inside(p[0],d.x,d.w)||!inside(p[1],d.y,d.h))return {error:'grid sample '+q.get('at')+' lies outside the studied area'}}
   return {dest:'section',state:query}
  }
  case 'evidence':
   if(seg.length>1||query)return {error:'the evidence page has no link settings'}
   return {dest:'quality',state:''}
  case 'survey':{
   const key=seg[1]
   if(seg.length!==2||!ids.clouds.has(key))return {error:'survey '+(key||'(none)')+' has no sampled points in this edition'}
   const bad=extra(['leaf']);if(bad)return {error:'the setting "'+bad+'" is not part of the survey explorer'}
   if(q.has('leaf')&&!(ids.leaves.has(q.get('leaf'))&&q.get('leaf').startsWith(key+'-')))return {error:'door study '+q.get('leaf')+' does not belong to '+key}
   return {dest:'cloud='+key+(q.has('leaf')?'&leaf='+q.get('leaf'):''),state:''}
  }
  case 'apartment':{
   if(!['ApartmentC','ApartmentD'].includes(seg[1])||seg.length>3)return {error:'apartment '+(seg[1]||'(none)')+' is not in this edition'}
   return {dest:seg[1],state:path.slice('apartment/'.length)+(query?'?'+query:''),pairs:true}
  }
  case 'tour':{
   const n=+seg[1]
   if(seg.length!==2||!Number.isInteger(n)||n<1||n>stops.length)return {error:'the tour has stops 1 to '+stops.length}
   return {tour:n-1}
  }
  case 'area':{
   const i=areas.findIndex(a=>a.key===seg[1])
   if(seg.length!==2||i<0)return {error:'survey '+(seg[1]||'(none)')+' is not in this edition'}
   const shot=q.has('view')?shots.findIndex(s=>s[0]===q.get('view')):0
   if(shot<0||(shot>0&&i!==0)||extra(['view']))return {error:'view '+q.get('view')+' is not one of the A1 viewpoints'}
   return {area:i,shot}
  }
 }
 return {error:'unknown address /'+path}
}
async function openRoute(hash){
 let r
 try{r=await parseRoute(hash)}catch(e){issue(e);return}
 if(!r)return
 if(r.error){
  if(dialog.open)dialog.close()
  return linkProblem(r.error)
 }
 el('linkNote').hidden=true
 if('area' in r){if(dialog.open)dialog.close();await area(r.area,r.shot);setRoute(coverRoute());return}
 if(!history.state?.photon)setRoute('')
 if('tour' in r)return step(graphics()?r.tour:3)
 if(dialog.open&&now===r.dest&&viewState===r.state)return
 if(dialog.open)dialog.close()
 checkAfterLoad=r.check?.length?r.check:null
 openViewer(r.dest,false,r.state)
}
// After a link opened the 3D viewer, compare what it shows with what the link asked for.
async function confirmRestored(iframe,want,seq){
 const t0=Date.now()
 while(Date.now()-t0<120000){
  await sleep(300)
  if(seq!==ticket||!iframe.isConnected)return
  const ready=iframe.contentDocument?.body?.dataset.ready
  if(ready==='error')return
  if(ready&&ready!=='loading'){
   await sleep(200)
   let got
   try{got=new URLSearchParams(iframe.contentWindow.photonReport?.()||'')}catch{return}
   const wrong=want.filter(([k,v])=>(got.get(k)??'')!==v)
   if(wrong.length)showNote('This link could not be restored exactly. It asks for '+wrong.map(([k,v])=>k+' '+v).join(', ')+'; the viewer shows '+(wrong.map(([k])=>got.get(k)?k+' '+got.get(k):'no '+k).join(', '))+'.')
   return
  }
 }
}
el('share').onclick=async()=>{
 const f=activeFrame()
 try{const s=f?.contentWindow?.photonReport?.();if(typeof s==='string'&&['clearance','a1'].includes(kindOf(now)))takeState(s,f.contentWindow)}catch{}
 flushRoute()
 const url=location.href,b=el('share')
 try{await navigator.clipboard.writeText(url);b.textContent='Link copied'}
 catch{window.prompt('Copy this review link',url);b.textContent='Copy link'}
 setTimeout(()=>b.textContent='Copy link',2200)
}

// ---------------------------------------------------------------- start
// The first screen needs only the two comparison images. Thumbnails follow; card images load when scrolled near.
const start=(location.hash.startsWith('#/area/')?parseRoute(location.hash).then(r=>r&&'area' in r?area(r.area,r.shot):area(0)):area(0))
start.catch(issue).finally(()=>{
 thumbs.forEach(f=>f().catch(issue))
 if(location.hash.startsWith('#/')&&!location.hash.startsWith('#/area/'))openRoute(location.hash)
 else if(location.hash.startsWith('#/area/'))parseRoute(location.hash).then(r=>r?.error&&linkProblem(r.error))
 const idle=window.requestIdleCallback||(f=>setTimeout(f,1500))
 idle(()=>{
  bytesOf('app.html').catch(()=>{});bytesOf('section.html').catch(()=>{})
  // Drop stored files of earlier editions of the site (names no longer in the manifest).
  Promise.all([store,manifest]).then(async([s,m])=>{
   if(!s)return
   const live=new Set(Object.values(m.assets).map(e=>e.file))
   for(const req of await s.keys())if(!live.has(req.url.split('/').pop()))await s.delete(req)
  }).catch(()=>{})
 })
})
const cards=[['doorpic','data/garage/DOR-001-wide-scan.png'],['pipepic','pipe-model.jpg'],['clearanceCard','clearance.jpg'],['evidenceCard','evidence.jpg'],['checkpic','A1-delta.jpg']]
const lazy=new IntersectionObserver(entries=>{
 for(const e of entries){
  if(!e.isIntersecting)continue
  lazy.unobserve(e.target)
  const path=cards.find(c=>c[0]===e.target.id)[1]
  object(path,path.endsWith('png')?'image/png':'image/jpeg').then(url=>e.target.src=url).catch(issue)
 }
},{rootMargin:'900px 0px'})
for(const [id] of cards)lazy.observe(el(id))
