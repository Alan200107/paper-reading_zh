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
  focus(){this.focused=true}
  key(key,opts={}) {
    let handled=false;
    this.events.keydown({key,target:this,preventDefault(){handled=true},...opts});
    return handled;
  }
  replaceChildren(child){this.child=child}
  querySelector(id) {
    if (id==='[data-study="back"]' || id==='[data-study="next"]') {
      const control=this.innerHTML.match(new RegExp('<button [^>]*'+id.slice(1,-1)+'[^>]*>'));
      return control ? {disabled:control[0].includes('disabled')} : null;
    }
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
assert(view.key('ArrowRight'));
assert.equal(work.progress.index,2);
assert(view.key('ArrowLeft'));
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
// Keyboard interaction must survive replacing the current question's DOM.
delete work.progress;
const scrollBody={scrollTop:50};
host.closest=selector=>selector==='.dialogBody'?scrollBody:null;
close=open();view=host.child;
assert.equal(scrollBody.scrollTop,0);
assert(!view.key('1'));
assert(!view.key('ArrowRight'));
view.click('tab',2);
assert(view.focused);
assert.match(view.innerHTML,/1–3/);
assert.match(view.innerHTML,/aria-keyshortcuts="ArrowRight"/);
assert(!view.key('ArrowLeft'));
const nativeControl=tag=>({closest:selectors=>selectors.split(',').includes(tag)});
for(const target of ['input','textarea','select','button','summary','[contenteditable]']){
  assert(!view.key('ArrowRight',{target:nativeControl(target)}));
}
for(const modifier of ['ctrlKey','metaKey','isComposing','repeat','defaultPrevented','altKey','shiftKey']){
  assert(!view.key('ArrowRight',{[modifier]:true}));
}
assert(!view.key('ArrowRight',{keyCode:229}));
assert.equal(work.progress.index,0);
assert(!view.key('4'));
assert(!view.key('1',{ctrlKey:true}));
assert(!view.key('1',{target:{closest:()=>true}}));
assert(view.key('2'));
assert.equal(view.querySelector('[data-choice][value="1"]').checked,true);
assert.equal(work.progress.answers[0].value,'1');
assert(!view.key('ArrowRight',{target:nativeControl('input')}));
assert.equal(work.progress.index,0);
assert(view.key('ArrowRight'));
assert.equal(work.progress.index,1);
assert.match(view.innerHTML,/aria-keyshortcuts="ArrowLeft"/);
view.write('C');
assert(!view.key('ArrowLeft',{target:nativeControl('input')}));
assert.equal(work.progress.index,1);
assert(view.key('ArrowLeft'));
assert.equal(work.progress.answers[0].value,'1');
assert(!view.key('Enter',{isComposing:true}));
assert(!view.key('Enter',{keyCode:229}));
assert(!view.key('Enter',{repeat:true}));
assert.equal(work.progress.answers[0].stage,'edit');
assert(view.key('Enter'));
assert.equal(work.progress.answers[0].flag,1);
assert(!view.key('1'));
assert(!view.key('Enter',{repeat:true}));
scrollBody.scrollTop=200;
assert(view.key('Enter'));
assert.equal(scrollBody.scrollTop,0);
assert.equal(work.progress.index,1);
assert.match(view.innerHTML,/<kbd>Enter<\/kbd> 提交/);
assert.doesNotMatch(view.innerHTML,/Ctrl|⌘/);
assert.equal(work.progress.answers[1].value,'C');
assert(view.querySelector('[data-draft]').focused);
assert(!view.key('3'));
view.write('CSV');
assert(view.key('Enter',{target:nativeControl('input')}));
assert.equal(work.progress.answers[1].flag,1);
assert(view.key('Enter'));
assert.match(view.innerHTML,/Ctrl.*⌘.*Enter/);
assert(!view.key('ArrowRight'));
view.write('长答');
assert(!view.key('ArrowLeft',{target:nativeControl('textarea')}));
assert(!view.key('Enter'));
assert(view.key('Enter',{metaKey:true}));
assert.equal(work.progress.answers[2].stage,'self');
for(const point of ['0','1'])view.change('[data-point]',{checked:true,dataset:{point}});
assert(view.key('Enter',{metaKey:true}));
assert.equal(work.progress.answers[2].stage,'done');
assert(view.key('Enter'));
assert.match(view.innerHTML,/本轮掌握 3 \/ 3/);
assert(!view.key('Enter'));
assert(!view.key('ArrowLeft'));
view.change('[data-filter]',{dataset:{filter:'key'},value:'0'});
assert.equal(work.progress.index,0);
assert(view.key('ArrowRight'));
assert.equal(work.progress.index,1);
assert(view.key('ArrowRight'));
assert.match(view.innerHTML,/本轮掌握 2 \/ 2/);
view.change('[data-filter]',{dataset:{filter:'kind'},value:'short'});
assert.match(view.innerHTML,/没有题目/);
assert(!view.key('Enter'));
assert(!view.key('ArrowRight'));
close();
assert(!view.events.keydown);
console.log('Study checks passed');
