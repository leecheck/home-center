import {stockQuotes} from './income-catalog.mjs';
export function scheduleDay(now){
 return chinaTime(new Date(now.getTime()-21*3600000)).date;
}
import {readFileSync} from 'node:fs';
const verified=JSON.parse(readFileSync(new URL('./fund-verified.json',import.meta.url)));
import {disclosures} from './fund-disclosures.mjs';
import {chinaTime} from './config.mjs';
const names={
 国新:['国新产业资本管理有限公司','中国国新控股有限责任公司','国新投资有限公司','国新发展投资管理有限公司','国新资本有限公司'],
 诚通:['中国诚通控股集团有限公司','北京诚通金控投资有限公司','诚通金控投资有限公司','中国诚通控股集团有限公司－中国诚通控股集团有限公司'],
 汇金:['中央汇金投资有限责任公司','中央汇金资产管理有限责任公司','中央汇金投资有限责任公司－中央汇金投资有限责任公司']
};
export function identify(name){
 if(/^全国社会保障基金理事会|^全国社保基金/.test(name))return '社保基金';
 if(/^基本养老保险基金/.test(name))return '养老金';
 return Object.keys(names).find(k=>names[k].includes(name));
}
export function periods(day){
 const year=+day.slice(0,4);
 return [year,year-1,year-2].flatMap(y=>['12-31','09-30','06-30','03-31'].map(d=>y+'-'+d)).filter(d=>d<day);
}
async function page(date,n){
 const u=new URL('https://datacenter-web.eastmoney.com/api/data/v1/get');
 u.search=new URLSearchParams({reportName:'RPT_F10_EH_FREEHOLDERS',columns:'HOLDER_NAME,SECURITY_CODE,HOLD_NUM,HOLDER_RANK,NOTICE_DATE,SECURITY_NAME_ABBR,IS_REPORT,END_DATE',pageSize:2500,pageNumber:n,filter:"(END_DATE='"+date+"')(IS_REPORT='1')",sortColumns:'SECURITY_CODE,HOLDER_RANK,MXID',sortTypes:'1,1,1'});
 for(let attempt=0;attempt<3;attempt++){
  try{
   const r=await fetch(u,{signal:AbortSignal.timeout(25000)});
   if(!r.ok)throw Error('HTTP '+r.status);
   const j=await r.json();
   if(j.code===9201&&n===1)return {count:0};
   if(!j.success||!j.result)throw Error(j.message||'暂无报告');
   return j.result;
  }catch(e){if(attempt===2)throw e;await new Promise(r=>setTimeout(r,1200));}
 }
}
export async function collect(date,progress=()=>{}){
 const stocks={},rows=[],seen=new Set();
 let count,pages;
 for(let n=1;n<=(pages||1);n++){
  const r=await page(date,n);
  count??=r.count;pages??=r.pages;
  if(!count)return null;
  if(count!==r.count||pages!==r.pages||pages>60||!r.data?.length)throw Error('分页数据变化');
  progress(date+' '+n+'/'+pages);
  for(const x of r.data){
   const code=x.SECURITY_CODE,holder=x.HOLDER_NAME,rank=x.HOLDER_RANK;
   if(!x.END_DATE.startsWith(date)||!holder||!code||!(rank>0))throw Error('报告字段异常');
   const key=code+'|'+rank+'|'+holder;
   if(seen.has(key))throw Error('重复分页 '+code);
   seen.add(key);
   if(!/^(60|68|00|30|92)\d{4}$/.test(code)||rank>10)continue;
   const stock=stocks[code]??={name:x.SECURITY_NAME_ABBR,notice:x.NOTICE_DATE?.slice(0,10),mask:0};
   stock.mask|=1<<(rank-1);
   const group=identify(holder);
   if(group&&Number.isFinite(x.HOLD_NUM))rows.push({code,holder,group,num:x.HOLD_NUM});
  }
 }
 if(seen.size!==count)throw Error('分页缺失');
 return {date,stocks,rows};
}
export function compare(now,prev){
 const key=r=>r.code+'|'+r.holder;
 const a=new Map(now.rows.map(r=>[key(r),r])),b=new Map(prev.rows.map(r=>[key(r),r]));
 const rows=[];
 for(const k of new Set([...a.keys(),...b.keys()])){
  const cur=a.get(k),old=b.get(k),{code,group,holder}=cur||old;
  const stock=now.stocks[code];
  if(!stock||(!cur&&stock.mask!==1023))continue;
  const delta=cur&&old?cur.num-old.num:null;
  const status=!cur?'退出前十':!old?(prev.stocks[code]?.mask===1023?'新上榜':'缺上期') :delta>0?'增持':delta<0?'减持':'持平';
  rows.push({code,group,holder,name:stock.name,notice:stock.notice,status,delta,current:cur?.num??null,previous:old?.num??null});
 }
 return {date:now.date,previousDate:prev.date,coverage:Object.keys(now.stocks).length,rows:rows.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta))};
}
export class Funds {
 constructor(db,initial=null){
  this.db=db;
  db.exec('CREATE TABLE IF NOT EXISTS fund_reports(id INTEGER PRIMARY KEY,payload TEXT NOT NULL)');
  this.cache=JSON.parse(db.prepare('SELECT payload FROM fund_reports WHERE id=1').get()?.payload||'null');
  if(!this.cache&&initial)this.save(initial());
  this.busy=false;
  this.latest=JSON.parse(db.prepare('SELECT payload FROM fund_reports WHERE id=2').get()?.payload||'null');
  for(const x of verified.quarter){
   const r=this.cache?.reports.find(r=>x.END_DATE.startsWith(r.date));
   if(r?.stocks[x.SECURITY_CODE]&&!r.rows.some(a=>a.code===x.SECURITY_CODE&&a.holder===x.HOLDER_NAME))
    r.rows.push({code:x.SECURITY_CODE,holder:x.HOLDER_NAME,group:identify(x.HOLDER_NAME),num:x.HOLD_NUM});
  }
  this.meta=JSON.parse(db.prepare('SELECT payload FROM fund_reports WHERE id=3').get()?.payload||'null')||{
   day:scheduleDay(new Date(this.latest?.updated||0)),caps:{}
  };
 }
 saveMeta(){
  this.db.prepare('INSERT OR REPLACE INTO fund_reports VALUES(3,?)').run(JSON.stringify(this.meta));
 }
 async refreshCaps(){
  const codes=[...new Set([...(this.latest?.rows||[]),...(this.cache?.reports||[]).flatMap(r=>r.rows)].map(x=>x.code))];
  const caps={};
  for(let i=0;i<codes.length;i+=50){
   try{for(const q of await stockQuotes(codes.slice(i,i+50)))if(q.marketCap>0)caps[q.code]=q.marketCap;}
   catch{ /* Keep unpriced securities visible. */ }
  }
  this.meta.caps=caps;
  this.meta.checked=Date.now();
  this.saveMeta();
 }
 async updateLatest(){
  if(this.checking)return;
  this.checking=true;
  try{
   const data=await disclosures(identify,[...(this.latest?.rows||[]),verified.progress]);
   this.db.prepare('INSERT OR REPLACE INTO fund_reports VALUES(2,?)').run(JSON.stringify(data));
   this.latest=data;this.latestError='';
  }catch(e){this.latestError=e.message;}finally{this.checking=false;}

 }
 save(data){
  this.db.prepare('INSERT OR REPLACE INTO fund_reports VALUES(1,?)').run(JSON.stringify(data));
  this.cache=data;
 }
 state(){
  const list=this.cache?.reports||[];
  return {caps:this.meta.caps,capTime:this.meta.checked,latest:this.latest,latestError:this.latestError,busy:this.busy||this.checking,error:this.error,progress:this.progress,updated:this.cache?.updated,
   reports:list.slice(0,-1).map((x,i)=>compare(x,list[i+1]))};
 }
 tick(now=new Date()){
  if(this.busy)return;
  const day=scheduleDay(now);
  if(this.meta.day===day)return;
  this.meta.day=day;
  this.saveMeta();
  this.sync();
 }
 async sync(){
  if(this.busy)return;
  this.busy=true;this.error='';
  try{
   await Promise.all([this.updateLatest(),this.updateQuarter()]);
   this.progress='更新总市值';
   await this.refreshCaps();
  }catch(e){this.error=e.message;}finally{this.busy=false;this.progress='';}
 }
 async updateQuarter(){
  try{
   const day=chinaTime().date,reports=[];
   for(const date of periods(day).slice(0,4)){
    const old=this.cache?.reports.find(r=>r.date===date);
    const current=reports.length>0&&old&&Object.keys(old.stocks).length>5000?old:await collect(date,p=>this.progress=p);
    if(!current){
     if(old||reports.length)throw Error('缺少相邻报告');
     continue;
    }
    if(old&&Object.keys(current.stocks).length<Object.keys(old.stocks).length*0.98)throw Error('本期覆盖骤降，保留原快照');
    reports.push(current);
    if(reports.length===3)break;
   }
   if(reports.length<2)throw Error('缺少可比报告');
   this.save({day,reports,updated:Date.now()});
  }catch(e){this.error=e.message;}
 }
}
