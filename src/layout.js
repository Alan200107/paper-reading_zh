// Desktop splitters use the gap between panels. Narrow layouts retain the desktop preferences.
const narrowPanels = matchMedia('(max-width: 1000px)')
const panelNames = ['left','right']
const panelKey = 'notebook.panels.v1'
let panelPrefs = {foldLeft:false,foldRight:false}
try{
 const saved=JSON.parse(localStorage.getItem(panelKey))
 if(saved) {
  for(const key of ['foldLeft','foldRight'])panelPrefs[key]=saved[key]===true
  for(const side of panelNames)if(Number.isFinite(saved[side]))panelPrefs[side]=saved[side]
 }
}catch{}
function rememberPanels(){
 try{localStorage.setItem(panelKey,JSON.stringify(panelPrefs))}catch{}
}
function panelSizes(width, gap, prefs, compact){
 const bound=(n,min,max)=>Math.round(Math.max(min,Math.min(max,n)))
 const min={left:224,right:238}, budget=width-398-gap*(Number(!prefs.foldLeft)+Number(!prefs.foldRight))
 const base={
  left:compact?244:bound(width*.225,264,410),
  right:compact?262:bound(width*.245,292,440)
 }
 const max=Math.round(width*.43)
 const size={
  left:prefs.foldLeft?0:bound(prefs.left??base.left,min.left,max),
  right:prefs.foldRight?0:bound(prefs.right??base.right,min.right,max)
 }
 // Shrink saved widths proportionally when the viewport becomes smaller.
 if(size.left+size.right>budget){
  const ratio=(budget-min.left-min.right)/(size.left+size.right-min.left-min.right)
  size.left=bound(min.left+(size.left-min.left)*ratio,min.left,max)
  size.right=budget-size.left
 }
 return {size,min,limit:{left:Math.min(max,budget-size.right),right:Math.min(max,budget-size.left)}}
}
const railFor=side=>$(side==='left'?'resizeLeft':'resizeRight')
let dimensions
function layoutPanels(){
 const main=$('main')
 for(const key of ['foldLeft','foldRight'])main.classList.toggle(key,panelPrefs[key])
 if(narrowPanels.matches)return
 const style=getComputedStyle(main)
 const width=main.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
 dimensions=panelSizes(width,parseFloat(style.getPropertyValue('--gap')),panelPrefs,window.innerWidth<=1210)
 for(const side of panelNames){
  const bar=railFor(side),n=dimensions.size[side]
  if(!n)continue
  main.style.setProperty('--'+side,n+'px')
  bar.setAttribute('aria-valuemin',dimensions.min[side])
  bar.setAttribute('aria-valuemax',dimensions.limit[side])
  bar.setAttribute('aria-valuenow',n)
  bar.setAttribute('aria-valuetext',n+' 像素')
 }
}
function foldPanel(side){
 const key=side==='left'?'foldLeft':'foldRight'
 panelPrefs[key]=!panelPrefs[key]
 layoutPanels();rememberPanels();updateSize()
 document.querySelector(panelPrefs[key]?(side==='left'?'.openLeft':'.openRight'):'#'+side+' [data-act="'+key+'"]')?.focus()
}
function installSplitter(side){
 const bar=railFor(side),sign=side==='left'?1:-1
 let drag=null
 const reset=()=>{delete panelPrefs[side];layoutPanels();rememberPanels()}
 function resize(px){
  if(!dimensions||narrowPanels.matches)return
  const other=side==='left'?'right':'left'
  // Pin the other panel at its visible width if both stored widths had been constrained.
  if(dimensions.size[other] && panelPrefs[other]>dimensions.size[other])panelPrefs[other]=dimensions.size[other]
  panelPrefs[side]=Math.round(Math.min(dimensions.limit[side],Math.max(dimensions.min[side],px)))
  layoutPanels()
 }
 bar.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||!dimensions)return
  drag={x:e.clientX,width:dimensions.size[side],id:e.pointerId}
  bar.setPointerCapture(e.pointerId)
  bar.classList.add('moving')
  document.body.classList.add('resizing')
 })
 bar.addEventListener('pointermove',e=>{
  if(drag?.id===e.pointerId)resize(drag.width+(e.clientX-drag.x)*sign)
 })
 bar.addEventListener('lostpointercapture',()=>{
  drag=null;bar.classList.remove('moving');document.body.classList.remove('resizing')
  rememberPanels()
 })
 bar.addEventListener('dblclick',reset)
 bar.addEventListener('keydown',e=>{
  if(e.key==='Enter'){e.preventDefault();reset();return}
  const step=e.shiftKey?32:8,current=dimensions.size[side]
  const values={ArrowLeft:current-sign*step,ArrowRight:current+sign*step,Home:dimensions.min[side],End:dimensions.limit[side]}
  if(!Object.hasOwn(values,e.key))return
  e.preventDefault();resize(values[e.key]);rememberPanels()
 })
}
function toggleFinder(open){
 if(open){
  if(narrowPanels.matches)tab('left')
  else if(panelPrefs.foldLeft)foldPanel('left')
 }
 $('finder').hidden=!open
 const button=document.querySelector('[data-act="search"]')
 button.setAttribute('aria-expanded',String(open))
 if(open){$('filter').focus();$('filter').select()}
 else{$('filter').value='';drawSources();button.focus()}
}
document.addEventListener('keydown',e=>{
 if(!B||e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]'))return
 if((e.metaKey||e.ctrlKey)&&!e.altKey&&e.key.toLowerCase()==='k'){
  e.preventDefault();toggleFinder(true)
 }else if(e.key==='Escape'&&e.target===$('filter')){
  e.preventDefault();toggleFinder(false)
 }
})
function updateBottom(){
 const feed=$('feed')
 $('toBottom').hidden=!B||!feed.clientHeight||!(B.turns.length||job)||feed.scrollHeight-feed.scrollTop-feed.clientHeight<100
}
actions.toBottom=()=>{
 const feed=$('feed')
 feed.scrollTo({top:feed.scrollHeight,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})
}
$('feed').addEventListener('scroll',updateBottom,{passive:true})
let waitTimer
function updateWaitTime(){
 clearInterval(waitTimer)
 const timer=$('elapsed'),request=job
 if(!timer||!request)return
 request.startedAt??=Date.now()
 const tick=()=>{
  if(!timer.isConnected||request!==job){clearInterval(waitTimer);return}
  const sec=Math.floor((Date.now()-request.startedAt)/1000)
  const elapsed='已等待 '+sec+' 秒'
  timer.textContent=elapsed+(sec>=60?' · 仍在等待模型返回':'')
  const digest=$('digestElapsed')
  if(digest&&request.type==='digest')digest.textContent=elapsed
 }
 tick();waitTimer=setInterval(tick,1000)
}

// Group first, then filter. Versions refer to the same source set regardless of sort order.
function materialGroups(works,scope,type,selectedIds){
 const groups=new Map(),versions=new Map()
 for(const w of works){
  const ids=[...new Set([...(Array.isArray(w.sourceIds)?w.sourceIds:[]),...w.refs.map(r=>r.id)])].sort()
  if(scope==='selected'&&(!ids.length||ids.some(id=>!selectedIds.has(id))))continue
  const key=typeof w.group==='string'&&w.group?'group:'+w.group:'work:'+w.id
  if(!groups.has(key)){
   const identity=JSON.stringify(ids)
   const version=w.group&&ids.length?(versions.get(identity)||0)+1:0
   if(version)versions.set(identity,version)
   groups.set(key,{key,ids,old:version>1,items:[],total:0})
  }
  const g=groups.get(key)
  g.total++
  if(type==='all'||w.type===type)g.items.push(w)
 }
 return [...groups.values()].filter(g=>g.items.length)
}
let studioBook=null
const groupOpen=new Map()
function materialRow(w,compact=false){
 const [name,icon]=themes[w.type],details=esc(workCount(w))
 const title=compact?name:w.title
 return `<button class="entry${compact?' inGroup':''}" data-act="view" data-id="${esc(w.id)}" title="${esc(w.title)}">
  <span class="tag color" ${colors(w.type)}>${I(icon,compact?16:18)}</span><div><b>${esc(title)}</b>${compact?'':'<small>'+name+' · '+details+(w.seed?' · 内置':'')+'</small>'}</div>
  ${compact?'<small title="'+details+'">'+details+'</small>':''}${I('ChevronRight',14,'muted')}</button>`
}
function renderMaterials(){
 const scope=$('workScope'),type=$('workType')
 if(studioBook!==B){
  groupOpen.clear();studioBook=B;scope.value='all';type.value='all'
  $('studioContent').scrollTop=0
 }
 $('workFilters').hidden=!B.works.length
 scope.hidden=B.sources.length<2
 if(scope.hidden)scope.value='all'
 const groups=materialGroups(B.works,scope.value,type.value,new Set(selected().map(s=>s.id)))
 const count=groups.reduce((n,g)=>n+g.items.length,0)
 $('nWorks').textContent=count===B.works.length?count:count+' / '+B.works.length
 if(reverseSort)groups.reverse()
 $('works').innerHTML=groups.map(g=>{
  const first=g.items[0]
  if(!first.group)return materialRow(first)
  const source=byId(B.sources,g.ids[0])
  // Only the current source's newest reading can lose its redundant group header.
  if(B.sources.length===1&&source&&g.ids.length===1&&!g.old)
   return g.items.map(w=>materialRow(w,true)).join('')
  const title=source?.title||first.refs[0]?.title||first.title
  const open=groupOpen.get(g.key)??(!g.old||type.value!=='all')
  const badge=g.old?'<span class="oldWork">旧版</span>':''
  return `<details class="workGroup" data-group="${esc(g.key)}" data-initial="${open}" ${open?'open':''}>
    <summary title="${esc(title)}">${I('ChevronRight',14)}<b>${esc(title)}</b>${badge}<small>${g.items.length} 份</small></summary>
    ${g.items.map(w=>materialRow(w,true)).join('')}</details>`
 }).join('')||(B.works.length?'<div class="empty">当前筛选下没有资料。<br>'+btn('清除筛选','resetWorks')+'</div>':'<div class="empty">生成的内容会保存在这里</div>')
}
$('workType').innerHTML+=Object.entries(themes).map(([k,[title]])=>`<option value="${k}">${title}</option>`).join('')
$('workScope').onchange=$('workType').onchange=renderMaterials
$('works').addEventListener('toggle',e=>{
 if(e.target.dataset.group&&e.target.isConnected&&String(e.target.open)!==e.target.dataset.initial){
  groupOpen.set(e.target.dataset.group,e.target.open)
  e.target.dataset.initial=String(e.target.open)
 }
},true)
actions.resetWorks=()=>{$('workType').value='all';$('workScope').value='all';renderMaterials()}
panelNames.forEach(installSplitter)
layoutPanels()
window.addEventListener('resize',layoutPanels)
new ResizeObserver(()=>{if(B){updateSize();updateBottom()}}).observe($('center'))
new ResizeObserver(updateBottom).observe($('feed'))
