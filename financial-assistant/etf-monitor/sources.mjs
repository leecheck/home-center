import * as XLSX from 'xlsx';
import {UNIVERSE,SLOTS,chinaTime} from './config.mjs';

const wanted=new Set(UNIVERSE.map(r=>r.code));
const num=v=>v==null||v===''||v==='-'?null:Number.isFinite(Number(v))?Number(v):null;
async function request(url,referer='https://quote.eastmoney.com/') {
  for(let attempt=0;attempt<3;attempt++) {
    try {
      const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0',Referer:referer},signal:AbortSignal.timeout(12_000)});
      if(r.ok)return r;
      const retryable=r.status===429||r.status>=500;
      await r.body?.cancel();
      const error=new Error(`上游HTTP ${r.status}`);error.noRetry=!retryable;throw error;
    }catch(e) {
      if(e.noRetry||attempt===2)throw new Error(`${e.message}${e.cause?.code?' ('+e.cause.code+')':''}`);
      await new Promise(resolve=>setTimeout(resolve,attempt===0?700:1800));
    }
  }
}
export function parseTencent(text) {
  const out=[];
  for(const line of text.split(';')) {
    const match=line.match(/="(.*)"/);if(!match)continue;
    const f=match[1].split('~'), raw=f[30]||'';
    if(!wanted.has(f[2])||!/^\d{14}$/.test(raw))continue;
    const exact=num((f[35]||'').split('/')[2]);
    const amount=exact??(num(f[37])==null?null:num(f[37])*10000);
    const quotedAt=Date.parse(`${raw.slice(0,4)}-${raw.slice(4,6)}-${raw.slice(6,8)}T${raw.slice(8,10)}:${raw.slice(10,12)}:${raw.slice(12,14)}+08:00`)/1000;
    if(!(num(f[3])>0)||amount==null||amount<0||!Number.isFinite(quotedAt))continue;
    out.push({code:f[2],price:num(f[3]),change:num(f[32]),amount,volume:num(f[6]),source:'tencent',quotedAt});
  }
  return out;
}
export async function fetchQuotes() {
  const rows=[],warnings=[];
  try {
    const u=new URL('https://push2.eastmoney.com/api/qt/ulist.np/get');
    u.search=new URLSearchParams({fltt:'2',invt:'2',fields:'f12,f14,f2,f3,f5,f6,f124',secids:UNIVERSE.map(x=>`${x.market}.${x.code}`).join(',')});
    const j=await(await request(u)).json();
    for(const r of j.data?.diff||[]) if(wanted.has(r.f12)&&num(r.f2)>0&&num(r.f6)!=null&&num(r.f6)>=0&&num(r.f124)>0) rows.push({code:r.f12,price:num(r.f2),change:num(r.f3),amount:num(r.f6),volume:num(r.f5),source:'eastmoney',quotedAt:num(r.f124)});
  }catch(e){warnings.push(`东方财富：${e.message}`);}
  // A partial or stale primary response also needs a per-code fallback.
  const now=Date.now()/1000;
  const missing=UNIVERSE.filter(x=>!rows.some(r=>r.code===x.code&&Math.abs(now-r.quotedAt)<180));
  if(missing.length)try {
    const r=await request('https://qt.gtimg.cn/q='+missing.map(x=>(x.market==='1'?'sh':'sz')+x.code).join(','),'https://finance.qq.com/');
    for(const q of parseTencent(new TextDecoder('gbk').decode(await r.arrayBuffer()))) {
      const i=rows.findIndex(r=>r.code===q.code);
      if(i<0)rows.push(q);else if(q.quotedAt>rows[i].quotedAt)rows[i]=q;
    }
  }catch(e){warnings.push(`腾讯：${e.message}`);}
  const absent=UNIVERSE.filter(x=>!rows.some(r=>r.code===x.code));
  if(absent.length)warnings.push('缺失：'+absent.map(x=>x.code).join(','));
  if(!rows.length)throw new Error(warnings.join('；')||'行情为空');
  return {rows,warnings};
}
export function parseBars(lines,now=new Date()) {
  const clock=chinaTime(now),cutoff=`${clock.date} ${clock.time}`;
  return lines.flatMap(line=>{
    const f=line.split(','),time=f[0],amount=num(f[6]);
    if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(time)||!SLOTS.includes(time.slice(11))||time>cutoff||amount==null||amount<0||!(num(f[2])>0))return [];
    return [{time,open:num(f[1]),close:num(f[2]),high:num(f[3]),low:num(f[4]),volume:num(f[5]),amount,source:'eastmoney/5m'}];
  });
}
export async function fetchBars(item,now=new Date()) {
  const u=new URL('https://push2his.eastmoney.com/api/qt/stock/kline/get');
  u.search=new URLSearchParams({secid:`${item.market}.${item.code}`,klt:'5',fqt:'0',lmt:'2000',end:'20500101',ut:'7eea3edcaed734bea9cbfc24409ed989',fields1:'f1,f2,f3,f4,f5,f6',fields2:'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61'});
  const j=await(await request(u)).json();
  const rows=parseBars(j.data?.klines||[],now);
  if(!rows.length)throw new Error(`${item.code}分钟数据为空`);
  return rows;
}
export async function fetchSseShares(date) {
  const u=new URL('https://query.sse.com.cn/commonQuery.do');
  u.search=new URLSearchParams({isPagination:'true','pageHelp.pageSize':'10000','pageHelp.pageNo':'1','pageHelp.beginPage':'1','pageHelp.cacheSize':'1','pageHelp.endPage':'1',sqlId:'COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L',STAT_DATE:date});
  const j=await(await request(u,'https://www.sse.com.cn/')).json();
  return (j.result||[]).filter(r=>wanted.has(r.SEC_CODE)&&num(r.TOT_VOL)>0&&r.STAT_DATE===date)
    .map(r=>({code:r.SEC_CODE,date:r.STAT_DATE,shares:num(r.TOT_VOL)*10000,source:'sse',rawUnit:'万份'}));
}
export function parseSzseWorkbook(buffer) {
  const book=XLSX.read(buffer,{type:'buffer'}),rows=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{raw:false});
  return rows.flatMap(r=>{
    const code=String(r['基金代码']||'').padStart(6,'0'),date=String(r['日期']||'').slice(0,10);
    const shares=num(String(r['基金规模(份)']??r['基金份额']??'').replaceAll(',',''));
    if(!wanted.has(code)||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!(shares>0))return [];
    return [{code,date,shares,source:'szse',rawUnit:'份'}];
  });
}
export async function fetchSzseShares(start,end) {
  const u=new URL('https://www.szse.cn/api/report/ShowReport');
  u.search=new URLSearchParams({SHOWTYPE:'xlsx',CATALOGID:'scsj_fund_jjgm',TABKEY:'tab1',txtStart:start,txtEnd:end,jjlb:'ETF'});
  const r=await request(u,'https://www.szse.cn/market/fund/volume/etf/index.html');
  return parseSzseWorkbook(Buffer.from(await r.arrayBuffer())).filter(r=>r.date>=start&&r.date<=end);
}
export async function fetchNavs(code) {
  const u=new URL('https://api.fund.eastmoney.com/f10/lsjz');
  u.search=new URLSearchParams({fundCode:code,pageIndex:'1',pageSize:'40',startDate:'',endDate:''});
  const j=await(await request(u,'https://fundf10.eastmoney.com/')).json();
  const rows=(j.Data?.LSJZList||[]).filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.FSRQ)&&num(r.DWJZ)>0).map(r=>({date:r.FSRQ,nav:num(r.DWJZ)}));
  if(!rows.length)throw new Error(`${code}净值为空`);
  return rows;
}
