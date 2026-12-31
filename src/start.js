// Stack a short confirmation above the live editor. Replacing the main dialog
// would destroy its fields, event handlers, scroll position and pending preview.
function confirmInPlace(title,text,ok,origin=actionTrigger||document.activeElement){
 const d=document.createElement('dialog'),id='confirm-'+uid()
 d.className='inlineConfirm'
 d.setAttribute('role','alertdialog')
 d.setAttribute('aria-labelledby',id)
 d.setAttribute('aria-describedby',id+'-body')
 d.innerHTML=`<div class="dialogHead row"><h2 id="${id}">${esc(title)}</h2></div>
  <div class="dialogBody" id="${id}-body">${esc(text)}</div>
  <div class="dialogFoot row"><button class="btn" type="button" autofocus>取消</button>
   <button class="btn danger" type="button">${esc(ok)}</button></div>`
 document.body.append(d)
 const [cancel,accept]=d.querySelectorAll('button')
 return new Promise(resolve=>{
  cancel.onclick=()=>d.close()
  accept.onclick=()=>d.close('yes')
  d.onclick=e=>{if(onBackdrop(e,d))d.close()}
  d.onclose=()=>{
   d.remove()
   if(origin?.isConnected)origin.focus({preventScroll:true})
   resolve(d.returnValue==='yes')
  }
  d.showModal()
 })
}
function onBackdrop(e,d){
 if(e.target!==d)return false
 const r=d.getBoundingClientRect()
 return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom
}
// Compare editable controls with the values supplied by their form. The study
// viewer saves progress as it changes, and the archive marks successful writes.
function dialogFieldEdited(el){
 if(el.readOnly||el.disabled||el.closest('#view,.sourceTools'))return false
 // Provider and list choices only populate the inputs. Their current key
 // and model ID, including an ID chosen from a list, are checked below.
 if(el.id==='engineChoice'||el.id==='modelSelect')return false
 if(el.type==='checkbox'||el.type==='radio')return el.checked!==el.defaultChecked
 if(el.tagName==='SELECT')return el.value!==([...el.options].find(o=>o.defaultSelected)?.value??el.options[0]?.value??'')
 return el.value!==el.defaultValue
}
function hasDialogEdits(){
 return !modal.querySelector('[data-archive-saved]')&&[...modal.querySelectorAll('input,textarea,select')].some(dialogFieldEdited)
}
document.querySelectorAll('i[data-i]').forEach(el=>el.outerHTML=I(el.dataset.i))
modal.addEventListener('cancel',e=>{e.preventDefault();if(!modal.querySelector('[aria-busy=true]'))close()})
modal.addEventListener('click',e=>{
 if(!onBackdrop(e,modal)||modal.querySelector('[aria-busy=true]'))return
 if(hasDialogEdits())return toast('有尚未保存的修改，请先保存或点右上角关闭。')
 close()
})
// Safari can leave focus elsewhere on a pointer click. Remember the actual
// button only while dispatching, never across an asynchronous request.
function invokeAction(fn,button){
 const previous=actionTrigger
 actionTrigger=button
 try{return fn(button.dataset.id||'',button)}finally{actionTrigger=previous}
}
document.addEventListener('click',async e=>{
 const t=e.target.closest('[data-act],[data-tab]')
 if(!t||t.disabled||!B)return
 if(t.dataset.tab&&t.tagName==='BUTTON'){tab(t.dataset.tab);return}
 const fn=actions[t.dataset.act]
 if(typeof fn==='function')try{await invokeAction(fn,t)}catch(err){console.error(err);toast('操作未完成，请检查内容后重试')}
})
let draftTimer
$('question').oninput=()=>{updateSize();B.draft=$('question').value;clearTimeout(draftTimer);draftTimer=setTimeout(save,600)}
$('question').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!job)send()}}
window.addEventListener('beforeunload',e=>{if(job||storageFailed){e.preventDefault();e.returnValue=''}})
async function start(){
 connection.checking=hasBridge
 try{state=await openStore()}catch{storageFailed=true}
 const fresh=!state
 if(fresh)state=buildLibrary()
 B=byId(state.books,state.current)||state.books[0]
 applyTheme()
 $('question').value=B.draft||''
 tab('center');refresh(true);updateSize();infoStorage()
 if(fresh)save()
 await checkStatus()
 if(modal.open&&$('connectingProviders'))account()
 if(storageFailed)toast('浏览器存储不可用，关闭前请导出备份')
}
// Check an idle tab's notebook after another tab edits it, never overwrite an active draft.
window.addEventListener('focus',async()=>{
 if(!db||!B||job||modal.open||storageFailed||!['BODY','HTML'].includes(document.activeElement?.tagName))return
 await writing
 const get=db.transaction('state').objectStore('state').get('revision')
 get.onsuccess=()=>{
  if((get.result||0)>(state.revision||0)&&!modal.open&&!job&&!storageFailed&&$('question').value===(B.draft||''))toast('另一个标签页已更新笔记本，请刷新后继续编辑')
 }
})
start().catch(e=>{console.error(e);toast('笔记本加载失败，请刷新后重试')})
