// Run with node --test tests/reading.cjs. Synthetic material, offline.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..','src',name+'.js'),'utf8');
const isolated=vm.createContext({});
vm.runInContext(read('reading'),isolated);
const {readingInstruction,parseReading}=isolated;
const refs=[{id:'demo',page:2},{id:'demo',page:6},{id:'demo',page:7}];

function example(kind='paper'){
  const keywords=[
    {role:'idea',name:'批处理',question:'怎样减少写入次数？',meaning:'先收集多条记录，再统一写入。[1]'},
    {role:'result',name:'每批容量',question:'用哪项限制确定批大小？',meaning:'每批最多四条记录。[2]'},
    {role:'other',name:'逐条写入',question:'基线如何提交记录？',meaning:'每条记录单独写入。[3]'}
  ];
  const questions=keywords.flatMap(({name,meaning,role},i)=>{
    const short={kind:'short',key:name,q:'说明'+name+'的影响。',a:meaning,why:meaning,points:['给出定义','限定适用范围']};
    if(role==='other')return [short];
    return [
      {kind:'choice',key:name,q:'哪个概念对应第 '+(i+1)+' 节？',options:keywords.map(k=>k.name),correct:i,a:name,why:meaning},
      {kind:'blank',key:name,q:'第 '+(i+1)+' 节讨论 ____。',a:name,why:meaning,aliases:[name,name+'操作']},short
    ];
  });
  return {
    title:'写入批次的取舍',kind,summary:'把多条数据合并写入。[1]',
    report:{
      scope:'仅检查所给三段材料。',opening:'写入次数过多。[1]',why:'减少调用次数。[1]',
      what:'写入策略。[1]',how:'设定批次上限。[2]',use:'批量写入。[1]',evidence:'每批最多四条。[2]',
      limits:'未给出更多负载的实验。[2]',contrast:'同逐条写入比较。[3]'
    },
    passes:['识别问题和关键词','核对写入机制','核对边界和基线'].map((title,i)=>({title,body:'检查对应段落 ['+(i+1)+']',check:'能否解释'+title+'？'})),
    keywords,questions
  };
}
test('Prompts choose one relevant reading route and request compact JSON',()=>{
  const auto=readingInstruction('auto');
  for(const route of ['paper','repo','article','conversation']){
    assert.match(auto,new RegExp(route));
    const prompt=readingInstruction(route);
    assert.ok(prompt.includes('kind 固定为 '+route));
    const schema=JSON.parse(prompt.split('\n').find(line=>line.startsWith('{"title"')));
    assert.equal(schema.kind,route);
    assert.equal(schema.cards,undefined);
    assert.equal(schema.map,undefined);
    assert.ok(prompt.length<1800);
  }
  assert.equal(readingInstruction('toString'),auto);
  assert.match(readingInstruction('paper'),/Abstract、Introduction、Keywords/);
  assert.match(readingInstruction('conversation'),/提问者/);
  assert.match(readingInstruction('repo'),/运行/);
});
test('One JSON answer yields all four views, with traceable, shared definitions',()=>{
  const input=example();
  input.report.limits='单次批量上限为四条。[2]';
  const wrapped='回复如下\n~~~json\n'+JSON.stringify(input)+'\n~~~';
  const x=parseReading(wrapped,refs);
  assert.equal(x.issues.length,0);
  assert.equal(x.study.summary,input.summary);
  assert.equal(x.study.passes.length,3);
  assert.equal(x.study.questions.length,7);
  for(const [i,k] of x.study.keywords.entries()){
    assert.equal(x.cards.cards[i].a,k.meaning);
    assert.equal(x.cards.cards[i].q,k.question);
    assert.equal(x.map.branches[i].name,k.name);
    assert.equal(x.map.branches[i].items.length,2);
    assert.doesNotMatch(x.map.branches[i].items.join(' '),/\[\d+\]/);
  }
  assert.match(x.report.body,/## 核心四问/);
  assert.match(x.report.body,/与相关工作的差异/);
  assert.equal(x.study.questions[0].correct,0);
  assert.deepEqual([...x.study.questions[1].aliases],['批处理操作']);
  assert.equal(x.study.questions[2].points.length,2);
  for(const [kind,heading] of [['repo','调用路径'],['article','作者|核心主张'],['conversation','未解决的问题']]){
    assert.match(parseReading(example(kind),refs).report.body,new RegExp(heading));
  }
});
test('Out-of-range citations do not point to fabricated sources',()=>{
  const input=example();
  input.summary='批量写入。【1，2】[99]';
  input.keywords[0].meaning='测试无效引用。[0]';
  input.report.evidence='片段未说明';
  input.questions[0].why='没有标注的题解';
  const out=parseReading(input,refs);
  const issues=out.issues.join(' ');
  assert.equal(out.summary,'批量写入。[1][2]');
  assert.equal(out.cards.cards[0].a,'测试无效引用。');
  assert.match(issues,/无效片段编号/);
  assert.match(issues,/关键词“批处理”/);
  assert.match(issues,/第 1 题解析/);
  assert.match(issues,/实验或论证依据/);
});
test('Reject contradictions or unanswerable questions without inventing replacements',()=>{
  const x=example();
  x.questions[0].correct=2;
  x.questions[1].q='____ 后又有 ____';
  x.questions[2].points=[];
  x.questions[3].correct=20;
  x.questions[4].key='虚构关键词';
  x.questions.pop();
  const result=parseReading(x,refs);
  assert.equal(result.study.questions.length,2);
  const issues=result.issues.join(' ');
  assert.match(issues,/缺少单选、填空题/);
  assert.match(issues,/逐条写入.*缺少自测题/);
  assert.match(issues,/自评要点/);
  assert.match(issues,/未关联现有关键词/);
});
test('Empty sources and incomplete generations fail explicitly',()=>{
  for(const [input,re] of [
    ['{"title":',/JSON/],
    [{error:'缺少正文'},/缺少正文/],
    [{...example(),passes:[]},/三遍/],
    [{...example(),keywords:[]},/关键词/],
    [{...example(),questions:[]},/自测题/],
    [{...example(),summary:'片段未说明'},/补充正文/]
  ])assert.throws(()=>parseReading(input,refs),re);
});
