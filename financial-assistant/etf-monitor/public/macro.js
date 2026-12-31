(() => {
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const amount=v=>v==null?'—':Math.abs(v)>=1e8?(v/1e8).toFixed(2)+'亿':(v/1e4).toFixed(1)+'万';
  const ratio=v=>v==null?'—':v.toFixed(2)+'×';
  const num=v=>v==null?'—':Number(v).toLocaleString('zh-CN',{maximumFractionDigits:2});
  let active=false,period='day',state=null,loading=false,lastLoad=0,selection=null,requestVersion=0;
  const ranges={day:'120',month:'36'};
  function chart(index) {
    const limit=$('macro-range').value,bars=limit==='all'?index.bars:index.bars.slice(-Number(limit));
    if(!bars.length)return '<div class="macro-empty">指数行情尚未获取。点击“更新指数行情”重试；已保存的 ETF 事件仍然保留。</div>';
    const w=680,left=57,right=19,top=34,bottom=244,volTop=280,volBottom=345,plot=w-left-right,step=plot/bars.length;
    let min=Math.min(...bars.map(x=>x.low)),max=Math.max(...bars.map(x=>x.high));
    const pad=(max-min||max*0.02)*0.14;min-=pad;max+=pad;
    const x=i=>left+(i+.5)*step,y=p=>top+(max-p)/(max-min)*(bottom-top);
    const maxVol=Math.max(1,...bars.map(x=>x.volume));
    const markers=new Map(index.markers.map(x=>[x.date,x]));
    const visible=index.markers.filter(m=>bars.some(b=>b.date===m.date));
    const metric=$('macro-metric').value,metricName=metric==='volume'?'成交量':'成交额',unit=metric==='volume'?'手':'元';
    const maxAmount=Math.max(1,...visible.map(m=>m[metric]));
    let svg=`<svg viewBox="0 0 680 455" class="index-chart" role="img" aria-label="${esc(index.name)}${period==='day'?'日':'月'}K线和成交量，${bars[0].date}至${bars.at(-1).date}，${visible.length}个周期有放量记录"><title>${esc(index.name)}：红色气泡按ETF异动${metricName}缩放，引线连接指数收盘；中栏指数成交量，底栏ETF异动${metricName}，独立刻度</title>`;
    for(let i=0;i<5;i++) {
      const yy=top+i*(bottom-top)/4,p=max-i*(max-min)/4;
      svg+=`<line x1="${left}" y1="${yy}" x2="${w-right}" y2="${yy}" stroke="#2b3b50" stroke-dasharray="3 4"/><text x="${left-9}" y="${yy+4}" text-anchor="end" class="axis-label">${Math.round(p)}</text>`;
    }
    svg+=`<text x="${left}" y="16" class="axis-label">指数点位</text><text x="${left}" y="268" class="axis-label">指数成交量 / 手　最大 ${amount(maxVol)}</text>`;
    const line=bars.map((b,i)=>`${x(i)},${y(b.close)}`).join(' ');
    svg+=`<polyline points="${line}" fill="none" stroke="#9eafa8" stroke-width="1" opacity=".5"/>`;
    bars.forEach((b,i)=>{
      const xx=x(i),color=b.close>=b.open?'#cf5963':'#378b78',bw=Math.max(.8,Math.min(10,step*.62));
      svg+=`<g><title>${b.date}　开 ${b.open} / 高 ${b.high} / 低 ${b.low} / 收 ${b.close}；指数成交量 ${num(b.volume)}手</title><line x1="${xx}" y1="${y(b.high)}" x2="${xx}" y2="${y(b.low)}" stroke="${color}"/><rect x="${xx-bw/2}" y="${Math.min(y(b.open),y(b.close))}" width="${bw}" height="${Math.max(1,Math.abs(y(b.close)-y(b.open)))}" fill="${color}"/><rect x="${xx-bw/2}" y="${volBottom-b.volume/maxVol*(volBottom-volTop)}" width="${bw}" height="${Math.max(.4,b.volume/maxVol*(volBottom-volTop))}" fill="${color}" opacity=".55"/></g>`;
    });
    const tickIndexes=[...new Set([0,...Array.from({length:4},(_,i)=>Math.round((i+1)*(bars.length-1)/5)),bars.length-1])];
    tickIndexes.forEach(i=>{svg+=`<text x="${x(i)}" y="443" text-anchor="${i===0?'start':i===bars.length-1?'end':'middle'}" class="axis-label">${bars[i].date}</text>`;});
    if($('macro-overlay').checked) {
      svg+=`<text x="${left}" y="369" class="axis-label">ETF异动${metricName} / ${unit}　${visible.length?'最大 '+amount(maxAmount):'暂无已保存记录'}</text><line x1="${left}" y1="423" x2="${w-right}" y2="423" stroke="#2b3b50"/>`;
      bars.forEach((b,i)=>{const m=markers.get(b.date);if(!m)return;const h=m[metric]/maxAmount*42,bw=Math.max(3,Math.min(12,step*.65));svg+=`<rect x="${x(i)-bw/2}" y="${423-h}" width="${bw}" height="${Math.max(.5,h)}" fill="#d64960" opacity=".7"><title>${m.date} ETF异动${metricName} ${amount(m[metric])}${unit}；只含保存的异常区间</title></rect>`;});
    }
    const placed=[];
    if($('macro-overlay').checked)bars.forEach((b,i)=>{
      const m=markers.get(b.date);if(!m)return;
      const xx=x(i),anchorY=y(b.close),radius=6+Math.sqrt(m[metric]/maxAmount)*12;
      let yy=anchorY;
      // Separate neighboring bubbles; the small anchor and stem retain the true close position.
      for(let attempts=0;attempts<placed.length+1;attempts++) {
        const overlap=placed.find(p=>Math.abs(p.x-xx)<p.r+radius+5&&Math.abs(p.y-yy)<p.r+radius+5);
        if(!overlap)break;
        yy=overlap.y-overlap.r-radius-7;
      }
      if(yy<top+radius)yy=top+radius;
      placed.push({x:xx,y:yy,r:radius});
      const selected=selection?.code===index.code&&selection?.date===m.date;
      svg+=`<g class="macro-marker ${selected?'selected-marker':''}" data-index="${index.code}" data-date="${m.date}" role="button" tabindex="0" aria-label="${esc(index.name)} ${m.date}，${m.count}条放量，区间${metricName}${amount(m[metric])}${unit}，查看明细"><title>${m.date} · ${m.count}条 / ${m.codes.length}只 ETF\n异动5分钟成交额 ${amount(m.amount)}元 / 成交量 ${amount(m.volume)}手${m.missingVolumes?'（部分缺失）':''}\n最大放量倍数 ${ratio(m.maxRatio)}\n点击查看记录；引线连接指数收盘 ${b.close}</title><line x1="${xx}" y1="${yy+radius}" x2="${xx}" y2="423" stroke="#da4257" stroke-dasharray="3 4" opacity=".4"/><circle cx="${xx}" cy="${anchorY}" r="2.4" fill="#a9283e"/><circle cx="${xx}" cy="${yy}" r="${radius+4}" fill="#db3650" opacity=".08"/><circle cx="${xx}" cy="${yy}" r="${radius}" fill="#dc3a52" fill-opacity=".78" stroke="${selected?'#6c1628':'#fff'}" stroke-width="${selected?3:2}"/><text x="${xx}" y="${yy+3.5}" fill="white" font-size="9" text-anchor="middle" pointer-events="none">${m.count}</text></g>`;
    });
    svg+='</svg>';
    const latest=visible.at(-1),counts=visible.reduce((n,m)=>n+m.count,0),total=visible.reduce((n,m)=>n+m.amount,0);
    return svg+`<div class="macro-chart-footer"><span>${counts} 条已记录放量 · 区间成交额 <b>${amount(total)}元</b></span>${latest?`<button class="marker-shortcut" data-index="${index.code}" data-date="${latest.date}">最近 ${latest.date} ↗</button>`:'<span>此范围暂无已保存放量记录</span>'}</div>`+(visible.length?`<div class="macro-date-strip" aria-label="${index.name}放量日期">${visible.map(m=>`<button data-index="${index.code}" data-date="${m.date}">${m.date} <b>${m.count}条</b></button>`).join('')}</div>`:'');
  }
  function render() {
    if(!state)return;
    const coverage=state.eventCoverage;
    const metricName=$('macro-metric').value==='volume'?'成交量':'成交额';
    $('macro-scale-label').textContent=`红色气泡：已记录放量，大小对应异动区间${metricName}`;
    $('macro-coverage').textContent=`ETF 记录覆盖：${coverage.first?.slice(0,10)||'暂无'} 至 ${coverage.last?.slice(0,10)||'暂无'} · ${coverage.count}条个券事件（历史图不回填虚构信号）。气泡中的数字表示记录条数；各图气泡按本图可见${metricName}缩放。`;
    $('macro-status').textContent=state.busy?'指数同步中 · 暂时展示已保存数据':state.job?.status==='failed'?'指数同步失败 · 保留已有历史':state.job?.status==='partial'?'部分指数待重试':state.job?`最近采集 ${new Date(state.job.finished_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}`:'等待首次采集';
    $('indexes').disabled=state.busy;
    $('macro-charts').innerHTML=state.indexes.map(index=>{
      const last=index.bars.at(-1),prev=index.bars.at(-2),change=last&&prev?(last.close/prev.close-1)*100:null;
      const pending=index.unplaced.reduce((n,x)=>n+x.count,0);
      const clock=new Date(state.now).toLocaleTimeString('en-GB',{timeZone:'Asia/Shanghai',hour12:false});
      const forming=last&&(period==='month'&&last.date===index.today.slice(0,7)||period==='day'&&last.asOf===index.today&&clock<'15:00:00');
      return `<article class="macro-card"><div class="macro-card-heading"><div class="index-identity"><span class="index-symbol">${index.short}</span><div><h3>${index.name}</h3><small>${index.code} · ${index.pool.length}只 ETF 观测池</small></div></div><div class="index-price"><strong>${last?num(last.close):'—'}</strong><span class="${change>=0?'up':'down'}">${change==null?'—':(change>=0?'+':'')+change.toFixed(2)+'%'} <small>较上${period==='day'?'日':'月'}</small></span></div></div><p class="macro-index-note">${esc(index.note)}</p><p class="macro-asof">指数截至 ${index.latestDate||'暂无'}${forming?' · 当前周期尚未结束':''}${pending?` · ${pending}条事件等待匹配指数K线`:''}</p>${chart(index)}</article>`;
    }).join('');
    if(selection)renderDetail();
  }
  function renderDetail() {
    const index=state.indexes.find(x=>x.code===selection.code),marker=index?.markers.find(x=>x.date===selection.date);
    if(!marker){selection=null;$('macro-detail-body').innerHTML='<p class="empty">当前周期没有选中的标记，请重新选择。</p>';return;}
    const bar=index.bars.find(x=>x.date===marker.date);
    $('macro-detail-body').className='';
    $('macro-detail-body').innerHTML=`<div class="detail-summary"><div><p class="eyebrow">${esc(index.name)} / ${marker.date}</p><h3>${marker.count} 条放量记录，覆盖 ${marker.codes.length} 只 ETF</h3><p>指数${period==='day'?'当日':'本月最后观测日'}收盘定位 <b>${num(bar.close)}</b> · ${marker.days.length} 个有记录交易日</p></div><div><small>异动5分钟区间成交额合计</small><strong>${amount(marker.amount)}<em>元</em></strong><small>${marker.missingAmounts?marker.missingAmounts+'条金额缺失，合计不完整':'按 ETF + 时间去重'} · 不等于净流入</small></div></div><div class="scroll"><table><thead><tr><th>ETF / 记录时间</th><th>ETF价格</th><th>5分钟成交量（手）</th><th>5分钟成交额</th><th>5分钟倍数</th><th>15分钟倍数</th><th>累计倍数 / 来源</th></tr></thead><tbody>${marker.events.map(e=>`<tr><td><b>${esc(e.name)}</b><small>${e.code} · ${e.time}</small></td><td>${e.price==null?'—':Number(e.price).toFixed(3)}</td><td>${num(e.volume)}</td><td>${amount(e.amount)}元</td><td>${ratio(e.windowRatio)}</td><td>${ratio(e.fifteenRatio)}</td><td>${ratio(e.cumulativeRatio)}<small>${e.replay?'历史回看记录':'采集时记录'}</small></td></tr>`).join('')}</tbody></table></div><p class="footnote">${esc(index.note)}。ETF 价格为对应5分钟收盘价；指数图按日期定位，不能用它推断盘中指数成交位置。</p>`;
  }
  async function load(force=false) {
    if(loading||!active||(!force&&Date.now()-lastLoad<30000))return;
    loading=true;const version=requestVersion,requestedPeriod=period;
    try {
      const r=await fetch('/api/macro?period='+requestedPeriod);if(!r.ok)throw new Error('HTTP '+r.status);
      const data=await r.json();if(version!==requestVersion)return;
      state=data;lastLoad=Date.now();render();
    }catch(e){if(version===requestVersion)$('macro-status').textContent='指数视图加载失败：'+e.message;}
    finally{loading=false;if(version!==requestVersion)load(true);}
  }
  function setPeriod(next) {
    if(next===period)return;
    ranges[period]=$('macro-range').value;period=next;requestVersion++;lastLoad=0;selection=null;state=null;
    document.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===period)));
    $('macro-range').innerHTML=period==='day'?'<option value="60">近60个交易日</option><option value="120">近120个交易日</option><option value="250">近250个交易日</option><option value="all">全部已获取历史</option>':'<option value="12">近12个月</option><option value="36">近36个月</option><option value="60">近60个月</option><option value="all">全部已获取历史</option>';
    $('macro-range').value=ranges[period];$('macro-charts').innerHTML='<p class="empty">正在切换周期…</p>';
    $('macro-detail-body').innerHTML='<p class="empty">请选择新周期的放量标记。</p>';load(true);
  }
  document.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>setPeriod(b.dataset.period));
  $('macro-range').onchange=render;$('macro-overlay').onchange=render;$('macro-metric').onchange=render;
  function select(e) {
    const target=e.target.closest('[data-index][data-date]');if(!target)return;
    if(e.type==='keydown'&&!['Enter',' '].includes(e.key))return;
    e.preventDefault();selection={code:target.dataset.index,date:target.dataset.date};render();
    $('macro-detail').scrollIntoView({behavior:'smooth',block:'start'});
  }
  $('macro-charts').addEventListener('click',select);$('macro-charts').addEventListener('keydown',select);
  $('indexes').onclick=async()=>{
    $('indexes').disabled=true;
    try {const r=await fetch('/api/sync?kind=indexes',{method:'POST'});const j=await r.json();if(!r.ok)throw new Error(j.error);await load(true);}
    catch(e){$('macro-status').textContent=e.message;$('indexes').disabled=false;}
  };
  window.macroView={activate(value){active=value;if(active)load();}};
  setInterval(()=>load(state?.busy),5000);
})();
