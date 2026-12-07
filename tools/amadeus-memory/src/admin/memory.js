(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const content = $('content'), filters = $('filters'), status = $('status'), detail = $('detail');
  const titles = { tsp: 'TSP List', short: 'Short Memory', task: 'Task Memory' };
  const descriptions = {
    tsp: '原子经历 · 按分配顺序浏览，事件时间以记录 Metadata 为准。',
    short: '当前近期记忆索引 · 实时展开来源，显示尚待整理的经历。',
    task: '任务级劳动摘要 · 按需追溯构成任务的原始 TSP。',
  };
  let page = 'tsp', view = 'project', stack = [null], nextCursor = null;
  let criteria = {}, request = 0, detailRequest = 0;
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }
  function btn(text, onClick, className) {
    const node = el('button', text, className);
    node.type = 'button'; node.addEventListener('click', onClick); return node;
  }
  function report(text, error = false) { status.textContent = text; status.dataset.error = String(error); }
  async function call(path, args) {
    const response = await fetch('/memory/' + path, {
      method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(args),
      cache:'no-store', signal:AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json();
  }
  function origin(record) {
    return [record.project ?? '未知项目', record.source ?? '未知来源', record.timestamp ?? '未知事件时间', 'Turn ' + record.turn].join(' · ');
  }
  function turnCard(record, preview = true) {
    const card = el('article', undefined, 'record'), head = el('div', undefined, 'record-head');
    head.append(el('span', record.turnId, 'record-id'), btn('查看', () => showDetail('tsp', record.turnId)));
    card.append(head, el('div', origin(record), 'meta'), el('div',record.summary, 'summary' + (preview ? ' preview' : '')));
    return card;
  }
  function taskCard(record) {
    const card = el('article', undefined, 'record'), head = el('div', undefined, 'record-head');
    head.append(el('span',record.taskId,'record-id'),btn('查看来源',()=>showDetail('task',record.taskId)));
    card.append(head,el('div',record.sources.length+' 条来源 TSP'+(record.needsRefresh?' · 需要核对':'') ,'meta'),el('div',record.summary,'summary preview'));
    return card;
  }
  function section(title, subtitle) {
    const header = el('div',undefined,'section-heading');
    header.append(el('h2',title),el('span',subtitle,'muted')); content.append(header);
  }
  function empty(text) { content.append(el('div',text,'empty')); }
  async function showDetail(type,id) {
    const seq = ++detailRequest;
    $('detail-title').textContent = type === 'task' ? 'Task Summary' : 'TSP';
    $('detail-body').replaceChildren(el('p','读取中…','muted'));
    if (!detail.open) detail.showModal();
    try {
      const result = type === 'tsp' ? (await call('tsp/get',{turnId:id})).records[0] : await call('task/get',{taskId:id});
      if (seq !== detailRequest || !detail.open) return;
      if (!result) throw new Error('记录不存在');
      const body = $('detail-body');
      body.replaceChildren(el('div',id,'record-id'));
      if (type === 'tsp') body.append(el('div',origin(result),'meta'),el('div','Session: '+result.sessionId,'meta'));
      body.append(el('pre',result.summary),btn('复制 JSON',async e=>{
        const button = e.currentTarget;
        try { await navigator.clipboard.writeText(JSON.stringify(result,null,2)); button.textContent='已复制'; }
        catch { report('复制失败，请手动选择文本。',true); }
      }));
      if(type==='task') {
        body.append(el('h2','来源 TSP'));
        result.sources.forEach(id => body.append(btn(id,()=>showDetail('tsp',id),'ref')));
        body.append(btn('返回 Task 列表',()=>detail.close()));
      }
    } catch(e) { if(seq===detailRequest && detail.open) $('detail-body').replaceChildren(el('p','读取失败：'+e.message)); }
  }
  $('close-detail').addEventListener('click',()=>detail.close());
  detail.addEventListener('close',()=>{ detailRequest++; });
  function resetPage() { stack=[null]; nextCursor=null; }
  function renderFilters() {
    filters.replaceChildren();
    if(page==='tsp') {
      const fields = [['project','项目'],['source','来源'],['sessionId','Session ID'],['from','起始日期（UTC）'],['to','截止日期（UTC，不含）']];
      const inputs = new Map();
      for(const [key,label] of fields) {
        const field=el('label',label), input=el('input');
        input.type=key==='from'||key==='to'?'date':'text'; input.value=criteria[key]??'';
        field.append(input); filters.append(field); inputs.set(key,input);
      }
      function apply() {
        criteria=Object.fromEntries([...inputs].map(([k,v])=>[k,v.value.trim()]).filter(([,v])=>v));
        if(criteria.from&&criteria.to&&criteria.from>=criteria.to){report('起始日期必须早于截止日期。',true);return;}
        resetPage(); load();
      }
      filters.append(btn('筛选',apply),btn('清除',()=>{criteria={};resetPage();renderFilters();load();}));
      for(const input of inputs.values()) input.addEventListener('keydown',e=>{if(e.key==='Enter')apply();});
    } else if(page==='short') {
      const label=el('label','显示方式'), select=el('select');
      for(const [value,name] of [['project','按项目'],['time','按时间'],['index','原始索引']]) {
        const option=el('option',name);option.value=value;select.append(option);
      }
      select.value=view;select.addEventListener('change',()=>{view=select.value;load();});
      label.append(select);filters.append(label);
    }
  }
  async function load() {
    const seq=++request, active=page;
    content.replaceChildren(); nextCursor=null; $('pagination').hidden=true; report('读取中…');
    try {
      const cursor=stack.at(-1);
      if(active==='tsp') {
        const args={...criteria,limit:10};
        for(const k of ['from','to']) if(args[k])args[k]+='T00:00:00Z';
        if(cursor)args.beforeTurnId=cursor;
        const data=await call('tsp/list',args); if(seq!==request)return;
        data.records.forEach(r=>content.append(turnCard(r)));
        if(!data.records.length)empty('没有符合条件的 TSP。');
        nextCursor=data.nextBeforeTurnId;
        report('本页 '+data.records.length+' 条记录');
      } else if(active==='task') {
        const data=await call('task/list',{limit:10,...(cursor?{afterTaskId:cursor}:{})});if(seq!==request)return;
        data.records.forEach(r=>content.append(taskCard(r)));
        if(!data.records.length)empty('尚无 Task Summary。');
        nextCursor=data.nextAfterTaskId; report('本页 '+data.records.length+' 个任务 · UUID 顺序');
      } else {
        const data=await call('short/get',{view,pendingLimit:20});if(seq!==request)return;
        report('Revision '+data.revision+' · '+data.entries.length+' 个引用 · '+data.needsRefreshTaskIds.length+' 个任务需要核对');
        section('当前索引','已处理至 '+(data.throughTurnId??'尚未整理'));
        if(data.document!==undefined) content.append(el('pre',data.document));
        else content.append(el('pre',JSON.stringify({revision:data.revision,throughTurnId:data.throughTurnId,entries:data.entries},null,2)));
        if(data.entries.length) {
          section('展开来源',data.entries.length+' 个引用');
          for(const ref of data.entries)content.append(btn(ref.type+' · '+ref.id,()=>showDetail(ref.type,ref.id),'ref'));
        }
        if(data.needsRefreshTaskIds.length) {
          section('需要核对的任务','来源正文已修订或历史摘要未核对');
          for(const id of data.needsRefreshTaskIds)content.append(btn(id,()=>showDetail('task',id),'ref'));
        }
        section('待整理经历',data.pending.more?'还有更多待整理记录':'当前批次');
        data.pending.records.forEach(r=>content.append(turnCard(r)));
        if(!data.pending.records.length)empty('当前没有待整理的新增 TSP。');
      }
      if(active!=='short') {
        $('pagination').hidden=false;$('prev').disabled=stack.length===1;$('next').disabled=!nextCursor;
        $('page-number').textContent='第 '+stack.length+' 页';
      }
    } catch(e) { if(seq===request)report('读取失败：'+e.message,true); }
  }
  function navigate(next) {
    page=next;resetPage();
    document.querySelectorAll('[data-page]').forEach(b=>{if(b.dataset.page===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    $('title').textContent=titles[page];$('description').textContent=descriptions[page];renderFilters();load();
  }
  document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.page)));
  $('refresh').addEventListener('click',()=>{resetPage();load();});
  $('prev').addEventListener('click',()=>{if(stack.length>1){stack.pop();load();}});
  $('next').addEventListener('click',()=>{if(nextCursor){stack.push(nextCursor);load();}});
  navigate('tsp');
})();
