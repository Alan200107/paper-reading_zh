// Exercise size constraints and version filtering without a browser or API calls.
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const layout=fs.readFileSync(path.join(__dirname,'..','src','layout.js'),'utf8')
function part(start,end){
 const a=layout.indexOf(start),b=layout.indexOf(end,a)
 assert(a>=0&&b>a)
 return layout.slice(a,b)
}
const ui={}
vm.runInNewContext(part('function panelSizes(','const railFor')+part('function materialGroups(','let studioBook'),ui)
test('Saved widths shrink to fit laptop screens and leave room for chat',()=>{
 for(const width of [981,1150,1252,1420,1644,1920]){
  for(const prefs of [{},{left:500,right:700},{left:-30,right:500},{left:1000,right:1}]){
   const gap=width<1200?10:16
   const {size,min,limit}=ui.panelSizes(width,gap,prefs,width<=1210)
   assert(width-size.left-size.right-2*gap>=398)
   for(const side of ['left','right'])assert(size[side]>=min[side]&&size[side]<=limit[side])
  }
 }
})
test('Folding a panel does not overwrite its remembered width',()=>{
 const prefs={left:298,right:354,foldLeft:true,foldRight:true}
 const size=()=>ui.panelSizes(1450,12,prefs,false).size
 assert.equal(size().left+size().right,0)
 prefs.foldRight=false
 assert.equal(size().right,354)
 prefs.foldLeft=false
 assert.equal(size().left,298)
})
const entry=(id,group,type,sourceIds=['a'])=>({id,group,type,sourceIds,refs:sourceIds.map(id=>({id}))})
test('Filtering by type does not relabel an older reading as the newest',()=>{
 const works=[entry('1','g2','study'),entry('2','g2','map'),entry('3','g1','study'),entry('4','g1','cards'),entry('5','other','study',['b'])]
 const all=ui.materialGroups(works,'all','all',new Set())
 assert.equal(all.length,3)
 assert.equal(all[0].items.length,2)
 assert.equal(all[2].old,false)
 const cards=ui.materialGroups(works,'all','cards',new Set())
 assert.equal(cards.length,1)
 assert.equal(cards[0].old,true)
 assert.equal(cards[0].items[0].id,'4')
})
test('Selected sources include every source of a work, including legacy citations',()=>{
 const works=[entry('1',null,'cards'),entry('2',null,'cards',['a','b']),entry('3',null,'map',[]),entry('4',null,'study')]
 works[3].refs.push({id:'b'})
 const selected=ids=>ui.materialGroups(works,'selected','all',new Set(ids))
 assert.equal(selected(['a']).length,1)
 assert.equal(selected([]).length,0)
 assert.equal(selected(['a','b']).length,3)
 assert.equal(ui.materialGroups(works,'all','all',new Set()).length,4)
})
