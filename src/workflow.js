
const materialTypes={auto:'自动识别材料',paper:'论文',article:'文章',repo:'项目与代码',conversation:'对话'}
let readingBusy=null
function drawAutoControl(){
 const active=!manualMode()&&state.autoRead!==false
 if(manualMode()){
  $('autoRead').innerHTML=`<button class="manualHint" data-act="account" title="查看模型与连接">${I('Globe',14)}网页模式 · 手动精读${I('ChevronRight',13)}</button>`
  return
 }
 $('autoRead').innerHTML=`<label class="row"><span>导入后自动精读</span><span class="space"></span><input type="checkbox" role="switch" aria-label="导入后自动精读" id="autoReadSwitch" ${active?'checked':''} ></label><div>${active?'逐篇发送给 '+esc(engineName()):'仅导入，稍后在工作室精读'}</div>`
 $('autoReadSwitch').onchange=e=>{state.autoRead=e.target.checked;save();drawAutoControl()}
}
function importOptions(){
 return {auto:!manualMode()&&($('readNow')?.checked??(state.autoRead!==false)),profile:$('articleKind')?.value||'auto',separate:$('readTarget')?.value!=='same'}
}
function importControls(opts){
 return `<div class="importPrefs"><div class="row">${field('存放位置',select('readTarget',{new:'每篇独立笔记本',same:'加入当前笔记本'},opts.separate?'new':'same'))}${field('精读方式',select('articleKind',materialTypes,opts.profile))}</div>
 ${manualMode()?'<p class="hint">导入后，在工作室选「一键精读」，再去 ChatGPT 网页发送提问并粘贴回答。</p>':
 `<label class="row"><input type="checkbox" id="readNow" ${opts.auto?'checked':''}>导入即精读<span class="hint">${esc(modelCost())}</span></label>
 <p class="hint">一次生成三遍导读、自测、思维导图、闪卡和报告。由你决定何时写入 Obsidian。</p>`}</div>`
}
function addRows(rows,fail=[],opts=importOptions()){
 const original=B,tasks=[]
 for(const row of rows){
  if(original.sources.some(s=>s.text===row.text)||tasks.some(t=>t.source.text===row.text)){fail.push(short(row.title)+' 已存在');continue}
  const title=short(row.title,200)
  const separate=opts.separate&&(original.sources.length>0||original.notes.length||original.works.length||original.turns.length)
  const book=separate?newBook(short(title,66)):original
  if(book.sources.length>=100){fail.push('本笔记本已达到 100 个来源');break}
  if(book.sources.reduce((v,s)=>v+s.text.length,0)+row.text.length>15000000){fail.push('当前笔记本已达 1500 万字符容量，请新建笔记本');break}
  if(separate){state.books.unshift(book);book.prefs={...original.prefs}}
  if(opts.separate&&['未命名笔记本',defaults.firstBook].includes(book.name))book.name=short(title,66)
  const source={...row,title,on:true,id:uid(),profile:opts.profile}
  book.sources.push(source)
  tasks.push({book,source,profile:opts.profile})
 }
 close();$('filter').value=''
 if(tasks.length)switchBook(tasks[0].book)
 if(fail.length)dialog('导入结果',`<p>已添加 ${tasks.length} 个来源</p><div class="hint">${fail.map(esc).join('<br>')}</div>`,btn('完成','close'))
 else toast(`已添加 ${tasks.length} 个来源${opts.separate&&tasks.length>1?'，可在左上角切换笔记本':''}`)
 if(opts.auto&&tasks.length&&!manualMode())return runReading(tasks)
}
function reviewList(guide){
 return '<ul>'+guide.issues.map(i=>'<li>'+esc(i)+'</li>').join('')+'</ul>'
}
actions.reviewIssues=()=>{
 const guide=activeGuide()
 if(!Array.isArray(guide?.issues)||!guide.issues.length)return
 dialog(guide.issues.length+' 项待核对','<div class="reviewList">'+reviewList(guide)+'</div>',
  btn('关闭','close')+btn('打开精读','view','BookOpen','primary',guide.id))
}
function guideControls(guide,compact=false){
 const labels={study:'开始精读',map:'导图',cards:'闪卡',report:'报告'}
 const controls=Object.entries(labels).map(([k,label])=>{
  const w=k==='study'?guide:guide.group&&B.works.find(x=>x.group===guide.group&&x.type===k)
  if(!w)return ''
  return btn(compact||k==='study'?label:themes[k][0],'view',themes[k][1],k==='study'?(compact?'readFirst':'primary'):'',w.id)
 }).join('')
 const n=Array.isArray(guide.issues)?guide.issues.length:0
 if(compact)return controls+(n?btn(n+' 项待核对','reviewIssues','TriangleAlert','reviewChip'):'')
 const issue=n?`<details class="reviewNotice"><summary>${I('TriangleAlert',16)}${n} 项待核对${I('ChevronDown',15)}</summary>${reviewList(guide)}</details>`:''
 return '<div class="row guideRow wrap">'+controls+'</div>'+issue
}
function guideBlock(){
 const guide=activeGuide(),sources=selected()
 if(!sources.length)return ''
 const warning=sources.find(s=>s.readError)?.readError
 const pending=readingBusy?.tasks.some(t=>t.book===B)
 const note=warning&&!pending?'<p class="hint danger">上次精读未完成。'+esc(warning)+'</p>':''
 if(guide)return note+(B.turns.length?'':guideControls(guide))
 return note+(pending?'':'<div class="guideRow">'+btn(sources.length>1?'逐篇精读':'一键精读','study','BookOpen')+'</div>')
}
function readingRequest(task,i=0,n=1){
 const {book,source,profile}=task
 const focus=txt(defaults.readingFocus).slice(0,1000)
 const req=prepare('study','为这一份材料生成精读导读与闭卷自测。'+(focus?'请额外关注 '+focus:''),readingInstruction(profile),[source],book.prefs)
 if(!req.refs.length)throw Error('没有可读取的文字。')
 req.label=(n>1?(i+1)+' / '+n+' · ':'')+'正在精读 '+short(source.title,24)
 return req
}
function acceptReading(task,req,answer){
 const {book,source}=task
 const data=parseReading(answer,req.refs),group=uid()
 const works=['study','map','cards','report'].map(type=>({
  id:uid(),type,group,refs:req.refs,sourceIds:[source.id],modelLabel:req.modelLabel,
  title:short(data.title,66)+' · '+themes[type][0],content:data[type],
  ...(type==='study'?{issues:data.issues}:{})
 }))
 source.kind=data.kind;source.readingTitle=short(data.title.replace(/\s+/g,' '),120);delete source.readError
 if(book.name===short(source.title,66)&&book.sources.length===1)book.name=short(source.readingTitle,66)
 book.works.unshift(...works)
 return works[0]
}
async function runReading(tasks){
 if(job||readingBusy||!tasks.length)return
 if(manualMode()){
  const req=readingRequest(tasks[0])
  req.modelLabel='ChatGPT 网页'
  req.onAnswer=answer=>{
   try{const work=acceptReading(tasks[0],req,answer);save();refresh();viewWork(work.id)}
   catch(e){toast(e.message)}
  }
  return manualDialog(req)
 }
 const batch=readingBusy={tasks,cancel:false}
 const errors=[]
 let done=0
 try{
  if(!await ensureReady()){
   tasks.forEach(({source})=>source.readError='请设置模型后点击「一键精读」。')
   save();if(!modal.open)account();return
  }
  tab('center')
  for(const [i,task] of tasks.entries()){
   if(batch.cancel)break
   try{
    const req=readingRequest(task,i,tasks.length)
    job=req;drawChat(true)
    const {answer}=await modelRequest(req)
    if(batch.cancel||job!==req)break
    acceptReading(task,req,answer);done++
   }catch(e){
    if(batch.cancel)break
    task.source.readError=e.message
    errors.push(short(task.source.title,48)+' · '+e.message)
    if(/额度|密钥|API Key|未登录|连接中断|登录过期|用量/.test(e.message))break
   }finally{job=null;save();refresh()}
  }
  if(errors.length&&!modal.open)dialog('精读未完成',`<p>已完成 ${done} / ${tasks.length} 篇，导入的原文均已保留。可在相应笔记本点击「一键精读」重试。</p><p class="hint danger">${errors.map(esc).join('<br>')}</p>`,btn('模型设置','account')+btn('知道了','close','','primary'))
  else toast((batch.cancel?'已停止。':'')+`已精读 ${done} / ${tasks.length} 篇，结果保存在各自的工作室`)
 }finally{
  readingBusy=null;job=null;refresh()
  if(done)$('feed').scrollTop=0
 }
}
actions.study=()=>chooseReading(selected())
actions.studySource=id=>{
 const source=byId(B.sources,id)
 if(source)chooseReading([source])
}
function chooseReading(sources){
 if(job||readingBusy)return toast('请等待当前生成结束')
 if(!sources.length)return actions.scope()
 const repeat=sources.filter(s=>B.works.some(w=>w.type==='study'&&w.refs[0]?.id===s.id))
 dialog('一键精读',`<div class="form">
 <p>每份材料独立分析，生成三遍导读、关键词、自测题、思维导图、闪卡与报告。错题会随练习记录在本机。</p>
 ${field('阅读方式',select('profile',materialTypes,sources.length===1?sources[0].profile||'auto':'auto'))}
 ${sources.map((s,i)=>`<label class="row readingOption"><input type="${manualMode()?'radio':'checkbox'}" name="toRead" value="${i}" ${(manualMode()?i===0:!repeat.includes(s)||sources.length===repeat.length)?'checked':''}>${esc(s.title)}${repeat.includes(s)?' · 已精读':''}</label>`).join('')}
 <div class="callout">${manualMode()?'请到 ChatGPT 网页手动发送提问，再粘贴回答。每次限一篇。':esc(modelCost())+'，每篇一次请求。'}已精读的材料会另存新版，旧版和练习进度保留。</div></div>`,btn('取消','close')+btn(manualMode()?'准备提问':'开始精读','beginReading','BookOpen','primary'))
 actions.beginReading=()=>{
  const tasks=[...modal.querySelectorAll('[name="toRead"]:checked')].map(e=>({book:B,source:sources[+e.value],profile:$('profile').value}))
  if(!tasks.length)return toast('请至少选择一份材料')
  close();return runReading(tasks)
 }
}
