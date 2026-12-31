// Browser-only retrieval. The source itself is never normalized, so references keep
// exact UTF-16 offsets for substring(), search highlights and saved citations.
(() => {
  'use strict';
  const aliases = [
    ['缩放点积','scaled dot product'], ['缩放','scaling factor','scale the dot products'],
    ['点积','dot product'], ['平方根','√dk','√d_k','variance dk','scaling factor'],
    ['方差','variance'], ['梯度消失','vanishing gradient','small gradients'],
    ['多头','multi head','multiple heads','parallel attention','single head'],
    ['头数','number of heads','single head','too many heads'], ['投影','projection'],
    ['自注意力','self attention'], ['注意力','attention'], ['加性注意力','additive attention'],
    ['掩码','遮蔽','masking','masked','illegal connections'], ['编码器','encoder'],
    ['解码器','decoder'], ['前馈','feed forward'], ['残差','residual connection'],
    ['归一化','normalization','layernorm'], ['位置编码','positional encoding','positional embedding'],
    ['相对位置','relative position'], ['绝对位置','absolute position'],
    ['时间混淆','temporal confusion','temporal order','positional difference'],
    ['正弦','sinusoid','sin('], ['上下文碎片','上下文割裂','context fragmentation'],
    ['碎片化','fragmentation'], ['片段级','段级','跨段','跨片段','segment level'],
    ['片段','segment'], ['循环','recurrence','recurrent'], ['递归','recurrence'],
    ['复用','重用','reuse','reusing'], ['记忆','memory','extended context'],
    ['缓存','cached','cache'], ['隐藏状态','隐状态','hidden state'],
    ['停止梯度','梯度截断','stop gradient','backpropagation'],
    ['长程依赖','长期依赖','长距离依赖','long term dependenc','longer term dependenc'],
    ['有效上下文','effective context length','recl'], ['消融','ablation'],
    ['评估速度','推理速度','加速','倍速','evaluation speed','slowdown','per token time','speedup'],
    ['困惑度','perplexity','ppl'], ['机器翻译','machine translation'],
    ['复杂度','complexity'], ['每层','per layer'], ['路径长度','path length'],
    ['并行','parallel'], ['学习率','learning rate','warmup'], ['优化器','optimizer'],
    ['训练','training'], ['参数','parameter'], ['实验','experiment'], ['局限','limitation'],
    ['架构','architecture'], ['动机','motivation','introduction'], ['摘要','abstract'],
    ['结论','conclusions','conclusion'], ['结果','results'], ['附录','appendix']
  ];
  const normalize = s => s.toLowerCase().replace(/[-‐‑–—\s]/g,' ');
  const stop = new Set('which why how what this that where when who can on of are was do does in from is to and or the at be would did for give about with using 这个 这些 从中 根据 资料 问题 简要 分析 解释 为什么 什么 如何 概括 总结 论文 内容 一下 一份 提供 要点 生成'.split(' '));
  function termsFor(question) {
    const q = normalize(String(question || '').slice(0,2000));
    const terms = new Map();
    function add(term,weight) {
      if (!term || stop.has(term) || terms.size>=120) return;
      terms.set(term,Math.max(terms.get(term)||0,weight));
    }
    for (const group of aliases) {
      if (group.some(word=>q.includes(word))) {
        for (const word of group) add(word,word.length>9 ? 2.2 : 1.2);
      }
    }
    for (const match of q.matchAll(/(?:table|表|图|figure|第) *(\d+(?:\.\d+)*)(?: *页)?/g)) {
      const label=match[0];
      const num=match[1];
      if (label.includes('页')) add('【第 '+num+' 页】',8);
      else if (/^表|^table/.test(label)) add('table '+num+':',7);
      else if (/^图|^figure/.test(label)) add('figure '+num+':',7);
      else add(num+' ',5);
    }
    const tokens=q.match(/[a-zà-öø-ÿα-ω0-9_√]+(?:[.,]\d+)*|[\p{Script=Han}]+/gu)||[];
    for (const token of tokens) {
      if(stop.has(token)) continue;
      if(/\p{Script=Han}/u.test(token)) {
        add(token,token.length>2?3:1.8);
        for(let i=0;i<token.length-1;i++) add(token.slice(i,i+2),1);
      } else if(token.length>1) {
        add(token,token==='transformer'||token==='attention'?0.6:2);
        if(/^(√?d_?k|sqrt)$/.test(token)) {
          add('√d_k',4); add('scaled dot product',2.5); add('variance dk',3);
        }
        if(/^\d{4,}$/.test(token)) add(token.replace(/\B(?=(\d{3})+(?!\d))/g,','),3);
      }
    }
    return [...terms].map(([word,weight])=>({word,weight,docs:0}));
  }

  function safeEnd(s,end) {
    return end>0 && /[\uD800-\uDBFF]/.test(s[end-1]) ? end-1 : end;
  }
  function chunks(source) {
    const s=source.text;
    const result=[];
    let inReferences=false;
    function split(start,end,page) {
      let pos=start;
      while (pos<end) {
        let next=end;
        if (end-pos>1090) {
          const near=s.slice(pos+560,pos+1040);
          const stops=[...near.matchAll(/[。！？]|[.!?](?=\s)|\n/g)];
          const best=stops.sort((a,b)=>Math.abs(a.index-340)-Math.abs(b.index-340))[0];
          next=safeEnd(s,pos+(best?561+best.index:900));
        }
        const text=s.slice(pos,next);
        const norm=normalize(text);
        const references=inReferences;
        if (/^\s*(?:\d+\s+)?(?:References|Bibliography|参考文献)\s*$/im.test(text)) inReferences=true;
        if(text.trim()) result.push({id:source.id,page,start:pos,text,norm,references});
        pos=next;
      }
    }
    let page=1,start=0;
    for(const match of s.matchAll(/^【第\s*(\d+)\s*页】/gm)) {
      if(match.index>start)split(start,match.index,page);
      start=match.index;
      page=Number(match[1])||1;
    }
    split(start,s.length,page);
    return result;
  }

  // Rank rare query terms more highly, with diminishing returns for repetitions.
  // At equal relevance sample progressively finer intervals throughout a document.
  function rank(groups,terms,question) {
    const all=groups.flat();
    const focusPages=new Set([...String(question||'').matchAll(/(?:第\s*(\d+)\s*页|\b(?:page|p\.)\s*(\d+))/gi)].map(m=>Number(m[1]||m[2])));
    for (const row of all) {
      row.hits=[];
      for(const term of terms) {
        const offset=row.norm.indexOf(term.word);
        if(offset<0) continue;
        term.docs++;
        let count=1,at=offset;
        while(count<4 && (at=row.norm.indexOf(term.word,at+term.word.length))>=0) count++;
        row.hits.push({term,offset,count});
      }
    }
    for (const rows of groups) {
      let order=0;
      function spread(lo,hi,depth) {
        if(hi<lo)return;
        const mid=(lo+hi)>>1;
        rows[mid].position=depth+order++/(rows.length+1);
        spread(lo,mid-1,depth+1);
        spread(mid+1,hi,depth+1);
      }
      spread(0,rows.length-1,1);
      rows[0].position=0;
      for (const row of rows) {
        let best=0; row.focus=0; row.score=0;
        for (const {term,offset,count} of row.hits) {
          const value=term.weight*Math.log(1+all.length/term.docs)*(1+0.36*Math.log(count));
          row.score+=value;
          if(value>best) {best=value;row.focus=offset}
        }
        if(row.references) { row.score*=0.45; row.position+=20; }
        if (focusPages.has(row.page))row.score+=100;
        if(/(?:^|\n)(?:\d+\.?\s*)?(?:abstract|conclusions?|摘要|结论)\s*(?:\n|$)/i.test(row.text)) row.position-=4;
      }
      rows.sort((a,b)=>b.score-a.score||a.position-b.position||a.start-b.start);
    }
  }

  window.selectPassages=function selectPassages(sources,question,budget=14000) {
    let left=Math.max(0,Math.floor(Number(budget)||0));
    if(!left) return [];
    const groups=sources.filter(s=>typeof s.text==='string'&&s.text.trim()).map(chunks);
    const total=groups.reduce((sum,g)=>sum+g.reduce((n,c)=>n+c.text.length,0),0);
    if(total<=left) return groups.flatMap(rows=>rows.map(({id,page,start,text})=>({id,page,start,text})));
    rank(groups,termsFor(question),question);
    const chosen=groups.map(()=>[]);
    function take(row,index,limit) {
      const n=Math.min(row.text.length,limit);
      let from=Math.min(row.text.length-n,Math.max(0,(row.focus||0)-Math.floor(n/3)));
      from=safeEnd(row.text,from);
      const text=row.text.slice(from,safeEnd(row.text,from+n));
      if(!text.trim())return;
      left-=text.length;
      chosen[index].push({id:row.id,page:row.page,start:row.start+from,text});
    }
    // Guarantee one relevant passage from each selected source before allocating
    // the remaining space by relevance. Small budgets crop around the best hit.
    const pool=[];
    for (let i=0;i<groups.length;i++) {
      const rows=groups[i];
      if(left)take(rows[0],i,Math.ceil(left/(groups.length-i)));
      for(let j=1;j<rows.length;j++)pool.push({row:rows[j],index:i,order:j});
    }
    pool.sort((a,b)=>b.row.score-a.row.score||a.order-b.order||a.index-b.index);
    for (const {row,index} of pool) {
      if(left<=0)break;
      if(left<140&&row.text.length>left)continue;
      take(row,index,left);
    }
    return chosen.flatMap(rows=>rows.sort((a,b)=>a.start-b.start));
  };
})();
