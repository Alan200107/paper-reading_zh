// Each viewer owns its DOM, keyboard shortcuts and optional playback until the dialog closes.
function mountViewer(host, work, ask, save) {
  const view = document.createElement('div');
  view.className = 'nv';
  view.tabIndex = -1;
  host.replaceChildren(view);
  const controller = new AbortController();
  const listen = (el, event, fn) => el.addEventListener(event, fn, {signal: controller.signal});
  const $v = selector => view.querySelector(selector);
  const data = work.content;
  const prior = work.progress || {};
  const commit = value => {work.progress = value; save();};
  const at = (n, max) => Number.isInteger(n) ? Math.max(0, Math.min(max, n)) : 0;
  const body = s => `<div class="nv-prose read">${md(s, work.refs)}</div>`;
  const meter = (n, total) => `<div class="nv-meter" role="progressbar" aria-label="进度" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${n}"><i style="width:${100*n/total}%"></i></div>`;
  const arrow = (next, disabled, unit) => `<button type="button" class="iconbutton nv-arrow" data-nv="${next?'next':'prev'}" aria-label="${next?'下一':'上一'}${unit}" ${disabled?'disabled':''}>${I(next?'ChevronRight':'ChevronLeft',20)}</button>`;
  const nav = (n, total, unit) => `<div class="nv-nav">${arrow(false, n===0, unit)}<span>${n+1} / ${total}</span>${arrow(true,n===total-1,unit)}</div>`;
  let act = () => {}, cleanup = () => {};
  function focusView() {
    view.focus({preventScroll:true});
  }
  function replace(html, focus = '') {
    const wasFocused = view.contains(document.activeElement);
    view.innerHTML = html;
    if (wasFocused) ($v(focus || '.nv-main') || view).focus({preventScroll:true});
    const bodyScroll = host.closest?.('.dialogBody') || host;
    bodyScroll.scrollTop = 0;
  }
  function activate(e) {
    const item = e.target.closest('[data-nv]');
    if (!item || !view.contains(item) || item.disabled || item.getAttribute('aria-disabled') === 'true') return;
    if (item.closest('.nv-prose') || e.target.closest('a, button:not([data-nv]),input,select,textarea')) return;
    if (e.target.closest('.nv-prose') && document.getSelection()?.toString()) return;
    act(item.dataset.nv, Number(item.dataset.n), item);
  }
  listen(view,'click', activate);
  listen(view,'keydown', e => {
    if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing || e.target.closest('input,select,textarea,[contenteditable],a')) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if (e.target.closest('button')) return;
      if (e.target.closest('[role=button]')) {
        e.preventDefault();
        if (!e.repeat) activate(e);
      } else if (work.type === 'cards') {
        e.preventDefault();
        if (!e.repeat) act('flip');
      }
    } else if (['cards','slides','quiz'].includes(work.type) && ['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault();
      act(e.key === 'ArrowRight' ? 'next' : 'prev');
    }
  });

  function mindmap() {
    const branches = data.branches;
    const group = (b, n) => `<div class="nv-limb nv-color-${n%6}">
      <div class="nv-branch">
        <button data-nv="branch" data-n="${n}" title="在对话中追问">${esc(b.name)}</button>
        <button data-nv="fold" data-n="${n}" aria-expanded="true" aria-label="收起分支">${I('Minus',15)}</button>
      </div>
      <div class="nv-fork">${b.items.map((s,j)=>`<div class="nv-limb"><button data-nv="leaf" data-n="${n}" data-leaf="${j}" title="在对话中追问">${esc(s)} ${I('ArrowUpRight',13)}</button></div>`).join('')}</div>
    </div>`;
    view.innerHTML = `<div class="nv-bar">
      <span class="nv-tip">${I('MousePointerClick',15)} 点击节点追问</span>
      <button class="btn" data-nv="foldAll">全部收起</button><div class="space"></div>
      <div class="nv-nav">
        <button class="iconbutton" data-nv="out" aria-label="缩小">${I('Minus',17)}</button>
        <button class="nv-zoom" data-nv="reset" title="恢复原大小">100%</button>
        <button class="iconbutton" data-nv="in" aria-label="放大">${I('Plus',17)}</button>
        <button class="iconbutton" data-nv="fit" aria-label="查看全图" title="查看全图">${I('Maximize2',16)}</button>
      </div>
    </div>
    <div class="nv-map" tabindex="0" aria-label="可滚动的思维导图">
      <div class="nv-tree"><button class="nv-root" data-nv="root" title="在对话中追问">${esc(work.title)}</button>
      <div class="nv-fork">${branches.map(group).join('')}</div></div>
    </div>`;
    const tree = $v('.nv-tree');
    const viewport = $v('.nv-map');
    const toggles = Array.from(view.querySelectorAll('[data-nv="fold"]'));
    let scale = 100;
    function zoom(next) {
      const center = (viewport.scrollTop + viewport.clientHeight/2) / viewport.scrollHeight;
      scale = Math.min(180,Math.max(25,next));
      tree.style.zoom = String(scale/100);
      $v('.nv-zoom').textContent = scale+'%';
      $v('[data-nv="in"]').disabled = scale >= 180;
      $v('[data-nv="out"]').disabled = scale <= 25;
      viewport.scrollTop = center * viewport.scrollHeight - viewport.clientHeight/2;
    }
    function centerTree() {
      viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight)/2;
      viewport.scrollLeft = 0;
    }
    // Center on the root of a tall map. Leave horizontal scroll for long labels.
    requestAnimationFrame(() => {
      if (!view.isConnected || controller.signal.aborted) return;
      // Give the user a complete branch overview on first open, keeping labels legible.
      if (tree.offsetHeight > viewport.clientHeight*1.6 && toggles.length > 3) {
        toggles.forEach((button,i)=>{if(i!==Math.floor(toggles.length/2))fold(button,true)});
      }
      const fit = Math.floor(100 * Math.min(viewport.clientWidth / tree.offsetWidth, viewport.clientHeight/tree.offsetHeight));
      zoom(Math.min(100, Math.max(70,fit)));
      centerTree();
    });
    function fold(button, hide) {
      button.parentElement.nextElementSibling.hidden = hide;
      button.setAttribute('aria-expanded', String(!hide));
      button.setAttribute('aria-label',hide?'展开分支':'收起分支');
      button.innerHTML = I(hide?'Plus':'Minus',15);
    }
    const closed = () => toggles.every(b => b.getAttribute('aria-expanded') === 'false');
    act = (action,n,target) => {
      if (action === 'fold' || action === 'foldAll') {
        if (action === 'fold') fold(target, target.getAttribute('aria-expanded') === 'true');
        else {
          const hide = !closed();
          toggles.forEach(b=>fold(b,hide));
          centerTree();
        }
        $v('[data-nv="foldAll"]').textContent = closed() ? '全部展开' : '全部收起';
      } else if (action === 'fit') {
        zoom(100);
        zoom(Math.floor(100*Math.min(viewport.clientWidth/tree.offsetWidth, viewport.clientHeight/tree.offsetHeight, 1)));
        centerTree();
      } else if (action === 'in' || action === 'out' || action === 'reset') {
        zoom(action === 'reset' ? 100 : scale + (action === 'in' ? 10 : -10));
        if (action === 'reset') centerTree();
      } else if (action === 'root') {
        ask(`请依据所选来源，梳理「${work.title}」的主要观点和相互关系。`);
      } else if (action === 'branch' || action === 'leaf') {
        const b = branches[n];
        const topic = action === 'branch' ? b.name : b.items[Number(target.dataset.leaf)];
        const parent = action === 'branch' ? work.title : b.name;
        ask(`在「${parent}」中，如何理解「${topic}」？请依据来源举例说明，并标注出处。`);
      }
    };
  }

  function flashcards() {
    const cards = data.cards, total = cards.length;
    const marks = cards.map((_,i)=>['known','again'].includes(prior.marks?.[i]) ? prior.marks[i] : 'new');
    const filters = [['all','全部'],['new','未学'],['again','再练'],['known','已掌握']];
    const group = key => cards.map((_,i)=>i).filter(i => key === 'all' || marks[i] === key);
    let filter = filters.some(([k])=>k===prior.filter) && group(prior.filter).length ? prior.filter : 'all';
    let index = group(filter).includes(prior.index) ? prior.index : group(filter)[0];
    let flipped = false, summary = false;
    function show() {
      const indices = group(filter);
      const n = indices.indexOf(index);
      const card = cards[index];
      const known = group('known').length, again = group('again').length;
      const tabs = filters.map(([key,label])=>{
        const count = group(key).length;
        return `<button data-nv="${key}" aria-pressed="${filter===key}" ${count?'':'disabled'}>${label} <span>${count}</span></button>`;
      }).join('');
      const panel = summary ?
        `<div class="nv-summary">${I('Layers',30)}<strong>${known===total?'全部掌握':'这一轮已完成'}</strong>
          <p>已掌握 ${known} 张 · 再练 ${again} 张 · 未学 ${total-known-again} 张</p>
          <button class="btn primary" data-nv="${again?'again':known<total?'new':'all'}">${again?'再练 '+again+' 张':known<total?'继续学习':'重新浏览'}${I('ArrowRight',16)}</button></div>` :
        `<section class="nv-card ${flipped?'nv-back':''} nv-main" data-nv="flip" role="button" tabindex="0" aria-label="${flipped?'查看问题':'查看答案'}">
          <div class="nv-line"><span>${I(flipped?'Lightbulb':'CircleHelp',16)} ${flipped?'答案':'问题'}</span>
          ${marks[index] === 'new'?'':`<span class="nv-mark">${marks[index]==='known'?'已掌握':'再练'}</span>`}</div>
          <div class="nv-center" aria-live="polite">${body(flipped ? card.a : card.q)}</div>
          <div class="nv-hint">${I('RefreshCw',14)} 点击或按空格键翻面</div>
        </section>
        <div class="nv-bar">
          <button class="btn nv-again" data-nv="markAgain">${I('RotateCcw',15)} 再练</button>
          ${nav(n, indices.length,'张')}
          <button class="btn primary" data-nv="markKnown">${I('Check',16)} 已掌握</button>
        </div>`;
      replace(`<div class="nv-tabs">${tabs}</div>${meter(known,total)}${panel}`);
    }
    function update() {
      flipped = false;
      commit({marks,filter,index});
      show();
    }
    act = action => {
      if (filters.some(([k])=>k===action)) {
        filter = action;
        summary = false;
        index = group(filter)[0];
        update();
        return;
      }
      if (summary) return;
      const indices = group(filter);
      const pos = indices.indexOf(index);
      if (action === 'flip') {
        flipped = !flipped;
        show();
      } else if (action === 'prev' || action === 'next') {
        const newIndex = indices[pos+(action==='next'?1:-1)];
        if (newIndex === undefined) return;
        index = newIndex;
        update();
      } else if (action === 'markAgain' || action === 'markKnown') {
        marks[index] = action === 'markKnown' ? 'known':'again';
        const remaining = group(filter);
        const next = remaining.find(i=>i>index);
        if (next === undefined) {
          if (filter === 'all' && group('new').length) index = group('new')[0];
          else {
            summary = true;
            if (!remaining.length) filter = 'all';
            index = group(filter)[0];
          }
        } else index = next;
        update();
      }
    };
    show();
  }

  function quiz() {
    const qs = data.questions, total = qs.length;
    let answers = qs.map((q,i)=>{
      const a = prior.answers?.[i];
      return Number.isInteger(a) && a>=0 && a<q.options.length ? a : null;
    });
    let index = at(prior.index,total);
    const firstBlank = answers.indexOf(null);
    if (firstBlank >= 0) index = Math.min(index, firstBlank);
    const key = n => String.fromCharCode(65+n);
    function show() {
      const score = qs.filter((q,i)=>answers[i]===q.correct).length;
      const done = answers.filter(a=>a!==null).length;
      if (index===total) {
        const missed = qs.map((q,i)=>answers[i]===q.correct ? '' :
          `<button data-nv="review" data-n="${i}" class="nv-review"><span>第 ${i+1} 题</span><span>${esc(q.q)}</span>${I('ChevronRight',16)}</button>`).join('');
        replace(`<div class="nv-summary">${I('GraduationCap',32)}<strong>${score} / ${total}</strong>
          <p>${score===total?'全部答对，做得好！':'答对 '+score+' 题，正确率 '+Math.round(100*score/total)+'%'}</p>
          <div class="nv-line"><button class="btn" data-nv="review" data-n="0">逐题回顾</button>
          <button class="btn primary" data-nv="restart">${I('RotateCcw',15)} 重新测验</button></div>
          </div>${missed ? '<h4>错题回顾</h4>'+missed : ''}`);
        return;
      }
      const q = qs[index], picked = answers[index], revealed = picked!==null;
      const choices = q.options.map((option,i)=>{
        const correct = revealed && i===q.correct;
        const wrong = picked===i && !correct;
        return `<div class="nv-choice ${correct?'nv-correct':wrong?'nv-wrong':''}" role="button" tabindex="${revealed?-1:0}" aria-disabled="${revealed}" data-nv="choice" data-n="${i}">
          <b>${key(i)}</b>${body(option)}${correct?I('CheckCircle2',19):wrong?I('CircleX',19):''}
        </div>`;
      }).join('');
      const rationale = revealed ? `<div class="nv-explain ${picked===q.correct?'nv-correct':'nv-wrong'}" aria-live="polite"><strong>
        ${picked===q.correct?'回答正确':'正确答案是 '+key(q.correct)}</strong>${body(q.why)}</div>` : '';
      replace(`<div class="nv-bar"><b>第 ${index+1} / ${total} 题</b><span class="nv-tip">已答 ${done} 题 · 答对 ${score} 题</span></div>
        ${meter(done,total)}<div class="nv-question">${body(q.q)}</div>
        <div class="nv-choices">${choices}</div>${rationale}
        <div class="nv-bar">
        <button class="btn" data-nv="prev" ${index===0?'disabled':''}>${I('ChevronLeft',16)} 上一题</button>
        ${done===total && index<total-1?'<button class="btn" data-nv="result">查看成绩</button>':''}
        <button class="btn primary" data-nv="next" ${revealed?'':'disabled'}>${index===total-1?'查看成绩':'下一题'}${I('ChevronRight',16)}</button>
        </div>`);
    }
    act = (action,n) => {
      if (action === 'choice' && answers[index]===null) answers[index] = n;
      else if (action === 'next' && index<total && answers[index]!==null) index++;
      else if (action === 'prev' && index>0) index--;
      else if (action === 'review') index = n;
      else if (action === 'result' && answers.every(a=>a!==null)) index=total;
      else if (action === 'restart') {index=0;answers.fill(null);}
      else return;
      commit({answers,index});
      show();
      if (action === 'choice') $v('.nv-explain')?.scrollIntoView({block:'nearest'});
    };
    show();
  }

  function slides() {
    const slides = data.slides, total = slides.length;
    let index = at(prior.index,total-1);
    const number = n => String(n).padStart(2,'0');
    function show() {
      const slide = slides[index];
      const points = slide.points.map((s,n)=>`<div class="nv-point"><span>${number(n+1)}</span>${body(s)}</div>`).join('');
      replace(`<article class="nv-slide nv-color-${[0,1,3,2][index%4]}" aria-live="polite">
        <div class="nv-slide-top">${I('Presentation',17)} <span>${esc(work.title)}</span><b>${number(index+1)} / ${number(total)}</b></div>
        <div class="nv-slide-title">${body(slide.title)}</div>
        <div class="nv-points">${points}</div>
        </article>
        <div class="nv-bar"><span class="nv-tip">${I('Keyboard',17)} 左右方向键翻页</span>
        <input class="nv-track" aria-label="跳转到第几页" type="range" min="1" max="${total}" value="${index+1}" ${total===1?'disabled':''}>
        ${nav(index,total,'页')}</div>`);
    }
    act = (action,n) => {
      const target = action==='next'?index+1:action==='prev'?index-1:n;
      if (target<0 || target>=total || target===index) return;
      index = target;
      commit({index});
      show();
    };
    listen(view,'change',e=>{if (e.target.matches('.nv-track')) act('jump',Number(e.target.value)-1);});
    show();
  }

  function audio() {
    const synth = window.speechSynthesis;
    const plain = data.body.replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\n]*\)/g,'$1')
      .replace(/\[\d+(?:\s*[,，]\s*\d+)*\]/g,'')
      .replace(/^[\s#>*-]+/gm,'').replace(/[*\x60_]/g,'').trim();
    const segments = [];
    let part = '';
    for (const c of plain) {
      part+=c;
      if (part.length>=180 || /[。！？!?\n]/.test(c) || (part.length>80 && /[，,；; ]/.test(c))) {
        if (part.trim()) segments.push(part.trim());
        part = '';
      }
    }
    if (part.trim()) segments.push(part.trim());
    const available = synth && window.SpeechSynthesisUtterance && segments.length;
    const controls = `<div class="nv-player">
      <div class="nv-line">
        <button class="btn primary" data-nv="speak" disabled>${I('Play',16)} 播放</button>
        <button class="iconbutton" data-nv="stop" disabled title="停止" aria-label="停止">${I('Square',16)}</button>
        <div class="space"></div>
        <select class="nv-voice" aria-label="本机语音"></select>
        <select class="nv-rate" aria-label="播放速度">${[0.8,1,1.25,1.5,2].map(n=>`<option value="${n}" ${n===1?'selected':''}>${n}×</option>`).join('')}</select>
      </div>
      <div class="nv-line"><input class="nv-track" aria-label="跳转至朗读段落" type="range" min="0" max="${Math.max(0,segments.length-1)}" value="0" ${segments.length<=1?'disabled':''}>
      <span class="nv-count">1 / ${segments.length}</span></div>
      <div class="nv-caption" role="status">正在查找本机语音…</div>
    </div>`;
    view.innerHTML = (available ? controls : '<p class="nv-tip">当前浏览器无法朗读，请阅读下方文稿。</p>')+
      `<div class="nv-script"><h4>朗读文稿</h4>${body(data.body)}</div>`;
    if (!available) return;
    const button = $v('[data-nv="speak"]'), stop = $v('[data-nv="stop"]');
    const voice = $v('.nv-voice'), rate = $v('.nv-rate'), track = $v('.nv-track');
    const caption = $v('.nv-caption');
    const lang = /[\u3400-\u9fff]/.test(plain) ? 'zh' : 'en';
    let voices = [], current = null, state = 'idle', n = 0;
    function update() {
      const playing = state === 'playing';
      button.innerHTML = playing ? I('Pause',16)+' 暂停' : I('Play',16)+(state==='paused'?' 继续':state==='end'?' 重播':' 播放');
      button.disabled = !voices[Number(voice.value)] || voice.value === '';
      stop.disabled = state === 'idle' && !n;
      track.value = n;
      $v('.nv-count').textContent = (n+1)+' / '+segments.length;
      caption.textContent = state==='end' ? '朗读完毕' : state==='idle'&&!n ? '使用设备上的语音朗读文稿' : segments[n];
    }
    function load() {
      if (current) return;
      const selected = voices[Number(voice.value)]?.voiceURI;
      const rank = v => v.lang.toLowerCase().startsWith(lang) ? (v.default ? 0 : 1) : 2;
      voices = synth.getVoices().filter(v=>v.localService===true).sort((a,b)=>rank(a)-rank(b));
      const match = voices.findIndex(v=>v.voiceURI===selected);
      voice.replaceChildren(...voices.map((v,i)=>new Option(v.name+' · '+v.lang,String(i))));
      voice.disabled = rate.disabled = !voices.length;
      if (match>=0) voice.value = String(match);
      if (!voices.length) voice.append(new Option('无本机语音',''));
      update();
      if (!voices.length) caption.textContent = '未找到本机语音。请在系统设置中安装语音，或直接阅读文稿。';
      else if (rank(voices[0])===2) caption.textContent = '未找到匹配文稿语言的本机语音，请先选择合适的声音。';
    }
    function stopCurrent() {
      if (current) {
        current.onend = current.onerror = null;
        current = null;
        synth.cancel();
      }
      state = 'idle';
    }
    function start() {
      if (!view.isConnected || controller.signal.aborted) return;
      const v = voices[Number(voice.value)];
      if (!v?.localService || !segments[n]) return;
      if (synth.speaking && !current) {
        toast('浏览器正在朗读其他内容，请稍后再试。');
        return;
      }
      const utterance = new SpeechSynthesisUtterance(segments[n]);
      current = utterance;
      utterance.lang = v.lang;
      utterance.voice = v;
      utterance.rate = Number(rate.value);
      utterance.onend = () => {
        if (current !== utterance) return;
        current = null;
        if (n>=segments.length-1) state='end';
        else {
          n++;
          if (state==='playing') {
            // Allow the browser to finish updating its speech queue.
            setTimeout(()=>{if (state==='playing' && !current) start();}, 30);
          }
        }
        update();
      };
      utterance.onerror = () => {
        if (current !== utterance) return;
        current = null;
        state = 'idle';
        update();
        caption.textContent = '朗读未能继续。请尝试切换本机语音。';
      };
      state='playing';
      update();
      try {
        if (synth.paused) synth.resume();
        synth.speak(utterance);
      } catch {utterance.onerror();}
    }
    act = action => {
      if (action==='stop') {stopCurrent();n=0;update();}
      else if (action==='speak') {
        if (state==='playing') {
          state='paused';
          if (current) synth.pause();
          update();
        } else if (state==='paused' && current) {
          state='playing';
          synth.resume();
          update();
        } else {
          if (state==='end') n=0;
          start();
        }
      }
    };
    listen(view,'change',e=>{
      if (![voice,rate,track].includes(e.target)) return;
      const playing = state==='playing';
      stopCurrent();
      n = at(Number(track.value),segments.length-1);
      update();
      if (playing) start();
    });
    listen(synth,'voiceschanged',load);
    load();
    cleanup = stopCurrent;
  }

  switch (work.type) {
    case 'map': mindmap(); break;
    case 'cards': flashcards(); break;
    case 'quiz': quiz(); break;
    case 'slides': slides(); break;
    case 'audio': audio(); break;
  }
  if (['cards','quiz','slides'].includes(work.type)) {
    requestAnimationFrame(()=>{if (view.isConnected && !controller.signal.aborted) focusView();});
  }
  return () => {controller.abort(); cleanup();};
}

