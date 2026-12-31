// Offline fixtures only. Run with node --test tests/compose.cjs.
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const path=require('node:path');
const fs=require('node:fs');
const env=vm.createContext({URL});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/compose.js'),'utf8'),env);
const {archiveItems,composeArchive}=env;
const pdf={id:'a',title:'论文 A',url:'https://example.org/a.pdf?utm_campaign=x#intro',type:'pdf',text:'【第 9 页】\n论文正文'};
const art={id:'b',title:'文章 B',url:'https://example.org/b#part',type:'web',text:'第一段\n\n第二段\n\n第三段'};
const a={id:'a',title:'论文 A',page:9,start:8,len:4};
const b={id:'b',title:'文章 B',page:0,start:5,len:3};
const q={kind:'choice',key:'缓存',q:'丢掉哪些内容？',options:['甲','乙','丙'],correct:1,why:'依据 [1]'};
function work(id,type,content,other={}) {
  return {id,title:'标题 '+id,type,content,refs:[a],...other};
}
function suite(group,ref=a) {
  const attrs={group,sourceIds:[ref.id],refs:[ref]};
  const study=work(group+'-study','study',{
    summary:'总览 [1]',
    passes:[1,2,3].map(i=>({title:'练习 '+i,body:'步骤 '+i+' [1]',check:'要点？'})),
    keywords:[{name:'缓存',role:'idea',meaning:'旧状态 [1]',question:'何时失效？'}],
    questions:[{kind:'short',key:'缓存',q:'解释假设',a:'用实例解释',why:'原理 [1]',points:['举例','说明条件']},q]
  },attrs);
  const report=work(group+'-report','report',{body:'## 一句话总结\n\n总览 [1]\n\n## 方法\n\n报告 '+group+' [1]'},attrs);
  const map=work(group+'-map','map',{branches:[{name:'一',items:['甲','乙 [1]']}]},attrs);
  const cards=work(group+'-cards','cards',{cards:[1,2,3,4,5,6].map(i=>({q:'为什么 '+group+i+'？',a:'复习答案 '+i+' [1]'}))},attrs);
  return [study,report,map,cards];
}
const selected=rows=>rows.filter(r=>r.checked);
const ids=rows=>Array.from(selected(rows),r=>r.id);
test('Most recent guides and extras for selected sources only, with deterministic output',()=>{
  const book={works:[...suite('new'),...suite('previous'),...suite('second',b),
    work('one','report',{body:'另一份报告 [1]'}),work('two','report',{body:'旧报告 [1]'}),
    work('extra','map',{branches:[{name:'额外',items:['甲']}]})]};
  const saved=JSON.stringify(book);
  const rows=archiveItems(book,[pdf]);
  const chosen=ids(rows);
  for (const id of ['work:new-study','work:new-report','work:new-map','work:one','work:extra','review:selection']) assert(chosen.includes(id),id);
  assert(!rows.some(r=>r.id.includes('second')));
  assert(!chosen.includes('work:two'));
  assert(!chosen.some(id=>id.includes('previous')));
  const out=composeArchive(selected(rows));
  assert.match(out.ai,/三遍阅读/);
  assert.match(out.ai,/第三遍/);
  assert.match(out.ai,/闭卷自检/);
  assert.match(out.ai,/关键词与回读问题/);
  assert.match(out.ai,/\[论文 A · 第 9 页\]\(https:\/\/example.org\/a\.pdf#page=9\)/);
  assert.doesNotMatch(out.ai,/utm_|旧报告|\[1\]|^# /m);
  assert.equal((out.ai.match(/总览/g)||[]).length,1);
  assert.deepEqual([...out.keywords],['缓存']);
  const both=archiveItems(book,[pdf,art]);
  assert(ids(both).includes('work:second-study'));
  assert.match(composeArchive(selected(both)).ai,/\[文章 B · 第 2 段\]\(https:\/\/example.org\/b#part\)/);
  assert.deepEqual([...composeArchive(selected(both)).keywords],['缓存']);
  assert.equal(JSON.stringify(book),saved);
  assert.deepEqual(archiveItems(book,[pdf]),rows);
});
test('Every provenance field is checked, including all reference IDs',()=>{
  const book={
    works:[
      work('safe','report',{body:'可收录 [1]'}),
      work('mixed','report',{body:'不应出现'}, {sourceIds:['a'],refs:[a,b]}),
      work('stale','report',{body:'不应出现'}, {sourceIds:['b'],refs:[a]}),
      work('missing','report',{body:'不应出现'}, {sourceIds:['a'],refs:[a,{id:'deleted'}]}),
      work('nothing','report',{body:'不应出现'}, {refs:[]})
    ],
    notes:[{id:'n1',origin:'user',sourceIds:['a'],title:'感想',body:'私人的理解',refs:[]},
      {id:'n2',origin:'user',title:'无来源',body:'草稿',refs:[]},
      {id:'n3',origin:'user',title:'已移除',body:'不应出现',refs:[b]}],
    summary:{key:'a|b',refs:[a],body:'不应出现'},
    turns:[{id:'t',key:'a|b',refs:[a],q:'问题',a:'不应出现'}]
  };
  const rows=archiveItems(book,[pdf]);
  assert(!JSON.stringify(rows).includes('不应出现'));
  assert.equal(rows.find(r=>r.id==='note:n2').checked,false);
  const out=composeArchive(selected(rows));
  assert.match(out.personal,/私人的理解/);
  assert.doesNotMatch(out.ai,/私人的理解|草稿/);
  assert.doesNotMatch(out.personal,/草稿/);
  const other=archiveItems(book,[pdf],{note:book.notes[2]});
  assert.equal(ids(other).length,0);
});
test('Focused draft replaces a saved item without mutating it. Copied answers are not offered twice',()=>{
  const book={notes:[
    {id:'x',title:'个人笔记',origin:'user',body:'旧版 [1]',refs:[a]},
    {id:'copy',title:'收藏',origin:'ai',body:'已存  [1]',refs:[a]}],
    turns:[{id:'1',key:'a',q:'问题一',a:'已存 [1]',refs:[a]},{id:'2',key:'a',q:'问题二',a:'继续 [1]',refs:[a]}],
    summary:{key:'a',refs:[a],body:'总览 [1]'},works:suite('new')};
  const rows=archiveItems(book,[pdf],{note:{id:'x',body:'新版 [1]'}});
  assert.deepEqual(ids(rows),['note:x']);
  const out=composeArchive(selected(rows));
  assert.equal(out.ai,'');
  assert.match(out.personal,/新版/);
  assert.match(out.personal,/#page=9/);
  assert(!rows.some(r=>r.id==='turn:1'));
  assert(rows.some(r=>r.id==='turn:2'&&!r.checked));
  assert(!rows.find(r=>r.id==='note:copy').personal);
  assert.equal(book.notes[0].body,'旧版 [1]');
  const unsaved=archiveItems(book,[],{note:{title:'草稿',body:'未保存',origin:'user'}});
  assert.equal(ids(unsaved).length,1);
  assert.match(composeArchive(selected(unsaved)).personal,/未保存/);
});
test('Focused older work activates its group. Quiz errors outrank new cards without leaking answers',()=>{
  const works=[...suite('new'),...suite('old')];
  works[0].progress={wrong:[0],answers:[{value:'私密草稿'}]};
  works[3].progress={marks:['known','again']};
  works.push(work('quiz','quiz',{questions:[q]},{progress:{answers:[0]}}));
  const rows=archiveItems({works},[pdf],{work:works[6]});
  assert(ids(rows).includes('work:old-report'));
  assert(ids(rows).includes('work:new-report'));
  const body=composeArchive(selected(rows)).ai;
  assert.equal((body.match(/> \[!question\]- /g)||[]).length,5);
  assert.match(body,/错题 · 解释假设/);
  assert.match(body,/错题 · 丢掉哪些内容/);
  assert.match(body,/再练 · 为什么 new2/);
  assert.match(body,/B\. 乙/);
  assert.match(body,/自评要点/);
  assert(!body.includes('私密草稿'));
  const deck=rows.find(r=>r.id==='work:new-cards');
  const added=composeArchive([...selected(rows),{...deck,checked:true}]);
  assert.equal((added.ai.match(/为什么 new2/g)||[]).length,1);
  assert.match(added.ai,/为什么 new6/);
});
test('Legacy notes stay private and answer deduplication respects the actual citation',()=>{
  const saved={origin:'ai',title:'已保存',refs:[a],body:'核对 [1]'};
  const book={notes:[{...saved,id:'a'},{...saved,id:'b',title:'重复收藏'},
                      {id:'c',title:'未标作者',body:'自己的补充 [1]',refs:[a]}],
              turns:[{id:'t1',q:'问题',a:saved.body,refs:[a]},
                     {id:'t2',q:'问题',a:saved.body,refs:[b]}]};
  const rows=archiveItems(book,[pdf,art]);
  assert.equal(rows.filter(r=>r.group==='已保存的回答').length,1);
  assert(rows.some(r=>r.id==='turn:t2'&&!r.checked));
  assert(!rows.some(r=>r.id==='turn:t1'));
  const out=composeArchive(selected(rows));
  assert.match(out.personal,/自己的补充/);
  assert(!out.ai.includes('自己的补充'));
  assert.deepEqual(ids(archiveItems(book,[pdf,art],{note:book.notes[1]})),['note:b']);
});
test('Output strips active templates and preserves safe multiline code, math, Mermaid tree and citations',()=>{
  const hostile=work('diagram','map',{branches:[{name:'分支"]\nclick abc',items:['<img src=x> \x60\x60\x60\n%%{init:foo}%%','结论 [1]']}]});
  const body='---\ntags: [x]\n---\n# 标题\n公式 $x[1]$ 与 \x60a[1]\x60，原文 [1,2]。\n'+
    '%% llm-notes:guide:start %%\n<% danger %>\n{{title}}\n\x60\x60\x60dataviewjs\ncode[1]\n\x60\x60\x60\n'+
    '![像素](https://example.org/t.png) [跳转](javascript:x) <iframe src="bad">';
  const rows=archiveItems({works:[hostile],notes:[{id:'demo',title:'语法',origin:'user',body,refs:[a,b]}]},[pdf,art]);
  const out=composeArchive(selected(rows));
  assert.match(out.ai,/\x60\x60\x60mermaid\nmindmap\n  root\(\(/);
  assert.match(out.ai,/    branch0\["分支 click abc"\]\n      leaf0_0/);
  assert.doesNotMatch(out.ai,/^click|%%\{|<img/m);
  assert.equal((out.ai.match(/\x60\x60\x60/g)||[]).length,2);
  assert.match(out.personal,/\$x\[1\]\$/);
  assert.match(out.personal,/\x60a\[1\]\x60/);
  assert.match(out.personal,/code\[1\]/);
  assert.match(out.personal,/第 2 段/);
  assert.doesNotMatch(out.personal,/^---|^# |<%|llm-notes:|\{\{title|dataviewjs|!\[|javascript:|<iframe/m);
});
test('Optional artifacts use durable local paragraph ranges and reject unsafe links',()=>{
  const item={title:'章节',body:'回答 [1]'};
  const works=[
    work('slides','slides',{slides:[{title:'标题',points:['要点 [1]']}]}),
    work('audio','audio',item),work('site','site',{lead:'概述 [1]',sections:[item],cards:[{q:'问',a:'答 [1]'}]}),
    work('graphic','graphic',{lead:'概述 [1]',facts:[{key:'关键值',detail:'指标 [1]'}]})
  ].map(x=>({...x,refs:[{...b,len:8}]}));
  for (const url of ['javascript:alert(1)','https://user:secret@example.org/','https://example.org/?access_token=secret','']) {
    const rows=archiveItems({works},[{...art,url}]);
    assert.equal(rows.length,4);
    assert(rows.every(r=>!r.checked));
    for (const r of rows) {
      assert.match(r.body,/第 2–3 段/);
      assert.doesNotMatch(r.body,/\[1\]|secret|javascript:/);
    }
  }
});
