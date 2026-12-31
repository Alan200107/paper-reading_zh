const formats={
 map:'制作思维导图，4 至 6 组分支，每组 2 至 5 个短节点，节点短于18字。节点内无需引用。{"title":"名称","branches":[{"name":"分支名称","items":["子节点一","子节点二"]}]}',
 cards:'制作可自测的问答卡，问题具体、答案短，答案带片段引用。{"title":"名称","cards":[{"q":"问","a":"答 [1]"}]}',
 quiz:'制作单选题。每题4个选项，只有一个正确。correct 为正确选项的下标，必须是 0 到 3 的整数，正确位置要分散。why 给出引用与解释。{"title":"名称","questions":[{"q":"题干","options":["选项一","选项二","选项三","选项四"],"correct":0,"why":"解析 [1]"}]}',
 report:'一份有清晰分节的 Markdown 研读报告，核心论点紧跟引用，说明问题、方法、关键依据、局限与阅读建议。不重复标题。{"title":"报告标题","body":"Markdown 正文"}',
 slides:'制作逐页演示文稿。每页2至4个简练要点，标注依据。{"title":"名称","slides":[{"title":"页面标题","points":["要点 [1]","要点 [2]"]}]}',
 audio:'写一段适合用本机语音朗读的中文导读稿，约500字，用短句和例子。不要公式、标题或项目符号，段尾加引用。{"title":"名称","body":"分段的口语化正文 [1]"}',
 graphic:'设计一页信息图的数据，4至6项，可核实的核心概念、比较或指标。没有数字就用词组，切勿编造数值。每个 key 小于16个字，每项正文不超过80字。{"title":"名称","lead":"一句主旨","facts":[{"key":"数字或关键词","detail":"解释及引用 [1]"}]}',
 site:'编写独立学习网页的内容。正文用 Markdown，3至5节，包含具体例子和片段引用，最后给3个回想问题。禁止 HTML、JavaScript 和外部链接。{"title":"网页标题","lead":"导言","sections":[{"title":"小节","body":"正文 [1]"}],"cards":[{"q":"问题","a":"答案 [1]"}]}'
}
function workCount(w){
 const c=w.content
 switch(w.type){
  case 'study':return c.keywords.length+' 个关键词 · '+c.questions.length+' 题'
  case 'map':return c.branches.length+' 个分支'
  case 'cards':return c.cards.length+' 张'
  case 'quiz':return c.questions.length+' 道题'
  case 'slides':return c.slides.length+' 页'
  case 'graphic':return c.facts.length+' 项'
  case 'site':return c.sections.length+' 节'
  default:return c.body.length+' 字符'
 }
}
function validWork(k,c){
 const str=s=>typeof s==='string'&&s.trim().length>0
 const arr=(a,fn)=>Array.isArray(a)&&a.length>0&&a.length<=500&&a.every(x=>x&&fn(x))
 const card=x=>str(x.q)&&str(x.a)
 if(!c)return false
 if(k==='study')return str(c.summary)&&arr(c.passes,x=>str(x.title)&&str(x.body)&&str(x.check))&&c.passes.length===3&&
  arr(c.keywords,x=>str(x.name)&&str(x.meaning)&&str(x.question))&&
  arr(c.questions,x=>card(x)&&str(x.key)&&str(x.why)&&(x.kind==='choice'?arr(x.options,str)&&Number.isInteger(x.correct)&&x.correct>=0&&x.correct<x.options.length:x.kind==='blank'?Array.isArray(x.aliases):x.kind==='short'&&Array.isArray(x.points)))
 if(!Object.hasOwn(formats,k))return false
 switch(k){
  case 'map':return arr(c.branches,x=>str(x.name)&&arr(x.items,str))
  case 'cards':return arr(c.cards,card)
  case 'quiz':return arr(c.questions,x=>str(x.q)&&str(x.why)&&arr(x.options,str)&&x.options.length>=2&&Number.isInteger(x.correct)&&x.correct>=0&&x.correct<x.options.length)
  case 'slides':return arr(c.slides,x=>str(x.title)&&arr(x.points,str))
  case 'graphic':return str(c.lead)&&arr(c.facts,x=>str(x.key)&&str(x.detail))
  case 'site':return str(c.lead)&&arr(c.sections,x=>str(x.title)&&str(x.body))&&arr(c.cards,card)
  default:return str(c.body)
 }
}
function generate(k){
 if(job||readingBusy)return toast('请等待当前生成结束')
 if(!selected().length)return actions.scope()
 const [title,i,t,w,tip]=themes[k],num={cards:'闪卡数',quiz:'题目数',slides:'页数'}[k]
 dialog('生成'+title,`<div class="form">
 <div class="row"><div class="entry"><span class="tag color" ${colors(k)}>${I(i,20)}</span><div>${esc(tip)}</div></div></div>
 ${field('希望重点讲什么？（可选）','<textarea id="focus" maxlength="1000" placeholder="例如，重点比较两篇论文的方法差异，适合有机器学习基础的读者。"></textarea>')}
 ${num?field(num,select('amount',k==='cards'?{5:5,10:10,20:20,50:50}:{3:3,5:5,8:8,10:10},k==='cards'?'10':'5')):''}
 <div class="hint">使用 ${selected().length} 个来源 · ${manualMode()?'将在 ChatGPT 网页手动发送':esc(modelCost())}</div>
 <div class="callout">${esc(short(selected().map(x=>x.title).join('、'),240))}</div></div>`,btn('取消','close')+btn(manualMode()?'准备提问':'开始生成','doGenerate','Sparkles','primary'))
 actions.doGenerate=()=>run(k,txt($('focus').value),'返回合法 JSON 对象，只返回对象，无代码围栏。不要输出可执行代码，字符串中的换行和反斜线必须按 JSON 规则转义。资料不足时只回答缺少的证据。'+formats[k]+(num?'数量要求 '+num+'为 '+$('amount').value+'。':''))
}
function acceptWork(req,answer){
 let content
 try{
  content=JSON.parse(answer.slice(answer.indexOf('{'),answer.lastIndexOf('}')+1))
  if(!validWork(req.type,content))throw Error()
 }catch{
  if(modal.open){
   B.notes.unshift({id:uid(),origin:'ai',sourceIds:req.key.split('|'),title:themes[req.type][0]+' · 原始回复',body:answer,refs:req.refs})
   save();refresh();toast('回复格式与模板不符，原文已保存在笔记中');return
  }
  dialog('未能排版为'+themes[req.type][0],'<p class="hint">模型回复的格式与模板不匹配。可以将回复保存为普通笔记，或手动修改再尝试排版。</p><textarea class="noteinput" id="rawResponse">'+esc(answer)+'</textarea>',btn('存为笔记','rawNote')+btn('重新排版','reformat','RefreshCw','primary'),'mid')
  actions.rawNote=()=>{B.notes.unshift({id:uid(),origin:'ai',sourceIds:req.key.split('|'),title:themes[req.type][0]+' · 原始回复',body:$('rawResponse').value,refs:req.refs});save();refresh();close()}
  actions.reformat=()=>acceptWork(req,$('rawResponse').value)
  return
 }
 const work={id:uid(),type:req.type,refs:req.refs,sourceIds:req.key.split('|'),modelLabel:req.modelLabel,content,title:short(txt(content.title)||B.name+' · '+themes[req.type][0],100)}
 B.works.unshift(work);save();refresh()
 if(modal.open||document.querySelector('dialog[aria-label="引用原文"]'))toast('已生成，打开工作室即可查看')
 else viewWork(work.id)
}
function workHtml(w){
 const c=w.content,p=s=>`<div class="read">${md(s,w.refs)}</div>`
 const qa=cards=>cards.map(x=>`<details><summary>${esc(x.q)}</summary>${p(x.a)}</details>`).join('')
 switch(w.type){
 case 'study':return studyHtml(w)
 case 'site':return `<article class="webpage"><div class="cover">${art}<h1>${esc(w.title)}</h1></div>${p(c.lead)}${c.sections.map(s=>`<h2>${esc(s.title)}</h2>${p(s.body)}`).join('')}<h2>回想与自测</h2>${qa(c.cards)}</article>`
 case 'graphic':return `<article class="poster"><h1>${esc(w.title)}</h1>${p(c.lead)}<div class="row">${c.facts.map((x,i)=>`<div class="fact"><b>${String(i+1).padStart(2,'0')}</b><h2>${esc(x.key)}</h2>${p(x.detail)}</div>`).join('')}</div></article>`
 case 'cards':return '<article class="webpage">'+qa(c.cards)+'</article>'
 case 'map':return '<article class="webpage">'+c.branches.map(b=>'<details open><summary>'+esc(b.name)+'</summary>'+b.items.map(i=>'<p>'+esc(i)+'</p>').join('')+'</details>').join('')+'</article>'
 case 'quiz':return '<article class="webpage">'+c.questions.map((x,i)=>`<h2>${i+1}. ${esc(x.q)}</h2>${x.options.map((o,j)=>p('ABCD'[j]+'. '+o)).join('')}<details><summary>查看解析</summary>${p('正确答案为 '+'ABCD'[x.correct]+'。'+x.why)}</details>`).join('')+'</article>'
 case 'slides':return c.slides.map((s,i)=>`<article class="poster slide"><small>${i+1} / ${c.slides.length}</small><h1>${esc(s.title)}</h1>${s.points.map(x=>p('• '+x)).join('')}</article>`).join('')
 default:return '<article class="article read">'+md(c.body,w.refs)+'</article>'
 }
}
function exportWork(w){
 const div=document.createElement('div');div.innerHTML=workHtml(w)
 const cited=new Set()
 div.querySelectorAll('.cite').forEach(el=>{
  const index=Number(el.textContent),l=document.createElement('a')
  if(!w.refs[index-1])return
  l.className='cite';l.textContent=index;l.href='#ref-'+index;cited.add(index);el.replaceWith(l)
 })
 const refs=Array.from(cited).sort((a,b)=>a-b).map(i=>{
  const r=w.refs[i-1]
  return `<p id="ref-${i}">[${i}] ${link(refsTitle(r),refLink(r))||esc(refsTitle(r))}</p>`
 }).join('')
 const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';font-src data:;style-src 'unsafe-inline';base-uri 'none'"><title>${esc(w.title)}</title><style>${$('mathStyles').textContent}\n${$('appStyles').textContent}
 body{display:block;overflow:auto;height:auto;background:white;max-width:880px;padding:4vw;margin:0 auto}body>h1{font-size:30px;margin:0 auto 24px;max-width:720px}.slide{break-after:page;min-height:65vh;margin-bottom:28px;display:flex;flex-direction:column;justify-content:center;gap:20px}.webpage h2{margin:24px 0 8px}footer{margin-top:32px;font-size:13px;overflow-wrap:anywhere}footer p:target{background:#e1f5ef}</style><body>${['site','graphic'].includes(w.type)?'':'<h1>'+esc(w.title)+'</h1>'}${div.innerHTML}<footer>${refs}</footer></body></html>`
 download(w.title+'.html',html,'text/html')
}
function viewWork(id){
 const w=byId(B.works,id)
 if(!w)return
 dialog(w.title,`<div id="view"></div>`,iconBtn('deleteWork','Trash2','删除学习资料',id)+btn('来源','workSources','Files')+btn('Obsidian','archiveWork','ExternalLink')+'<div class="space"></div>'+(w.type==='cards'?btn('导出 CSV','cardsCsv','Table2'):'')+(w.type==='report'||w.type==='audio'?btn('Markdown','reportMd','Download'):'')+btn('导出 HTML','webExport','FileDown')+btn('完成','close','','primary'),'wide')
 const host=$('view')
 if(w.type==='study'&&Array.isArray(w.issues)&&w.issues.length)
  host.insertAdjacentHTML('beforebegin',`<details class="reviewNotice">
   <summary>${I('TriangleAlert',16)}${w.issues.length} 项待核对${I('ChevronDown',15)}</summary>
   <ul>${w.issues.map(issue=>'<li>'+esc(issue)+'</li>').join('')}</ul></details>`)
 actions.archiveWork=()=>openArchive({work:w})
 if(['study','map','cards','quiz','slides','audio'].includes(w.type))cleanup=(w.type==='study'?mountStudy:mountViewer)(host,w,text=>{
  const ids=new Set(w.refs.map(r=>r.id))
  if(B.sources.some(s=>ids.has(s.id))){B.sources.forEach(s=>s.on=ids.has(s.id));updateSourceChoice()}
  askMore(text)
 },save)
 else host.innerHTML=workHtml(w)
 actions.webExport=()=>exportWork(w)
 actions.reportMd=()=>download(w.title+'.md','# '+w.title+'\n\n'+w.content.body+refsText(w.refs,w.content.body),'text/markdown')
 actions.cardsCsv=()=>{
  const cell=s=>'"'+s.replace(/^\s*[=+\-@]/,m=>"'"+m).replaceAll('"','""')+'"'
  download(w.title+'.csv','\uFEFFFront,Back\r\n'+w.content.cards.map(c=>cell(c.q)+','+cell(c.a)).join('\r\n'),'text/csv')
 }
 actions.workSources=()=>{
  const rows=Array.from(new Map(w.refs.map(r=>[r.id,r])).values())
  dialog('学习资料的来源',rows.map(r=>`<button class="entry" data-act="workSource" data-id="${esc(r.id)}">${I('FileText')}${esc(r.title)}</button>`).join(''),btn('返回','view','ArrowLeft','',id))
  actions.workSource=sid=>seeSource(byId(B.sources,sid),rows.find(r=>r.id===sid))
 }
}
Object.assign(actions,{generate,view:viewWork,deleteWork:id=>confirmBox('删除学习资料','确定删除这份资料和相应的复习记录吗？','删除',()=>{B.works=B.works.filter(w=>w.id!==id);save();refresh()})})
