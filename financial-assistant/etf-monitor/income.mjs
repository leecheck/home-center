import {isEtf,fetchEtfPlans} from './income-etf.mjs';
import {chinaTime} from './config.mjs';
import {portfolioIncome} from './income-portfolio.mjs';

export const validStock=code=>/^(60|68|00|30|92)\d{4}$/.test(code);
export const validInstrument=code=>validStock(code)||isEtf(code);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}/.test(v)?v.slice(0,10):null;
const number=v=>v==null||v===''||v==='-'?null:Number.isFinite(Number(v))?Number(v):null;
const round=v=>Math.round((v+Number.EPSILON)*100)/100;
export function normalizePlans(rows,code) {
  const unique=new Map();
  for(const r of rows) {
    if(r.SECURITY_CODE!==code||!day(r.REPORT_DATE))continue;
    const perTen=number(r.PRETAX_BONUS_RMB),status=String(r.ASSIGN_PROGRESS||'未知');
    const row={id:day(r.REPORT_DATE),code,name:r.SECURITY_NAME_ABBR||code,period:day(r.REPORT_DATE),status,
      implemented:status==='实施分配',cancelled:/取消|终止|不分配|不分红/.test(status),
      perShare:perTen!=null&&perTen>=0?perTen/10:null,recordDate:day(r.EQUITY_RECORD_DATE),exDate:day(r.EX_DIVIDEND_DATE),paymentDate:null,
      announcementDate:day(r.NOTICE_DATE),planDate:day(r.PLAN_NOTICE_DATE),description:String(r.IMPL_PLAN_PROFILE||''),
      bonusSharesPerTen:number(r.BONUS_IT_RATIO),sourceUrl:`https://data.eastmoney.com/yjfp/detail/${code}.html`};
    const old=unique.get(row.id);
    if(!old||(row.announcementDate||'')>(old.announcementDate||'')||row.announcementDate===old.announcementDate&&row.implemented&&!old.implemented)unique.set(row.id,row);
  }
  return [...unique.values()].sort((a,b)=>b.period.localeCompare(a.period));
}
export function normalizeNotices(rows,code) {
  const seen=new Set();return rows.filter(r=>r.codes?.some(x=>x.stock_code===code)&&/^AN\d+$/.test(r.art_code)&&/分红|利润分配|派息|股息|权益分派/.test(r.title||''))
    .filter(r=>!seen.has(r.art_code)&&seen.add(r.art_code)).map(r=>({id:r.art_code,title:r.title,date:day(r.notice_date),
      market:/H股/.test(r.title)?'含港股内容，请核对适用市场':'A股公告线索',url:`https://data.eastmoney.com/notices/detail/${code}/${r.art_code}.html`}));
}
export function incomeSummary(plans,shares=0,now=new Date(),hasData=true) {
  const today=chinaTime(now).date,cutoff=new Date(today+'T00:00:00Z');cutoff.setUTCFullYear(cutoff.getUTCFullYear()-1);
  const since=cutoff.toISOString().slice(0,10);
  const implemented=plans.filter(p=>p.implemented&&!p.cancelled&&p.exDate&&p.exDate<=today);
  const recent=implemented.filter(p=>p.exDate>since),hasHistory=implemented.length>0;
  const unknownCash=recent.some(p=>p.perShare==null),perShare=!hasData||!hasHistory||unknownCash?null:recent.reduce((n,p)=>n+p.perShare,0);
  const pending=plans.filter(p=>!p.cancelled&&p.perShare!==0&&(!p.exDate||p.exDate>today)&&(p.announcementDate||p.planDate||p.period)>=`${Number(today.slice(0,4))-1}-01-01`);
  const fixed=pending.filter(p=>p.implemented&&p.exDate>=today).sort((a,b)=>a.exDate.localeCompare(b.exDate))[0];
  const groups=new Map();
  for(const p of implemented.filter(p=>p.assetType!=='etf'&&p.perShare>0&&p.exDate>=`${Number(today.slice(0,4))-3}-01-01`)) {
    const phase=p.period.slice(5);if(!groups.has(phase))groups.set(phase,[]);groups.get(phase).push(p);
  }
  const forecasts=[];
  for(const [phase,list] of groups) {
    const samples=list.sort((a,b)=>b.exDate.localeCompare(a.exDate)).slice(0,3);
    if(new Set(samples.map(p=>p.period.slice(0,4))).size<2||samples[0].exDate<since)continue;
    const months=samples.map(p=>Number(p.exDate.slice(5,7))).sort((a,b)=>a-b);
    if(months.at(-1)-months[0]>2)continue;
    const month=months[Math.floor(months.length/2)];let year=Math.max(Number(today.slice(0,4)),Number(samples[0].exDate.slice(0,4))+1);
    if(year===Number(today.slice(0,4))&&month<Number(today.slice(5,7)))year++;
    forecasts.push({month:`${year}-${String(month).padStart(2,'0')}`,phase,samples:samples.map(p=>p.exDate)});
  }
  forecasts.sort((a,b)=>a.month.localeCompare(b.month));
  const next=fixed?{kind:'announced',date:fixed.exDate,label:'已公告除息日',period:fixed.period}:pending.length?{kind:'pending',label:'已有分红方案，具体除息日期待定'}:forecasts.length?{kind:'estimated',label:'历史月份参考',...forecasts[0]}:{kind:'unknown',label:'暂无足够记录预测下一次分红'};
  return {since,today,perShare:perShare==null?null:Math.round(perShare*1e6)/1e6,annualEstimate:perShare==null?null:round(perShare*shares),
    basisCount:recent.length,next,forecasts,pendingCount:pending.length,
    missingAmount:unknownCash,shareChange:recent.some(p=>p.bonusSharesPerTen>0),
    basis:'近12个月按除息日统计的已实施税前现金分红 × 当前持股；作为未来一年情景估算，不代表已到账或保证收益'};
}
async function json(url) {
  const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0',Referer:'https://data.eastmoney.com/'},signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw new Error(`数据源 HTTP ${r.status}`);return r.json();
}
export async function fetchPlans(code) {
  if(isEtf(code))return fetchEtfPlans(code);
  const u=new URL('https://datacenter-web.eastmoney.com/api/data/v1/get');
  u.search=new URLSearchParams({reportName:'RPT_SHAREBONUS_DET',columns:'ALL',filter:`(SECURITY_CODE="${code}")`,pageNumber:'1',pageSize:'200',sortColumns:'REPORT_DATE',sortTypes:'-1'});
  const j=await json(u);
  if(j.success!==true||!Array.isArray(j.result?.data))throw new Error('分红数据未返回有效记录，保留已有缓存');
  if(j.result.pages>1)throw new Error('分红历史超过单页范围，暂不用于年度估算');
  return normalizePlans(j.result.data,code);
}
export async function fetchNotices(code) {
  if(isEtf(code))return {items:[],scanned:0,oldest:null,limited:true,sourceUrl:`https://fundf10.eastmoney.com/jjgg_${code}_2.html`,coverageNote:'ETF公告请查看基金分红公告页；当前未逐条同步公告。'};
  const u=new URL('https://np-anotice-stock.eastmoney.com/api/security/ann');
  u.search=new URLSearchParams({sr:'-1',page_size:'100',page_index:'1',ann_type:'A',stock_list:code});
  const j=await json(u);if(!Array.isArray(j.data?.list))throw new Error('公告接口响应无效，保留已有缓存');
  const list=j.data.list;return {items:normalizeNotices(list,code),scanned:list.length,oldest:day(list.at(-1)?.notice_date),limited:true};
}
export class IncomeMonitor {
  constructor(store,sources={plans:fetchPlans,notices:fetchNotices}) {
    this.db=store.db;this.sources=sources;this.busy=null;this.lastAttempt=0;
    this.db.exec(`CREATE TABLE IF NOT EXISTS income_holdings(code TEXT PRIMARY KEY,name TEXT NOT NULL,shares INTEGER NOT NULL,cost REAL,updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS income_cache(code TEXT PRIMARY KEY,plans TEXT,notices TEXT,plans_at INTEGER,notices_at INTEGER,error TEXT,attempted_at INTEGER);`);
  }
  holdings(){return this.db.prepare('SELECT * FROM income_holdings ORDER BY updated_at DESC,code').all().map(h=>({...h,assetType:isEtf(h.code)?'etf':'stock'}));}
  save(input) {
    const {code}=input,shares=Number(input.shares),cost=input.cost==null||input.cost===''?null:Number(input.cost);
    if(!validInstrument(code)||input.shares==null||input.shares===''||!Number.isSafeInteger(shares)||shares<0||shares>1e10||cost!=null&&(!Number.isFinite(cost)||cost<0))throw new Error('请输入沪深股票或ETF代码、有效持有数量和非负成本');
    if(!this.holdings().some(h=>h.code===code)&&this.holdings().length>=50)throw new Error('最多保存50只股票');
    const name=String(input.name||code).trim().slice(0,40)||code;
    this.db.prepare('INSERT INTO income_holdings VALUES(?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,shares=excluded.shares,cost=excluded.cost,updated_at=excluded.updated_at').run(code,name,shares,cost,Date.now());
  }
  remove(code){if(!validInstrument(code))throw new Error('代码无效');this.db.prepare('DELETE FROM income_holdings WHERE code=?').run(code);}
  cached(code){const r=this.db.prepare('SELECT * FROM income_cache WHERE code=?').get(code);return r?{...r,plans:r.plans?JSON.parse(r.plans):[],notices:r.notices?JSON.parse(r.notices):null}:null;}
  state(code,now=new Date()) {
    const holdings=this.holdings().map(h=>{const c=this.cached(h.code);return {...h,name:c?.plans?.[0]?.name||h.name,summary:incomeSummary(c?.plans||[],h.shares,now,Boolean(c?.plans_at)),stale:!c?.plans_at||now.getTime()-c.plans_at>86400000};});
    const selected=code||holdings[0]?.code||null,c=selected?this.cached(selected):null,h=holdings.find(x=>x.code===selected);
    const unknown=holdings.filter(x=>x.summary.annualEstimate==null),stale=holdings.filter(x=>x.stale);
    return {portfolio:portfolioIncome(holdings.map(h=>{const c=this.cached(h.code);return {...h,plans:c?.plans||[],plansAt:c?.plans_at};}),chinaTime(now).date),busy:this.busy,holdings,knownAnnualEstimate:round(holdings.reduce((n,x)=>n+(x.summary.annualEstimate??0),0)),unknownCount:unknown.length,staleCount:stale.length,
      selected:selected?{code:selected,assetType:isEtf(selected)?'etf':'stock',name:c?.plans?.[0]?.name||h?.name||selected,shares:h?.shares||0,plans:c?.plans||[],notices:c?.notices||null,plansAt:c?.plans_at||null,noticesAt:c?.notices_at||null,error:c?.error||null,attemptedAt:c?.attempted_at||null,summary:incomeSummary(c?.plans||[],h?.shares||0,now,Boolean(c?.plans_at))}:null};
  }
  async sync(code) {
    if(!validInstrument(code))throw new Error('暂支持沪深股票与ETF六位代码');
    if(this.busy)throw new Error('已有股票正在同步');this.busy=code;
    this.db.prepare('INSERT OR IGNORE INTO income_cache(code) VALUES(?)').run(code);
    const errors=[];
    try {
      for(const kind of ['plans','notices'])try {
        const result=await this.sources[kind](code);
        this.db.prepare(`UPDATE income_cache SET ${kind}=?,${kind}_at=? WHERE code=?`).run(JSON.stringify(result),Date.now(),code);
      }catch(e){errors.push(`${kind==='plans'?'分红':'公告'}：${e.message}`);}
      this.db.prepare('UPDATE income_cache SET error=?,attempted_at=? WHERE code=?').run(errors.join('；')||null,Date.now(),code);
    }finally{this.busy=null;}
  }
  async tick(now=Date.now()) {
    if(this.busy||now-this.lastAttempt<3600000)return;this.lastAttempt=now;
    for(const h of this.holdings()) {
      const c=this.cached(h.code);if(!c?.attempted_at||now-c.attempted_at>=86400000)await this.sync(h.code);
    }
  }
}
