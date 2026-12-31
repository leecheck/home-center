import {SLOTS,THRESHOLDS,chinaTime,inSession} from './config.mjs';
const median=a=>{const v=[...a].sort((a,b)=>a-b),m=Math.floor(v.length/2);return v.length%2?v[m]:(v[m-1]+v[m])/2;};
const baselineCache=new Map();
function cleanBaseline(days,dates,t) {
  // Retrospective screening uses only days before the analysis date. A day never
  // participates in its own reference. Repeat after removal to unmask outliers.
  const key=JSON.stringify([t,dates.map(d=>[d,SLOTS.map(s=>days.get(d).get(s).amount)])]);
  if(baselineCache.has(key))return baselineCache.get(key);
  const features=new Map(dates.map(d=>{
    let sum=0;const amounts=SLOTS.map(s=>days.get(d).get(s).amount);
    return [d,{amounts,totals:amounts.map(a=>sum+=a),windows:amounts.map((_,i)=>i%24>=2?amounts[i-2]+amounts[i-1]+amounts[i]:null)}];
  }));
  let pool=[...dates];const excluded=[];
  while(pool.length>=t.baselineDays&&pool.length>1) {
    const bad=pool.filter(d=>{
      const refs=pool.filter(x=>x!==d).slice(-t.baselineDays).map(x=>features.get(x)),f=features.get(d);
      return SLOTS.some((_,i)=>{
        const wm=median(refs.map(x=>x.amounts[i])),cm=median(refs.map(x=>x.totals[i]));
        const fm=f.windows[i]===null?null:median(refs.map(x=>x.windows[i]));
        return f.amounts[i]>=t.minAmount&&((wm>0&&f.amounts[i]/wm>=t.window)||(cm>0&&f.totals[i]/cm>=t.cumulative))
          ||f.windows[i]>=t.minAmount*3&&fm>0&&f.windows[i]/fm>=(t.fifteen??3);
      });
    });
    if(!bad.length)break;
    const removed=new Set(bad);excluded.push(...bad);pool=pool.filter(d=>!removed.has(d));
  }
  const result={complete:pool.slice(-t.baselineDays),excluded:excluded.sort(),candidateDays:dates.length};
  if(baselineCache.size>=32)baselineCache.delete(baselineCache.keys().next().value);
  baselineCache.set(key,result);return result;
}
function context(bars,now,thresholds) {
  const {date,time}=chinaTime(now),days=new Map();
  for(const r of bars) {
    if(!SLOTS.includes(r.time.slice(11))||!Number.isFinite(r.amount)||r.amount<0)continue;
    const d=r.time.slice(0,10);
    if(!days.has(d))days.set(d,new Map());
    days.get(d).set(r.time.slice(11),r);
  }
  const dates=[...days.keys()].filter(d=>d<date&&SLOTS.every(s=>days.get(d).has(s))).sort();
  return {date,time,days,...cleanBaseline(days,dates,thresholds),current:days.get(date),thresholds};
}
function measure(c,slot) {
  const {date,complete,current,days,thresholds}=c;
  const base={baselineDays:complete.length,baselineDates:complete,excludedDates:c.excluded,excludedDays:c.excluded.length,candidateDays:c.candidateDays,baselineMethod:'clean-days-v1',requiredDays:thresholds.baselineDays,ready:false,triggered:false,observed:false,time:null,cumulativeRatio:null,windowRatio:null,fifteenRatio:null,amount:null,cumulativeAmount:null,fifteenAmount:null,reason:''};
  if(!slot)return {...base,reason:'今天暂无已完成的5分钟数据'};
  const index=SLOTS.indexOf(slot),slots=SLOTS.slice(0,index+1),row=current.get(slot);
  const start=index<24?0:24,window=SLOTS.slice(Math.max(start,index-2),index+1);
  const result={...base,time:`${date} ${slot}`,amount:row.amount,volume:row.volume??null,price:row.close??null,cumulativeAmount:slots.reduce((n,s)=>n+(current.get(s)?.amount||0),0)};
  if(complete.length<thresholds.baselineDays)return {...result,reason:`无异常完整交易日不足（${complete.length}/${thresholds.baselineDays}），已剔除${c.excluded.length}日，暂停信号`};
  if(!slots.every(s=>current.has(s)))return {...result,reason:'今日分钟数据缺口，暂停信号'};
  const amounts=complete.map(d=>days.get(d).get(slot).amount);
  const totals=complete.map(d=>slots.reduce((n,s)=>n+days.get(d).get(s).amount,0));
  const wm=median(amounts),cm=median(totals);
  if(!(wm>0&&cm>0))return {...result,reason:'历史成交额基线为零'};
  result.windowMedian=wm;result.windowRatio=row.amount/wm;result.cumulativeRatio=result.cumulativeAmount/cm;result.ready=true;
  if(window.length===3) {
    const minutes=Number(window[0].slice(0,2))*60+Number(window[0].slice(3))-5;
    result.fifteenStart=`${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;
    result.fifteenAmount=window.reduce((n,s)=>n+current.get(s).amount,0);
    const fm=median(complete.map(d=>window.reduce((n,s)=>n+days.get(d).get(s).amount,0)));
    result.fifteenMedian=fm;result.fifteenRatio=fm>0?result.fifteenAmount/fm:null;
  }
  result.observed=(row.amount>=thresholds.minAmount&&(result.windowRatio>=thresholds.window||result.cumulativeRatio>=thresholds.cumulative))
    ||(result.fifteenAmount>=thresholds.minAmount*3&&result.fifteenRatio>=(thresholds.fifteen??3));
  return result;
}
export function analyze(bars,now=new Date(),thresholds=THRESHOLDS) {
  const c=context(bars,now,thresholds),slot=c.current&&SLOTS.filter(s=>s<=c.time&&c.current.has(s)).at(-1);
  const result=measure(c,slot);
  result.morning=c.current?.has('11:30')&&c.time>='11:30'?measure(c,'11:30'):null;
  result.reviews=c.current?SLOTS.filter(s=>s<=c.time&&c.current.has(s)).map(s=>measure(c,s)):[];
  result.timeline=SLOTS.map(s=>({time:s,amount:s<=c.time&&c.current?.has(s)?c.current.get(s).amount:null,
    median:c.complete.length===thresholds.baselineDays?median(c.complete.map(d=>c.days.get(d).get(s).amount)):null}));
  if(!result.ready)return result;
  const age=(now.getTime()-Date.parse(result.time+':00+08:00'))/1000;
  result.triggered=result.observed&&inSession(now)&&age>=0&&age<=420;
  if(result.triggered)result.reason='宽基异常成交';
  else if(result.observed)result.reason=c.time>='11:30'&&c.time<'13:00'?'午盘已放量 · 历史回看':'已发生放量 · 历史回看';
  else result.reason=!inSession(now)||age>420?'暂停实时报警 · 保留历史指标':'未触发阈值';
  return result;
}
export function intradaySignals(bars,now=new Date(),thresholds=THRESHOLDS) {
  const c=context(bars,now,thresholds);
  if(!c.current)return [];
  return SLOTS.filter(s=>s<=c.time&&c.current.has(s)).map(s=>measure(c,s)).filter(s=>s.observed);
}
export function reconcileQuote(quote,signal,now=new Date()) {
  if(!quote)return {status:'unavailable',message:'尚无行情快照，暂不能核对'};
  if(!signal.ready)return {status:'unavailable',message:`分钟指标未就绪：${signal.reason||'有效历史基线不足'}；暂不进行两源核对`};
  const clock=chinaTime(now),asOf=chinaTime(new Date(quote.quoted_at*1000));
  const endpoint=signal.time.slice(11);
  const frozen=(endpoint==='11:30'&&clock.time>='11:30'&&clock.time<'13:00')||(endpoint==='15:00'&&clock.time>='15:00');
  const samePoint=Math.abs(quote.quoted_at-Date.parse(signal.time+':00+08:00')/1000)<=15;
  if(asOf.date!==clock.date||(!samePoint&&!frozen))return {status:'unaligned',message:'快照与分钟线时点不同，暂不比较'};
  const difference=quote.amount-signal.cumulativeAmount;
  const differencePct=signal.cumulativeAmount>0?difference/signal.cumulativeAmount*100:null;
  if(differencePct==null)return {status:'unavailable',message:'分钟累计额为零'};
  const warning=Math.abs(differencePct)>5;
  return {status:warning?'warning':'consistent',difference,differencePct,quoteAmount:quote.amount,barAmount:signal.cumulativeAmount,
    quoteTime:asOf.time,barTime:signal.time,message:warning?`快照与分钟累计额相差${Math.abs(differencePct).toFixed(1)}%，待核对`:'两源累计额基本一致'};
}
export function shareChanges(rows) {
  if(!rows.length)return null;
  const latest=rows[0],previous=rows[1];
  const delta=previous?latest.shares-previous.shares:null;
  const sizes=rows.filter(r=>r.nav>0&&r.shares>0).map(({date,shares,nav})=>({date,shares,nav,value:shares*nav}));
  return {sizes,date:latest.date,shares:latest.shares,source:latest.source,previousDate:previous?.date||null,delta,
    fiveIntervalDelta:rows.length>=6?latest.shares-rows[5].shares:null,
    // Only label an estimated subscription amount when NAV dates match exactly.
    nav:latest.nav??null,estimatedSubscription:delta!=null&&latest.nav>0?delta*latest.nav:null};
}
