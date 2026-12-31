function fileIcon(type){
 return type==='pdf'?`<svg class="pdf" width="29" height="34" viewBox="0 0 29 34" fill="none"><path d="M6 1h11l8 8v21a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3Z" fill="#fff5f3" stroke="#e9756c"/><path d="M17 1v6a2 2 0 0 0 2 2h6" fill="#fcd4ce" stroke="#e9756c"/><rect x="1" y="15" width="24" height="12.5" rx="3" fill="#dc5149"/><text x="13" y="24.3" fill="white" font-family="Arial" text-anchor="middle" font-size="9" font-weight="bold">PDF</text></svg>`:`<span class="tag">${I(type==='web'?'Globe':type==='csv'?'Table2':'FileText',18)}</span>`
}
function sourceMeta(s){
 return s.meta||docTypes[s.type]+' · '+(s.type==='pdf'?(s.text.match(pageRe)||[]).length+' 页':s.text.length.toLocaleString()+' 字符')
}
function drawSources(){
 const q=txt($('filter').value).toLowerCase()
 const rows=B.sources.filter(s=>!q||s.title.toLowerCase().includes(q)||s.text.toLowerCase().includes(q))
 const n=rows.filter(s=>s.on).length
 $('nSources').textContent=B.sources.length
 $('files').innerHTML=!rows.length?`<div class="empty">${I('Files',24)}${q?'没有匹配的来源':'添加文件、网址或粘贴文本'}</div>`:`<label class="selectAll">${q?'选择匹配的来源':'全选来源'}<input type="checkbox" id="all" ${n===rows.length?'checked':''}></label>`+
 rows.map(s=>`<div class="source"><button class="entry" data-act="source" data-id="${esc(s.id)}" title="${esc(s.title)}">${fileIcon(s.type)}<div><b>${esc(s.title)}</b><small>${esc(sourceMeta(s))}</small></div></button><input type="checkbox" aria-label="选择 ${esc(s.title)}" data-source="${esc(s.id)}" ${s.on?'checked':''}></div>`).join('')
 if($('all')){
  $('all').indeterminate=n>0&&n<rows.length
  $('all').onchange=e=>{rows.forEach(s=>s.on=e.target.checked);updateSourceChoice()}
 }
 $('nNotes').textContent=B.notes.length
 $('notes').innerHTML=B.notes.map(n=>`<button class="entry" data-act="editNote" data-id="${esc(n.id)}"><span class="tag note">${I('StickyNote',18)}</span><div><b>${esc(n.title)}</b><small>${n.seed?'内置笔记':n.body.length+' 字符'} · ${new Set([...(n.sourceIds||[]),...n.refs.map(r=>r.id)]).size} 个来源</small></div>${I('ChevronRight',15,'tail')}</button>`).join('')||`<div class="empty">可把回答保存为笔记<br>或点击 + 记录想法</div>`
}
function updateSourceChoice(){questionSet=0;save();drawSources();drawChat()}
$('filter').oninput=drawSources
$('files').onchange=e=>{if(e.target.dataset.source){byId(B.sources,e.target.dataset.source).on=e.target.checked;updateSourceChoice()}}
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
 <p class="hint" id="importMsg">资料保存在当前浏览器。启用自动精读后，会立即将每篇的相关段落分别发送给所选模型。</p></div>`,mode==='file'?'':btn('取消','close')+btn('添加来源','commitSrc','Plus','primary'))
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
   try{rows.push(await readNotebookFile(file))}catch(e){fail.push(file.name+' · '+e.message)}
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
function openRef(r){
 const s=byId(B.sources,r.id),d=document.createElement('dialog')
 d.className='mid'
 d.setAttribute('aria-label','引用原文')
 const excerpt=s?.text.slice(r.start,r.start+r.len)||''
 const context=s&&r.len<1600?esc(s.text.slice(Math.max(0,r.start-270),r.start)):''
 const after=s&&r.len<1600?esc(s.text.slice(r.start+r.len,r.start+r.len+270)):''
 const body=excerpt?'<div class="excerpts"><pre>'+context+'<mark>'+esc(excerpt)+'</mark>'+after+'</pre></div>':'<p class="hint">该来源已移除。</p>'
 d.innerHTML='<div class="dialogHead row"><h2>'+esc(refsTitle(r))+'</h2><div class="space"></div><button class="iconbutton dismiss" aria-label="关闭引用">'+I('X')+'</button></div><div class="dialogBody">'+body+'</div><div class="dialogFoot row">'+link('打开原文',refLink(r))+'<div class="space"></div>'+(s?'<button class="btn expandSource">查看全文</button>':'')+'<button class="btn primary dismiss">返回</button></div>'
 document.body.append(d)
 d.querySelectorAll('.dismiss').forEach(b=>b.onclick=()=>d.close())
 d.onclose=()=>d.remove()
 d.onclick=e=>{if(e.target===d&&(e.target.getBoundingClientRect().left>e.clientX||e.target.getBoundingClientRect().right<e.clientX))d.close()}
 if(s)d.querySelector('.expandSource').onclick=()=>{
  const viewer=d.querySelector('.excerpts')
  viewer.innerHTML='<pre>'+esc(s.text.slice(0,r.start))+'<mark>'+esc(excerpt)+'</mark>'+esc(s.text.slice(r.start+r.len))+'</pre>'
  viewer.querySelector('mark')?.scrollIntoView({block:'center'});d.querySelector('.expandSource').remove()
 }
 d.showModal()
}
function seeSource(s,r){
 if(!s){
  dialog('来源已移除','<p>当前笔记本中已找不到这份资料。</p>'+link('查看原文',refLink(r)),btn('关闭','close'));return
 }
 const start=r?.start??-1,end=start+(r?.len||0),text=s.text
 let html=''
 function part(a,b){
  if(start>=b||end<=a)return esc(text.slice(a,b))
  const x=Math.max(a,start),y=Math.min(b,end)
  return esc(text.slice(a,x))+'<mark>'+esc(text.slice(x,y))+'</mark>'+esc(text.slice(y,b))
 }
 const pages=Array.from(text.matchAll(pageRe))
 if(!pages.length)html='<pre>'+part(0,text.length)+'</pre>'
 else{
  if(pages[0].index)html+='<pre>'+part(0,pages[0].index)+'</pre>'
  html+=pages.map((m,i)=>`<div class="page"><h3>第 ${m[1]} 页</h3><pre>${part(m.index+m[0].length,pages[i+1]?.index||text.length)}</pre></div>`).join('')
 }
 dialog(s.title,`<div class="row wrap"><span class="hint">${esc(sourceMeta(s))} · ${s.text.length.toLocaleString()} 字符</span><div class="space"></div>${link('打开原文',r?refLink(r):s.url)}</div><div class="excerpts">${html}</div>`,iconBtn('removeSource','Trash2','移除来源',s.id)+'<div class="space"></div>'+btn('仅使用此来源','justOne','Check','',s.id)+btn('关闭','close','','primary'),'mid')
 if(r)modal.querySelector('mark')?.scrollIntoView({block:'center'})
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
 add:()=>addSource(),addMode:addSource,pick:()=>$('pickFiles').click(),
 source:id=>{const s=byId(B.sources,id),q=txt($('filter').value),start=s.text.toLowerCase().indexOf(q.toLowerCase());seeSource(s,q&&start>=0?ref(s,0,start,q.length):null)},
 cite:(_,el)=>openRef(JSON.parse(el.dataset.ref)),
 justOne:id=>{B.sources.forEach(s=>s.on=s.id===id);close();updateSourceChoice();tab('center');$('question').focus()},
 removeSource:id=>{
  if(job)return toast('请先停止当前生成')
  confirmBox('移除来源','已有笔记和对话会保留，引用将无法定位到本地正文。确定移除吗？','移除',()=>{B.sources=B.sources.filter(s=>s.id!==id);delete B.summary;updateSourceChoice()})
 },
 note:()=>noteEditor(),editNote:id=>noteEditor(byId(B.notes,id)),
 deleteNote:id=>confirmBox('删除笔记','确定删除这条笔记吗？','删除',()=>{B.notes=B.notes.filter(n=>n.id!==id);save();refresh()})
})
