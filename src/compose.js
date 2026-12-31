// Deterministic Markdown assembly. It never reads the vault, the DOM or the network.
function archiveItems(book,sources,focus={}) {
  const list=x=>Array.isArray(x)?x:[];
  const text=x=>typeof x==='string'?x.trim():'';
  const line=x=>text(x).replace(/[\x00-\x1f\x7f\s]+/g,' ');
  const signature=x=>line(x).normalize('NFKC');
  const unique=values=>Array.from(new Set(values));
  const selected=new Map(list(sources).filter(s=>text(s?.id)).map(s=>[s.id,s]));
  const sourceOrder=new Map([...selected.keys()].map((id,i)=>[id,i]));
  const sourceLabel=(item,fallback)=>line(item.title)||fallback;
  const serial=(type,item,pos)=>type+':'+(line(item.id)||'draft-'+pos);
  const cleanLabel=s=>line(s).replace(/[\\\x60*_<>[\]|!#~]/g,'\\$&');
  const supported=new Set(['study','report','map','cards','quiz','slides','graphic','site','audio']);
  const paragraphs=new Map();
  const rows=[], eligible=[], defaults=new Set(), priorityGroups=new Set();
  const noteMode=Boolean(focus.note);
  // Neither a stale sourceIds field nor a single matching citation is enough
  // to include a multi-source artifact.
  function scope(x) {
    if (!x || (x.sourceIds!=null&&!Array.isArray(x.sourceIds))
      || (x.key!=null&&typeof x.key!=='string') || (x.refs!=null&&!Array.isArray(x.refs))) return null;
    const refs=list(x.refs);
    const ids=unique([...list(x.sourceIds),...(x.key?x.key.split('|'):[]),...refs.map(r=>r?.id)]);
    if (ids.some(id=>!selected.has(id))) return null;
    return ids.sort((a,b)=>sourceOrder.get(a)-sourceOrder.get(b));
  }
  function includeFocus(all,item) {
    const result=list(all).slice();
    if (!item) return result;
    const index=result.findIndex(x=>x===item || (item.id && x.id===item.id));
    if (index<0) result.unshift(item);
    else if (result[index]!==item) result[index]={...result[index],...item};
    return result;
  }
  const same=(a,b)=>Boolean(a&&b&&(a===b || (a.id && a.id===b.id)));
  function cleanUrl(raw,page=0) {
    if (!text(raw)||/[\x00-\x20<>"\\]/.test(raw)) return '';
    try {
      const u=new URL(raw);
      if (!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port==='0') return '';
      for (const k of [...u.searchParams.keys()]) {
        if (/^(?:key|api[_-]?key|token|id_token|access_token|auth|session|code|signature|x-(?:amz|goog)-signature)$/i.test(k)) return '';
        if (/^(?:utm_.*|gclid|fbclid|authuser)$/i.test(k)) u.searchParams.delete(k);
      }
      if (page) u.hash='page='+page;
      return u.href.replace(/[()|]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
    } catch {return '';}
  }
  function paragraph(s,offset) {
    if (!paragraphs.has(s.id)) {
      const starts=[];
      // One nonempty paragraph per hard break. Empty separator lines do not count.
      for (const m of s.text.matchAll(/[^\n\r]+/g)) {
        const start=m[0].search(/\S/);
        if (start>=0) starts.push(m.index+start);
      }
      paragraphs.set(s.id,starts);
    }
    const starts=paragraphs.get(s.id);
    let lo=0,hi=starts.length;
    while (lo<hi) {
      const mid=(lo+hi)>>1;
      if (starts[mid]<=offset) lo=mid+1; else hi=mid;
    }
    return starts.length?Math.max(lo,1):0;
  }
  function cite(r,plain=false) {
    const s=selected.get(r?.id);
    if (!s) return '（引用未定位）';
    const page=Number.isSafeInteger(r.page)&&r.page>0?r.page:0;
    let location=page?'第 '+page+' 页':'';
    if (!page && typeof s.text==='string' && Number.isInteger(r.start) && r.start>=0 && r.start<s.text.length) {
      const start=r.start, end=Math.min(s.text.length,start+(Number.isSafeInteger(r.len)&&r.len>0?r.len:1));
      const excerpt=s.text.slice(start,end);
      const first=paragraph(s,start+Math.max(0,excerpt.search(/\S/)));
      const last=paragraph(s,start+Math.max(0,excerpt.trimEnd().length-1));
      if (first) location='第 '+first+(last>first?'–'+last:'')+' 段';
    }
    const title=sourceLabel(s,line(r.title)||'来源');
    const label=title+(location?' · '+location:'');
    if (plain) return '（'+label+'）';
    const url=cleanUrl(s.url||r.url,page);
    return url?'['+cleanLabel(label)+']('+url+')':'（'+cleanLabel(label)+'）';
  }
  function citations(raw,x,plain=false,seen=null) {
    let end=-1, adjacent=new Set();
    return raw.replace(/(?:\x60+[^\x60\n]*\x60+|\$[^\n$]*\$)|(?<![\\\[])[\[【]\s*(\d{1,4}(?:\s*[,，]\s*\d{1,4})*)\s*[\]】](?![\](])/g,(match,nums,start)=>{
      if (!nums) return match;
      if(start!==end) adjacent.clear();
      end=start+match.length;
      const labels=nums.split(/[,，]/).map(n=>{
        const ref=list(x.refs)[Number(n)-1];
        if (ref && seen) seen.add(cite(ref));
        return cite(ref,plain);
      });
      const fresh=unique(labels).filter(label=>!adjacent.has(label));
      const joined=(fresh.length&&adjacent.size?'、':'')+fresh.join('、');
      for(const label of fresh)adjacent.add(label);
      return joined;
    });
  }
  // Keep mathematical notation and ordinary source code, never execute embedded
  // templates, plugin fences, remote images or arbitrary Mermaid input.
  function passive(s) {
    return s.replace(/\0/g,'').replace(/%%\s*(?:chatgpt-notebook|web-to-obsidian|llm-notes):/gi,'')
      .replace(/<%[\s\S]*?%>/g,'').replace(/<%/g,'‹％')
      .replace(/\{\{(?:title|date:)[^}\n]*\}\}/gi,'').replace(/\{\{(?=title|date:)/gi,'｛｛')
      .replace(/\x60{3}(?:dataviewjs|js-engine)\b/gi,'\x60\x60\x60text');
  }
  function markdown(value,x) {
    const raw=passive(text(value)).replace(/\r\n?/g,'\n').replace(/^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/,'');
    let fence='';
    const output=raw.split('\n').map(row=>{
      const opener=row.match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/);
      if (fence) {
        if (opener && opener[1].startsWith(fence) && !opener[2].trim()) fence='';
        return row;
      }
      if (opener) {
        fence=opener[1];
        const lang=opener[2].trim().split(/\s/)[0];
        return fence+(/^(?:python|py|javascript|js|typescript|ts|json|yaml|bash|sh|cpp|c|java|rust|sql|text|markdown|html|css|xml|latex|go|r|toml|diff)$/i.test(lang)?lang:'text');
      }
      row=row.replace(/^ {0,3}(#{1,6})(?=\s|$)/,(_,h)=>'#'.repeat(Math.min(6,Math.max(3,h.length+1))))
        .replace(/^ {0,3}={3,}\s*$/,'')
        .replace(/!\[/g,'[')
        .replace(/<(?=\/?[A-Za-z][^>\n]*>)/g,'&lt;')
        .replace(/\[([^\]\n]*)\]\(([^)\n]*)\)/g,(match,label,url)=>{
          if (/^#[\w-]+$/.test(url)) return match;
          const safe=cleanUrl(url);
          return safe?'['+label+']('+safe+')':label;
        });
      return citations(row,x);
    });
    if (fence) output.push(fence);
    return output.join('\n').trim();
  }
  function heading(raw,x) {
    return cleanLabel(citations(line(raw),x,true));
  }
  function add(id,group,label,body,checked,personal=false,keywords=[]) {
    if (!text(body)) return;
    rows.push({id,group,label:line(label),body:passive(body.trim()),checked:Boolean(checked),
      personal,keywords:unique(keywords.map(k=>line(passive(text(k)))).filter(k=>k&&k.length<=120)).slice(0,100)});
  }
  function mindmap(x) {
    const refs=new Set();
    const label=value=>{
      const plain=citations(line(value),x,true,refs);
      return plain.replace(/[^\p{L}\p{N}\p{M} ，。！？、·“”‘’：；（）→↔\-+_=×÷/\.]/gu,' ').replace(/\s+/g,' ').trim()||'概念';
    };
    const output=['\x60\x60\x60mermaid','mindmap','  root(('+label(x.title)+'))'];
    list(x.content.branches).forEach((b,i)=>{
      output.push('    branch'+i+'["'+label(b.name)+'"]');
      list(b.items).forEach((item,j)=>output.push('      leaf'+i+'_'+j+'["'+label(item)+'"]'));
    });
    output.push('\x60\x60\x60');
    if (refs.size) output.push('','**回读**　'+[...refs].join('、'));
    return output.join('\n');
  }
  function guide(x,hasReport) {
    const c=x.content;
    const blocks=[];
    if (!hasReport && text(c.summary)) blocks.push(markdown(c.summary,x));
    blocks.push('### 三遍阅读');
    list(c.passes).forEach((p,i)=>{
      blocks.push('#### 第'+('一二三'[i]||i+1)+'遍 · '+heading(line(p.title).replace(/^第[一二三123]遍\s*[:：·—-]\s*/,''),x),markdown(p.body,x),'**闭卷自检**　'+markdown(p.check,x));
    });
    blocks.push('### 关键词与回读问题');
    for (const k of list(c.keywords)) {
      const badge=k.role==='idea'?' · 核心想法':k.role==='result'?' · 关键结论':'';
      blocks.push('#### '+heading(k.name,x)+badge,markdown(k.meaning,x),'**回读**　'+markdown(k.question,x));
    }
    return blocks.filter(Boolean).join('\n\n');
  }
  function fold(x,q,tag='') {
    const prompt=line(markdown(q.q,x));
    const options=list(q.options);
    const letter=i=>String.fromCharCode(65+i);
    const lines=options.map((o,i)=>letter(i)+'. '+markdown(o,x));
    const answer=options[q.correct]?letter(q.correct)+'. '+options[q.correct]:q.a;
    if (lines.length) lines.push('');
    if (answer) lines.push('**答案**　'+markdown(answer,x));
    if (text(q.why)) lines.push('','**依据**　'+markdown(q.why,x));
    if (list(q.points).length) lines.push('','**自评要点**',...q.points.map(t=>'- '+markdown(t,x)));
    return '> [!question]- '+(tag?tag+' · ':'')+prompt+'\n'+lines.join('\n').split('\n').map(l=>'> '+l).join('\n');
  }
  function artifact(x,hasReport) {
    const c=x.content,p=s=>markdown(s,x),h=s=>'### '+heading(s,x);
    switch (x.type) {
      case 'map': return mindmap(x);
      case 'study':return guide(x,hasReport);
      case 'slides':return list(c.slides).map(slide=>h(slide.title)+'\n\n'+list(slide.points).map(v=>'- '+p(v)).join('\n')).join('\n\n');
      case 'graphic':return [p(c.lead),...list(c.facts).map(v=>'**'+heading(v.key,x)+'**　'+p(v.detail))].filter(Boolean).join('\n\n');
      case 'site':return [p(c.lead),...list(c.sections).map(v=>h(v.title)+'\n\n'+p(v.body)),...list(c.cards).map(v=>fold(x,v))].filter(Boolean).join('\n\n');
      default:return p(c.body);
    }
  }

  // Works and notes are already newest first. A focused older group is additive.
  const works=includeFocus(book.works,focus.work);
  for (const [i,x] of works.entries()) {
    const ids=scope(x);
    if (!ids || !x?.content || !supported.has(x.type) || (!ids.length&&!same(x,focus.work))) continue;
    eligible.push({x,ids,id:serial('work',x,i),focused:same(x,focus.work)});
  }
  const studyGroups=new Set(eligible.filter(e=>e.x.type==='study'&&e.x.group).map(e=>e.x.group));
  const latest=new Set();
  for (const e of eligible) {
    const {x,ids,focused}=e;
    const extra=!x.group || !studyGroups.has(x.group);
    if (x.type==='study' || (extra&&['report','map','cards','quiz'].includes(x.type))) {
      if (ids.some(id=>!latest.has(x.type+':'+id))) defaults.add(e);
      for (const id of ids) latest.add(x.type+':'+id);
    }
    if (focused) defaults.add(e);
    if (x.group && (focused || (x.type==='study'&&defaults.has(e)))) priorityGroups.add(x.group);
  }
  for (const e of eligible) if (e.x.group && priorityGroups.has(e.x.group)) defaults.add(e);
  const order=['report','study','map','graphic','slides','site','audio','cards','quiz'];
  const names={report:'研读报告',study:'三遍精读',map:'思维导图',graphic:'信息图',slides:'幻灯片',site:'学习网页',audio:'朗读文稿',cards:'闪卡',quiz:'测验'};
  const chosen=eligible.slice().sort((a,b)=>Number(defaults.has(b))-Number(defaults.has(a))||
    order.indexOf(a.x.type)-order.indexOf(b.x.type));
  const summary=book.summary, summaryIds=scope(summary);
  const validSummary=summaryIds?.length && text(summary.body);
  const turns=list(book.turns).slice().reverse().filter(t=>scope(t)?.length && text(t.a));
  const answerKey=(x,body)=>JSON.stringify([scope(x),signature(citations(body,x))]);
  const aiAnswers=new Set(turns.map(t=>answerKey(t,t.a)));
  if (validSummary) aiAnswers.add(answerKey(summary,summary.body));
  const notes=includeFocus(book.notes,focus.note);
  const saved=new Set();
  const noteRows=[];
  // A legacy note of uncertain authorship stays outside the AI synthesis field.
  // If a saved answer has copies, prefer the one being edited.
  if (focus.note) notes.sort((a,b)=>Number(same(b,focus.note))-Number(same(a,focus.note)));
  for (const [i,x] of notes.entries()) {
    const ids=scope(x);
    if (!ids || !text(x.body)) continue;
    const title=sourceLabel(x,'未命名笔记'), active=same(x,focus.note);
    const key=answerKey(x,x.body);
    const personal=x.origin==='user' || (x.origin!=='ai' && !x.seed && !aiAnswers.has(key));
    const link=ids.length?'':' · 未关联来源';
    if (!personal && saved.has(key)) continue;
    if (!personal) saved.add(key);
    noteRows.push([serial('note',x,i),personal?'我的笔记':'已保存的回答',title+link,
      '## '+heading(title,x)+'\n\n'+markdown(x.body,x),noteMode?active:ids.length>0,personal]);
  }
  if (validSummary && !saved.has(answerKey(summary,summary.body))) {
    const covered=new Set(chosen.filter(e=>defaults.has(e)&&['report','study'].includes(e.x.type)).flatMap(e=>e.ids));
    add('summary','来源概览','来源概览','## 来源概览\n\n'+markdown(summary.body,summary),
      !noteMode && summaryIds.some(id=>!covered.has(id)));
    saved.add(answerKey(summary,summary.body));
  }
  const review=[];
  const reportGroups=new Set(chosen.filter(e=>e.x.type==='report'&&e.x.group).map(e=>e.x.group));
  for (const e of chosen) {
    const {x,id,focused}=e;
    const c=x.content, progress=x.progress||{};
    const kind=names[x.type], title=sourceLabel(x,kind);
    const group=defaults.has(e)?'导读资料':'其他资料';
    const label=title.includes(kind)?title:kind+' · '+title;
    const keywords=x.type==='study'?list(c.keywords).map(k=>k.name):[];
    if (!['cards','quiz'].includes(x.type)) {
      const blocks=artifact(x,reportGroups.has(x.group));
      if (blocks) add(id,group,label,'## '+heading(title,x)+'\n\n'+blocks,
        !noteMode && (focused || (defaults.has(e)&&['study','report','map'].includes(x.type))),false,keywords);
    }
    if (!['study','quiz','cards'].includes(x.type)) continue;
    const questions=x.type==='cards'?list(c.cards):list(c.questions);
    const mistakes=new Set(list(progress.wrong));
    const candidates=questions.map((q,i)=>{
      const mark=progress.marks?.[i], given=progress.answers?.[i];
      const wrong=mistakes.has(i) || (x.type==='quiz'&&Number.isInteger(given)&&given!==q.correct);
      const tag=wrong?'错题':mark==='again'?'再练':'';
      const central=list(c.keywords).some(k=>q.key===k.name&&['idea','result'].includes(k.role));
      const mechanism=/为什么|为何|如何|区分|区别|前提|导致|条件|限制|判断|比较|假设|失败|边界|why|how|difference/i.test(q.q);
      const known=mark==='known'||list(progress.right).includes(i)||(x.type==='quiz'&&given===q.correct);
      const score=(wrong?200:tag?160:0)+(focused?45:0)+(central?14:0)+(mechanism?12:0)
        +(x.type==='cards'?18:q.kind==='short'?9:0)+(known?-40:0)+(/\[\d+\]/.test(q.why||q.a)?6:0);
      return {e,q,tag,score,fold:fold(x,q,tag),key:signature(q.q),eligible:defaults.has(e)||Boolean(tag)};
    });
    if (candidates.length) review.push({e,candidates,title,label});
  }
  for (const row of noteRows) add(...row);
  // Select up to five distinct prompts across the active guide and decks.
  // Errors and cards marked for another attempt come first. Never export drafts.
  const candidates=review.flatMap(r=>r.candidates).filter(c=>c.eligible).sort((a,b)=>b.score-a.score);
  const prompts=new Set(), picks=[];
  for (const c of candidates) {
    if (prompts.has(c.key)) continue;
    prompts.add(c.key);
    picks.push(c);
    if (picks.length===5) break;
  }
  if (picks.length) {
    const label='精选复习 · '+picks.length+' 题';
    add('review:selection','精选复习',label,'## 精选复习\n\n'+picks.map(c=>c.fold).join('\n\n'),!noteMode);
  }
  for (const {e,candidates,title,label} of review) {
    const deck=e.x.type!=='study';
    const extra=deck?label:'自测题 · '+title;
    const id=deck?e.id:e.id+':questions';
    // The full set remains selectable independently from the curated review.
    add(id,'完整题集',extra+'（'+candidates.length+' 题）',
      '## '+heading(extra,e.x)+'\n\n'+candidates.map(c=>c.fold).join('\n\n'),
      !noteMode && deck && e.focused);
  }
  const offered=new Set(saved);
  for (const [i,t] of turns.entries()) {
    const answer=answerKey(t,t.a);
    if (offered.has(answer)) continue;
    offered.add(answer);
    const q=line(t.q)||'提问';
    add(serial('turn',t,i),'对话记录',q.length>84?q.slice(0,83)+'…':q,
      '## '+heading(q,t)+'\n\n'+markdown(t.a,t),false);
  }
  return rows;
}

function composeArchive(items) {
  const ai=[], personal=[], keywords=[], seenWords=new Set(), seenBlocks=new Set(), seenFolds=new Set();
  for (const item of items) {
    if (!item || item.checked===false || typeof item.body!=='string') continue;
    for (const k of Array.isArray(item.keywords)?item.keywords:[]) {
      if (typeof k!=='string') continue;
      const word=k.trim().replace(/[\x00-\x1f\x7f\s]+/g,' ');
      const key=word.normalize('NFKC').toLowerCase();
      if (!word || word.length>120 || seenWords.has(key) || keywords.length>=100) continue;
      seenWords.add(key);
      keywords.push(word);
    }
    let body=item.body.trim();
    if (!body) continue;
    if (item.group==='完整题集' || item.group==='精选复习') {
      const [title,...folds]=body.split(/\n\n(?=> \[!question\]- )/);
      const unique=folds.filter(f=>{
        if (seenFolds.has(f)) return false;
        seenFolds.add(f);
        return true;
      });
      if (!unique.length) continue;
      body=[title,...unique].join('\n\n');
    }
    const key=(item.personal?'personal:':'ai:')+body;
    if (seenBlocks.has(key)) continue;
    seenBlocks.add(key);
    (item.personal?personal:ai).push(body);
  }
  return {ai:ai.join('\n\n'),personal:personal.join('\n\n'),keywords};
}
