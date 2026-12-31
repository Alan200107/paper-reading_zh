function fileIcon(type){
 return type==='pdf'?`<svg class="pdf" width="29" height="34" viewBox="0 0 29 34" fill="none"><path d="M6 1h11l8 8v21a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3Z" fill="#fff5f3" stroke="#e9756c"/><path d="M17 1v6a2 2 0 0 0 2 2h6" fill="#fcd4ce" stroke="#e9756c"/><rect x="1" y="15" width="24" height="12.5" rx="3" fill="#dc5149"/><text x="13" y="24.3" fill="white" font-family="Arial" text-anchor="middle" font-size="9" font-weight="bold">PDF</text></svg>`:`<span class="tag">${I(type==='web'?'Globe':type==='csv'?'Table2':'FileText',18)}</span>`
}
function sourceMeta(s){
 return s.meta||docTypes[s.type]+' · '+(s.type==='pdf'?(s.text.match(pageRe)||[]).length+' 页':s.text.length.toLocaleString()+' 字符')
}
function sourceLabel(s){
 return B.sources.length===1&&typeof s.fileName==='string'&&s.fileName.trim()||s.title
}
function sourceCommands(s,repeat){
 const button=(act,icon,label)=>`<button type="button" data-act="${act}" data-id="${esc(s.id)}" title="${label}" aria-label="${label} · ${esc(sourceLabel(s))}">${I(icon,15)}<span>${label}</span></button>`
 return button('justOne','Filter','仅选此来源')+
   button('studySource',repeat?'RefreshCw':'BookOpen',repeat?'重新精读':'精读')+
   button('source','Eye','查看原文')
}
function sourceMenu(id){
 const s=byId(B.sources,id)
 if(!s)return
 const repeat=s.readError||B.works.some(w=>w.type==='study'&&w.refs[0]?.id===id)
 dialog('来源操作',`<p class="hint">${esc(sourceLabel(s))}</p><div class="sourceMenuItems">${sourceCommands(s,repeat)}</div>`,'','sourceMenuDialog')
}
function drawSources(){
 const q=txt($('filter').value).toLowerCase()
 const rows=B.sources.filter(s=>!q||s.title.toLowerCase().includes(q)||txt(s.fileName).toLowerCase().includes(q)||s.text.toLowerCase().includes(q))
 const n=rows.filter(s=>s.on).length
 $('nSources').textContent=B.sources.length
 $('files').innerHTML=!rows.length?`<div class="empty">${I('Files',24)}${q?'没有匹配的来源':'添加文件、网址或粘贴文本'}</div>`:`<label class="selectAll"><span>${q?'选择匹配来源':'全选来源'} · 已选 <span id="chosenCount">${n}</span> / ${rows.length}</span><input type="checkbox" id="all" ${n===rows.length?'checked':''}></label>`+
 rows.map(s=>{
  const studied=B.works.some(w=>w.type==='study'&&w.refs[0]?.id===s.id)
  const badge=s.readError?'<span class="sourceState err">待重试</span>':studied?'<span class="sourceState ok">已精读</span>':''
  const name=sourceLabel(s),title=name===s.title?name:name+'\n'+s.title
  const meta=sourceMeta(s)
  return `<div class="source"><button class="entry" data-act="source" data-id="${esc(s.id)}" title="${esc(title)}">${fileIcon(s.type)}<div><b>${esc(name)}</b><small><span class="sourceMeta" title="${esc(meta)}">${esc(meta)}</span>${badge}</small></div></button>
    <button type="button" class="iconbutton sourceMore" data-act="sourceMenu" data-id="${esc(s.id)}" title="来源操作" aria-label="来源操作 · ${esc(name)}" aria-haspopup="dialog">${I('MoreHorizontal',18)}</button>
    <input type="checkbox" aria-label="选择 ${esc(name)}" data-source="${esc(s.id)}" ${s.on?'checked':''}>
    <div class="sourceQuick" role="group" aria-label="${esc(name)}">${sourceCommands(s,studied||s.readError)}</div>
  </div>`
 }).join('')
 if($('all')){
  $('all').indeterminate=n>0&&n<rows.length
  // Keep the focused checkbox mounted when the selection changes.
  $('files').onchange=e=>{
   const input=e.target
   if(input.id==='all'){
    rows.forEach(s=>s.on=input.checked)
    $('files').querySelectorAll('[data-source]').forEach(box=>box.checked=input.checked)
   }else if(input.dataset.source){
    byId(rows,input.dataset.source).on=input.checked
   }else return
   const count=rows.filter(s=>s.on).length
   $('chosenCount').textContent=count
   $('all').checked=count===rows.length
   $('all').indeterminate=count>0&&count<rows.length
   updateSourceChoice(false)
  }
 }
 $('nNotes').textContent=B.notes.length
 $('notes').innerHTML=B.notes.map(n=>`<button class="entry" data-act="editNote" data-id="${esc(n.id)}"><span class="tag note">${I('StickyNote',18)}</span><div><b>${esc(n.title)}</b><small>${n.seed?'内置笔记':n.body.length+' 字符'} · ${new Set([...(n.sourceIds||[]),...n.refs.map(r=>r.id)]).size} 个来源</small></div>${I('ChevronRight',15,'tail')}</button>`).join('')||`<div class="empty">可把回答保存为笔记<br>或点击 + 记录想法</div>`
}
function updateSourceChoice(redraw=true){
 questionSet=0;save()
 if(redraw)drawSources()
 drawStudio();drawChat()
}
$('filter').oninput=drawSources
function addSource(mode='file'){
 if(job||readingBusy)return toast('请等待生成结束或先停止')
 const opts=importOptions()
 if(mode==='url'&&!hasBridge)mode='text'
 const tabs={file:'本地文件',...(hasBridge?{url:'网页链接'}:{}),text:'粘贴文字'}
 dialog('添加来源',`<div class="form">
 ${importControls(opts)}
 <div class="group">${Object.entries(tabs).map(([k,t])=>`<button data-act="addMode" data-id="${k}" class="${mode===k?'active':''}">${t}</button>`).join('')}</div>
 ${mode==='file'?`<button class="filebox" data-act="pick">${I('Upload',28)}选择或拖入文件<small>PDF、DOCX、TXT、Markdown、CSV、HTML</small></button>
 <p class="hint">可多选。支持有文字层的 PDF 和 Word 正文，单份文档上限 32 MB，文本文件上限 8 MB。扫描件请先做文字识别。</p>`:mode==='url'?field('公开的 HTTPS 地址',input('url','','https://arxiv.org/pdf/…',2000))+'<p class="hint">本机直接下载网页或 PDF 正文，不会附带登录信息。需要登录或动态加载的页面请粘贴正文。</p>':field('来源名称',input('srcName','','留空将使用首行'))+field('正文','<textarea id="paste" rows="8" maxlength="2000000" placeholder="粘贴原文或笔记"></textarea>')+field('原文链接（可选）',input('srcUrl','','https://…',2000))}
 <p class="hint" id="importMsg">资料保存在当前浏览器。${manualMode()?'导入时不会自动发送给模型。':'启用自动精读后，会立即将每篇的相关段落分别发送给所选模型。'}</p></div>`,mode==='file'?'':btn('取消','close')+btn('添加来源','commitSrc','Plus','primary'))
 actions.commitSrc=async()=>{
  if(mode==='text'){
   const body=txt($('paste').value),url=txt($('srcUrl').value)
   if(!body)return toast('请先粘贴正文')
   if(url&&!webUrl(url))return toast('原文链接格式有误')
   addRows([{title:txt($('srcName').value)||short(body.split('\n')[0],45),text:body,type:'text',url:webUrl(url)}])
  }else{
   const url=txt($('url').value);if(!webUrl(url).startsWith('https://'))return toast('请输入以 https:// 开头的公开网址')
   const msg=$('importMsg'),target=B
   if(msg.dataset.busy)return
   msg.dataset.busy=1;msg.textContent='正在下载并提取正文…'
   try{
    const result=await post('source',{url}),str=atob(result.data)
    const bytes=new Uint8Array(str.length);for(let i=0;i<str.length;i++)bytes[i]=str.charCodeAt(i)
    const row=await readNotebookFile(new File([bytes],result.name))
    if(msg.isConnected&&target===B&&modal.open)addRows([{...row,url:result.url}])
   }catch(e){msg.textContent=e.message+' 可以改用粘贴文字。'}finally{delete msg.dataset.busy}
  }
 }
}
let importing=false
async function importFiles(files){
 if(!files.length||importing)return
 if(job||readingBusy)return toast('请等待生成结束或先停止')
 importing=true
 const target=B,rows=[],fail=[],opts=importOptions()
 dialog('导入文件',`<div class="loading">${I('LoaderCircle',18,'spin')}<span id="imp"></span></div>`)
 const el=$('imp')
 try{
  for(const file of files){
   el.textContent='正在读取 '+file.name
   try{rows.push({...await readNotebookFile(file),fileName:file.name.split(/[\\/]/).pop()})}catch(e){fail.push(file.name+' · '+e.message)}
   if(!modal.open||!el.isConnected||target!==B)return
  }
  addRows(rows,fail,opts)
 }finally{importing=false}
}
$('pickFiles').onchange=e=>{const files=[...e.target.files];e.target.value='';importFiles(files)}
let drag=0
window.addEventListener('dragenter',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();drag++;if(!modal.open)$('drop').hidden=false}})
window.addEventListener('dragleave',()=>{if(--drag<=0){drag=0;$('drop').hidden=true}})
window.addEventListener('dragover',e=>e.preventDefault())
window.addEventListener('drop',e=>{e.preventDefault();drag=0;$('drop').hidden=true;if(modal.open&&!$('importMsg'))return toast('请先关闭当前窗口再导入文件');const files=[...e.dataTransfer.files];if(!modal.open){addSource();const box=modal.querySelector('.filebox');box.textContent='确认导入 '+files.length+' 个文件';box.dataset.act='dropped';actions.dropped=()=>importFiles(files)}else importFiles(files)})
// Offsets refer to the original text, even across blank PDF pages or Unicode case folds.
function sourcePages(s){
 const marks=s.type==='pdf'?Array.from(s.text.matchAll(pageRe)):[]
 if(!marks.length)return [{number:0,start:0,end:s.text.length}]
 const pages=marks.map((m,i)=>({number:+m[1],start:m.index+m[0].length,end:marks[i+1]?.index??s.text.length}))
 if(marks[0].index&&s.text.slice(0,marks[0].index).trim())pages.unshift({number:0,start:0,end:marks[0].index})
 return pages
}
function sourceHits(text,pages,query){
 if(!query)return []
 // Literal matching only. Store an offset per hit, never a DOM node per occurrence.
 const pattern=new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu')
 const hits=[]
 for(const {start,end} of pages){
  const segment=text.slice(start,end)
  pattern.lastIndex=0
  while(pattern.test(segment))hits.push(start+pattern.lastIndex-query.length)
 }
 return hits
}
function sourceQuote(s,pages,start,end){
 const chunks=[],numbers=[]
 for(const p of pages){
  const a=Math.max(start,p.start),b=Math.min(end,p.end)
  if(b<=a)continue
  const text=s.text.slice(a,b).trim()
  if(!text)continue
  chunks.push(text)
  if(p.number)numbers.push(p.number)
 }
 if(!chunks.length)return ''
 const page=numbers[0]
 const location=page?'第 '+(numbers.length===1?page:numbers.join('、'))+' 页':
  '第 '+(1+(s.text.slice(0,start).match(/\n/g)||[]).length)+' 行'
 const url=page?refLink({url:s.url,page}):webUrl(s.url)
 return chunks.join('\n\n').replace(/^/gm,'> ')+'\n\n— '+s.title.replace(/\s+/g,' ')+' · '+location+(url?'　'+url:'')
}
// Both labels occupy the same grid cell, so feedback never reflows the document.
function sourceCopyFeedback(button,status){
 let timer
 const result=button.querySelector('.sourceResult')
 const reset=()=>{
  clearTimeout(timer)
  delete button.dataset.feedback
  status.textContent=''
  result.textContent=''
 }
 function show(ok){
  reset()
  button.dataset.feedback=ok?'copied':'empty'
  result.innerHTML=ok?I('Check',15)+'已复制':'请先选中原文'
  status.textContent=ok?'引文与出处已复制':'请先选中原文文字，或搜索要引用的词。'
  timer=setTimeout(reset,ok?1600:2400)
 }
 return {show,reset}
}
function mountSourceReader(d,s,r,query='',preview=false){
 const pages=sourcePages(s),body=d.querySelector('.dialogBody')
 const anchor=r&&r.start>=0&&r.len>0&&r.start<s.text.length?{start:r.start,end:Math.min(s.text.length,r.start+r.len)}:null
 let compact=preview&&!!anchor,marked=null,hits=[],current=-1,term='',timer,frame,targetTop
 const tools=document.createElement('div')
 tools.className='sourceTools'
 const arrow=(cls,icon,label)=>`<button class="iconbutton ${cls}" type="button" aria-label="${label}" title="${label}">${I(icon,16)}</button>`
 tools.innerHTML=`<div class="sourceFind row">
  <label>${I('Search',16)}<input type="search" autocomplete="off" aria-label="在原文中搜索" placeholder="在原文中搜索" maxlength="200" title="Enter 下一处，Shift + Enter 上一处"></label>
  <output aria-live="polite"></output>${arrow('sourcePrev','ChevronUp','上一处匹配')}${arrow('sourceNext','ChevronDown','下一处匹配')}
 </div>
 <div class="sourceCommands row wrap">
  ${s.type==='pdf'&&pages.some(p=>p.number)?`<select aria-label="跳转到 PDF 页码">${pages.map((p,i)=>`<option value="${i}">${p.number?'第 '+p.number+' 页':'开头'}</option>`).join('')}</select>`:''}
  ${anchor?`<button type="button" class="plain sourceAnchor">${I('Highlighter',15)}定位引文</button>`:''}
  <span class="space"></span>
  <button type="button" class="btn sourceCopy" aria-label="复制引文及出处" title="优先复制手动选中的原文，否则复制当前高亮片段及出处">
   <span class="sourceDefault">${I('Copy',15)}复制引文及出处</span><span class="sourceResult" aria-hidden="true"></span>
  </button>
  <span class="sourceFeedback" role="status" aria-live="polite" aria-atomic="true"></span>
 </div>
 <div class="sourceNotice hint"></div>`
 d.insertBefore(tools,body)
 const get=x=>tools.querySelector(x)
 const search=get('input'),prev=get('.sourcePrev'),next=get('.sourceNext'),counter=get('output'),jump=get('select'),notice=get('.sourceNotice'),copyBtn=get('.sourceCopy')
 const zone=document.createElement('div')
 zone.className='excerpts'
 body.append(zone)
 const expand=d.querySelector('.expandSource')
 const feedback=sourceCopyFeedback(copyBtn,get('.sourceFeedback'))
 function render(){
  marked=null
  zone.replaceChildren()
  const sections=compact?[{start:Math.max(0,anchor.start-270),end:Math.min(s.text.length,anchor.end+270),number:0}]:pages
  for(const {number,start,end} of sections){
   const page=document.createElement('section')
   if(number){
    page.className='page'
    const h=document.createElement('h3')
    h.textContent='第 '+number+' 页'
    page.append(h)
   }
   const pre=document.createElement('pre')
   pre.dataset.start=start;pre.dataset.end=end
   pre.textContent=s.text.slice(start,end)
   page.append(pre);zone.append(page)
  }
  if(expand)expand.hidden=!compact
 }
 function full(){if(compact){compact=false;render()}}
 function unmark(){
  if(marked){
   const p=marked.parentNode
   marked.replaceWith(marked.firstChild)
   p.normalize()
   marked=null
  }
 }
 function scrollToNode(node,center=false){
  const box=node.getBoundingClientRect()
  body.scrollTop+=box.top-body.getBoundingClientRect().top-(center?Math.max(12,(body.clientHeight-box.height)/2):12)
  // The final page may be shorter than the viewport. Keep its number selected
  // until the user scrolls manually, even if the previous page is visible too.
  targetTop=body.scrollTop
 }
 function highlight(start,end){
  unmark()
  const index=compact?0:pages.findIndex(p=>p.end>start&&p.start<end)
  const pre=zone.children[index]?.querySelector('pre')
  if(!pre||!pre.firstChild)return
  const offset=+pre.dataset.start,a=Math.max(start,offset),b=Math.min(end,+pre.dataset.end)
  if(b<=a)return
  const range=document.createRange()
  range.setStart(pre.firstChild,a-offset);range.setEnd(pre.firstChild,b-offset)
  marked=document.createElement('mark')
  range.surroundContents(marked)
  marked.dataset.start=a;marked.dataset.end=b
  scrollToNode(marked,true)
  if(jump)jump.value=String(compact?pages.findIndex(p=>p.end>start):index)
 }
 function showMatch(i){
  current=hits.length?(i+hits.length)%hits.length:-1
  counter.textContent=term?(current+1)+' / '+hits.length:''
  prev.disabled=next.disabled=hits.length<2
  if(current>=0)highlight(hits[current],hits[current]+term.length)
  else if(!term&&anchor)highlight(anchor.start,anchor.end)
  else unmark()
 }
 function find(step=0){
  clearTimeout(timer)
  const q=search.value.trim()
  if(term===q&&step)return showMatch(current+step)
  term=q
  if(term)full()
  hits=sourceHits(s.text,pages,term)
  showMatch(step<0?hits.length-1:0)
 }
 search.value=query.slice(0,200)
 search.oninput=e=>{clearTimeout(timer);if(!e.isComposing)timer=setTimeout(find,130)}
 search.oncompositionend=()=>{clearTimeout(timer);timer=setTimeout(find,130)}
 search.onkeydown=e=>{
  if(e.isComposing)return
  if(e.key==='Enter'){e.preventDefault();find(e.shiftKey?-1:1)}
  if(e.key==='Escape'&&search.value){e.preventDefault();search.value='';find()}
 }
 prev.onclick=()=>find(-1);next.onclick=()=>find(1)
 if(jump){
  jump.onchange=()=>{
   const index=+jump.value
   full();search.value='';clearTimeout(timer);term='';hits=[];current=-1
   prev.disabled=next.disabled=true;counter.textContent=''
   unmark();scrollToNode(zone.children[index])
  }
  body.onscroll=()=>{
   if(frame||compact)return
   frame=requestAnimationFrame(()=>{
    frame=0
    if(Math.abs(body.scrollTop-targetTop)<2)return
    targetTop=undefined
    const top=body.getBoundingClientRect().top+28
    let lo=0,hi=zone.children.length
    while(lo+1<hi){
     const mid=(lo+hi)>>1
     if(zone.children[mid].getBoundingClientRect().top<=top)lo=mid
     else hi=mid
    }
    jump.value=String(lo)
   })
  }
 }
 if(anchor)get('.sourceAnchor').onclick=()=>{search.value='';find()}
 if(expand)expand.onclick=()=>{full();search.value='';find();search.focus()}
 function selectedQuote(){
  const sel=window.getSelection()
  if(sel?.rangeCount&&!sel.isCollapsed){
   const range=sel.getRangeAt(0)
   const offset=(node,n)=>{
    const pre=(node.nodeType===1?node:node.parentElement)?.closest('pre')
    if(!pre||!zone.contains(pre))return null
    const prefix=document.createRange()
    prefix.selectNodeContents(pre);prefix.setEnd(node,n)
    return +pre.dataset.start+prefix.toString().length
   }
   const a=offset(range.startContainer,range.startOffset),b=offset(range.endContainer,range.endOffset)
   if(a!==null&&b!==null)return sourceQuote(s,pages,a,b)
  }
  return marked?sourceQuote(s,pages,+marked.dataset.start,+marked.dataset.end):''
 }
 let picked=''
 copyBtn.onpointerdown=()=>{picked=selectedQuote()}
 copyBtn.onpointercancel=()=>{picked=''}
 copyBtn.onmousedown=e=>e.preventDefault()
 copyBtn.onclick=async()=>{
  const value=picked||selectedQuote()
  picked=''
  feedback.reset()
  if(!value)return feedback.show(false)
  try{await navigator.clipboard.writeText(value)}
  catch{
   if(!tools.isConnected)return
   const area=document.createElement('textarea')
   area.readOnly=true;area.value=value;area.setAttribute('aria-label','引文及出处')
   area.className='sourceClipboardProxy'
   tools.append(area)
   area.select()
   let copied=false
   try{copied=document.execCommand('copy')}catch{}
   if(!copied){
    area.className=''
    notice.replaceChildren('请按 ⌘C 或 Ctrl+C 复制引文及出处。',area)
    area.select()
    return
   }
   area.remove()
   copyBtn.focus({preventScroll:true})
  }
  if(!tools.isConnected)return
  notice.replaceChildren()
  feedback.show(true)
 }
 render();find()
 return ()=>{clearTimeout(timer);feedback.reset();cancelAnimationFrame(frame);body.onscroll=null;tools.remove()}
}
function openRef(r){
 const s=byId(B.sources,r.id),d=document.createElement('dialog')
 d.className='mid sourceDialog'
 d.setAttribute('aria-label','引用原文')
 d.innerHTML=`<div class="dialogHead row"><h2>${esc(refsTitle(r))}</h2><div class="space"></div><button class="iconbutton dismiss" aria-label="关闭引用">${I('X')}</button></div>
 <div class="dialogBody">${s?'':'<p class="hint">该来源已移除。</p>'}</div>
 <div class="dialogFoot row">${link('打开原文',refLink(r))}<div class="space"></div>${s?'<button class="btn expandSource">查看全文</button>':''}<button class="btn primary dismiss">返回</button></div>`
 document.body.append(d)
 d.querySelectorAll('.dismiss').forEach(b=>b.onclick=()=>d.close())
 d.onclick=e=>{
  if(e.target!==d)return
  const box=d.getBoundingClientRect()
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)d.close()
 }
 d.showModal()
 const release=s?mountSourceReader(d,s,r,'',true):null
 d.onclose=()=>{release?.();d.remove()}
}
function seeSource(s,r,query=''){
 if(!s){
  dialog('来源已移除','<p>当前笔记本中已找不到这份资料。</p>'+(r?link('查看原文',refLink(r)):''),btn('关闭','close'));return
 }
 const meta=sourceMeta(s)+(s.type==='pdf'||s.meta?' · '+s.text.length.toLocaleString()+' 字符':'')
 dialog(s.title,`<p class="hint">${esc(meta)}</p>`,
  iconBtn('removeSource','Trash2','移除来源',s.id)+link('打开原文',r?refLink(r):s.url)+
  '<div class="space"></div>'+btn('仅使用此来源','justOne','Filter','',s.id)+btn('关闭','close','','primary'),'mid sourceDialog')
 cleanup=mountSourceReader(modal,s,r,query)
}
function noteEditor(n){
 const data=n||{id:uid(),title:'',body:'',refs:[],origin:'user',sourceIds:selected().map(s=>s.id)}
 const exists=B.notes.includes(data)
 dialog(exists?'阅读笔记':'新建笔记',`<div class="form">
 ${input('noteName',data.title,'笔记标题')}
 <div class="row"><span class="hint">支持 Markdown 和 LaTeX</span><div class="space"></div>${btn('预览','previewNote','Eye')}</div>
 <textarea class="noteinput" id="noteBody" placeholder="记录你的理解和疑问…">${esc(data.body)}</textarea><div class="read" id="noteRead" hidden></div></div>`,(exists?iconBtn('deleteNote','Trash2','删除笔记',data.id):'')+'<div class="space"></div>'+btn('复制','copyN','Copy')+btn('Obsidian','obsidian','ExternalLink')+btn('保存笔记','saveN','Check','primary'),'mid')
 const content=()=>({...data,...(txt($('noteBody').value)!==data.body||txt($('noteName').value)!==data.title?{origin:'user',seed:false}:{}),id:data.id,title:txt($('noteName').value)||short(txt($('noteBody').value).split('\n')[0],45)||'无标题',body:txt($('noteBody').value),refs:data.refs})
 const full=()=>{const n=content();return '# '+n.title+'\n\n'+n.body+refsText(n.refs,n.body)}
 actions.previewNote=(_,el)=>{
  $('noteBody').hidden=!$('noteBody').hidden;$('noteRead').hidden=!$('noteBody').hidden
  $('noteRead').innerHTML=md(content().body,data.refs);el.textContent=$('noteBody').hidden?'返回编辑':'预览'
 }
 actions.copyN=()=>copyNote(full())
 actions.obsidian=()=>{
  const note=content()
  if(!note.body)return toast('请先输入笔记正文')
  if(exists)B.notes[B.notes.indexOf(data)]=note;else B.notes.unshift(note)
  save();refresh();openArchive({note})
 }
 actions.saveN=()=>{
  const n=content();if(!n.body)return toast('笔记正文不能为空')
  if(exists)B.notes[B.notes.indexOf(data)]=n;else B.notes.unshift(n)
  close();save();refresh();toast('笔记已保存')
 }
 if(!exists)$('noteName').focus()
}
Object.assign(actions,{
 add:()=>addSource(),addFile:()=>addSource('file'),addText:()=>addSource('text'),addUrl:()=>addSource('url'),addMode:addSource,pick:()=>$('pickFiles').click(),
 sourceMenu,source:id=>seeSource(byId(B.sources,id),null,txt($('filter').value)),
 cite:(_,el)=>openRef(JSON.parse(el.dataset.ref)),
 justOne:id=>{B.sources.forEach(s=>s.on=s.id===id);close();updateSourceChoice();tab('center');$('question').focus()},
 removeSource:id=>{
  if(job)return toast('请先停止当前生成')
  confirmBox('移除来源','已有笔记和对话会保留，引用将无法定位到本地正文。确定移除吗？','移除',()=>{B.sources=B.sources.filter(s=>s.id!==id);delete B.summary;updateSourceChoice()})
 },
 note:()=>noteEditor(),editNote:id=>noteEditor(byId(B.notes,id)),
 deleteNote:id=>confirmBox('删除笔记','确定删除这条笔记吗？','删除',()=>{B.notes=B.notes.filter(n=>n.id!==id);save();refresh()})
})
