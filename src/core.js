const $=id=>document.getElementById(id), modal=$("modal"), actions={}, icons=JSON.parse($("icons").textContent)
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const uid=()=>crypto.randomUUID(), I=(name,n=17,cl='')=>`<svg class="i ${cl}" width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true">${icons[name]||icons.BookOpen}</svg>`
const iconBtn=(act,i,label,id='')=>`<button type="button" class="iconbutton" data-act="${act}" data-id="${esc(id)}" title="${esc(label)}" aria-label="${esc(label)}">${I(i)}</button>`
const btn=(text,act,i='',cl='',id='')=>`<button type="button" class="btn ${cl}" data-act="${act}" data-id="${esc(id)}">${i?I(i,16):''}${esc(text)}</button>`
const field=(label,html)=>`<label class="field">${esc(label)}${html}</label>`
const input=(id,value='',holder='',n=120)=>`<input id="${id}" maxlength="${n}" value="${esc(value)}" placeholder="${esc(holder)}" autocomplete="off">`
const select=(id,vals,current)=>`<select id="${id}">${Object.entries(vals).map(([k,v])=>`<option value="${esc(k)}" ${current===k?'selected':''}>${esc(v)}</option>`).join('')}</select>`
const webUrl=t=>{try{const u=new URL(t);if(/^https?:$/.test(u.protocol)&&!u.username&&!u.password)return u.href}catch{}return ''}
const link=(s,u)=>webUrl(u)?`<a href="${esc(webUrl(u))}" rel="noreferrer noopener" target="_blank">${esc(s)} ${I('ExternalLink',13)}</a>`:''
const txt=t=>String(t||'').trim(),short=(s,n=32)=>s.length>n?s.slice(0,n)+'…':s
const docTypes={pdf:'PDF',csv:'表格',web:'网页',md:'Markdown',doc:'Word',text:'文本'}
const defaults={name:'Notebook',firstBook:'我的研究笔记',autoRead:true,readingFocus:'',...window.notebookDefaults}
const config={goal:'default',length:'normal',custom:'',language:'zh',depth:'normal'}
let state,B,db,writing=Promise.resolve(),storageFailed=false,toastTimer,cleanup=null,job=null,connection={ready:false},hasBridge=location.origin==='http://127.0.0.1:52649'
const selected=()=>B.sources.filter(s=>s.on)
const byId=(arr,id)=>arr.find(item=>item.id===id)
const refsTitle=r=>r.title+(r.page?' · 第 '+r.page+' 页':'')
const refsText=(refs,body)=>{const used=body?new Set([...body.matchAll(/\[([0-9]+(?:[,，]\s*[0-9]+)*)\]/g)].flatMap(m=>m[1].split(/[,，]/).map(Number))):null
 return (refs?.length&&(!used||used.size)?'\n\n## 引用索引\n'+refs.map((r,i)=>used&&!used.has(i+1)?'':`- [${i+1}] ${refsTitle(r)} ${refLink(r)}`).filter(Boolean).join('\n'):'')}
const refLink=r=>webUrl(r.url)?webUrl(r.url).split('#')[0]+(r.page?'#page='+r.page:''):''
const mdOpts={gfm:true,breaks:true,async:false}
function md(raw,refs=[]){
 const slots=[], prefix='Nb'+uid().replaceAll('-','')+'T'
 function slot(v){return prefix+(slots.push(v)-1)+'Z'}
 let text=String(raw||'').replace(/\\\[([\s\S]*?)\\\]|\\\(([^]*?)\\\)|\$\$([^]*?)\$\$|(?<!\\)\$([^\n$]+?)\$/g,(_,x,y,z,w)=>{
   const formula=x??y??z??w
   if(formula.length>4000)return _
   try{return slot(katex.renderToString(formula,{displayMode:x!=null||z!=null,throwOnError:false,trust:false,strict:'ignore',maxExpand:400,maxSize:25}))}catch{return _}
 })
 text=text.replace(/\[(\d{1,4}(?:\s*[,，]\s*\d{1,4})*)\](?!\()/g,(all,ns)=>ns.split(/[,，]/).map(s=>{
   const i=Number(s)-1,r=refs?.[i]
   return r?slot(`<button class="cite" data-act="cite" data-ref="${esc(JSON.stringify(r))}" title="${esc(refsTitle(r))}">${i+1}</button>`):'['+s+']'
 }).join(''))
 try{
  const sanitized=DOMPurify.sanitize(marked.parse(text,mdOpts),{ALLOWED_TAGS:['p','br','hr','strong','em','s','del','code','pre','blockquote','ul','ol','li','h1','h2','h3','h4','h5','h6','table','thead','tbody','tr','th','td','sub','sup','b','i'],ALLOWED_ATTR:[],ALLOW_DATA_ATTR:false,ALLOW_ARIA_ATTR:false})
  return sanitized.replace(new RegExp(prefix+'(\\d+)Z','g'),(_,n)=>slots[n]||'')
 }catch{return esc(raw).replaceAll('\n','<br>')}
}
function toast(message){
 const t=$('toast');(modal.open?modal:document.body).append(t);t.textContent=message;t.hidden=false
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,3800)
}
// A menu, its settings and the model picker share one dialog. Keep the first
// external trigger even if a replacement screen removes the focused control.
let actionTrigger=null,dialogOrigin=null
function restoreDialogFocus({trigger,panel}){
 const focus=el=>{
  if(!el?.isConnected)return false
  el.focus({preventScroll:true})
  return document.activeElement===el
 }
 if(focus(trigger)||trigger.id&&focus($(trigger.id)))return
 // Sources, works and notes can be redrawn while open or on save.
 const {act,id,ref}=trigger.dataset
 if(panel&&act){
  const match=[...panel.querySelectorAll('[data-act]')].find(el=>
   el.dataset.act===act&&el.dataset.id===id&&el.dataset.ref===ref)
  if(focus(match))return
 }
 if(panel?.matches('.top')&&focus($('topMore')))return
 if(focus(panel?.querySelector('.panelHead button:not(.hideMobile,.openLeft,.openRight)')))return
 if(!focus($('question')))focus(document.querySelector('.bookSelect'))
}
function clearDialog(){
 cleanup?.();cleanup=null
 if(modal.contains($('toast')))document.body.append($('toast'))
}
function close(){
 if(!modal.open)return
 clearDialog()
 modal.close()
 modal.replaceChildren()
 const returned=document.activeElement
 // A save can redraw the trigger or intentionally focus another control.
 queueMicrotask(()=>{
  if(modal.open)return
  const origin=dialogOrigin;dialogOrigin=null
  if(!origin||document.querySelector('dialog[open]'))return
  if(document.activeElement===returned||document.activeElement===document.body)restoreDialogFocus(origin)
 })
}
function dialog(title,html,foot='',size=''){
 if(!modal.open&&!dialogOrigin){
  const trigger=actionTrigger||document.activeElement
  if(trigger&&trigger!==document.body&&!trigger.closest('dialog'))dialogOrigin={trigger,panel:trigger.closest('.panel,.top')}
 }
 clearDialog();modal.className=size
 modal.innerHTML=`<div class="dialogHead row"><h2 id="dlgTitle">${esc(title)}</h2><div class="space"></div>${iconBtn('close','X','关闭')}</div><div class="dialogBody">${html}</div>${foot?'<div class="dialogFoot row">'+foot+'</div>':''}`
 if(modal.open)modal.querySelector('[data-act="close"]').focus({preventScroll:true})
 else modal.showModal()
}
function confirmBox(title,text,ok,fn){
 if(modal.open)return confirmInPlace(title,text,ok).then(yes=>{if(yes){close();fn()}})
 dialog(title,`<p>${esc(text)}</p>`,btn('取消','close')+btn(ok,'confirm','','danger'))
 actions.confirm=()=>{close();fn()}
}
function download(name,value,type='text/plain'){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([value],{type:type+';charset=utf-8'}));a.download=name.replace(/[\/\\:*?"<>|]/g,'_')
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),15000)
}
async function copy(text){
 try{await navigator.clipboard.writeText(text);return true}catch{
  const a=document.createElement('textarea');(modal.open?modal:document.body).append(a);a.value=text;a.select()
  try{return document.execCommand('copy')}catch{return false}finally{a.remove()}
 }
}
async function copyNote(text){if(await copy(text))toast('已复制到剪贴板');else{dialog('请选择并复制',`<textarea id="manual" readonly>${esc(text)}</textarea>`);$('manual').select()}}
function infoStorage(){
 $('saved').innerHTML=storageFailed?I('TriangleAlert')+'尚未保存，点击备份':I('CheckCircle2',16,'ok')+'已保存在此浏览器'
}
function openStore(){
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open('green-notebook',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('state')
  req.onerror=()=>reject(req.error)
  req.onsuccess=()=>{
   db=req.result;const read=db.transaction('state').objectStore('state').get('library')
   read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error)
  }
 })
}
function save(){
 if(!db){storageFailed=true;infoStorage();return}
 $('saved').innerHTML=I('HardDrive')+'正在保存'
 writing=writing.then(()=>new Promise((resolve,reject)=>{
  const t=db.transaction('state','readwrite'),s=t.objectStore('state')
  const get=s.get('revision')
  get.onsuccess=()=>{
   if((get.result||0)!==(state.revision||0)){t.abort();return}
   const next=(state.revision||0)+1
   s.put({...state,revision:next},'library');s.put(next,'revision')
   t.oncomplete=()=>{state.revision=next;storageFailed=false;infoStorage();resolve()}
  }
  t.onabort=t.onerror=reject
 })).catch(()=>{storageFailed=true;infoStorage();toast('保存失败，可能有其他标签页在编辑或空间不足。请先备份。')})
 return writing
}
function newBook(name){
 return {id:uid(),name,sources:[],notes:[],turns:[],works:[],prefs:{...config},draft:''}
}
function buildLibrary(){
 const b=newBook(defaults.firstBook)
 const theme=document.documentElement?.classList.contains('dark')?'dark':'light'
 return {version:1,current:b.id,books:[b],theme,autoRead:defaults.autoRead!==false}
}
function switchBook(book){
 if(job||readingBusy)return toast('请等待本次生成结束或先停止生成')
 close();B=book;state.current=B.id;$('filter').value='';$('finder').hidden=true;document.querySelector('[data-act="search"]').setAttribute('aria-expanded','false')
 // Reveal the feed before restoring scroll position. Hidden panels ignore scrollTop.
 $('question').value=B.draft||'';questionSet=0;tab('center');refresh(true);save()
}
function editTitle(create){
 dialog(create?'新建笔记本':'重命名笔记本',field('笔记本名称',input('newTitle',create?'':B.name,'例如，长文本建模',70)),btn('取消','close')+btn(create?'创建':'保存','commitTitle','','primary'))
 const f=$('newTitle');f.focus();f.select()
 actions.commitTitle=()=>{
  if(!txt(f.value))return toast('请输入笔记本名称')
  if(create){
   if(job||readingBusy)return toast('请先停止当前生成')
   const b=newBook(txt(f.value));state.books.unshift(b);switchBook(b)
  }else{B.name=txt(f.value);close();save();refresh()}
 }
 f.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)actions.commitTitle()}
}
function library(){
 dialog('我的笔记本',state.books.map(b=>`<div class="listRow"><button class="entry" data-act="switch" data-id="${esc(b.id)}"><span class="tag">${I('BookOpen')}</span><div><b>${esc(b.name)}</b><small>${b.sources.length} 个来源 · ${b.notes.length} 条笔记 · ${b.works.length} 份学习资料</small></div>${B===b?I('Check'):''}</button>${B===b?iconBtn('rename','Pencil','重命名'):''}${iconBtn('deleteBook','Trash2','删除笔记本',b.id)}</div>`).join(''),btn('从备份导入','restore','Upload')+btn('新建笔记本','newBook','Plus','primary'))
}
function applyTheme(){
 document.documentElement.classList.toggle('dark',state.theme==='dark')
 try{localStorage.setItem('notebook.theme',state.theme)}catch{}
 updateThemeBtn()
}
function updateThemeBtn(){
 const el=$('themeBtn');if(!el?.setAttribute)return
 const dark=state?.theme==='dark',label=dark?'切换浅色模式':'切换深色模式'
 el.innerHTML=I(dark?'Sun':'Moon',18);el.title=label;el.setAttribute('aria-label',label)
}
function settings(chat=false){
 const p=B.prefs
 dialog(chat?'对话偏好':'笔记本设置',`<div class="form">
 ${chat?'':field('显示主题',select('theme',{light:'浅色',dark:'深色'},state.theme))}
 ${field('对话目标',select('goal',{default:'研究助手',guide:'学习导师 · 分步引导',custom:'自定义'},p.goal))}
 <textarea id="custom" maxlength="1200" placeholder="说明你希望怎样分析资料" ${p.goal==='custom'?'':'hidden'}>${esc(p.custom)}</textarea>
 <div class="row">${field('回答长度',select('length',{short:'简短',normal:'标准',long:'详尽'},p.length))}${field('回答语言',select('language',{zh:'简体中文',en:'English',auto:'跟随提问'},p.language))}</div>
 ${field('发送给模型的资料范围',select('depth',{small:'精简 · 最多约 1 万字符',normal:'均衡 · 最多约 3 万字符',deep:'深入 · 最多约 8 万字符'},p.depth))}
 <p class="hint">先在本机检索已勾选的来源。长资料会节选相关段落，范围越大，模型用量通常越大。</p>
 ${chat?'':'<button class="btn" data-act="account">模型与连接</button>'}</div>`,btn('取消','close')+btn('保存设置','saveConfig','','primary'))
 $('goal').onchange=()=>$('custom').hidden=$('goal').value!=='custom'
 actions.saveConfig=()=>{
  for(const k in config)p[k]=$(k).value
  if(!chat)state.theme=$('theme').value
  applyTheme()
  close();save();toast('设置已保存')
 }
}
function exportPanel(){
 dialog('导出与备份',`<div class="form">
 <div class="callout">当前笔记本 <strong>${esc(B.name)}</strong>，含 ${B.sources.length} 个来源、${B.notes.length} 条笔记和 ${B.works.length} 份学习资料。</div>
 ${btn('导出笔记与对话 · Markdown','mdExport','FileDown')}
 ${btn('备份当前笔记本 · JSON','backup','Download')}
 ${btn('从备份导入为新笔记本','restore','Upload')}
 <p class="hint">备份含来源正文、对话、学习资料和复习进度。清除浏览器数据前请先备份。直接打开 HTML 与本机服务使用不同的浏览器存储空间。</p></div>`)
}
function restoreBook(b){
 const validRows=(a,f)=>Array.isArray(a)&&a.length<10000&&a.every(x=>x&&typeof x==='object'&&typeof x.id==='string'&&/^[\w-]+$/.test(x.id)&&f(x))
 const str=x=>typeof x==='string'
 const refs=a=>Array.isArray(a)&&a.every(r=>r&&str(r.id)&&str(r.title)&&Number.isInteger(r.start)&&Number.isInteger(r.len)&&(!r.page||Number.isInteger(r.page)))
 if(!b||!str(b.name)||!validRows(b.sources,x=>str(x.title)&&str(x.text)&&Object.hasOwn(docTypes,x.type))||
 !validRows(b.notes,x=>str(x.title)&&str(x.body)&&refs(x.refs))||
 !validRows(b.works,x=>str(x.title)&&refs(x.refs)&&validWork(x.type,x.content))||
 !validRows(b.turns,x=>str(x.q)&&str(x.a)&&refs(x.refs))||!b.prefs||!Object.keys(config).every(k=>str(b.prefs[k])))throw Error('备份文件格式不正确')
 b.id=uid();b.name+=' · 导入';b.draft=txt(b.draft)
 if(b.summary&&(!refs(b.summary.refs)||!str(b.summary.body)))delete b.summary
 state.books.unshift(b);switchBook(b)
}
Object.assign(actions,{
 close,library,settings:()=>settings(),config:()=>settings(true),rename:()=>editTitle(false),newBook:()=>editTitle(true),
 toggleTheme:()=>{
  state.theme=state.theme==='dark'?'light':'dark'
  applyTheme();save()
 },
 switch:id=>switchBook(byId(state.books,id)),
 deleteBook:id=>{
  if(job||readingBusy)return toast('请先停止当前生成')
  const b=byId(state.books,id)
  confirmBox('删除笔记本','删除「'+b.name+'」以及其中的来源、笔记和所有记录？删除后无法撤销。','删除',()=>{
   state.books=state.books.filter(x=>x!==b)
   if(!state.books.length)state.books.push(newBook('未命名笔记本'))
   switchBook(B===b?state.books[0]:B)
  })
 },
 export:exportPanel,backup:()=>download(B.name+'.notebook.json',JSON.stringify({version:1,book:B}),'application/json'),
 restore:()=>{if(job||readingBusy)return toast('请先停止当前生成');$('pickBackup').click()},
 mdExport:()=>download(B.name+'.md',['# '+B.name,'## 来源',B.sources.map(s=>'- '+s.title+' '+webUrl(s.url)).join('\n'),...B.notes.map(n=>'## '+n.title+'\n\n'+n.body+refsText(n.refs,n.body)),...B.turns.map(t=>'## '+t.q+'\n\n'+t.a+refsText(t.refs,t.a||t.body))].join('\n\n'),'text/markdown')
})
$('pickBackup').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return
 try{if(f.size>80000000||job)throw Error();const v=JSON.parse(await f.text());if(v.version!==1)throw Error();restoreBook(v.book)}
 catch{toast('无法读取备份，请选择本应用导出的 80 MB 以内的 JSON 文件')}
}
