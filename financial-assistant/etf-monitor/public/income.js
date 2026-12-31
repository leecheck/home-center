const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cash=v=>v==null?'—':Number(v).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const perShare=v=>v==null?'—':Number(v).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:6});
const when=v=>v?new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'尚未同步';
export function portfolioYield(rows){
  const owned=rows.filter(r=>r.shares>0);
  if(!owned.length)return {value:null,reason:'暂无实际持仓'};
  if(owned.some(r=>!Number.isFinite(r.price)||r.price<=0||!Number.isFinite(r.summary?.annualEstimate)))return {value:null,reason:'持仓报价或分红数据不完整'};
  const marketValue=owned.reduce((n,r)=>n+r.shares*r.price,0),income=owned.reduce((n,r)=>n+r.summary.annualEstimate,0);
  return {value:income/marketValue*100,reason:'预计年分红 ÷ 当前持仓市值 · 税前'};
}
export function securityLinks(code){
 if(!/^(?:(?:60|68|00|30|92|51|52|53|56|58)\d{4}|159\d{3})$/.test(code))return '';
 const market=code.startsWith('92')?'BJ':/^[56]/.test(code)?'SH':'SZ';
 return '<nav class="security-links" aria-label="证券研究快捷入口">'+[
 ['❄','雪球','https://xueqiu.com/S/'+market+code,'雪球证券讨论'],
 ['◌','股吧','https://guba.eastmoney.com/list,'+code+'.html','东方财富证券股吧'],
 ['↗','行情','https://quote.eastmoney.com/'+market.toLowerCase()+code+'.html','东方财富证券行情']
 ].map(([icon,label,url,title])=>`<a href="${url}" target="_blank" rel="noopener noreferrer" title="${title}（新标签打开）" aria-label="${title}，${code}，新标签打开"><span aria-hidden="true">${icon}</span> ${label}</a>`).join('')+'</nav>';
}
export function createIncomeView() {
  const $=id=>document.getElementById(id);let active=false,code='',state=null,generation=0,loading=false,filter='all',view='overview',lookup=null,lookupGeneration=0,memberBusy=false,calendarMonth=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}).slice(0,7);
  async function api(path,input) {
    const r=await fetch(path,input?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{});
    const j=await r.json();if(!r.ok)throw new Error(j.error||`HTTP ${r.status}`);return j;
  }
  function render(s) {
    state=s;const x=s.selected;renderOverview();renderPortfolio();
    const owned=(s.catalog?.rows||[]).filter(r=>r.shares>0),priced=owned.filter(r=>Number.isFinite(r.price)&&r.price>0),missing=owned.length-priced.length;
    const value=priced.reduce((sum,r)=>sum+r.shares*r.price,0),times=priced.map(r=>r.quoteTime).filter(Boolean).sort();
    const portfolioRate=portfolioYield(s.catalog?.rows||[]);
    const stamp=t=>t?`${t.slice(0,4)}-${t.slice(4,6)}-${t.slice(6,8)} ${t.slice(8,10)}:${t.slice(10,12)}`:'尚无报价';
    $('income-totals').innerHTML=`<div><small>持仓总市值${missing?' · 已知部分':''}</small><strong>${owned.length&&!priced.length?'—':'¥ '+cash(value)}</strong><span>${owned.length}只实际持仓 · ${missing}只缺少报价</span><small>按股票股数 / ETF份数 × 最新价；行情时间 ${esc(stamp(times[0]))}${times.length&&times.at(-1)!==times[0]?' ～ '+esc(stamp(times.at(-1))):''}</small></div><div><small>组合年分红情景估算 · 税前</small><strong>¥ ${cash(s.knownAnnualEstimate)}</strong><span>${s.holdings.length}只持仓 / 自选 · ${s.unknownCount}只待补数据${s.staleCount?` · ${s.staleCount}只缓存超过24小时或未同步`:''}</span></div><div><small>组合预计股息率 · 税前</small><strong>${portfolioRate.value==null?'—':cash(portfolioRate.value)+'%'}</strong><span>${esc(portfolioRate.reason)}</span><small>按近12个月已实施派息测算，随行情快照变化，不是成本股息率或收益承诺。</small></div><p>按当前持有数量和近12个月已实施派息推算未来一年，未实施预案不计入。不是实际到账；不含税费，也不判断历史登记日持股资格。</p>`;
    $('income-holdings').innerHTML=s.holdings.length?s.holdings.map(h=>`<tr><td><button class="income-link" data-income-code="${h.code}">${esc(h.name)}<small>${h.code} · ${h.assetType==='etf'?'ETF / 份':'股票 / 股'}</small></button></td><td>${h.shares.toLocaleString()}</td><td>${perShare(h.summary.perShare)}</td><td>${cash(h.summary.annualEstimate)}${h.stale?'<small class="warning">缓存待更新</small>':''}${h.summary.shareChange?'<small class="warning">期间送转，口径待复核</small>':''}</td><td><button data-income-edit="${h.code}">编辑</button> <button data-income-remove="${h.code}">移除</button></td></tr>`).join(''):'<tr><td colspan="5" class="empty">还没有持仓。可先查股票或ETF，输入持有数量后保存；数量为0可作为自选观察。</td></tr>';
    $('income-detail').hidden=!x;
    if(!x)return;
    code=x.code;$('income-selected').textContent=`${x.name===code?s.catalog.rows.find(r=>r.code===code)?.name||code:x.name} · ${x.code}`;
    const next=x.summary.next;
    $('income-next').textContent=next.kind==='announced'?`${next.date} · 已公告除息日`:next.kind==='estimated'?`${next.month} 月 · 历史月份参考`:next.label;
    if(x.assetType==='etf'&&next.kind==='unknown')$('income-next').textContent='暂无已知下一次分红日期';
    $('income-next-note').textContent=next.kind==='estimated'?`依据 ${next.samples.join('、')} 的除息月份估算，非公司公告，不代表到账日期。`:x.summary.forecasts.length?`历史月份参考：${x.summary.forecasts.map(f=>f.month).join('、')}；最终以实施公告为准。`:x.assetType==='etf'?'ETF按基金分红记录展示，不套用股票年度批次预测；未公告日期保持未知。':'分红预案不保证实施；现金到账日期需查阅实施公告。';
    $('income-stock-estimate').textContent=`¥ ${cash(x.summary.annualEstimate)}`;
    $('income-stock-basis').textContent=`${x.shares.toLocaleString()} ${x.assetType==='etf'?'份':'股'} × ${perShare(x.summary.perShare)} 元/${x.assetType==='etf'?'份':'股'}；区间 ${x.summary.since}（不含）至 ${x.summary.today}，${x.summary.basisCount}笔已实施派息。${x.summary.shareChange?'期间存在送转，请复核股份口径。':''}`;
    $('income-status').textContent+=` · ${s.busy?`正在同步 ${s.busy}… · `:''}分红更新：${when(x.plansAt)} · 公告更新：${when(x.noticesAt)}${x.error?' · '+x.error:''}`;
    $('income-detail-status').textContent=`${s.busy?'正在更新分红与公告… · ':''}分红更新：${when(x.plansAt)} · 公告更新：${when(x.noticesAt)}${x.error?' · '+x.error:''}`;
    $('income-refresh').disabled=Boolean(s.busy);
    $('income-calendar').innerHTML=x.plans.length?x.plans.map(p=>`<tr><td>${esc(p.period)}<small>${esc(p.status)}</small></td><td>${p.perShare==null?'待定':perShare(p.perShare)}<small>${esc(p.description)}</small></td><td>${esc(p.announcementDate||'—')}</td><td>${esc(p.recordDate||'待公告')}</td><td>${esc(p.exDate||'待公告')}</td><td>${esc(p.paymentDate||'需查实施公告')}</td><td><a href="${esc(p.sourceUrl)}" target="_blank" rel="noopener noreferrer">数据来源 ↗</a></td></tr>`).join(''):'<tr><td colspan="7" class="empty">暂无可用分红记录；同步失败不代表没有分红。</td></tr>';
    $('income-ann-coverage').textContent=x.notices?.coverageNote?x.notices.coverageNote:x.notices?`从最近 ${x.notices.scanned} 条公司公告中按标题筛选分红线索，扫描最早日期 ${x.notices.oldest||'—'}；可能遗漏旧公告或正文中的分红内容，完整信息请核对原文。`:'公告尚未成功同步。';
    $('income-notices').innerHTML=x.notices?.sourceUrl?`<a class="income-notice" href="${esc(x.notices.sourceUrl)}" target="_blank" rel="noopener noreferrer">查看基金分红公告 ↗</a>`:x.notices?.items?.length?x.notices.items.map(n=>`<a class="income-notice" href="${esc(n.url)}" target="_blank" rel="noopener noreferrer"><small>${esc(n.date)} · ${esc(n.market)} · 东方财富转载</small><strong>${esc(n.title)} ↗</strong></a>`).join(''):'<p class="empty">当前扫描范围内暂无匹配的分红公告，不等于公司没有公告。</p>';
  }

  const nextText=n=>n?.kind==='announced'?n.date+' · 已公告':n?.kind==='estimated'?n.month+' · 历史预测':n?.kind==='pending'?'方案已披露 · 日期待定':'暂无可靠预测';
  let page=0,searchTimer,searchVersion=0;
  const pageSize=50;
  function searchOutside(){
    const query=$('income-search').value.trim(),v=++searchVersion;
    clearTimeout(searchTimer);
    $('watch-results').replaceChildren();
    if(filter!=='all'||!query)return;
    searchTimer=setTimeout(async()=>{
      try{
        const result=await api('/api/watch?q='+encodeURIComponent(query));
        if(v!==searchVersion)return;
        const outside=result.rows.filter(x=>x.type==='股票'&&!x.focus);
        if(!outside.length)return;
        $('watch-results').innerHTML=`<details ${outside.length<=5?'open':''}><summary>池外匹配 ${outside.length} 只 · 点击加入关注</summary><div class="watch-options">${outside.slice(0,50).map(x=>`<button data-add-focus="${x.code}">＋ ${esc(x.name)} · ${x.code}</button>`).join('')}</div>${outside.length>50?'仅显示前50只，请细化搜索':''}</details>`;
      }catch(e){if(v===searchVersion)$('watch-results').textContent=e.message;}
    },300);
  }
  async function toggleFocus(stockCode,include){
    await api('/api/income/focus',{code:stockCode,include});
    await load();searchOutside();
  }
  $('watch-results').onclick=async e=>{
    const b=e.target.closest('[data-add-focus]');if(!b)return;
    b.disabled=true;
    try{await toggleFocus(b.dataset.addFocus,true);}
    catch(err){$('income-status').textContent=err.message;b.disabled=false;}
  };
  for(const [id,step] of [['watch-prev',-1],['watch-next',1]])$(id).onclick=()=>{
    page+=step;renderOverview();$('income-overview').scrollIntoView({block:'start'});
  };
  function belongs(r){return filter==='all'?r.focus&&r.assetType!=='etf':filter==='mine'?r.watched:r.pools?.includes(filter);}
  function tab(name){view=name;$('income-totals').hidden=['schedule','annual'].includes(name);for(const n of ['overview','manage','schedule','annual'])$('income-'+n).hidden=n!==name;document.querySelectorAll('[data-income-tab]').forEach(b=>{b.setAttribute('aria-selected',String(b.dataset.incomeTab===name));b.tabIndex=b.dataset.incomeTab===name?0:-1;});}
  const pct=v=>v==null?'—':(v>0?'+':'')+cash(v)+'%';
  function renderLookup(){
    const box=$('income-lookup');if(!lookup){box.hidden=true;return;}box.hidden=false;
    const exists=state?.catalog?.rows.some(r=>r.code===lookup.code&&belongs(r)),wrongType=(filter==='etf')!==/^(?:5|159)/.test(lookup.code);
    const reason=filter==='mine'?'持仓由持仓管理维护':exists?'已加入当前标签':wrongType?'证券类型与标签不符':'加入当前标签';
    box.innerHTML=`<div><strong>${esc(lookup.name)} · ${lookup.code}</strong><small>最新价 ${cash(lookup.price)} 元 · 行情快照</small></div><button id="income-add-member" ${memberBusy||filter==='mine'||exists||wrongType?'disabled':''}>${memberBusy?'处理中…':reason}</button>`;
    $('income-add-member').onclick=async()=>{memberBusy=true;renderLookup();try{if(filter==='all')await toggleFocus(lookup.code,true);else{await api('/api/income/member',{pool:filter,code:lookup.code});await load();}}catch(e){$('income-status').textContent=e.message;}finally{memberBusy=false;renderLookup();}};
  }
  function renderOverview(){
    const c=state.catalog||{rows:[]},query=$('income-search').value.trim().toLowerCase();
    const rows=c.rows.filter(r=>belongs(r)&&(!query||(r.name+r.code).toLowerCase().includes(query))).sort((a,b)=>
      filter==='dividend'||filter==='all'
        ? (b.attention?.score??0)-(a.attention?.score??0)||a.code.localeCompare(b.code)
        : (b.attention?.rank||0)-(a.attention?.rank||0)||((a.attention?.rank||b.attention?.rank)?(b.attention?.score||0)-(a.attention?.score||0):0)||(filter==='mine'?Number(b.holding)-Number(a.holding):0)||(b.marketCap||0)-(a.marketCap||0)||a.code.localeCompare(b.code));
    $('income-status').textContent=c.busy?`正在更新：${c.progress||'准备数据'}`:c.error?'更新提示：'+c.error:'股票池更新：'+when(c.updatedAt);
    $('income-pool-refresh').disabled=Boolean(c.busy);
    renderLookup();
    const count=c.rows.filter(belongs).length;
    const pages=Math.max(1,Math.ceil(rows.length/pageSize));
    page=Math.min(pages-1,Math.max(0,page));
    $('watch-count').textContent=(filter==='all'?`日常关注 ${count} / 200 只股票 · ${c.overflow?'超出上限 '+c.overflow+' 只 · ':''}`:'')+`当前匹配 ${rows.length} 只 · 每页50只 · 第 ${page+1} / ${pages} 页`;
    $('watch-page').textContent=`第 ${page+1} / ${pages} 页 · 共 ${rows.length} 只`;
    $('watch-prev').disabled=page===0;
    $('watch-next').disabled=page>=pages-1;
    $('income-pool-note').textContent=`${filter==='all'?'只显示日常关注股票，按分数降序。移出不影响红利质量，持仓和自选由持仓管理维护。搜索可添加池外股票，增减持按临时披露和最近季报分别展示':filter==='dividend'?`按关注分数从高到低排列，同分按代码升序。中证红利每月同步，调出仍保留，手动移除后不再自动加入（已同步${c.constituentCount||0}/100只成分，当前标签${count}只）`:filter==='etf'?'展示手动添加、持仓和宽基雷达ETF':'已保存持仓及自选'}。各标签独立筛选，可手动添加或移除；成分日期 ${c.constituentDate||'待同步'}。这是自定义观察池，不是独立指数；包含北交所92开头成分；保留手动纳入/排除。点击星星评级，每星加3分，再点当前星级清除。关注按当日跌幅、5日跌幅、年线偏离计分：50分重点、30分关注，单日跌幅达到5%直接重点，各项按幅度连续计分至0.1分。过期行情、已知当日除息不标为重点或关注；现价高于目标价5%至持平加10至20分，低于目标价最多加24分。评分仅表示复核优先级。价格为腾讯行情快照，可手动更新；股息率按历史派息情景估算，不保证未来收益。偏离年线=(最新价/前250个已收盘交易日前复权均价−1)×100%，低于年线不代表低估。当日涨跌幅按最新价/昨收−1；5日涨跌幅按行情日最新价/此前第5个交易日前复权收盘价−1，包含当日，数据不足或复权基准日期不匹配显示—。`;
    $('income-market').innerHTML=rows.length?rows.slice(page*pageSize,(page+1)*pageSize).map(r=>`<tr class="attention-${r.attention?.rank||0} ${r.holding?'income-owned':''}"><td data-label="证券"><button class="income-link" data-stock="${r.code}">${esc(r.name)}${r.holding?' <span class="badge">持仓</span>':''}<small>${r.code} · ${r.assetType==='etf'?'ETF':r.indexMember?'中证红利成分':r.pools.includes('dividend')?'红利质量':'关注股票'}</small></button>${securityLinks(r.code)}${filter==='all'?Object.values(r.moves||{}).map(m=>`<small class="move-${m.delta<0?'cut':'add'}">${esc(m.notice)} · ${m.label}<br>${esc(m.group)}${m.change} ${(Math.abs(m.delta)/10000).toLocaleString('zh-CN',{maximumFractionDigits:4})} 万股</small>`).join(''):''}${r.assetType==='etf'?'':`<div class="stock-stars" role="group" aria-label="${esc(r.name)}个人评级">${[1,2,3,4,5].map(n=>`<button type="button" data-rate="${r.code}" data-stars="${r.stars===n?0:n}" aria-pressed="${r.stars===n}" title="${r.stars===n?'清除评级':n+'星 · 加'+n*3+'分'}" aria-label="${r.stars===n?'清除评级':n+'星'}" class="${n<=r.stars?'lit':''}">${n<=r.stars?'★':'☆'}</button>`).join('')}</div>`}</td><td data-label="目标价 / 股息率"><details class="target-editor"><summary>${r.targetPrice==null?'目标价 —':cash(r.targetPrice)+' 元'}<small>目标股息率 ${r.targetYield==null?'—':cash(r.targetYield)+'%'} · 编辑</small></summary><form data-target-form="${r.code}" data-dividend="${r.summary.perShare??''}" class="target-form"><select name="mode" aria-label="目标输入方式"><option value="price" ${r.targetMode!=='yield'?'selected':''}>填写目标价</option><option value="yield" ${r.targetMode==='yield'?'selected':''}>填写目标股息率</option></select><label>目标价（元）<input name="targetPrice" type="number" min="0.000001" step="any" inputmode="decimal" ${r.targetMode==='yield'?'readonly':''} value="${r.targetPrice??''}"></label><label>目标股息率（%）<input name="targetYield" type="number" min="0" step="any" inputmode="decimal" ${r.targetMode!=='yield'?'readonly':''} value="${r.targetYield??''}"></label><small>按近12月每股/份派息换算；空白表示数据不足</small><button type="submit">保存</button><button type="button" data-target-clear="${r.code}">清空</button></form></details><small>现价偏离：${pct(r.attention?.targetDeviation)}</small></td><td data-label="特别关注"><details class="attention-details"><summary><strong class="attention-badge">${esc(r.attention?.label||'待计算')} · ${r.attention?.score?.toFixed(1)??'—'}分</strong></summary>${(r.attention?.reasons||[]).map(x=>`<small>${esc(x)}</small>`).join('')}${(r.attention?.warnings||[]).map(x=>`<small class="warning">${esc(filter==="dividend"?x.replace("不参与关注置顶","请复核分数"):x)}</small>`).join('')}${r.attention?.missing?.length?`<small>缺少：${esc(r.attention.missing.join('、'))}</small>`:''}</details></td><td data-label="价格 / 涨跌"><b>${cash(r.price)}</b><small><span class="${r.dayChange>0?'up':r.dayChange<0?'down':''}">当日 ${pct(r.dayChange)}</span> · <span class="${r.fiveDayChange>0?'up':r.fiveDayChange<0?'down':''}">5日 ${pct(r.fiveDayChange)}</span></small><small>${r.quoteTime?esc(r.quoteTime.slice(4,6)+'-'+r.quoteTime.slice(6,8)+' '+r.quoteTime.slice(8,10)+':'+r.quoteTime.slice(10,12)):'价格待同步'}</small></td><td data-label="偏离年线 · MA250"><span class="annual-deviation ${r.annualDeviation!=null&&r.annualDeviation<0?'below-yearline':''}">${r.annualDeviation==null?'—':(r.annualDeviation>0?'+':'')+cash(r.annualDeviation)+'%'}</span><small>${r.annualDeviation!=null&&r.annualDeviation<0?'▼ 低于年线 · ':''}${r.trend?.ma250?'MA250 '+perShare(r.trend.ma250):esc(r.trend?.error||'年线待同步')}</small><small>${esc(r.trend?.lastDate||'')}${r.trend?.ma250&&r.annualDeviation==null?' · 待更新复权基准':''}</small></td><td data-label="预计股息率"><strong class="income-yield">${r.dividendYield==null?'—':cash(r.dividendYield)+'%'}</strong><small>每股/份 ${perShare(r.summary.perShare)} 元</small>${r.summary.shareChange?'<small class="warning">期间送转，口径待复核</small>':''}${!r.plansAt||Date.now()-r.plansAt>86400000?'<small class="warning">分红待更新</small>':''}</td><td data-label="下次分红时间"><span class="income-date ${r.summary.next.kind==='announced'?'confirmed':''}">${esc(nextText(r.summary.next))}</span></td><td data-label="市值 / 持仓">${cash(r.marketCap)} 亿<small>${r.holding?r.shares.toLocaleString()+(r.assetType==='etf'?' 份':' 股'):r.watched?'自选':'未持仓'}</small></td><td data-label="列表操作">${filter==='mine'||r.watched?'<small>持仓管理自动维护</small>':r.radar?'<small>宽基雷达维护</small>':`<button data-remove-member="${r.code}">移除</button>`}</td></tr>`).join(''):`<tr><td colspan="9" class="empty">${c.busy?'正在准备股票池，请稍候…':filter==='mine'?'尚无持仓，可到「持仓管理」添加。':filter==='etf'?'暂无匹配的手动ETF；可输入代码查询并加入当前标签。':'没有匹配股票；可更新股票池或调整搜索。'}</td></tr>`;

  }

  function renderPortfolio(){
    const p=state?.portfolio;if(!p)return;
    const [year,month]=calendarMonth.split('-').map(Number),first=new Date(Date.UTC(year,month-1,1)),offset=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(year,month,0)).getUTCDate();
    $('income-month-title').textContent=`${year}年 ${month}月`;
    let cells=['一','二','三','四','五','六','日'].map(d=>`<div class="income-weekday">周${d}</div>`).join('');
    for(let i=0;i<Math.ceil((offset+days)/7)*7;i++){
      const d=i-offset+1;if(d<1||d>days){cells+='<div class="income-day outside" aria-hidden="true"></div>';continue;}
      const date=calendarMonth+'-'+String(d).padStart(2,'0'),events=p.events.filter(e=>e.date===date);
      cells+=`<div class="income-day ${date===p.today?'today':''}" aria-label="${date}"><strong>${d}${date===p.today?' · 今天':''}</strong>${events.map(e=>`<button data-stock="${e.code}" class="income-calendar-event event-${e.type}" title="${esc(e.name+' '+e.label+' '+date)}"><span aria-hidden="true">●</span> ${esc(e.name)}<small>${esc(e.label)}</small></button>`).join('')}</div>`;
    }
    $('income-month-grid').innerHTML=cells;
    const forecasts=p.forecasts.filter(f=>f.month===calendarMonth),eventCount=p.events.filter(e=>e.date.startsWith(calendarMonth)).length;
    $('income-month-notes').innerHTML=`<p>${!p.holdingCount?'尚无实际持仓，请到持仓管理填写股数。':eventCount?`本月 ${eventCount} 条已知日期事件。`:'本月暂无已知日期事件。'}</p>${forecasts.length?'<h3>本月历史预测 · 日期尚未公告</h3>'+forecasts.map(f=>`<button data-stock="${f.code}" class="event-forecast">● ${esc(f.name)} · ${esc(f.month)}</button>`).join(' '):''}${p.undated.length?'<h3>持仓待定方案</h3>'+p.undated.map(e=>`<button data-stock="${e.code}">${esc(e.name)} · ${esc(e.period)} · 日期待定</button>`).join(' '):''}<p class="muted">${p.missing.length}只持仓尚无分红数据，${p.staleCount}只缓存待更新。缺失日期不代表没有分红。</p>`;
    $('income-annual-title').textContent=`${p.year} 年度总览 · 我的持仓`;
    $('income-annual-basis').textContent=p.basis;
    const metrics=[['本年度预计收息 · 已知部分',p.total],['已知发放日方案',p.payment],['除息月参考',p.reference],['历史预测补充',p.forecast]];
    $('income-annual-metrics').innerHTML=metrics.map(([label,value])=>`<article><small>${label}</small><strong>¥ ${cash(value)}</strong></article>`).join('');
    const max=Math.max(1,...p.months.map(m=>m.payment+m.reference+m.forecast));let svg='<svg class="income-bars" viewBox="0 0 960 285" role="img" aria-label="'+p.year+'年持仓月度税前分红估算柱状图"><title>各月金额同时列在下方表格，除息月参考不代表到账</title>';
    for(let i=0;i<=4;i++){const y=225-i*48;svg+=`<line x1="65" y1="${y}" x2="950" y2="${y}" class="chart-grid"/><text x="58" y="${y+4}" text-anchor="end" class="chart-label">${cash(max*i/4)}</text>`;}
    p.months.forEach((m,i)=>{let bottom=225;const x=80+i*72,total=m.payment+m.reference+m.forecast;for(const kind of ['payment','reference','forecast']){const height=m[kind]/max*192;svg+=`<rect x="${x}" y="${bottom-height}" width="38" height="${height}" class="bar-${kind}"><title>${m.month}月 · ${kind==='payment'?'已知发放日':kind==='reference'?'除息月参考':'历史预测'}：${cash(m[kind])}元</title></rect>`;bottom-=height;}svg+=`<text x="${x+19}" y="252" text-anchor="middle" class="chart-label">${m.month}月</text><text x="${x+19}" y="${bottom-7}" text-anchor="middle" class="chart-label">${total?cash(total):'—'}</text>`;});
    $('income-annual-chart').innerHTML=svg+'</svg>';
    $('income-annual-note').textContent=`${p.holdingCount}只实际持仓；${p.missing.length}只缺数据、${p.unknownAmounts}笔金额未知、${p.undated.length}笔日期待定未计入。${p.holdingCount?'金额不完整时合计仅代表已知部分。':'请先添加持仓；当前没有收息估算。'}${p.entries.some(e=>e.shareChange)?'期间存在送转，请复核股数口径。':''}`;
    const labels={payment:'发放日方案',reference:'除息月参考',forecast:'历史预测'};
    $('income-annual-rows').innerHTML=p.entries.slice().sort((a,b)=>a.month-b.month).map(e=>`<tr><td><button data-stock="${e.code}" class="income-link">${esc(e.name)}<small>${e.code}</small></button></td><td>${e.month}月 · ${labels[e.kind]}<small>${esc(e.date||'具体日期未知')}</small></td><td>${perShare(e.perShare)}</td><td>${e.shares.toLocaleString()}</td><td>${cash(e.amount)}${e.shareChange?'<small class="warning">送转口径待复核</small>':''}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">暂无本年度可估算的持仓分红。</td></tr>';
  }
  function shiftMonth(step){const [y,m]=calendarMonth.split('-').map(Number);calendarMonth=new Date(Date.UTC(y,m-1+step,1)).toISOString().slice(0,7);renderPortfolio();}
  $('income-month-prev').onclick=()=>shiftMonth(-1);$('income-month-next').onclick=()=>shiftMonth(1);$('income-month-today').onclick=()=>{calendarMonth=state?.portfolio?.today.slice(0,7)||calendarMonth;renderPortfolio();};

  async function openStock(value){code=value;generation++;$('income-selected').textContent=value;$('income-detail').hidden=true;$('income-detail-status').textContent='正在读取股票详情…';if(!$('income-dialog').open)$('income-dialog').showModal();await load();if(!state?.selected?.noticesAt||Date.now()-state.selected.noticesAt>86400000)await sync();}
  document.querySelectorAll('[data-income-tab]').forEach(b=>{b.onclick=()=>tab(b.dataset.incomeTab);b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const names=['overview','manage','schedule','annual'],i=names.indexOf(view),n=e.key==='Home'?0:e.key==='End'?names.length-1:(i+(e.key==='ArrowRight'?1:names.length-1))%names.length;tab(names[n]);document.querySelector(`[data-income-tab="${names[n]}"]`).focus();};});
  document.querySelectorAll('[data-income-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.incomeFilter;page=0;lookup=null;lookupGeneration++;$('income-search').value='';searchOutside();document.querySelectorAll('[data-income-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderOverview();});
  $('income-search').oninput=()=>{page=0;searchOutside();if(state)renderOverview();};
  for(const id of ['income-market','income-month-grid','income-month-notes','income-annual-rows'])$(id).onclick=async e=>{const star=e.target.closest('[data-rate]');
    if(star){
      const group=star.parentElement;
      group.querySelectorAll('button').forEach(b=>b.disabled=true);
      try{await api('/api/income/stars',{code:star.dataset.rate,stars:Number(star.dataset.stars)});await load();}
      catch(err){$('income-status').textContent=err.message;}
      finally{group.querySelectorAll('button').forEach(b=>b.disabled=false);}
      return;
    }
    const clear=e.target.closest('[data-target-clear]');if(clear){clear.disabled=true;try{await api('/api/income/target',{code:clear.dataset.targetClear,targetPrice:null});await load();}catch(err){$('income-status').textContent=err.message;}finally{clear.disabled=false;}return;}const remove=e.target.closest('[data-remove-member]');if(remove){remove.disabled=true;try{if(filter==='all')await toggleFocus(remove.dataset.removeMember,false);else{await api('/api/income/member',{pool:filter,code:remove.dataset.removeMember,remove:true});await load();}}catch(err){$('income-status').textContent=err.message;remove.disabled=false;}return;}const b=e.target.closest('[data-stock]');if(b)openStock(b.dataset.stock);};
  function convertTarget(e){const f=e.target.closest('[data-target-form]');if(!f)return;const y=f.elements.mode.value==='yield',p=f.elements.targetPrice,t=f.elements.targetYield;p.readOnly=y;t.readOnly=!y;const d=f.dataset.dividend===''?null:Number(f.dataset.dividend),v=Number(y?t.value:p.value);const output=y?p:t;output.value=d!==null&&v>0&&(!y||d>0)?String(y?d/v*100:d/v*100):'';}
  $('income-market').oninput=convertTarget;$('income-market').onchange=convertTarget;
  $('income-market').onsubmit=async e=>{const form=e.target.closest('[data-target-form]');if(!form)return;e.preventDefault();const button=form.querySelector('button[type="submit"]');button.disabled=true;try{await api('/api/income/target',{code:form.dataset.targetForm,[form.elements.mode.value==='yield'?'targetYield':'targetPrice']:form.elements[form.elements.mode.value==='yield'?'targetYield':'targetPrice'].value});await load();}catch(err){$('income-status').textContent=err.message;}finally{button.disabled=false;}};
  $('income-close').onclick=()=>$('income-dialog').close();
  $('income-detail-holding').onclick=()=>{const h=state?.holdings.find(r=>r.code===code);$('holding-code').value=code;$('holding-name').value=state?.selected?.name||code;$('holding-shares').value=h?.shares??'';$('holding-cost').value=h?.cost??'';$('income-dialog').close();tab('manage');$('holding-shares').focus();};
  $('income-pool-refresh').onclick=async()=>{try{await api('/api/income/catalog-sync',{});await load();}catch(e){$('income-status').textContent=e.message;}};

  async function load() {
    if(!active||loading)return;loading=true;const g=generation;
    try{const s=await api('/api/income'+(code?'?code='+encodeURIComponent(code):''));if(g===generation)render(s);}
    catch(e){if(g===generation)$('income-status').textContent=e.message;}
    finally{loading=false;if(g!==generation&&active)load();}
  }
  async function sync() {if(!code)return;try{await api('/api/income/sync?code='+encodeURIComponent(code),{});await load();}catch(e){$('income-status').textContent=e.message;}}
  $('income-query').onsubmit=async e=>{e.preventDefault();const value=$('income-code').value.trim(),request=++lookupGeneration;if(!/^(?:(?:60|68|00|30|92|51|52|53|56|58)\d{4}|159\d{3})$/.test(value)){$('income-status').textContent='请输入沪深北股票或ETF六位代码';return;}lookup=null;renderLookup();try{const q=await api('/api/income/lookup?code='+encodeURIComponent(value));if(request===lookupGeneration){lookup=q;renderLookup();}}catch(err){if(request===lookupGeneration)$('income-status').textContent=err.message;}};
  $('income-refresh').onclick=sync;
  $('income-save').onsubmit=async e=>{e.preventDefault();try{const h={code:$('holding-code').value.trim(),name:$('holding-name').value.trim(),shares:$('holding-shares').value,cost:$('holding-cost').value};await api('/api/income/holding',h);code=h.code;generation++;await load();await sync();}catch(err){$('income-status').textContent=err.message;}};
  $('income-holdings').onclick=async e=>{
    const b=e.target.closest('button');if(!b)return;
    const selected=b.dataset.incomeCode||b.dataset.incomeEdit||b.dataset.incomeRemove,h=state.holdings.find(h=>h.code===selected);if(!h)return;
    if(b.dataset.incomeRemove){try{await api('/api/income/holding',{code:h.code,remove:true});await load();}catch(err){$('income-status').textContent=err.message;}return;}
    code=h.code;generation++;$('income-code').value=code;
    if(b.dataset.incomeEdit){$('holding-code').value=h.code;$('holding-name').value=h.name;$('holding-shares').value=h.shares;$('holding-cost').value=h.cost??'';}
    if(b.dataset.incomeCode)await openStock(code);else await load();
  };
  setInterval(()=>{if(active&&!document.querySelector(".target-editor[open]")&&(state?.busy||state?.catalog?.busy))load();},2000);
  return {activate(value){active=value;generation++;if(value){load();}else if($('income-dialog').open)$('income-dialog').close();}};
}
