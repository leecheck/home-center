import {activateFunds} from '/funds.js';
import {createIncomeView} from '/income.js';
import {createNotifications} from '/notifications.mjs';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>v==null?'—':Math.abs(v)>=1e8?`${(v/1e8).toFixed(2)}亿`:`${(v/1e4).toFixed(1)}万`;
const ratio=v=>v==null?'—':`${v.toFixed(2)}×`;
const dateTime=v=>new Date(v).toLocaleString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'});
const signed=v=>v==null?'—':`<span class="${v>0?'up':v<0?'down':''}">${v>0?'+':''}${money(v)}</span>`;
function renderSizes(items){
  const box=$('size-list');
  const key=items.map(x=>[x.code,x.share?.date,x.share?.sizes]);
  const version=JSON.stringify(key);
  if(box.version===version)return;
  box.version=version;
  const expanded=new Set([...box.querySelectorAll('details[open]')].map(d=>d.dataset.code));
  const amount=v=>(v/1e8).toFixed(2)+' 亿';
  function change(row,prev){
    if(!prev)return '—';
    const pct=(row.value/prev.value-1)*100;
    return `${signed(row.value-prev.value)} <small>${pct>0?'+':''}${pct.toFixed(2)}% · 对比 ${esc(prev.date)}</small>`;
  }
  box.innerHTML=items.map(x=>{
    const rows=x.share?.sizes||[],latest=rows[0];
    const name=`<b>${esc(x.name)}</b><small>${x.code} · ${esc(latest?.date||'暂无同日数据')}</small>`;
    if(!latest)return `<div class="size-line">${name}</div>`;
    const values=rows.map(r=>r.value),min=Math.min(...values),range=Math.max(...values)-min;
    const points=values.reverse().map((v,i)=>`${2+136*i/Math.max(1,values.length-1)},${range?38-34*(v-min)/range:21}`).join(' ');
    return `<details data-code="${x.code}" ${expanded.has(x.code)?'open':''}><summary class="size-line">
      <div>▸ ${name}</div><div><small>总规模（元）</small><b>${amount(latest.value)}</b></div>
      <svg viewBox="0 0 140 42" role="img" aria-label="最近${rows.length}次总规模，从左到右"><polyline points="${points}" stroke="#62dcb9" stroke-width="2" fill="none"/></svg>
      <div><small>较前次（元）</small>${change(latest,rows[1])}</div><div><small>较前5期（元）</small>${change(latest,rows[5])}</div>
    </summary><div class="size-history"><table><thead><tr><th>日期</th><th>总规模（元）</th><th>较前次（元）</th><th>总份额</th><th>单位净值</th></tr></thead><tbody>
    ${rows.map((r,i)=>`<tr><td>${esc(r.date)}</td><td>${amount(r.value)}</td><td>${change(r,rows[i+1])}</td><td>${money(r.shares)}份</td><td>${r.nav.toFixed(4)}</td></tr>`).join('')}</tbody></table></div></details>`;
  }).join('');
}
function intradayChart(rows,selectedTime,projection=null) {
  if(!rows.length)return '';
  const max=Math.max(1,projection?.available?projection.projectedAmount:0,...rows.flatMap(r=>[r.amount||0,r.median||0]));
  const points=rows.map((r,i)=>`${12+i*7},${78-(r.median||0)/max*65}`).join(' ');
  const index=rows.findIndex(r=>r.time===selectedTime),x=12+index*7,labelX=Math.max(8,Math.min(304,x-20));
  const pi=projection?.available?rows.findIndex(r=>r.time===projection.end):-1;
  const virtual=pi<0?'':`<g data-projected-time="${esc(projection.end)}"><rect x="${9+pi*7}" y="${78-Math.min(projection.partialAmount,projection.projectedAmount)/max*65}" width="5" height="${Math.min(projection.partialAmount,projection.projectedAmount)/max*65}" fill="#568abb" opacity="0.35"/><rect x="${9+pi*7}" y="${78-projection.projectedAmount/max*65}" width="5" height="${Math.max(1,projection.projectedAmount/max*65)}" fill="none" stroke="${projection.projectedRatio>=3?'#d73a49':'#2872b9'}" stroke-width="1.2" stroke-dasharray="2 1"><title>${projection.start}–${projection.end} 进行中；按当前速度折算5分钟${money(projection.projectedAmount)}元（估算），已采样${Math.round(projection.coverageSeconds)}秒</title></rect></g>`;
  const marker=index<0?'':`<g data-time-marker="${esc(selectedTime)}"><line x1="${x}" y1="14" x2="${x}" y2="81" stroke="#2872b9" stroke-width="1.3" stroke-dasharray="3 2"/><circle cx="${x}" cy="80" r="2" fill="#2872b9"/><rect x="${labelX}" y="0" width="40" height="13" rx="3" fill="#2872b9"/><text x="${labelX+20}" y="9.5" fill="white" text-anchor="middle" font-size="9">${esc(selectedTime)}</text></g>`;
  return `<svg viewBox="0 0 350 100" role="img" aria-label="全天每5分钟成交额与历史同时段中位数，统一对齐${esc(selectedTime||'暂无时点')}"><line x1="8" y1="80" x2="349" y2="80" stroke="#2b3b50"/>${rows.map((r,i)=>r.amount==null?'':`<rect x="${9+i*7}" y="${78-r.amount/max*65}" width="5" height="${r.amount/max*65}" fill="${r.median&&r.amount/r.median>=3?'#d73a49':'#5b8c72'}" opacity="${selectedTime&&r.time>selectedTime?'0.3':'1'}"><title>${r.time} 成交${money(r.amount)}元 / 历史${money(r.median)}元</title></rect>`).join('')}<polyline points="${points}" fill="none" stroke="#c49b55" stroke-width="1.5"/>${virtual}<line x1="177" y1="8" x2="177" y2="80" stroke="#2b3b50" stroke-dasharray="2 3"/>${marker}<text x="8" y="97" fill="#849084" font-size="9">09:35</text><text x="150" y="97" fill="#849084" font-size="9">午休</text><text x="315" y="97" fill="#849084" font-size="9">15:00</text></svg>`;
}
function projectionInfo(p) {
  if(!p?.available)return `<p class="projection-wait">进行中估算：${esc(p?.reason||'等待采样')}</p>`;
  const pct=p.changePct==null?'':`${p.changePct>0?'+':''}${p.changePct.toFixed(1)}%`;
  return `<div class="projection-info"><div><b>${esc(p.start)}–${esc(p.end)} 进行中</b><span>已过${Math.round(p.elapsedSeconds)}秒 / 300秒</span></div><p>已采集 ${money(p.partialAmount)}元（覆盖${Math.round(p.coverageSeconds)}秒）</p><strong>折算5分钟 ${money(p.projectedAmount)}元 <small>估算</small></strong><p>历史同时段 ${ratio(p.projectedRatio)} · 较上周期强度 <b class="${p.trend==='增强'?'red-number':''}">${esc(p.trend)} ${pct}</b></p><progress max="300" value="${p.elapsedSeconds}" aria-label="当前5分钟区间进度"></progress><small>${p.partialCoverage?`未覆盖区间最初${Math.round(p.initialGapSeconds)}秒；`:""}虚线柱＝采样成交额÷采样秒数×300，仅表示当前速度。</small></div>`;
}
let reviewSelection='latest',latestState=null,reviewOptionsKey='';
function renderReview(s) {
  const times=[...new Set(s.items.flatMap(x=>(x.signal.reviews||[]).map(r=>r.time)))].sort();
  if(reviewSelection!=='latest'&&!times.includes(reviewSelection))reviewSelection='latest';
  const key=times.join(',');
  if(key!==reviewOptionsKey){$('review-time').innerHTML='<option value="latest">自动追踪最新</option>'+times.map(t=>`<option value="${esc(t)}">${esc(t.slice(11))}</option>`).join('');reviewOptionsKey=key;}
  $('review-time').value=reviewSelection;
  const items=s.items.map(x=>({...x,review:reviewSelection==='latest'?x.signal:(x.signal.reviews||[]).find(r=>r.time===reviewSelection)}))
    .sort((a,b)=>Number(Boolean(b.review?.observed))-Number(Boolean(a.review?.observed))||(b.review?.fifteenRatio||0)-(a.review?.fifteenRatio||0));
  const count=items.filter(x=>x.review?.observed).length,newest=times.at(-1);
  const reference=reviewSelection==='latest'?newest:reviewSelection,referenceClock=reference?.slice(11);
  const missing=s.items.filter(x=>reference&&!(x.signal.reviews||[]).some(r=>r.time===reference)).length;
  $('review-reference').textContent=reference?`统一对齐 ${reference} · 已完成周期${missing?` · ${missing}只缺该时点数据`:''}`:'等待统一对齐时点';
  $('review-summary').textContent=newest?`${count}只放量 · ${reviewSelection==='latest'?'跟随最新':'历史回看'}`:'等待分时数据';
  $('review-summary').className='badge '+(count?'hot':'');
  $('review-description').textContent=reviewSelection==='latest'?`自动追踪最新已完成5分钟周期 · 全池最新 ${newest||'暂无'} · 缺失或延迟按各卡片实际时间标示`:`复核 ${reviewSelection} · 选择“自动追踪最新”恢复实时跟随`;
  $('review-cards').innerHTML=items.map(x=>{
    const m=x.review,projection=reviewSelection==='latest'?x.projection:null;
    if(!m?.time)return `<article class="noon-card" data-review-code="${x.code}" data-reference-time="${esc(reference||'')}"><div class="noon-title"><b>${esc(x.name)} <small>${x.code}${x.observationNote?` · ${esc(x.observationNote)}`:""}</small></b></div><p class="empty">${reviewSelection==='latest'?'今天暂无分时数据':'该时点暂无分钟数据'}</p>${intradayChart(x.signal.timeline,referenceClock,projection)}${reviewSelection==='latest'?projectionInfo(projection):''}</article>`;
    const selected=m.time.slice(11),window=m.fifteenStart?`${m.fifteenStart}–${selected}`:'近15分钟（待凑满）';
    const stale=reviewSelection==='latest'&&s.inSession&&(Date.parse(s.now)-Date.parse(m.time+':00+08:00'))>420000;
    const note=reviewSelection==='latest'?x.quality.message:'历史时点复核，不与当前快照跨时点比较';
    const missingReference=reference&&!(x.signal.reviews||[]).some(r=>r.time===reference);
    return `<article class="noon-card" data-review-code="${x.code}" data-review-time="${esc(m.time)}" data-reference-time="${esc(reference||'')}"><div class="noon-title"><b>${esc(x.name)} <small>${x.code}${x.observationNote?` · ${esc(x.observationNote)}`:""}</small></b><span class="badge ${m.observed?'hot':''}">${m.observed?'该时段放量':m.ready?'该时段未触发':'数据不足'}</span></div><p class="review-asof ${stale||missingReference?'warning':''}">数据截至 ${esc(m.time)}${missingReference?` · 统一${esc(referenceClock)}暂无数据`:stale?' · 分钟数据延迟':''}</p><div class="noon-metrics"><div><small>${window} 成交额</small><strong>${money(m.fifteenAmount)}元</strong><span>历史同时段 ${ratio(m.fifteenRatio)}</span></div><div><small>最近5分钟</small><strong>${money(m.amount)}元</strong><span>历史同时段 ${ratio(m.windowRatio)}</span></div></div>${intradayChart(x.signal.timeline,referenceClock,projection)}${reviewSelection==='latest'?projectionInfo(projection):''}<p class="chart-legend">有效基线 ${x.signal.baselineDays}/${x.signal.requiredDays} 日 · 剔除 ${x.signal.excludedDays||0} 个放量日</p><p class="chart-legend">实心柱：已完成5分钟 · 虚线柱：进行中折算 · 蓝线：统一${esc(referenceClock||'—')} · 金线：前${x.signal.requiredDays}个无异常交易日中位数</p><p class="quality ${reviewSelection==='latest'&&x.quality.status==='warning'?'warning':''}">${esc(!m.ready?m.reason:note)}</p></article>`;
  }).join('');
}
$('review-time').onchange=e=>{reviewSelection=e.target.value;if(latestState)renderReview(latestState);};
function strengthBar(value,threshold,label,scale) {
  const hot=value!=null&&value>=threshold,width=value==null?0:Math.min(200,value/scale*200),marker=Math.min(199,threshold/scale*200);
  return `<div class="strength"><div><small>${label} <span>阈值 ${threshold}×</span></small><b class="${hot?'red-number':''}">${ratio(value)}</b></div><svg viewBox="0 0 200 8" role="img" aria-label="${label}${ratio(value)}，阈值${threshold}倍"><rect width="200" height="8" rx="4" fill="#2b3b50"/><rect width="${width}" height="8" rx="4" fill="${hot?'#d73a49':'#6a937e'}"/><line x1="${marker}" y1="0" x2="${marker}" y2="8" stroke="#aa8060" stroke-width="2"/></svg></div>`;
}
function renderLive(s) {
  const active=s.items.filter(x=>x.signal.triggered),observed=s.items.filter(x=>x.signal.observed),warnings=s.items.filter(x=>x.quality.status==='warning');
  $('live-count').textContent=active.length;
  $('live-count').className=active.length?'count-hot':'';
  $('live-summary').textContent=`${active.length}只实时异常 · ${observed.length}只已记录放量 · ${warnings.length}只数据待核对${s.inSession?'':' · 非交易时段，展示历史指标'}`;
  const scale=Math.max(6,...s.items.flatMap(x=>[x.signal.windowRatio||0,x.signal.fifteenRatio||0,x.signal.cumulativeRatio||0]).map(x=>Math.ceil(x/5)*5));
  const items=[...s.items].sort((a,b)=>Number(b.signal.triggered)-Number(a.signal.triggered)||Number(b.signal.observed)-Number(a.signal.observed)||Math.max(b.signal.windowRatio||0,b.signal.fifteenRatio||0)-Math.max(a.signal.windowRatio||0,a.signal.fifteenRatio||0));
  $('live-cards').innerHTML=items.map(x=>`<article class="live-card ${x.signal.triggered?'is-live':x.signal.observed?'is-observed':''}"><div class="live-card-title"><div><b>${esc(x.name)}</b><small>${x.code} · ${esc(x.group)}${x.observationNote?` · ${esc(x.observationNote)}`:""}</small></div><span class="badge ${x.signal.triggered?'live-badge':x.signal.observed?'history-badge':'muted'}">${x.signal.triggered?'实时异常':x.signal.observed?'历史放量':'未触发'}</span></div><div class="live-amount"><div><small>最近5分钟成交额</small><strong>${money(x.signal.amount)}<em>元</em></strong></div><small>${esc(x.signal.time?.slice(11)||'等待分钟数据')}</small></div>${strengthBar(x.signal.windowRatio,s.thresholds.window,'5分钟',scale)}${strengthBar(x.signal.fifteenRatio,s.thresholds.fifteen,'15分钟',scale)}${strengthBar(x.signal.cumulativeRatio,s.thresholds.cumulative,'同时点累计',scale)}<p class="live-note ${x.quality.status==='warning'?'warning':''}">${esc(x.quality.status==='warning'?x.quality.message:x.signal.reason)}</p></article>`).join('');
}
const incomeView=createIncomeView();
const tabNames=['live','review','macro','shares','events','sources'];
function selectTab(name,focus=false) {
  if(name==='noon')name='review';
  if(!tabNames.includes(name)&&name!=='income'&&name!=='funds')name='home';
  const home=name==='home';
  $('portal').hidden=!home;$('radar-shell').hidden=home||name==='income'||name==='funds';$('income-shell').hidden=name!=='income';incomeView.activate(name==='income');$('nav-income').setAttribute('aria-current',name==='income'?'page':'false');
  $('nav-home').setAttribute('aria-current',home?'page':'false');
  $('nav-radar').setAttribute('aria-current',home||name==='income'||name==='funds'?'false':'page');
  $('funds-shell').hidden=name!=='funds';
  $('nav-funds').setAttribute('aria-current',name==='funds'?'page':'false');
  activateFunds(name==='funds');
  document.title=name==='funds'?'息壤 · 大资金持仓':name==='income'?'息壤 · 证券关注':home?'息壤 · 金融助手':'息壤 · 宽基 ETF 资金雷达';
  for(const n of tabNames){const selected=n===name;$('tab-'+n).setAttribute('aria-selected',String(selected));$('tab-'+n).tabIndex=selected?0:-1;$('view-'+n).hidden=!selected;}
  if(focus&&!home&&name!=='income'&&name!=='funds')$('tab-'+name).focus();
  history.replaceState(null,'','#'+name);
  window.macroView?.activate(name==='macro');
}
for(const name of tabNames){$('tab-'+name).onclick=()=>selectTab(name);$('tab-'+name).onkeydown=e=>{const i=tabNames.indexOf(name);let next;if(e.key==='ArrowRight')next=tabNames[(i+1)%tabNames.length];if(e.key==='ArrowLeft')next=tabNames[(i+tabNames.length-1)%tabNames.length];if(e.key==='Home')next=tabNames[0];if(e.key==='End')next=tabNames.at(-1);if(next){e.preventDefault();selectTab(next,true);}};}
selectTab(location.hash.slice(1));
window.addEventListener('hashchange',()=>selectTab(location.hash.slice(1)));
let initialized=false,lastId=0,polling=false;
const desktopNotifications=createNotifications($('notify'),$('notify-hint'));

function render(s){
  latestState=s;
  renderSizes(s.items);
  renderPortal(s);
  renderLive(s);
  renderReview(s);
  $('clock').textContent=dateTime(s.now);
  const failed=s.jobs.filter(x=>x.status==='failed'||x.status==='partial').length;
  $('status').textContent=s.busy?`正在同步：${s.busy} · 已保存 ${s.counts.bars} 根分钟线`:`${s.inSession?'交易时段':'非交易时段'} · ${s.counts.bars} 根分钟线 · ${s.counts.shares} 条份额记录${failed?' · 部分采集待重试，请查看状态':''}`;
  for(const id of ['sync','minutes','shares'])$(id).disabled=Boolean(s.busy);
  $('rules').textContent=`前${s.thresholds.baselineDays}个无异常完整交易日中位数 · 5分钟≥${s.thresholds.window}倍 / 15分钟≥${s.thresholds.fifteen}倍 / 累计≥${s.thresholds.cumulative}倍 · 午休保留历史异动`;
  $('groups').innerHTML=s.groups.map(g=>`<article class="group ${g.synchronous>=2||g.observed?'hot':''}"><div class="label"><b>${esc(g.name)}</b><small>${g.coverage}/${g.total}只</small></div><strong>${money(g.amount)}</strong><small>累计成交额 · ${g.synchronous}只实时同步 / ${g.observed||0}只最新周期放量</small></article>`).join('');
  $('quotes').innerHTML=s.items.map(x=>`<tr class="${x.signal.triggered?'live-row':x.signal.observed?'observed-row':''}"><td><b>${esc(x.name)}</b><small>${x.code} · ${esc(x.group)}${x.observationNote?` · ${esc(x.observationNote)}`:""}</small></td><td>${x.quote?x.quote.price.toFixed(3):'—'}<small>${x.quote?esc(x.quote.source)+' · '+dateTime(x.quote.quoted_at*1000):'等待行情'}${x.quote&&!x.quoteFresh?' · 已过期':''}</small></td><td>${money(x.quote?.amount)}</td><td>${money(x.signal.amount)}<small>${esc(x.signal.time||'')}</small></td><td class="ratio ${x.signal.windowRatio>=s.thresholds.window?'red-number':''}">${ratio(x.signal.windowRatio)}</td><td class="ratio ${x.signal.cumulativeRatio>=s.thresholds.cumulative?'red-number':''}">${ratio(x.signal.cumulativeRatio)}</td><td>${x.signal.baselineDays}/${x.signal.requiredDays}<small>剔除 ${x.signal.excludedDays||0} 个放量日</small><small>${esc(x.signal.baselineDates?.[0]||'—')} 至 ${esc(x.signal.baselineDates?.at(-1)||'—')}</small></td><td><span class="badge ${x.signal.observed?'hot':!x.signal.ready?'muted':''}">${esc(x.signal.reason)}</span><small class="${x.quality.status==='warning'?'warning':''}">${esc(x.quality.message)}</small></td></tr>`).join('');
  $('shares-body').innerHTML=s.items.map(x=>`<tr><td><b>${esc(x.name)}</b><small>${x.code}</small></td><td>${esc(x.share?.date||'—')}<small>前次 ${esc(x.share?.previousDate||'—')} · ${esc(x.share?.source||'')}</small></td><td>${money(x.share?.shares)}份</td><td>${signed(x.share?.delta)}份</td><td>${signed(x.share?.fiveIntervalDelta)}份</td><td>${signed(x.share?.estimatedSubscription)}元<small>${x.share?.nav?'单位净值 '+x.share.nav:'缺少同日净值，暂不估算'}</small></td></tr>`).join('');
  $('events').innerHTML=s.events.length?s.events.map(e=>`<div class="event"><b>${esc(e.code)} · ${e.kind==='cross'?'跨指数同步放量':e.kind==='group'?'多只同步异常':'宽基异常成交'}</b><p>${esc(e.time)}${e.kind==='volume'?` · 5分钟 ${ratio(e.detail.windowRatio)} / 15分钟 ${ratio(e.detail.fifteenRatio)}`:` · ${e.detail.synchronous}只同步 · ${esc((e.detail.codes||[]).join('、'))}`}</p>${e.detail.replay?'<small>历史回看 · 不补发桌面提醒</small>':''}</div>`).join(''):'<div class="empty">暂无异常事件。历史不足或分钟缺失时暂停信号。</div>';
  $('jobs').innerHTML=s.jobs.map(j=>`<div class="event"><b>${esc(j.name)} · ${esc({running:'同步中',success:'成功',partial:'部分成功',failed:'失败'}[j.status]||j.status)}</b><p>${esc(j.detail.error||(j.detail.warnings||[]).join('；')||`处理 ${j.detail.records||0} 条`)}</p><small>${dateTime(j.finished_at)}</small></div>`).join('');
  const newest=Math.max(0,...s.events.map(e=>e.id));
  if(initialized)for(const e of s.events.filter(e=>e.id>lastId&&!e.detail.replay&&Date.now()-Date.parse(e.time+':00+08:00')<=420000).slice(0,3))desktopNotifications.notify('宽基ETF异常成交',{body:`${e.code} · ${e.time}`,tag:`etf-${e.code}`});
  lastId=Math.max(lastId,newest);initialized=true;
}
async function load(){if(polling)return;polling=true;try{const r=await fetch('/api/state');if(!r.ok)throw new Error(`HTTP ${r.status}`);render(await r.json());}catch(e){$('status').textContent=`本地服务连接失败：${e.message}`;}finally{polling=false;}}
async function sync(kind){try{const r=await fetch('/api/sync?kind='+kind,{method:'POST'});const j=await r.json();if(!r.ok)throw new Error(j.error);await load();}catch(e){$('status').textContent=e.message;}}
$('sync').onclick=()=>sync('all');$('minutes').onclick=()=>sync('minutes');$('shares').onclick=()=>sync('shares');
// 红利研究依赖电脑上的独立服务，家庭部署不显示本机专用入口。
load();setInterval(load,5000);

function renderPortal(s) {
  const active=s.items.filter(x=>x.signal.triggered).length;
  $('portal-metrics').innerHTML=[['观察池',s.items.length+' 只','覆盖 '+s.groups.length+' 类宽基'],['盘中信号',active+' 只',s.inSession?'交易时段 · 实时检测':'非交易时段'],['保存的异动',s.counts.events+' 条','含个券与同步放量记录'],['数据记录',s.counts.bars.toLocaleString()+' 根','5分钟成交历史']].map(([label,value,note])=>`<div><small>${label}</small><strong>${value}</strong><span>${note}</span></div>`).join('');
  $('portal-events').innerHTML=s.events.length?s.events.slice(0,4).map(e=>`<a href="#${e.kind==='volume'?'macro':'events'}" class="portal-event"><span class="event-dot"></span><div><b>${esc(e.code)} · ${e.kind==='volume'?'ETF 放量记录':e.kind==='group'?'同类宽基同步放量':'跨宽基同步放量'}</b><small>${esc(e.time)}${e.detail.replay?' · 历史回看':''}</small></div><span>${e.kind==='volume'?ratio(e.detail.windowRatio):e.detail.synchronous+'只'} →</span></a>`).join(''):'<p class="empty">暂无已保存异动，采集状态和历史覆盖可在资金雷达中查看。</p>';
}
