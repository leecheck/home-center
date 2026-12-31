const $=id=>document.getElementById('fund-'+id);
const esc=v=>String(v??'—').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const fmt=n=>n==null?'—':(n/10000).toLocaleString('zh-CN',{maximumFractionDigits:4});
const types=['全部','增持','进展公告','新上榜','减持','持平','退出前十','缺上期','待核对'];
$('type').innerHTML=types.map(x=>'<option>'+x+'</option>').join('');
let focus=new Set(),scope='关注动态';
let caps={},personal=new Map(),lens='全部股票';
const stockCount=rows=>new Set(rows.map(x=>x.code)).size;
function increasingGroups(rows){
 const byCode=new Map();
 for(const x of rows){
  if(!(x.delta>0))continue;
  if(!byCode.has(x.code))byCode.set(x.code,new Set());
  byCode.get(x.code).add(x.group);
 }
 return byCode;
}
function noticeLink(x){
 return /^https:\/\/data\.eastmoney\.com\/notices\/detail\/\d{6}\/AN\d+\.html$/.test(x.url)
  ?`<a href="${x.url}" target="_blank" rel="noopener noreferrer">公告 ↗</a>`:'';
}
function timeline(code){
 const records=reports.flatMap(r=>r.rows.filter(x=>x.code===code).map(x=>({...x,period:r.live?x.kind:'季报 · '+r.date})))
  .sort((a,b)=>String(b.notice||'').localeCompare(a.notice||''));
 const stock=personal?.get(code);
 $('name').textContent=records[0].name+' · '+code;
 $('personal').textContent=[stock?.holding?'我的持仓':'',stock?.pools?.includes('dividend')?'红利质量':'',
  stock?.stars?'★ '+stock.stars+' 星':'',stock?.targetPrice?'目标价 '+stock.targetPrice.toFixed(2)+' 元':''].filter(Boolean).join('  ·  ');
 $('list').innerHTML=records.map(x=>`<section><small>${esc(x.notice)} · ${esc(x.period)} ${noticeLink(x)}</small>
  <h3>${esc(x.group)} · ${esc(x.status)} <span class="${x.delta>0?'up':x.delta<0?'down':''}">${x.delta==null?'':(x.delta>0?'+':'')+fmt(x.delta)+' 万股'}</span></h3>
  <div>${esc(x.holder)}</div><small>${esc([x.start,x.end].filter(Boolean).join(' 至 '))} ${esc(x.title||'')}</small>
  <div>披露持股 ${x.current==null?'未知':fmt(x.current)+' 万股'}</div></section>`).join('');
 $('history').showModal();
}
$('data').onclick=e=>{const b=e.target.closest('[data-timeline]');if(b)timeline(b.dataset.timeline);};
$('lenses').onclick=e=>{const b=e.target.closest('[data-lens]');if(b){lens=b.dataset.lens;limit=50;draw();}};

try{const saved=localStorage.getItem('fundMinCap');if(saved!==null&&[...$('cap').options].some(o=>o.value===saved))$('cap').value=saved;}catch{}
let active=false,timer,group='全部',reports=[],limit=50;
function draw(){
 const r=reports.find(a=>a.date===$('date').value);
 if(!r)return;
 const q=$('search').value.trim().toLowerCase();
 const inside=x=>focus.has(x.code);
 const scopes={
  关注动态:x=>inside(x)&&x.delta!=null&&x.delta!==0,
  池内减持:x=>inside(x)&&x.delta<0,
  池内增持:x=>inside(x)&&x.delta>0,
  池外增持:x=>!inside(x)&&x.delta>0,
  全部披露:()=>true
 };
 const matches=r.rows.filter(x=>inside(x)||!caps[x.code]||caps[x.code]>=Number($('cap').value)).filter(x=>(x.name+x.code+x.holder).toLowerCase().includes(q));
 $('scope').innerHTML=Object.entries(scopes).map(([label,fn])=>`<button data-scope="${label}" aria-pressed="${scope===label}">${label} · ${stockCount(matches.filter(fn))} 只</button>`).join('');
 const subset=matches.filter(scopes[scope]).filter(x=>($('type').value==='增持'&&x.delta>0)||$('type').value==='全部'||x.status===$('type').value);
 $('groups').innerHTML=['全部','国新','诚通','汇金','社保基金','养老金'].map(g=>
  `<button aria-pressed="${group===g}" data-group="${g}">${g} · ${stockCount(subset.filter(x=>g==='全部'||x.group===g))+'只'}</button>`).join('');
 const base=subset.filter(x=>group==='全部'||x.group===group);
 const increases=increasingGroups(r.rows);
 const filters={
  全部股票:()=>true,
  我的持仓:x=>personal?.get(x.code)?.holding,
  红利质量:x=>personal?.get(x.code)?.pools?.includes('dividend'),
  多类增持:x=>increases.get(x.code)?.size>=2
 };
 if(!personal&&['我的持仓','红利质量'].includes(lens))lens='全部股票';
 $('lenses').innerHTML=Object.entries(filters).map(([label,fn])=>{
  const disabled=!personal&&['我的持仓','红利质量'].includes(label);
  return `<button data-lens="${label}" aria-pressed="${label===lens}" ${disabled?'disabled':''}>${label}<strong>${disabled?'暂不可用':stockCount(base.filter(fn))+' 只'}</strong></button>`;
 }).join('');
 const rows=base.filter(filters[lens]);
 const byCode=new Map();
 for(const x of rows){
  if(!byCode.has(x.code))byCode.set(x.code,[]);
  byCode.get(x.code).push(x);
 }
 const expanded=new Set([...$('data').querySelectorAll('details[open]')].map(x=>x.dataset.code));
 $('count').textContent=r.live?'近90天 · '+new Set(rows.map(x=>x.code)).size+' 只股票 / '+rows.length+' 条披露 · 按披露日期倒序 · 进展公告为累计口径或待核对线索':`${r.date} 对比 ${r.previousDate} · 本期已披露 ${r.coverage} 家 · 筛选结果 ${new Set(rows.map(x=>x.code)).size} 只股票 / ${rows.length} 条账户记录 · 按变动股数绝对值排序`;
 $('data').innerHTML=[...byCode.values()].slice(0,limit).map(records=>{
  const x=records[0];
  const extra=records.length===1?'':`<details class="fund-rest" data-code="${x.code}" ${expanded.has(x.code)?'open':''}>
    <summary>另有 ${records.length-1} 条匹配记录 · ${[...new Set(records.slice(1).map(y=>y.group))].join('、')}</summary>
    ${records.slice(1).map(y=>`<div><span>${esc(y.holder)}<small>${esc(y.notice)} · ${esc(y.kind||'季报')} ${noticeLink(y)}</small></span>
    <span>${r.live?esc(y.title||[y.start,y.end].filter(Boolean).join(' 至 ')):'上期 '+fmt(y.previous)+' 万股'}</span>
    <span>披露持股 ${fmt(y.current)} 万股</span>
    <strong class="${y.delta>0?'up':y.delta<0?'down':''}">${esc(y.status)} ${y.delta>0?'+':''}${fmt(y.delta)} 万股</strong></div>`).join('')}</details>`;
  const market=x.code.startsWith('6')?'SH':x.code.startsWith('92')?'BJ':'SZ';
  const stock=personal?.get(x.code),groups=increases.get(x.code);
  const tags=[records.some(y=>y.delta<0)&&records.some(y=>y.delta>0)?'增减并存':'',inside(x)?'关注池':'',stock?.holding?'持仓':'',stock?.pools?.includes('dividend')?'红利质量':'',stock?.stars?'★'+stock.stars:'',groups?.size>=2?groups.size+'类增持':''].filter(Boolean);
  return `<article><div><a target="_blank" rel="noopener noreferrer" href="https://emweb.securities.eastmoney.com/PC_HSF10/ShareholderResearch/Index?type=web&code=${market+x.code}">${esc(x.name)} ↗</a><small>${x.code} · ${x.group}</small><small>${caps[x.code]?'总市值 '+caps[x.code].toLocaleString('zh-CN')+' 亿':'市值待补'}</small><small class="fund-tags">${tags.join(' · ')}</small><button data-timeline="${x.code}">时间线 →</button>${!inside(x)?`<button data-join="${x.code}">加入关注</button>`:''}</div>
   <div>${esc(x.holder)}<small>披露日 ${esc(x.notice)} ${noticeLink(x)}</small></div>
   ${r.live?`<div><small>${esc(x.kind)}</small>${esc(x.title||[x.start,x.end].filter(Boolean).join(' 至 '))}</div>`:`<div><small>上期（万股）</small>${fmt(x.previous)}</div>`}
   <div><small>${r.live?'披露持股':'本期'}（万股）</small>${fmt(x.current)}</div>
   <div class="${x.delta>0?'up':x.delta<0?'down':''}"><small>${x.status} · 万股</small><b>${x.delta>0?'+':''}${fmt(x.delta)}</b></div>${extra}</article>`;
 }).join('')||'<p>该筛选下暂无记录。可切换到“全部股票”，或调整市值、机构与变动类型。</p>';
 $('more').hidden=byCode.size<=limit;
}
async function load(refresh=false,withPersonal=false){
 clearTimeout(timer);
 try{
  if(refresh&&!(await fetch('/api/sync?kind=funds',{method:'POST'})).ok)throw Error('更新未启动');
  const [response,income]=await Promise.all([fetch('/api/funds'),withPersonal?
   fetch('/api/income').then(r=>r.json()).then(d=>new Map(d.catalog.rows.map(x=>[x.code,x]))).catch(()=>null):personal]);
  personal=income;
  if(!response.ok)throw Error('读取失败');
  const d=await response.json();
  $('sync').disabled=d.busy;
  $('info').textContent=[d.latest?.updated?'临时披露检查 '+new Date(d.latest.updated).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}):'暂无快照',d.latestError,d.latest?.failed?'部分公告原文待重试':'',d.busy?'正在更新 '+(d.progress||''):d.error].filter(Boolean).join(' · ');
  const prev=$('date').value;
  focus=new Set(d.focus||[]);
  caps=d.caps||{};
  reports=[{date:'最新披露',live:true,rows:d.latest?.rows||[]},...d.reports];
  $('date').innerHTML=reports.map(r=>`<option>${r.date}</option>`).join('');
  if(reports.some(r=>r.date===prev))$('date').value=prev;
  draw();
  if(active)timer=setTimeout(()=>load(),d.busy?4000:300000);
 }catch(e){$('info').textContent=e.message;$('sync').disabled=false;}
}
$('sync').onclick=()=>load(true);
$('scope').onclick=e=>{
 const label=e.target.dataset.scope;if(!label)return;
 scope=label;group='全部';lens='全部股票';limit=50;$('type').value='全部';draw();
};
$('data').addEventListener('click',async e=>{
 const b=e.target.closest('[data-join]');if(!b)return;
 b.disabled=true;
 try{
  const res=await fetch('/api/income/focus',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:b.dataset.join,include:true})});
  if(!res.ok)throw Error((await res.json()).error);
  focus.add(b.dataset.join);draw();$('info').textContent='已加入日常关注 · '+b.dataset.join;
 }catch(err){$('info').textContent=err.message;b.disabled=false;}
});
$('more').onclick=()=>{limit+=50;draw();};
$('groups').onclick=e=>{if(e.target.dataset.group){group=e.target.dataset.group;limit=50;draw();}};
for(const id of ['date','type','search','cap'])$(id).oninput=()=>{if(id==='cap')try{localStorage.setItem('fundMinCap',$('cap').value);}catch{}if(id==='date')$('type').value='全部';
if(id==='type'&&$('type').value!=='全部')scope='全部披露';
if(id==='search'&&$('search').value.trim())scope='全部披露';limit=50;draw();};
export function activateFunds(on){active=on;clearTimeout(timer);if(on)load(false,true);}
