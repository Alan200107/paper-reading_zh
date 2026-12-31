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
