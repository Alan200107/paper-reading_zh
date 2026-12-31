// Exercise the real dialog, backdrop guard and archive actions in a small offline DOM fixture.
const test=require('node:test'),assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,'..','src',name+'.js'),'utf8')
function fixture(){
 const elements={},document={body:{},querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){}}
 document.activeElement=document.body
 function control(props={}){
  return {isConnected:true,dataset:{},closest:()=>null,focus(){document.activeElement=this},
   setAttribute(k,v){this[k]=v},removeAttribute(k){delete this[k]},hasAttribute(k){return k in this},
   toggleAttribute(k,on){if(on)this[k]='';else delete this[k]},...props}
 }
 const get=document.getElementById=id=>elements[id]??=control({id})
 get('icons').textContent='{}'
 const steps=[control(),control(),control()]
 document.createElement=()=>control({querySelectorAll:()=>steps})
 const modal=Object.assign(get('modal'),{
  addEventListener(){},contains:()=>false,replaceChildren(){},
  showModal(){assert.ok(!this.open);this.open=true;get('dismiss').focus()},
  close(){this.open=false;document.activeElement=document.body},
  querySelector:selector=>selector==='[data-act="close"]'?get('dismiss'):control({after(){}}),
  querySelectorAll:()=>steps
 })
 const ctx=vm.createContext({document,window:{},location:{origin:'http://127.0.0.1:52649'},queueMicrotask,URL})
 const run=code=>vm.runInContext(code,ctx)
 run([read('core'),read('archive'),read('start').split('let draftTimer')[0]].join('\n'))
 return {get,control,document,steps,modal,run,...run('({actions,dialog,close,invokeAction,dialogFieldEdited})')}
}
test('The first menu trigger survives screen changes, including close and immediate reopen',async()=>{
 const {document,get,dialog,close,invokeAction}=fixture()
 // A pointer click does not always focus the clicked button.
 invokeAction(()=>dialog('菜单',''),get('topMore'))
 invokeAction(()=>dialog('设置',''),get('settings'))
 close();dialog('模型','')
 await Promise.resolve()
 assert.equal(document.activeElement,get('dismiss'))
 close()
 await Promise.resolve()
 assert.equal(document.activeElement,get('topMore'))
})
test('Saving can redraw a list or deliberately send focus to the composer',async()=>{
 const {document,get,control,dialog,close}=fixture()
 const panel={querySelectorAll:()=>rows}
 const row=id=>control({dataset:{act:'sourceMenu',id},closest:s=>s==='dialog'?null:panel})
 const rows=[row('a'),row('b')]
 rows[1].focus();dialog('来源','');close()
 rows[1].isConnected=false;rows[1]=row('b')
 await Promise.resolve()
 assert.equal(document.activeElement,rows[1])
 dialog('仅选此来源','');close();get('question').focus()
 await Promise.resolve()
 assert.equal(document.activeElement,get('question'))
})
test('Previewing providers is clean, changed model ID, key and normal settings are guarded',()=>{
 const {control,dialogFieldEdited:edited}=fixture()
 const choice=id=>control({id,tagName:'SELECT',value:'other',options:[{value:'initial'}]})
 assert.equal(edited(choice('engineChoice')),false)
 assert.equal(edited(choice('modelSelect')),false)
 assert.equal(edited(choice('goal')),true)
 for(const id of ['modelId','apiKey']){
  const field=control({id,value:'updated',defaultValue:''})
  assert.equal(edited(field),true)
  field.value=''
  assert.equal(edited(field),false)
 }
})
test('Archive back steps preserve the draft and discard the preview before a new write',async()=>{
 const {get,control,run,steps,actions}=fixture()
 const grid=get('archiveGrid'),piece=control({checked:true})
 grid.querySelectorAll=()=>[piece]
 grid.querySelector=s=>s.startsWith('[data-piece')?piece:control()
 get('vaultTitle').value='A'
 await run(`B={sources:[{id:'a',title:'A',on:true,url:'https://example.org/a'}]}
 const readingBusy=false,manualMode=()=>true,archiveItems=()=>[{checked:true}]
 const composeArchive=()=>({ai:'draft',personal:'',keywords:[]})
 let writes=0
 async function post(endpoint,req){
  if(endpoint==='vaults')return {vaults:[{id:'v'}]}
  if(req.action==='preview')return {status:'new',revision:'signed',path:'A.md'}
  writes++;return {status:'created',path:'A.md'}
 }
 openArchive()`)
 const disabled=()=>steps.map(step=>step.disabled)
 assert.deepEqual(disabled(),[true,true,true])
 actions.archiveEdit()
 assert.deepEqual(disabled(),[false,true,true])
 get('archiveDraft').value='edited'
 const pending=actions.previewArchive()
 assert.deepEqual(disabled(),[true,true,true])
 await pending
 assert.equal(get('checkMsg').dataset.status,'new')
 assert.deepEqual(disabled(),[false,false,true])
 steps[1].onclick()
 assert.equal(grid.hidden,false)
 assert.equal(steps[1]['aria-current'],'step')
 await actions.writeArchive()
 assert.equal(run('writes'),0)
 await actions.previewArchive()
 steps[0].onclick()
 assert.equal(steps[0]['aria-current'],'step')
 assert.equal(get('archiveDraft').value,'edited')
 actions.archiveEdit()
 await actions.previewArchive()
 await actions.writeArchive()
 assert.equal(run('writes'),1)
 assert.equal(get('checkMsg').dataset.status,'created')
 assert.deepEqual(disabled(),[true,true,true])
})
