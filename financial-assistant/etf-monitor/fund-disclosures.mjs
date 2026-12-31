import {chinaTime} from './config.mjs';
async function json(url){
 for(let i=0;i<3;i++)try{
  const res=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('HTTP '+res.status);
  return await res.json();
 }catch(e){if(i===2)throw e;}
}
const date=s=>s?.slice(0,10);
export function normalize(x,trade,identify){
 const holder=x.HOLDER_NAME,group=identify(holder);
 if(!group||!/^(60|68|00|30|92)\d{4}$/.test(x.SECURITY_CODE))return;
 const units=n=>Number.isFinite(n)?Math.round(n*10000):null;
 const change=x.HOLD_NUM_CHANGE;
 const delta=trade?units(x.CHANGE_NUM_SYMBOL):change==='不变'?0:/^[+-]?\d+$/.test(change)?Number(change):null;
 const current=trade?units(x.AFTER_HOLDER_NUM):x.HOLD_NUM;
 const status=delta===null?(change==='新进'?'新上榜':'待核对'):delta>0?'增持':delta<0?'减持':'持平';
 return {group,holder,code:x.SECURITY_CODE,name:x.SECURITY_NAME_ABBR,notice:date(x.NOTICE_DATE),start:date(x.START_DATE),end:date(x.END_DATE),current,delta,status,kind:trade?'股东增减持':'临时股东名单'};
}
async function scan(trade,from,identify){
 const rows=[];
 let count,pages;
 for(let n=1;n<=(pages||1);n++){
  const u=new URL('https://datacenter-web.eastmoney.com/api/data/v1/get');
  u.search=new URLSearchParams({reportName:trade?'RPT_SHARE_HOLDER_INCREASE':'RPT_F10_EH_FREEHOLDERS',
   columns:'SECURITY_CODE,SECURITY_NAME_ABBR,HOLDER_NAME,NOTICE_DATE,END_DATE,'+(trade?'CHANGE_NUM_SYMBOL,AFTER_HOLDER_NUM,START_DATE':'HOLD_NUM,HOLD_NUM_CHANGE'),
   filter:"(NOTICE_DATE>='"+from+"')"+(trade?'':'(IS_REPORT="0")'),pageSize:2000,pageNumber:n,
   sortColumns:'NOTICE_DATE,SECURITY_CODE,END_DATE,'+(trade?'HOLDER_NAME,START_DATE':'MXID'),sortTypes:trade?'-1,1,-1,1,1':'-1,1,-1,1'});
  const j=await json(u);
  if(j.code===9201&&n===1)return [];
  const r=j.result;
  if(!r?.data?.length||r.pages>100)throw Error(j.message||'临时披露数据异常');
  count??=r.count;pages??=r.pages;
  if(count!==r.count)throw Error('披露分页变化');
  for(const x of r.data){const row=normalize(x,trade,identify);if(row)rows.push(row);}
 }
 return rows;
}
export async function disclosures(identify,old=[]){
 const from=chinaTime(new Date(Date.now()-89*86400000)).date;
 const trades=await scan(true,from,identify),snapshots=await scan(false,from,identify);
 const rows=[...trades,...snapshots],links=new Map();
 let failed=0;
 const codes=[...new Set(rows.map(r=>r.code))];
 for(let i=0;i<codes.length;i+=4){
  const u=new URL('https://np-anotice-stock.eastmoney.com/api/security/ann');
  u.search=new URLSearchParams({sr:-1,page_size:100,page_index:1,ann_type:'A',stock_list:codes.slice(i,i+4).join(',')});
  try{
   const list=(await json(u)).data.list;
   for(const a of list){
    const notice=date(a.notice_date),code=a.codes[0]?.stock_code;
    if(notice<from||!/^AN\d+$/.test(a.art_code))continue;
    const url='https://data.eastmoney.com/notices/detail/'+code+'/'+a.art_code+'.html';
    if(/前十|前10/.test(a.title))links.set(code+notice,url);
    if(!/增持.*进展|增持.*过半|增持.*实施完成/.test(a.title))continue;
    const candidates=trades.filter(r=>r.code===code&&r.delta>0);
    if(!candidates.length)continue;
    if(old.some(r=>r.url===url&&r.kind==='计划进展'))continue;
    const body=(await json('https://np-cnotice-stock.eastmoney.com/api/content/ann?client_source=web&page_index=1&art_code='+a.art_code)).data.notice_content.replace(/\s/g,'');
    for(const holder of new Set(candidates.map(r=>r.holder))){
     if(!body.includes(holder))continue;
     const {name,group}=candidates.find(r=>r.holder===holder);
     rows.push({code,name,group,holder,notice,url,kind:'计划进展',status:'进展公告',title:a.title,current:null,delta:null});
    }
   }
  }catch{failed++;}
 }
 for(const r of rows)if(r.kind==='临时股东名单')r.url=links.get(r.code+r.notice);
 const unique=new Map();
 for(const r of [...old.filter(r=>r.notice>=from&&r.kind==='计划进展'),...rows]){
  const key=[r.holder,r.code,r.notice,r.kind,r.start,r.end,r.delta,r.url].join('|');
  unique.set(key,r);
 }
 return {rows:[...unique.values()].sort((a,b)=>b.notice.localeCompare(a.notice)||(b.end||'').localeCompare(a.end||'')),updated:Date.now(),failed};
}
