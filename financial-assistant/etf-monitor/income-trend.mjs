import {chinaTime} from './config.mjs';
export function annualLine(rows,asOf){
  const unique=new Map();
  for(const r of rows){const price=Number(r[2]);if(/^\d{4}-\d{2}-\d{2}$/.test(r[0])&&r[0]<asOf&&Number.isFinite(price)&&price>0)unique.set(r[0],price);}
  const sorted=[...unique].sort((a,b)=>a[0].localeCompare(b[0])).slice(-250);
  return {recentCloses:sorted.slice(-10),ma250:sorted.length===250?sorted.reduce((n,r)=>n+r[1],0)/250:null,count:sorted.length,lastDate:sorted.at(-1)?.[0]||null,asOf,source:'腾讯前复权日线',error:sorted.length<250?'不足250个已收盘交易日':null};
}
export function fiveDayChange(price,quoteTime,trend){
  const date=quoteTime?.slice(0,8),basis=trend?.asOf?.replaceAll('-','');
  if(!(price>0)||!date||date!==basis)return null;
  const closes=(trend?.recentCloses||[]).filter(([d,p])=>d.replaceAll('-','')<date&&p>0).slice(-5);
  return closes.length===5?(price/closes[0][1]-1)*100:null;
}
export function deviation(price,quoteTime,trend){
  const date=quoteTime?.slice(0,8),basis=trend?.asOf?.replaceAll('-','');
  if(!(price>0)||!(trend?.ma250>0)||!date||!basis||date>basis||trend.error)return null;
  return (price/trend.ma250-1)*100;
}
export async function fetchAnnualLine(code,now=new Date()){
  const symbol=(/^92/.test(code)?'bj':/^[56]/.test(code)?'sh':'sz')+code,asOf=chinaTime(now).date;
  const u=new URL('https://web.ifzq.gtimg.cn/appstock/app/fqkline/get');u.searchParams.set('param',`${symbol},day,,,320,qfq`);
  const r=await fetch(u,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error(`年线接口 HTTP ${r.status}`);
  const j=await r.json(),data=j.data?.[symbol];
  // Do not silently substitute unadjusted bars when adjusted data is absent.
  if(!Array.isArray(data?.qfqday))throw Error('未返回前复权日线');
  return {...annualLine(data.qfqday,asOf),updatedAt:Date.now()};
}
