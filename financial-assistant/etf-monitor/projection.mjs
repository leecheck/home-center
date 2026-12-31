import {chinaTime} from './config.mjs';

// Estimates are display-only; they must never enter completed bars or alert rules.
export function projectCurrentWindow(signal,quote,snapshots,now=new Date()) {
  const clock=chinaTime(now),minutes=Number(clock.time.slice(0,2))*60+Number(clock.time.slice(3));
  const unavailable=reason=>({available:false,reason});
  if(clock.weekday===0||clock.weekday===6||!((minutes>=570&&minutes<690)||(minutes>=780&&minutes<900)))return unavailable('非连续交易时段，不估算未完成柱');
  const startMinutes=Math.floor(minutes/5)*5;
  const fmt=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
  const start=fmt(startMinutes),end=fmt(startMinutes+5),startAt=Date.parse(`${clock.date}T${start}:00+08:00`)/1000;
  if(!quote||!Number.isFinite(quote.amount))return unavailable('等待实时成交额');
  const age=now.getTime()/1000-quote.quoted_at;
  if(age< -5||age>75||quote.quoted_at<startAt||quote.quoted_at>=startAt+300)return unavailable('快照延迟，等待本区间新采样');
  const samples=[...snapshots.filter(s=>s.source===quote.source&&s.quoted_at>=startAt&&s.quoted_at<=quote.quoted_at),quote]
    .sort((a,b)=>a.quoted_at-b.quoted_at).filter((s,i,a)=>!i||s.quoted_at!==a[i-1].quoted_at);
  const first=samples[0];
  if(!first)return unavailable('等待本区间同源采样');
  const coverageSeconds=quote.quoted_at-first.quoted_at;
  if(coverageSeconds<30)return unavailable('同源采样不足30秒，等待下一次快照');
  for(let i=1;i<samples.length;i++) {
    if(samples[i].amount<samples[i-1].amount)return unavailable('累计额回退，暂停估算');
    if(samples[i].quoted_at-samples[i-1].quoted_at>90)return unavailable('区间采样中断，暂停估算');
  }
  const partialAmount=quote.amount-first.amount,projectedAmount=partialAmount/coverageSeconds*300;
  const historicalMedian=signal.timeline?.find(r=>r.time===end)?.median??null;
  const projectedRatio=historicalMedian>0?projectedAmount/historicalMedian:null;
  const previousRatio=signal.time===`${clock.date} ${start}`?signal.windowRatio:null;
  const changePct=projectedRatio!=null&&previousRatio>0?(projectedRatio/previousRatio-1)*100:null;
  return {available:true,start,end,asOf:quote.quoted_at,source:quote.source,partialAmount,projectedAmount,historicalMedian,projectedRatio,
    previousRatio,changePct,trend:changePct==null?'待比较':changePct>10?'增强':changePct< -10?'减弱':'基本持平',
    elapsedSeconds:quote.quoted_at-startAt,coverageSeconds,initialGapSeconds:first.quoted_at-startAt,partialCoverage:first.quoted_at>startAt+45};
}
