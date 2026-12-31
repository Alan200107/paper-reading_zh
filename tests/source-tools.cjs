// Offline checks of the source viewer's offset handling and row shortcuts.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
function fixture(){
 const ui={icons:{textContent:'{}'}}
 const ctx=vm.createContext({
   document:{getElementById:id=>ui[id]??={}},
   window:{addEventListener(){}},URL,location:{origin:'file://'}
 })
 const run=text=>vm.runInContext(text,ctx)
 run(['core','home','sources'].map(name=>fs.readFileSync(path.join(__dirname,'..','src',name+'.js'),'utf8')).join('\n'))
 return {run,ui,...ctx}
}
test('search is literal, multilingual, case-insensitive and preserves UTF-16 offsets',()=>{
 const {sourcePages,sourceHits}=fixture()
 const text='İstanbul 🦋 p[DF]? 第 3 页。\\sum $a+b$ p[df]?'
 const pages=sourcePages({type:'text',text})
 assert.deepEqual([...sourceHits(text,pages,'P[dF]?')],[text.indexOf('p[DF]'),text.lastIndexOf('p[df]')])
 for(const term of ['🦋','第 3 页','\\sum','$a+b$','?']){
  const values=sourceHits(text,pages,term)
  assert.equal(text.slice(values[0],values[0]+term.length),term)
 }
 assert.equal(sourceHits(text,pages,'').length,0)
 assert.equal(sourceHits(text,pages,'.*').length,0)
})
test('PDF search skips page labels and quotes retain actual page numbers and anchors',()=>{
 const {sourcePages,sourceHits,sourceQuote}=fixture()
 const s={type:'pdf',text:'【第 2 页】\n实验第一行\n\n第二行\n\n【第 7 页】\n实验结论',title:'示例论文',url:'https://example.org/s.pdf#page=99'}
 const pages=sourcePages(s)
 assert.deepEqual(Array.from(pages,p=>p.number),[2,7])
 assert.equal(sourceHits(s.text,pages,'第 7 页').length,0)
 const hits=sourceHits(s.text,pages,'实验')
 assert.deepEqual([...hits],[s.text.indexOf('实验'),s.text.lastIndexOf('实验')])
 const one=sourceQuote(s,pages,hits[1],hits[1]+2)
 assert.equal(one,'> 实验\n\n— 示例论文 · 第 7 页　https://example.org/s.pdf#page=7')
 const multiple=sourceQuote(s,pages,0,s.text.length)
 assert.match(multiple,/第 2、7 页/)
 assert.doesNotMatch(multiple,/【第|99/)
 assert.match(multiple,/^> 第二行$/m)
})
test('local notes do not infer PDF pagination and unsafe links are excluded',()=>{
 const {sourcePages,sourceQuote}=fixture()
 const s={type:'text',text:'【第 2 页】\n\n复盘内容',title:'原始\n笔记',url:'javascript:alert(1)'}
 const pages=sourcePages(s)
 assert.equal(pages.length,1)
 assert.equal(sourceQuote(s,pages,s.text.indexOf('复'),s.text.length),'> 复盘内容\n\n— 原始 笔记 · 第 3 行')
 assert.equal(sourceQuote(s,pages,5,5),'')
})
test('source shortcuts escape titles and changing checked sources refreshes the studio filter',()=>{
 const {run,ui}=fixture()
 run(`B={sources:[{title:'"><img onerror=oops>',text:'test',type:'text',on:true,id:'A',readError:'failed'}],notes:[],works:[]};
  let refreshed=0;save=drawChat=()=>{};drawStudio=()=>refreshed++;updateSourceChoice()`)
 assert.equal(run('refreshed'),1)
 assert.match(ui.files.innerHTML,/data-act="studySource"/)
 assert.match(ui.files.innerHTML,/重新精读/)
 assert.match(ui.files.innerHTML,/仅选此来源/)
 assert.doesNotMatch(ui.files.innerHTML,/<img/)
})
test('local files keep the original title and show their basename for a single source',async()=>{
 const {run,ui}=fixture()
 await run(`let readingBusy=false
  B={sources:[],notes:[],works:[]}
  dialog=()=>{modal.open=true;$('imp').isConnected=true}
  function importOptions(){return {}}
  async function readNotebookFile(){return {title:'论文原题',type:'pdf',text:'【第 1 页】正文'}}
  function addRows(rows){B.sources=rows;drawSources()}
  importFiles([{name:'path/to/a<b>.pdf'}])`)
 assert.equal(run('B.sources[0].title'),'论文原题')
 assert.equal(run('B.sources[0].fileName'),'a<b>.pdf')
 assert.match(ui.files.innerHTML,/<b>a&lt;b&gt;\.pdf<\/b>/)
 assert.doesNotMatch(ui.files.innerHTML,/path\/to/)
 run(`B.sources.push({id:'B',title:'网页',type:'web',text:'文章'});$('filter').value='a<b>';drawSources()`)
 assert.match(ui.files.innerHTML,/<b>论文原题<\/b>/)
 assert.doesNotMatch(ui.files.innerHTML,/<b>网页<\/b>/)
 run(`B.sources.shift();$('filter').value='';drawSources()`)
 assert.match(ui.files.innerHTML,/<b>网页<\/b>/)
})
test('source menu offers the same actions as the row and keeps the selected source ID',()=>{
 const {run,ui}=fixture()
 const html=run(`B={sources:[{id:'A',title:'<A>',type:'text',text:'abc'}],notes:[],works:[{type:'study',refs:[{id:'A'}]}]}
  let menu
  dialog=(_,html)=>menu=html
  drawSources();actions.sourceMenu('A');menu`)
 assert.match(ui.files.innerHTML,/data-act="sourceMenu" data-id="A"[^>]*aria-haspopup="dialog"/)
 for(const act of ['justOne','studySource','source']){
  assert.match(html,new RegExp('data-act="'+act+'" data-id="A"'))
 }
 assert.match(html,/重新精读/)
 assert.doesNotMatch(html,/<A>/)
})
test('inline copy feedback announces success and restores the label after 1.6 seconds',()=>{
 const {run,sourceCopyFeedback}=fixture()
 run(`let pending
  function setTimeout(fn,ms){pending={fn,ms};return pending}
  function clearTimeout(){pending=null}`)
 const result={},status={},button={dataset:{},querySelector:()=>result}
 const feedback=sourceCopyFeedback(button,status)
 feedback.show(true)
 assert.equal(button.dataset.feedback,'copied')
 assert.match(result.innerHTML,/已复制/)
 assert.match(status.textContent,/已复制/)
 assert.equal(run('pending.ms'),1600)
 run('pending.fn()')
 assert.equal(button.dataset.feedback,undefined)
 assert.equal(status.textContent,'')
 feedback.show(false)
 assert.match(status.textContent,/请先选中/)
 feedback.reset()
 assert.equal(run('pending'),null)
})
test('source URLs remain in the footer and preserve the citation page anchor',()=>{
 const {run}=fixture()
 const [title,body,foot]=run(`let args
  dialog=(...params)=>args=params
  mountSourceReader=()=>{}
  const s={id:'A',title:'题目',url:'https://example.org/test.pdf',type:'pdf',text:'【第 1 页】正文'}
  seeSource(s,{url:s.url,page:1});args`)
 assert.equal(title,'题目')
 assert.doesNotMatch(body,/打开原文/)
 assert.match(foot,/href="https:\/\/example.org\/test\.pdf#page=1"[^>]*>打开原文/)
})

test('Toggling a filtered selection keeps row controls mounted and ignores hidden sources',()=>{
 const {run,ui}=fixture()
 run(`B={sources:['A','B','C'].map((id,i)=>({id,title:id,type:'text',text:i<2?'match':'other',on:i===2})),works:[],notes:[]};
  save=drawChat=drawStudio=()=>{};$('filter').value='match';drawSources();
  drawSources=()=>{throw Error('selection replaced the focused control')}
  $('files').onchange({target:{dataset:{source:'A'},checked:true}})`)
 assert.equal(ui.chosenCount.textContent,1)
 assert.equal(ui.all.indeterminate,true)
 assert.equal(run('selected().map(s=>s.id).join()'),'A,C')
 const boxes=[{checked:true},{checked:false}]
 ui.files.querySelectorAll=()=>boxes
 run("$('files').onchange({target:{id:'all',checked:true}})")
 assert.equal(ui.chosenCount.textContent,2)
 assert.equal(ui.all.indeterminate,false)
 assert.equal(boxes[1].checked,true)
 run("$('files').onchange({target:{id:'all',checked:false}})")
 assert.equal(ui.chosenCount.textContent,0)
 assert.equal(run('selected().map(s=>s.id).join()'),'C')
})
