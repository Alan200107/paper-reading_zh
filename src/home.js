const pageRe=/【第\s*(\d+)\s*页】/g
function ref(s,page,start,len){
 return {id:s.id,title:s.title,url:webUrl(s.url),page:s.type==='pdf'?Number(page):0,start,len}
}
const themes={
 study:['三遍精读','BookOpen','#087f69','#dff6ed','逐遍阅读、回想关键词和错题复习。'],
 map:['思维导图','Workflow','#7955c8','#f0ebfd','把主题拆成可展开的分支，点选节点继续追问。'],
 cards:['闪卡','GalleryVerticalEnd','#c47427','#fdf0dd','翻卡回想，按掌握程度分组复习。'],
 quiz:['测验','ListChecks','#18836c','#e2f4ec','逐题作答，查看解析和引用依据。'],
 report:['研读报告','FileChartColumn','#426ec5','#e8efff','梳理问题、方法、证据与局限，生成可导出的长文。'],
 slides:['演示文稿','Presentation','#bd5777','#fce9ef','生成可逐页演示的幻灯片，支持键盘翻页。'],
 audio:['语音导读','AudioLines','#267e9e','#e1f3fa','由所选模型撰写导读稿，使用设备的本地语音朗读。'],
 graphic:['信息图','ChartNoAxesCombined','#ac682e','#fcece1','把关键发现与证据排成一页可保存的信息图。'],
 site:['学习网页','PanelsTopLeft','#6171bb','#ebedfd','带有重点讲解和折叠问答的独立 HTML 网页。']
}
const colors=k=>`style="--tone:${themes[k][2]};--wash:${themes[k][3]}"`
function banner(){
 // Layered curves are drawn in the hero's coordinate system so labels remain live text.
 let curves='',beads='',grid=''
 const coord=(t,f)=>[175+t*563,137-65*t+Math.sin(6.75*t+f*2.2)*47+f*(65-15*t)+Math.sin(t*11+f*3)*11]
 for(let i=0;i<=37;i++){
  const f=i/37
  let d=''
  for(let j=0;j<=100;j++){
   const [x,y]=coord(j/100,f)
   d+=(j?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)
   if(j>18&&(j*29+i*23)%173===3)beads+=`<circle cx="${x}" cy="${y}" r="${1.7+(j%4)*.59}" fill="${i<19?'var(--accent)':'var(--green)'}" stroke="var(--panel)" stroke-width="1"/>`
  }
  curves+=`<path d="${d}" stroke="url(#ribbon)" stroke-width="${i%5===0?1.25:.87}" fill="none" opacity="${.8-i*.01}"/>`
 }
 for(let j=0;j<70;j++)grid+=`<circle cx="${338+(j%10)*37}" cy="${8+Math.floor(j/10)*26}" r="1.2" fill="var(--green)" opacity=".5"/>`
 return `<svg class="banner" viewBox="0 0 700 180" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="ribbon"><stop stop-color="var(--soft)" stop-opacity="0"/><stop offset=".23" stop-color="var(--green)" stop-opacity=".47"/><stop offset=".62" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--green)"/></linearGradient></defs>${grid}${curves}${beads}</svg>`
}
const art=banner()
let questionSet=0,reverseSort=false
function questions(){
 const custom=['用一个具体例子解释最关键的概念。','这些结论依赖哪些假设？','概括主要观点，并标明原文依据。','哪些问题还没有得到解答？','找出最值得复核的数据及其适用范围。','请按由浅入深的顺序，给出阅读建议。']
 const current=activeGuide()
 if(current){
  const qs=[...new Set([...current.content.keywords.map(k=>txt(k.question)).filter(Boolean),...custom])]
  return [0,1,2].map(i=>qs[(i+questionSet*3)%qs.length])
 }
 return custom.slice(questionSet%2*3,questionSet%2*3+3)
}
function activeGuide(){
 const sources=selected()
 return sources.length===1?B.works.find(w=>w.type==='study'&&w.refs[0]?.id===sources[0].id):null
}
function overview(){
 const selectedIds=selected().map(s=>s.id).join('|')
 if(B.summary?.key===selectedIds)return B.summary
 const guide=activeGuide()
 if(guide)return {body:guide.content.summary,refs:guide.refs}
 return null
}
function readingCover(){
 const single=B.sources.length===1?B.sources[0]:null
 const title=esc(single?.readingTitle||single?.title||B.name)
 if(B.turns.length){
  return `<div class="coverLine">${I(single?'FileText':'Files',16)}<h1 title="${title}">${title}</h1></div>`
 }
 if(!single)return `<div class="cover">${art}<h1 title="${title}">${title}</h1><small>${I('Files',15)} ${B.sources.length} 个来源 <span>·</span> ${B.notes.length} 条笔记</small></div>`
 const kind=single.kind||single.profile
 const label=kind&&kind!=='auto'&&Object.hasOwn(materialTypes,kind)?materialTypes[kind]:docTypes[single.type]||'材料'
 const busy=readingBusy?.tasks.some(t=>t.source===single)&&job?.type==='study'&&job.refs[0]?.id===single.id
 const studied=B.works.some(w=>w.type==='study'&&w.refs[0]?.id===single.id)
 const status=busy?'正在精读':single.readError?'待重试':studied?'已精读':'尚未精读'
 return `<div class="cover readingCard">${art}
  <small><span class="kindLabel">${esc(label)}</span><span class="readingState${status==='待重试'?' danger':''}">${studied&&!single.readError&&!busy?I('CheckCircle2',14):''}${status}</span>${B.notes.length?'<span>·</span>'+B.notes.length+' 条笔记':''}</small>
  <h1 title="${title}">${title}</h1></div>`
}
function summaryBlock(){
 const info=overview(),count=selected().length,has=B.sources.length
 const actionsBar=info?answerActions('overview'):''
 const emptyBtns=has?btn('选择来源','scope','Files','primary'):btn('上传文件','addFile','Upload','primary')+btn('粘贴文字','addText','FileText')+(hasBridge?btn('导入网址','addUrl','Globe'):'')
 return `${readingCover()}
 <div class="overview">
 <div class="row heading">${I('Sparkles',19)}${count?'来源概览':has?'选择来源':'从添加来源开始'}</div>
 ${info?'<div class="read">'+md(info.body,info.refs)+'</div>'+actionsBar:count?`<p class="hint">已选 ${count} 个来源。可以直接提问，或让模型先梳理资料的主题和主要结论。</p><div class="row gap wrap">${btn('生成概览','summary','Sparkles','primary')}</div>`:`<p class="hint">${has?'请勾选本次对话可以引用的资料。':'导入论文、网页或粘贴文字，即可开始基于资料的问答、精读与复习。'}</p><div class="row gap wrap">${emptyBtns}</div>`}
 ${guideBlock()}
 </div>`
}
function answerActions(id){
 return `<div class="actions"><button class="plain" data-act="saveAnswer" data-id="${esc(id)}">${I('Bookmark')}保存为笔记</button>${iconBtn('copyAnswer','Copy','复制内容',id)}${id==='overview'?iconBtn('summary','RefreshCw','重新生成概览'):iconBtn('retry','RotateCcw','重新提问',id)}</div>`
}
function drawChat(toEnd=false){
 const feed=$('feed'),pos=feed.scrollTop
 const dock=$('guideDock'),guide=B.turns.length?activeGuide():null
 dock.hidden=!guide
 dock.innerHTML=guide?'<div class="inner">'+guideControls(guide,true)+'</div>':''
 const tips=selected().length&&!B.turns.length&&!job?`<div class="suggestions"><div class="row">试着提问<div class="space"></div><button class="plain" data-act="moreQ">${I('RefreshCw',14)}换一组</button></div>${questions().map(q=>`<button class="suggest" data-act="suggest">${esc(q)}${I('ArrowUpRight',16)}</button>`).join('')}</div>`:''
 const turns=B.turns.map(t=>`<section class="turn" id="q-${esc(t.id)}"><div class="userQ">${esc(t.q)}</div><div class="chatLabel">${I('Sparkles')} ${t.manual?'ChatGPT 网页':esc(t.modelLabel||'Codex')}</div><div class="read">${md(t.a,t.refs)}</div>${answerActions(t.id)}</section>`).join('')
 $('chat').innerHTML=summaryBlock()+tips+turns+(job?`<div class="turn">${job.type==='chat'?'<div class="userQ">'+esc(job.q)+'</div>':''}<div class="loading generation">${I('LoaderCircle',18,'spin')}<div><b>${esc(job.label)}</b><small>${job.refs.length?job.refs.length+' 段资料 · ':''}<span id="elapsed"></span></small></div>${btn('停止','stop','Square')}</div></div>`:'')
 const nt=$('nTurns');if(nt&&'hidden' in nt){nt.textContent=B.turns.length;nt.hidden=!B.turns.length}
 if(toEnd)feed.scrollTop=job||B.turns.length?feed.scrollHeight:0
 else feed.scrollTop=pos
 updateComposer()
 updateWaitTime()
 updateBottom()
}
const toolSections=[
 ['结构与理解',['map','report','graphic']],
 ['复习与自测',['cards','quiz']],
 ['演示与导出',['slides','audio','site']]
]
function toolTile(k){
 const [title,icon,,,tip]=themes[k]
 return `<button class="tile" data-act="generate" data-id="${k}" title="${esc(tip)}" ${colors(k)}>${I(icon,19,'art')}<b>${title}</b>${I('ArrowUpRight',13,'launch')}</button>`
}
function drawStudio(){
 if(!$('tools').childElementCount)$('tools').innerHTML=toolSections.map(([title,keys])=>
  `<section class="toolSet"><h3>${title}</h3><div>${keys.map(toolTile).join('')}</div></section>`
 ).join('')
 renderMaterials()
}
function tab(t){
 $('main').dataset.tab=t
 document.querySelectorAll('#mobile button').forEach(el=>{
  el.classList.toggle('active',el.dataset.tab===t)
  el.setAttribute('aria-pressed',String(el.dataset.tab===t))
 })
 if(t==='center'){updateSize();updateBottom()}
}
function refresh(end=false){
 document.title=B.name+' · '+defaults.name;$('appName').textContent=defaults.name;$('bookName').textContent=B.name;$('bookName').title=B.name;drawSources();drawStudio();drawAutoControl();drawChat(end)
}
function askMore(text){
 close();tab('center');$('question').value=text;B.draft=text;updateSize();$('question').focus()
}
Object.assign(actions,{
 moreActions:()=>{
  const dark=state.theme==='dark'
  dialog('更多操作','<div class="moreList">'+
   btn('新建笔记本','newBook','Plus')+btn('导出与备份','export','Download')+
   btn(dark?'切换浅色模式':'切换深色模式','moreTheme',dark?'Sun':'Moon')+
   btn('笔记本设置','settings','Settings')+'</div>','','actionSheet')
 },
 moreTheme:()=>{actions.toggleTheme();close()},
 foldLeft:()=>foldPanel('left'),foldRight:()=>foldPanel('right'),
 sort:(_,e)=>{reverseSort=!reverseSort;e.style.transform=reverseSort?'rotate(180deg)':'';drawStudio()},
 moreQ:()=>{questionSet++;drawChat()},suggest:(_,e)=>askMore(e.textContent),
 search:()=>toggleFinder($('finder').hidden),
 scope:()=>{
  if(!B.sources.length)return addSource()
  dialog('选择本次使用的来源','<div class="form">'+B.sources.map(s=>`<label class="row"><input type="checkbox" data-scope="${esc(s.id)}" ${s.on?'checked':''}>${esc(s.title)}</label>`).join('')+'<p class="hint">仅为本次选中的来源检索正文。后续提问会带上使用相同来源的近期对话。</p></div>',btn('取消','close')+btn('确定','setScope','','primary'))
 },
 setScope:()=>{modal.querySelectorAll('[data-scope]').forEach(el=>byId(B.sources,el.dataset.scope).on=el.checked);close();save();refresh()}
})
