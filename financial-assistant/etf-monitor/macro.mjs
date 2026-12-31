import {UNIVERSE,chinaTime} from './config.mjs';

const broad=['沪深300','上证50','中证500','中证1000'];
export const INDEXES=[
  {code:'sh000001',name:'上证指数',short:'沪',groups:broad,note:'沪深宽基池作为大盘资金背景，不代表上证指数成分成交'},
  {code:'sz399001',name:'深证成指',short:'深',groups:broad,note:'与沪市共用沪深宽基观测池，两图事件不可相加'},
  {code:'sz399006',name:'创业板指',short:'创',groups:['创业板'],note:'叠加创业板 ETF 观测池的已记录异动'},
  {code:'sh000688',name:'科创50',short:'科',groups:['科创50'],note:'叠加科创50 ETF 观测池的已记录异动'},
];
const number=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
export function parseIndexBars(payload,code,period,now=new Date()) {
  if(payload.code!==0)throw new Error(payload.msg||'指数接口返回错误');
  const rows=payload.data?.[code]?.[period];
  if(!Array.isArray(rows))throw new Error(`${code} ${period} 数据缺失`);
  const today=chinaTime(now).date,byDate=new Map();
  for(const r of rows) {
    if(!Array.isArray(r)||!/^\d{4}-\d{2}-\d{2}$/.test(r[0])||r[0]>today)continue;
    const [open,close,high,low,volume]=r.slice(1,6).map(number);
    if(![open,close,high,low].every(n=>n>0)||high<Math.max(open,close)||low>Math.min(open,close)||volume==null||volume<0)continue;
    const date=period==='month'?r[0].slice(0,7):r[0];
    byDate.set(date,{date,asOf:r[0],open,close,high,low,volume,source:'tencent/index'});
  }
  return [...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function fetchIndexBars(index,period,now=new Date()) {
  const url=new URL('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get');
  url.searchParams.set('param',`${index.code},${period},,,${period==='day'?800:120},qfq`);
  const r=await fetch(url,{headers:{Referer:'https://gu.qq.com/','User-Agent':'Mozilla/5.0'},signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw new Error(`指数接口 HTTP ${r.status}`);
  const rows=parseIndexBars(await r.json(),index.code,period,now);
  if(!rows.length)throw new Error(`${index.name} ${period} 无有效数据`);
  return rows;
}

// Only individual ETF events count. Group/cross alerts describe the same trades.
// Use one 5-minute amount per ETF/time; never sum overlapping 15-minute windows.
export function aggregateEvents(events,index,period) {
  const items=new Map(UNIVERSE.map(x=>[x.code,x])),seen=new Set(),buckets=new Map();
  for(const event of events) {
    const item=items.get(event.code),key=`${event.code}/${event.time}`;
    if(event.kind!=='volume'||!item||!index.groups.includes(item.group)||seen.has(key))continue;
    seen.add(key);
    const detail=event.detail||{},date=event.time.slice(0,period==='month'?7:10);
    if(!buckets.has(date))buckets.set(date,{date,count:0,amount:0,missingAmounts:0,volume:0,missingVolumes:0,maxRatio:null,events:[],codes:[],days:[]});
    const b=buckets.get(date),amount=number(detail.amount),volume=number(detail.volume??event.barVolume);
    const ratios=[detail.windowRatio,detail.fifteenRatio,detail.cumulativeRatio].filter(x=>Number.isFinite(x));
    const strength=ratios.length?Math.max(...ratios):null;
    b.count++;if(amount!=null&&amount>=0)b.amount+=amount;else b.missingAmounts++;
    if(volume!=null&&volume>=0)b.volume+=volume;else b.missingVolumes++;
    if(strength!=null)b.maxRatio=Math.max(b.maxRatio||0,strength);
    b.codes.push(item.code);b.days.push(event.time.slice(0,10));
    b.events.push({id:event.id,code:item.code,name:item.name,time:event.time,amount,volume,price:detail.price??event.barClose??null,
      windowRatio:detail.windowRatio??null,fifteenRatio:detail.fifteenRatio??null,cumulativeRatio:detail.cumulativeRatio??null,replay:Boolean(detail.replay)});
  }
  return [...buckets.values()].map(b=>({...b,codes:[...new Set(b.codes)],days:[...new Set(b.days)]})).sort((a,b)=>a.date.localeCompare(b.date));
}
export class MacroMonitor {
  constructor(store,fetcher=fetchIndexBars){this.store=store;this.fetcher=fetcher;this.busy=false;this.lastAttempt=0;}
  async sync(now=new Date()) {
    if(this.busy)return {accepted:false};
    this.busy=true;this.lastAttempt=now.getTime();this.store.job('indexes','running',{});
    let records=0;const warnings=[];
    try {
      for(const index of INDEXES)for(const period of ['day','month'])try {
        const rows=await this.fetcher(index,period,now);this.store.saveIndexBars(index.code,period,rows);records+=rows.length;
      }catch(e){warnings.push(`${index.name}/${period}：${e.message}`);}
      this.store.job('indexes',!records?'failed':warnings.length?'partial':'success',{records,warnings});
      return {accepted:true,records,warnings};
    }finally{this.busy=false;}
  }
  tick(now=new Date()) {
    // Independent from minute requests, at most every 30 minutes, including startup.
    if(!this.busy&&now.getTime()-this.lastAttempt>=30*60_000)return this.sync(now);
  }
  state(period='day',now=new Date()) {
    const events=this.store.volumeEvents(),today=chinaTime(now).date;
    return {period,now:now.toISOString(),busy:this.busy,job:this.store.jobs().find(x=>x.name==='indexes')||null,
      eventCoverage:{first:events[0]?.time||null,last:events.at(-1)?.time||null,count:events.length},
      indexes:INDEXES.map(index=>{
        const bars=this.store.indexBars(index.code,period),buckets=aggregateEvents(events,index,period);
        const keys=new Set(bars.map(x=>x.date));
        return {...index,bars,markers:buckets.filter(x=>keys.has(x.date)),unplaced:buckets.filter(x=>!keys.has(x.date)),
          latestDate:bars.at(-1)?.asOf||null,today,pool:UNIVERSE.filter(x=>index.groups.includes(x.group)).map(x=>x.code)};
      })};
  }
}
