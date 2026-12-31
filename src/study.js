// Progress is kept separately from generated content. Standalone exports never include student answers.
function studyRole(role) {
  return role==='idea' ? '核心想法' : role==='result' ? '关键结论' : '知识点';
}
function studyKind(kind) {
  return kind==='choice' ? '单选' : kind==='blank' ? '填空' : '简答';
}
function studyLetter(n) {return String.fromCharCode(65+n);}
function studyBlankMatches(q,value) {
  const exact = q.match==='exact';
  function norm(s) {
    const trimmed = String(s).trim();
    return exact ? trimmed : trimmed.normalize('NFKC').replace(/\s+/gu,'').toLowerCase();
  }
  const answer = norm(value);
  const accepted = [q.a,...(q.aliases||[])];
  return Boolean(answer) && accepted.some(a=>norm(a)===answer);
}
function studyProse(w,s,cl='') {
  return `<div class="read sr-prose ${cl}">${md(s,w.refs)}</div>`;
}
function studyPrompt(w,q) {
  const text = q.kind==='blank' ? q.q.replace(/_{3,}/g,'\\_\\_\\_\\_') : q.q;
  return studyProse(w,text,'sr-prompt');
}
function studySolution(w,q) {
  const aliases = q.kind==='blank' ? (q.aliases||[]).filter(s=>s!==q.a) : [];
  return `<div class="sr-solution">
    <strong>${q.kind==='choice'?'正确选项 '+studyLetter(q.correct):'参考答案'}</strong>
    ${studyProse(w,q.a)}
    ${aliases.length?`<p class="sr-small">其他写法　${esc(aliases.join('、'))}</p>`:''}
    <strong>解析与依据</strong>${studyProse(w,q.why)}
  </div>`;
}
function studyPoints(w,q,checks=[],disabled=false) {
  const points = q.points?.length ? q.points : [q.a];
  return `<div class="sr-points">${points.map((p,i)=>`<label>
    <input type="checkbox" data-point="${i}" ${checks[i]?'checked':''} ${disabled?'disabled':''}>
    ${studyProse(w,p)}</label>`).join('')}</div>`;
}
function studyCheck(w,p) {
  return `<div class="sr-check"><b>闭卷自检</b>${studyProse(w,p.check)}</div>`;
}
function stepHeading(s){return String(s||'').replace(/^第[一二三123]遍\s*[:：·—-]\s*/,'')}
function studyStep(p,i) {
  return `<span class="sr-round">第${'一二三'[i]||i+1}遍</span><strong>${esc(stepHeading(p.title))}</strong>`;
}
function studyHtml(w) {
  const {summary,passes,keywords,questions} = w.content;
  const route = passes.map((p,i)=>`<details class="sr-read" open><summary>${studyStep(p,i)}</summary>
    <div class="sr-lesson">${studyProse(w,p.body)}${studyCheck(w,p)}</div></details>`).join('');
  const terms = keywords.map((k,i)=>{
    const links = questions.map((q,n)=>q.key===k.name ?
      `<a href="#sr-q-${n}">第 ${n+1} 题 · ${studyKind(q.kind)}</a>`:'').join('');
    return `<details class="sr-read" id="sr-key-${i}"><summary>
      <span class="sr-round">${studyRole(k.role)}</span><strong>${esc(k.name)}</strong></summary>
      <div class="sr-lesson">${studyProse(w,k.meaning)}${studyProse(w,k.question,'sr-question')}
      <div class="sr-line sr-links">${links}</div></div></details>`;
  }).join('');
  const exercises = questions.map((q,i)=>{
    const key = keywords.findIndex(k=>k.name===q.key);
    const input = q.kind==='choice' ? `<div class="sr-options">${q.options.map((s,n)=>`<label>
      <input type="radio" name="study-${i}" value="${n}"><b>${studyLetter(n)}</b>${studyProse(w,s)}</label>`).join('')}</div>`
      : q.kind==='blank' ? '<input type="text" class="sr-field" placeholder="填写答案" aria-label="填写答案">'
      : '<textarea class="sr-field" placeholder="写下你的思路" aria-label="写下你的思路"></textarea>';
    return `<section class="sr-exercise" id="sr-q-${i}">
      <div class="sr-line"><b>第 ${i+1} 题</b><span class="sr-round">${studyKind(q.kind)}</span>
        ${key>=0?`<a href="#sr-key-${key}">${esc(q.key)}</a>`:esc(q.key)}</div>
      ${studyPrompt(w,q)}${input}
      <details class="sr-answer"><summary>查看答案与解析</summary>${studySolution(w,q)}
        ${q.kind==='short'?'<h4>逐项自评</h4>'+studyPoints(w,q):''}</details>
    </section>`;
  }).join('');
  return `<article class="sr sr-export">
    <nav class="sr-line sr-links"><a href="#sr-guide">三遍精读</a><a href="#sr-terms">关键词 · ${keywords.length}</a>
      <a href="#sr-practice">自测 · ${questions.length}</a></nav>
    ${studyProse(w,summary,'sr-summary')}
    <h2 id="sr-guide">三遍精读</h2>${route}
    <h2 id="sr-terms">关键词</h2>${terms}
    <h2 id="sr-practice">自测</h2><p class="sr-small">先独立作答，再展开解析核对。此导出页不保存答题记录。</p>
    ${exercises}</article>`;
}

function mountStudy(host,work,ask,save) {
  const {summary,passes,keywords,questions:qs} = work.content;
  const prev = work.progress || {};
  const ids = qs.map((_,i)=>i);
  const tabs = ['read','terms','practice','mistakes'];
  const kinds = ['choice','blank','short'];
  const inRange = (n,max) => Number.isInteger(n) && n>=0 && n<max;
  const safe = (n,max,def=0) => inRange(n,max) ? n : def;
  const subset = a => Array.isArray(a) ? Array.from(new Set(a.filter(n=>inRange(n,qs.length)))) : [];
  const wrongBefore = new Set(subset(prev.wrong));
  const rightBefore = new Set(subset(prev.right));
  const progress = {
    tab:tabs.includes(prev.tab) ? prev.tab : 'read',
    pass:safe(prev.pass,passes.length), read:passes.map((_,i)=>prev.read?.[i]===true),
    term:safe(prev.term,keywords.length), keyFilter:safe(prev.keyFilter,keywords.length,-1),
    kindFilter:kinds.includes(prev.kindFilter) ? prev.kindFilter : '',
    index:safe(prev.index,qs.length), retry:subset(prev.retry), finish:prev.finish===true,
    right:[], wrong:[],
    answers:qs.map((q,i)=>{
      const a = prev.answers?.[i] || {};
      const value = typeof a.value==='string' ? a.value.slice(0,5000) : '';
      const valid = q.kind==='choice' ? q.options.some((_,j)=>String(j)===value) : Boolean(value.trim());
      const flag = wrongBefore.has(i) ? -1 : rightBefore.has(i) ? 1 : 0;
      return {
        flag, value:valid?value:'',
        stage:a.stage==='done' && flag ? 'done' : a.stage==='self' && valid && q.kind==='short' ? 'self' : 'edit',
        checks:Array.from({length:q.points?.length||1},(_,j)=>a.checks?.[j]===true)
      };
    })
  };
  const s = progress;
  const viewer = document.createElement('div');
  viewer.className='sr';
  viewer.tabIndex=-1;
  host.replaceChildren(viewer);
  const scroll = host.closest('.dialogBody') || host;
  const controller = new AbortController();
  const on = (event,fn)=>viewer.addEventListener(event,fn,{signal:controller.signal});
  const get = selector=>viewer.querySelector(selector);
  const prose = (text,cl)=>studyProse(work,text,cl);
  const button = (action,label,icon='',cl='',n=-1,disabled=false) => {
    const shortcut=action==='back'?'ArrowLeft':action==='next'?'ArrowRight':'';
    const attrs=disabled ? ' disabled' : shortcut ? ` aria-keyshortcuts="${shortcut}" title="${esc(label)}（${action==='back'?'←':'→'}）"` : '';
    return `<button type="button" class="btn ${cl}" data-study="${action}" data-n="${n}"${attrs}>${icon?I(icon,16):''}${esc(label)}</button>`;
  };
  const count = (group,flag)=>group.filter(i=>s.answers[i].flag===flag).length;
  const related = k=>ids.filter(i=>qs[i].key===k.name);
  const filtered = ()=>s.retry.length ? s.retry : ids.filter(i=>
    (s.keyFilter<0 || qs[i].key===keywords[s.keyFilter].name) && (!s.kindFilter || qs[i].kind===s.kindFilter));
  const first = group=>group.find(i=>s.answers[i].stage!=='done') ?? group[0] ?? 0;
  const pending = group=>group.filter(i=>s.answers[i].stage!=='done');
  function sync() {
    s.right=ids.filter(i=>s.answers[i].flag===1);
    s.wrong=ids.filter(i=>s.answers[i].flag===-1);
    work.progress=s;
  }
  let timer;
  function persist() {
    clearTimeout(timer);
    timer=null;
    sync();
    save();
  }
  const statusLabel = i=>s.answers[i].flag===1?'已掌握':s.answers[i].flag===-1?'待订正':'未完成';
  const scoreLine = group=>`<div class="sr-meter" aria-hidden="true"><i style="width:${100*count(group,1)/(group.length||1)}%"></i>
    <b style="width:${100*count(group,-1)/(group.length||1)}%"></b></div>`;
  function header() {
    const labels = ['三遍精读','关键词','自测','错题'];
    const sizes = [null,keywords.length,qs.length,s.wrong.length];
    return `<div class="sr-head"><div class="sr-tabs">${tabs.map((name,i)=>
      `<button type="button" data-study="tab" data-n="${i}" aria-pressed="${s.tab===name}">${labels[i]}${sizes[i]!==null?`<span>${sizes[i]}</span>`:''}</button>`).join('')}</div>
      <div class="sr-progress"><span>已掌握 ${s.right.length} / ${qs.length}</span>${scoreLine(ids)}</div></div>`;
  }
  function guide() {
    const p = passes[s.pass];
    const next = s.pass+1<passes.length;
    return `${prose(summary,'sr-summary')}
      <div class="sr-steps">${passes.map((step,i)=>`<button data-study="pass" data-n="${i}" aria-pressed="${i===s.pass}">
      <span class="sr-line">第${'一二三'[i]||i+1}遍 ${s.read[i]?I('CheckCircle2',15):''}</span>
      <b>${esc(stepHeading(step.title))}</b></button>`).join('')}</div>
      <div class="sr-route">${prose(p.body)}
      ${s.pass===0?`<div class="sr-cluster"><b>关键词</b>${keywords.map((k,i)=>
        `<button data-study="keyword" data-n="${i}">${esc(k.name)}</button>`).join('')}</div>`:''}
      ${studyCheck(work,p)}</div>
      <div class="sr-foot">
        <label class="sr-line"><input type="checkbox" data-read ${s.read[s.pass]?'checked':''}>已读完这一遍</label><div class="space"></div>
        ${button('askPass','追问','MessageCircle')}
        ${next?button('pass','下一遍','ArrowRight','primary',s.pass+1):button('all','开始自测','ArrowRight','primary')}
      </div>`;
  }
  function terms() {
    const k=keywords[s.term], group=related(k);
    return `<div class="sr-glossary">
      <div class="sr-list">${keywords.map((term,i)=>{
        const all=related(term);
        return `<button data-study="keyword" data-n="${i}" aria-pressed="${s.term===i}">
          <span>${esc(term.name)}</span><small>${count(all,1)}/${all.length}</small></button>`;
      }).join('')}</div>
      <div class="sr-definition">
        <div class="sr-line"><span class="sr-round">${studyRole(k.role)}</span>
          <span class="sr-small">已掌握 ${count(group,1)} / ${group.length} 题</span></div>
        <h3>${esc(k.name)}</h3>${prose(k.meaning)}
        ${prose(k.question,'sr-question')}
        <div class="sr-foot">${button('askKey','追问','MessageCircle')}
        ${button('termQuiz','练习这组题 · '+group.length,'ArrowRight','primary',s.term,!group.length)}</div>
      </div></div>`;
  }
  function mistakes() {
    if (!s.wrong.length) return `<div class="sr-end">${I('CheckCircle2',32)}
      <h3>${s.right.length?'暂无待订正的题目':'还没有错题'}</h3>
      <p>${s.right.length===qs.length?'所有题目均已掌握。':'答错和需要补充要点的题目会出现在这里。'}</p>
      ${button('all',s.right.length?'回到自测':'开始自测','ArrowRight','primary')}</div>`;
    return `<div class="sr-foot"><strong>还有 ${s.wrong.length} 道题待订正</strong><div class="space"></div>
      ${button('retry','重练错题','RotateCcw','primary')}</div>
      <div class="sr-wronglist">${s.wrong.map(i=>{
        const q=qs[i];
        return `<div class="sr-wrongrow"><div><div class="sr-line">
          <span class="sr-small">第 ${i+1} 题 · ${studyKind(q.kind)}</span><b>${esc(q.key)}</b></div>
          ${studyPrompt(work,q)}</div>
          <div class="sr-line">${button('see',s.answers[i].stage==='done'?'看解析':'继续','', '',i)}
          ${button('retryOne','重做','RotateCcw','',i)}</div></div>`;
      }).join('')}</div>`;
  }
  function filters() {
    if (s.retry.length) return `<div class="sr-line sr-filter"><strong>错题重练</strong><div class="space"></div>
      ${button('all','返回全部题目','List')}</div>`;
    return `<div class="sr-filter sr-line">
      <select data-filter="key" aria-label="按关键词筛选"><option value="-1">全部关键词</option>
      ${keywords.map((k,i)=>`<option value="${i}" ${s.keyFilter===i?'selected':''}>${esc(k.name)}</option>`).join('')}</select>
      <select data-filter="kind" aria-label="按题型筛选"><option value="">全部题型</option>
      ${kinds.map(k=>`<option value="${k}" ${s.kindFilter===k?'selected':''}>${studyKind(k)}</option>`).join('')}</select>
    </div>`;
  }
  function reviewQuestion(q,a) {
    if (q.kind==='choice') {
      return `<div class="sr-options">${q.options.map((opt,i)=>{
        const select=a.value===String(i), done=a.stage==='done';
        const cl=done ? i===q.correct?'sr-right':select?'sr-miss':'' : '';
        return `<label class="${cl}"><input type="radio" name="study-choice" data-choice value="${i}" aria-keyshortcuts="${i+1}"
          ${select?'checked':''} ${done?'disabled':''}>
          <b>${studyLetter(i)}</b>${prose(opt)}
          ${cl?I(i===q.correct?'CheckCircle2':'CircleX',18):''}</label>`;
      }).join('')}</div>`;
    }
    if (a.stage!=='edit') return `<div class="sr-response"><b>我的作答</b><p>${esc(a.value||'未填写')}</p></div>`;
    if (q.kind==='blank') return `<input class="sr-field" type="text" data-draft maxlength="500" autocomplete="off" placeholder="填写答案" aria-label="填写答案" value="${esc(a.value)}">
      <p class="sr-small">${q.match==='exact'?'请保留大小写和符号。':'忽略空白、全半角和英文大小写。'}</p>`;
    return `<textarea class="sr-field" data-draft maxlength="5000" placeholder="先独立作答，再对照参考答案逐项自评…" aria-label="简答题作答">${esc(a.value)}</textarea>`;
  }
  function grading(q,a) {
    if (a.stage==='edit') return '';
    const short=q.kind==='short';
    const grade=a.stage==='self'?'逐项自评':a.flag===1 ? short?'要点齐全':'回答正确' : short?'还需补充':'待订正';
    const style=a.stage==='self'?'':a.flag===1?'sr-right':'sr-miss';
    const pts=short ? `<h4>勾选作答中已经覆盖的要点
      <span class="sr-tally">${a.checks.filter(Boolean).length} / ${a.checks.length}</span></h4>
      ${studyPoints(work,q,a.checks,a.stage==='done')}` : '';
    const manual=q.kind==='blank' && a.flag===-1 && a.value && q.match!=='exact';
    return `<section class="sr-review ${style}">
      <div class="sr-line" role="status"><b>${grade}</b><div class="space"></div>
        ${manual?button('equivalent','我的答案等价','Check'):''}</div>
      ${studySolution(work,q)}${pts}
      ${a.stage==='self'?`<div class="sr-foot"><span class="sr-small">全部要点都覆盖才计为掌握。</span><div class="space"></div>
        ${button('evaluate','完成自评','CheckCheck','primary')}</div>`:''}
    </section>`;
  }
  function results(group) {
    const missed=group.filter(i=>s.answers[i].flag===-1).length;
    return `<div class="sr-end">${I('GraduationCap',36)}
      <h3>本轮掌握 ${count(group,1)} / ${group.length} 题</h3>
      <p>${missed?'还有 '+missed+' 道题需要订正。':'本轮题目全部掌握。'}</p>
      <div class="sr-line">${button('first','逐题回顾','List')}
      ${missed?button('retryGroup','重练本轮错题','RotateCcw','primary'):button('all','返回全部题目','ArrowRight','primary')}</div>
    </div>`;
  }
  function shortcutHint(q,a,nextLabel) {
    const enter='<kbd>Enter</kbd>', submit='<kbd>Ctrl</kbd> / <kbd>⌘</kbd> + '+enter;
    let hint;
    if (a.stage==='done') hint=enter+' '+nextLabel;
    else if (a.stage==='self') hint=submit+' 完成自评';
    else if (q.kind==='choice') hint=`<kbd>1–${q.options.length}</kbd> 选择 · ${enter} 提交`;
    else if (q.kind==='blank') hint=enter+' 提交';
    else hint=submit+' 对照自评';
    return '<span class="sr-keys">'+hint+'</span>';
  }
  function practice() {
    const group=filtered();
    if (!group.length) return filters()+`<div class="sr-end"><h3>当前筛选条件下没有题目</h3>${button('all','清除筛选','Filter')}</div>`;
    if (!group.includes(s.index)) s.index=first(group);
    if (s.finish && !pending(group).length) return filters()+results(group);
    const pos=group.indexOf(s.index), q=qs[s.index], a=s.answers[s.index];
    const last=pos===group.length-1;
    const otherPending=pending(group).some(i=>i!==s.index);
    const done=a.stage==='done';
    const nextLabel=!last?'下一题':otherPending?'继续未答题':done?'查看成绩':'';
    const grid=group.map((i,j)=>`<button data-study="jump" data-n="${i}" aria-current="${i===s.index}"
      aria-label="第 ${j+1} 题，${statusLabel(i)}" class="${s.answers[i].flag===1?'sr-right':s.answers[i].flag===-1?'sr-miss':''}">${j+1}</button>`).join('');
    const submit=button('submit',q.kind==='short'?'对照自评':'提交答案','Check','primary',-1,!a.value.trim());
    return `<div class="sr-line sr-tools">${filters()}
      <details class="sr-grid"><summary>${I('LayoutGrid',15)} 答题卡</summary><div>${grid}</div></details></div>
      <div class="sr-status"><b>第 ${pos+1} / ${group.length} 题</b><span class="sr-round">${studyKind(q.kind)}</span>
      <span class="sr-small">${esc(q.key)}</span></div>
      ${scoreLine(group)}${studyPrompt(work,q)}${reviewQuestion(q,a)}
      ${a.stage==='edit'?`<div class="sr-foot sr-submit">${shortcutHint(q,a,nextLabel)}${button('reveal','不会，查看解析')}${submit}</div>`:''}
      ${grading(q,a)}
      <div class="sr-foot sr-move">
        ${button('back','上一题','ChevronLeft','',-1,pos===0)}
        ${done?button('redo','重做','RotateCcw'):''}
        ${done?button('askQ','追问','MessageCircle'):''}
        <div class="space"></div>
        ${a.stage!=='edit'?shortcutHint(q,a,nextLabel):''}
        ${nextLabel?button('next',nextLabel,'ArrowRight',done?'primary':''):''}
      </div>`;
  }

  function paint(focus='') {
    sync();
    const content = s.tab==='read'?guide():s.tab==='terms'?terms():s.tab==='mistakes'?mistakes():practice();
    viewer.innerHTML=header()+content;
    scroll.scrollTop=0;
    // Re-rendering removes the focused button. Keep keyboard events scoped to this exercise.
    if (s.tab==='practice') viewer.focus({preventScroll:true});
    if (focus==='feedback') {
      const node=get('.sr-review');
      node?.scrollIntoView({block:'nearest'});
    } else if (focus==='question') {
      get('[data-draft]')?.focus({preventScroll:true});
    } else if (focus==='keyword') {
      get('.sr-list [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  function resetItem(i) {
    const a=s.answers[i];
    a.stage='edit';
    a.value='';
    a.checks.fill(false);
  }
  function openSet(key=-1) {
    s.tab='practice';
    s.retry=[];
    s.finish=false;
    s.keyFilter=key;
    s.kindFilter='';
    s.index=first(filtered());
  }
  function retry(group) {
    const items=group.filter(i=>s.answers[i].flag===-1);
    if (!items.length) return;
    s.retry=items;
    s.tab='practice';
    s.finish=false;
    s.index=items[0];
    items.forEach(resetItem);
  }
  function mark(a,correct) {
    a.flag=correct?1:-1;
    a.stage='done';
  }
  function dispatch(cmd,n) {
    const q=qs[s.index], a=s.answers[s.index];
    const group=filtered(), pos=group.indexOf(s.index);
    let focus='';
    switch(cmd) {
      case 'tab': s.tab=tabs[n]; break;
      case 'pass': s.pass=n; break;
      case 'keyword': s.term=n; s.tab='terms';focus='keyword';break;
      case 'all': openSet(); break;
      case 'termQuiz': openSet(n); break;
      case 'retry': retry(s.wrong); break;
      case 'retryGroup': retry(group); break;
      case 'retryOne': retry([n]); break;
      case 'see': openSet();s.index=n;focus='feedback';break;
      case 'first': s.index=group[0];s.finish=false;break;
      case 'jump': s.index=n;break;
      case 'back': if (pos>0) s.index=group[pos-1]; break;
      case 'next': {
        if (pos<group.length-1) s.index=group[pos+1];
        else if (pending(group).length) s.index=first(group);
        else s.finish=true;
        break;
      }
      case 'redo': resetItem(s.index);focus='question'; break;
      case 'reveal': mark(a,false);focus='feedback';break;
      case 'submit':
        if (a.stage!=='edit' || !a.value.trim()) return;
        if (q.kind==='short') a.stage='self';
        else mark(a,q.kind==='choice' ? Number(a.value)===q.correct : studyBlankMatches(q,a.value));
        focus='feedback';
        break;
      case 'equivalent': mark(a,true);focus='feedback';break;
      case 'evaluate': mark(a,a.checks.every(Boolean));focus='feedback';break;
      case 'askKey': {
        const k=keywords[s.term];
        ask(`关于「${k.name}」，${k.question} 请结合原文解释，并举例说明。`);
        return;
      }
      case 'askPass':
        ask(`我在精读「${work.title}」。请依据原文引导我思考这个问题，先给提示，再讲解关键依据。\n${passes[s.pass].check}`);
        return;
      case 'askQ':
        ask(`请依据原文解释「${q.key}」这道题的关键推理和常见误区。\n${q.q}${q.kind==='choice'?'\n'+q.options.map((v,j)=>studyLetter(j)+'. '+v).join('\n'):''}`);
        return;
      default: return;
    }
    persist();
    paint(focus);
  }
  on('click',e=>{
    const target=e.target.closest('button[data-study]');
    if (!target || target.disabled || !viewer.contains(target) || target.closest('.sr-prose')) return;
    dispatch(target.dataset.study,Number(target.dataset.n));
  });
  on('input',e=>{
    const input=e.target;
    if (!input.matches('[data-draft]')) return;
    s.answers[s.index].value=input.value;
    get('[data-study="submit"]').disabled=!input.value.trim();
    clearTimeout(timer);
    timer=setTimeout(persist,450);
  });
  function choose(value) {
    s.answers[s.index].value=value;
    get('[data-study="submit"]').disabled=false;
    persist();
  }
  on('keydown',e=>{
    if (s.tab!=='practice' || e.defaultPrevented || e.isComposing || e.keyCode===229 ||
        e.altKey || e.shiftKey || e.repeat || e.target.closest('button,summary,select,a,[contenteditable]')) return;
    const direction=e.key==='ArrowLeft'?'back':e.key==='ArrowRight'?'next':'';
    if (!direction && e.key!=='Enter' && !/^[1-9]$/.test(e.key)) return;
    const group=filtered();
    if (!group.includes(s.index) || (s.finish && !pending(group).length)) return;
    const q=qs[s.index], a=s.answers[s.index], command=e.ctrlKey || e.metaKey;
    if (direction) {
      // Leave text cursors and native radio-group navigation to the browser.
      if (command || e.target.closest('input,textarea')) return;
      const control=get(`[data-study="${direction}"]`);
      if (!control || control.disabled) return;
      e.preventDefault();
      dispatch(direction);
      return;
    }
    if (e.key!=='Enter') {
      if (q.kind!=='choice' || a.stage!=='edit' || command) return;
      const index=Number(e.key)-1;
      if (index>=q.options.length) return;
      const radio=get(`[data-choice][value="${index}"]`);
      if (!radio || radio.disabled) return;
      e.preventDefault();
      radio.checked=true;
      radio.focus();
      choose(String(index));
      return;
    }
    if (a.stage==='done' && !command) {
      e.preventDefault();
      dispatch('next');
      get('[data-draft]')?.focus({preventScroll:true});
    } else if (a.stage==='self' && command) {
      e.preventDefault();
      dispatch('evaluate');
    } else if (a.stage==='edit' && (command || q.kind==='choice' || q.kind==='blank')) {
      e.preventDefault();
      dispatch('submit');
    }
  });
  on('change',e=>{
    const input=e.target, a=s.answers[s.index];
    if (input.matches('[data-read]')) {
      s.read[s.pass]=input.checked;
      persist();
      paint();
    } else if (input.matches('[data-filter]')) {
      if (input.dataset.filter==='key') s.keyFilter=Number(input.value);
      else s.kindFilter=input.value;
      s.index=first(filtered());
      s.finish=false;
      persist();
      paint();
    } else if (input.matches('[data-choice]') && input.checked) {
      choose(input.value);
    } else if (input.matches('[data-point]')) {
      a.checks[Number(input.dataset.point)]=input.checked;
      get('.sr-tally').textContent=a.checks.filter(Boolean).length+' / '+a.checks.length;
      persist();
    }
  });
  paint();
  return () => {
    controller.abort();
    if (timer) persist();
  };
}
