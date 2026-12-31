// Unit tests for the study view's state and offline output. No browser or model required.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const vm=require('node:vm');
class Element {
  constructor() {
    this.events={};
    this.dataset={};
    this.nodes=new Map();
    this.innerHTML='';
  }
  addEventListener(name,f,{signal}) {
    this.events[name]=f;
    signal.addEventListener('abort',()=>delete this.events[name]);
  }
  contains(){return true}
  closest(){return null}
  scrollIntoView(){}
  focus(){}
  replaceChildren(child){this.child=child}
  querySelector(id) {
    if(!this.nodes.has(id)) this.nodes.set(id,new Element());
    return this.nodes.get(id);
  }
  click(study,n=-1) {
    const target={dataset:{study,n:String(n)},closest:selector=>selector==='button[data-study]'?target:null};
    this.events.click({target});
  }
  change(selector,props) {
    const target={matches:s=>s===selector,...props};
    this.events.change({target});
  }
  write(value) {this.events.input({target:{value,matches:s=>s==='[data-draft]'}})}
}
const esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const env=vm.createContext({
  document:{createElement:()=>new Element()},
  AbortController,clearTimeout,setTimeout,I:()=>'',esc,
  md:(s,refs)=>{assert.equal(refs?.[0]?.title,'原文');return esc(s)}
});
vm.runInContext(readFileSync(join(__dirname,'../src/study.js'),'utf8'),env);
const {mountStudy,studyHtml,studyBlankMatches}=env;
assert(studyBlankMatches({a:'CSV'},'c ｓ V'));
assert(studyBlankMatches({a:'大小',aliases:['长度']},' 长度 '));
assert(!studyBlankMatches({a:'UseCache',match:'exact'},'usecache'));
assert(studyBlankMatches({a:'UseCache',match:'exact'},' UseCache '));
assert(!studyBlankMatches({a:'空'},''));
const work={
  title:'笔记',type:'study',refs:[{title:'原文'}],content:{
    summary:'主问题 [1]',
    passes:[1,2,3].map(i=>({title:'精读 '+i,body:'第 '+i+' 步 [1]',check:'如何自检？'})),
    keywords:[
      {name:'输入',role:'idea',meaning:'术语说明 [1]',question:'阅读问题？'},
      {name:'输出',role:'result',meaning:'结论 [1]',question:'为什么？'}
    ],
    questions:[
      {kind:'choice',key:'输入',q:'哪个？',options:['甲','乙','丙'],correct:1,a:'乙',why:'辨析 [1]'},
      {kind:'blank',key:'输入',q:'填 ____',a:'CSV',aliases:['逗号分隔值'],why:'格式 [1]'},
      {kind:'short',key:'输出',q:'<script>试举例</script>',a:'示例作答',points:['要点甲','要点乙'],why:'理由 [1]'}
    ]
  }
};
let saves=0, sent='';
const host=new Element(), open=()=>mountStudy(host,work,msg=>sent=msg,()=>saves++);
let close=open(),view=host.child;
assert.match(view.innerHTML,/主问题/);
view.change('[data-read]',{checked:true});
assert(work.progress.read[0]);
view.click('keyword',0);
assert.match(view.innerHTML,/术语说明/);
view.click('askKey');
assert.match(sent,/阅读问题/);
view.click('termQuiz',0);
assert.match(view.innerHTML,/第 1 \/ 2 题/);
assert(!view.innerHTML.includes('辨析'));
view.change('[data-choice]',{value:'0',checked:true});
view.click('submit');
assert.match(view.innerHTML,/辨析/);
assert.deepEqual(Array.from(work.progress.wrong),[0]);
view.click('next');
view.write('逗号分隔值');
view.click('submit');
assert.deepEqual(Array.from(work.progress.right),[1]);
view.click('next');
assert.match(view.innerHTML,/本轮掌握 1 \/ 2/);
view.click('all');
assert.match(view.innerHTML,/&lt;script&gt;/);
view.write('个人作答 <img>');
close();
assert(!view.events.input);
close=open();view=host.child;
assert.match(view.innerHTML,/个人作答 &lt;img&gt;/);
view.click('submit');
assert.match(view.innerHTML,/逐项自评/);
view.change('[data-point]',{checked:true,dataset:{point:'0'}});
view.click('evaluate');
assert.deepEqual(Array.from(work.progress.wrong),[0,2]);
view.click('tab',3);
view.click('retry');
assert.equal(work.progress.index,0);
assert(!view.innerHTML.includes('辨析'));
assert.deepEqual(Array.from(work.progress.wrong),[0,2]);
view.change('[data-choice]',{value:'1',checked:true});
view.click('submit');
view.click('next');
view.write('个人作答 两点');
view.click('submit');
for (const point of ['0','1']) view.change('[data-point]',{checked:true,dataset:{point}});
view.click('evaluate');
assert.equal(work.progress.wrong.length,0);
assert.equal(work.progress.right.length,3);
view.click('next');
assert.match(view.innerHTML,/本轮掌握 2 \/ 2/);
view.click('all');
view.change('[data-filter]',{dataset:{filter:'kind'},value:'blank'});
assert.equal(work.progress.index,1);
view.click('redo');
view.write('应判为等价');
view.click('submit');
assert.deepEqual(Array.from(work.progress.wrong),[1]);
view.click('equivalent');
assert.equal(work.progress.wrong.length,0);
assert(saves>0);
const output=studyHtml(work);
assert.match(output,/查看答案与解析/);
assert.match(output,/逗号分隔值/);
assert.match(output,/要点甲/);
assert.match(output,/href="#sr-q-1"/);
assert(!/个人作答|应判为等价|<script>|<img>|data-study=/.test(output));
close();
console.log('Study checks passed');
