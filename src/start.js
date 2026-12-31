document.querySelectorAll('i[data-i]').forEach(el=>el.outerHTML=I(el.dataset.i))
modal.addEventListener('cancel',e=>{e.preventDefault();close()})
modal.addEventListener('click',e=>{
 if(e.target!==modal)return
 const r=modal.getBoundingClientRect()
 if((e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)&&!modal.querySelector('textarea'))close()
})
document.addEventListener('click',async e=>{
 const t=e.target.closest('[data-act],[data-tab]')
 if(!t||t.disabled||!B)return
 if(t.dataset.tab&&t.tagName==='BUTTON'){tab(t.dataset.tab);return}
 const fn=actions[t.dataset.act]
 if(typeof fn==='function')try{await fn(t.dataset.id||'',t)}catch(err){console.error(err);toast('操作未完成，请检查内容后重试')}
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
 document.documentElement.classList.toggle('dark',state.theme==='dark')
 $('question').value=B.draft||''
 tab('center');refresh(true);updateSize();infoStorage()
 if(fresh)save()
 await checkStatus()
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
