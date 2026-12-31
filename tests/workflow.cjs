// Offline integration from import to provider dispatch, assembly and backup.
const {test}=require('node:test'),assert=require('node:assert/strict')
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path')
const read=name=>fs.readFileSync(path.join(__dirname,'..','src',name+'.js'),'utf8')
function fixture(){
 const el={papers:{textContent:'[]'},icons:{textContent:'{}'}}
 const ctx=vm.createContext({window:{},document:{getElementById:id=>el[id]??={}},URL,TextEncoder,crypto,console,location:{origin:'http://127.0.0.1:52649'}})
 const run=js=>vm.runInContext(js,ctx)
 run(['retrieval','core','home','chat','models','reading','studio','workflow','compose','archive'].map(read).join('\n'))
 run(`let calls=[],errors=[];state=buildLibrary();B=state.books[0];
 connection={ready:true,token:"local",providers:{openai:{configured:false}}};
 save=close=toast=tab=drawChat=refresh=drawAutoControl=updateSize=()=>{};
 dialog=(title,html)=>errors.push([title,html]); switchBook=b=>{B=b;state.current=b.id}
 const material=[{title:'A',type:'text',text:'isolated-first. 第一个实验比较算法的效果。'},{title:'B',type:'text',text:'second-only. 第二次考虑不同的材料。'}];
 const result={kind:'paper',title:'题目',summary:'效果 [1]',passes:[1,2,3].map(i=>({title:'目标'+i,body:'读 [1]',check:'问题'})),
 keywords:[{name:'顺序',role:'other',meaning:'顺序 [1]',question:'如何？'}],questions:[{kind:'blank',q:'顺序是____',key:'顺序',a:'甲',why:'甲 [1]'}]};
 post=async(endpoint,req)=>{calls.push({endpoint,req});return {answer:JSON.stringify(result)}}`)
 return run
}
test('Two imports, one request per source, no cross-contamination, study is restorable',async()=>{
 const run=fixture()
 await run('addRows(material)')
 assert.equal(run('calls.length'),2)
 assert.match(run('calls[0].req.prompt'),/isolated-first/)
 assert.doesNotMatch(run('calls[0].req.prompt'),/second-only/)
 assert.doesNotMatch(run('calls[1].req.prompt'),/isolated-first/)
 assert.ok(run("state.books.length===2 && state.books.every(b=>b.sources.length===1&&b.works.length===4&&b.works.every(w=>validWork(w.type,w.content)))"))
 assert.ok(run("B.works[0].type==='study'&&overview().body==='效果 [1]'"))
 run('const backup=JSON.stringify(B); restoreBook(JSON.parse(backup))')
 assert.equal(run('B.works.length'),4)
 assert.equal(run('calls.length'),2)
})
test('Manual mode and opting out never send on import, credential never enters library',async()=>{
 const run=fixture()
 await run('addRows(material,[],{separate:false,profile:"paper",auto:false})')
 assert.equal(run('calls.length'),0)
 await run(`engine={provider:"openai",key:"only-in-transfer",model:"chosen-model"};runReading([{book:B,source:B.sources[0],profile:'paper'}])`)
 assert.equal(run('calls[0].req.engine.key'),'only-in-transfer')
 assert.doesNotMatch(run('JSON.stringify(state)+calls[0].req.prompt'),/only-in-transfer/)
 assert.ok(run('B.works.every(w=>w.modelLabel.includes("chosen-model"))'))
 assert.equal(run('archiveItems(B,[B.sources[1]]).length'),0)
 assert.equal(run('archiveSources(B,{work:B.works[0]}).length'),1)
 run('forceManual=true;state=buildLibrary();B=state.books[0]')
 await run('addRows(material)')
 assert.equal(run('calls.length'),1)
})
test('An incomplete result preserves source text, errors and retry state, no vault call',async()=>{
 const run=fixture()
 await run('post=async(endpoint)=>{calls.push(endpoint);return {answer:"truncated"}};addRows(material.slice(0,1))')
 assert.equal(run('JSON.stringify(calls)'),'["ask"]')
 assert.ok(run('B.sources[0].text===material[0].text&&B.sources[0].readError&&B.works.length===0&&!job&&!readingBusy'))
})
test('Stable file identity, summary privacy, sensible destination type, compact page anchors',async()=>{
 const run=fixture()
 const one=await run('archiveSource(material[0])'),two=await run('archiveSource({...material[0],title:"Renamed",id:"new"})')
 assert.equal(one.id,two.id)
 assert.equal(run('archiveKind(material)'),'series')
 assert.equal(run("archiveKind([{url:'https://arxiv.org/abs/demo'}])"),'paper')
 assert.equal(run("archiveKind([{kind:'conversation'}])"),'article')
 const composed=run(`B.sources=[{id:'1',title:'X',text:'body',type:'pdf'}];const ref1={id:'1',page:2};
 B.notes=[{id:'n',origin:'user',body:'personal',refs:[ref1]},{id:'other',origin:'ai',body:'test [1][2]',refs:[ref1,ref1]}];
 const merged=composeArchive(archiveItems(B,B.sources));[archivePrompt(merged.ai),merged.personal]`)
 assert.doesNotMatch(composed[0],/personal/)
 assert.match(composed[1],/personal/)
 assert.equal(composed[0].split('第 2 页').length-1,1)
})

test('Standalone reading uses a radio group and explains manual sending without promising Codex usage',()=>{
 const run=fixture()
 assert.match(run('importControls({auto:true})'),/id="readNow" checked/)
 run('hasBridge=false;chooseReading(material)')
 assert.doesNotMatch(run('importControls({auto:true})'),/id="readNow"/)
 const body=run('errors.at(-1)[1]')
 assert.equal((body.match(/type="radio"/g)||[]).length,2)
 assert.match(body,/ChatGPT 网页手动发送/)
 assert.doesNotMatch(body,/Codex 额度/)
 assert.equal(run('calls.length'),0)
})
