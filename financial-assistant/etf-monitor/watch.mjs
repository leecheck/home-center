import {UNIVERSE} from './config.mjs';
import {isEtf} from './income-etf.mjs';
import {validInstrument} from './income.mjs';

export function watchDirectory(store,catalog,funds){
 const map=new Map();
 function add(code,name,source,priority=6){
  if(!validInstrument(code))return;
  const item=map.get(code)||{code,name:code,type:isEtf(code)?'ETF':'股票',sources:[],priority};
  if(item.name===code&&name)item.name=name;
  if(source&&!item.sources.includes(source))item.sources.push(source);
  item.priority=Math.min(priority,item.priority);
  map.set(code,item);
  return item;
 }
 for(const row of catalog.state().rows){
  const item=add(row.code,row.name,row.holding?'持仓':row.watched?'自选':null,row.watched?0:2);
  if(!item)continue;
  if(row.pools.includes('dividend'))add(row.code,null,'红利质量',1);
  if(row.pools.includes('etf'))add(row.code,null,'ETF观察',1);
  if(row.indexMember)add(row.code,null,'中证红利');
  Object.assign(item,{price:row.price,quoteTime:row.quoteTime,stars:row.stars,score:row.attention?.score});
 }
 for(const {code,name} of UNIVERSE){
  const item=add(code,name,'宽基雷达',2),quote=store.quote(code);
  if(quote?.price>0){
   const time=new Date(quote.quoted_at*1000+28800000).toISOString().slice(0,19).replace(/\D/g,'');
   if(!item.quoteTime||time>item.quoteTime)Object.assign(item,{price:quote.price,quoteTime:time});
  }
 }
 for(const row of funds.latest?.rows||[])add(row.code,row.name,'大资金披露',3);
 for(const r of funds.cache?.reports||[]){
  for(const row of r.rows)add(row.code,r.stocks[row.code]?.name,'大资金披露',3);
  for(const [code,x] of Object.entries(r.stocks))add(code,x.name,'季报覆盖');
 }
 for(const {code} of store.db.prepare('SELECT code FROM income_cache').all()){
  const item=add(code,null,null,4);
  if(item&&item.name===code)item.name=catalog.income.cached(code)?.plans?.[0]?.name||code;
 }
 for(const {code} of store.db.prepare('SELECT code FROM income_targets UNION SELECT code FROM income_yield_targets UNION SELECT code FROM income_stars').all())add(code,null,'个人设置',1);
 for(const x of map.values())if(!x.sources.length)x.sources.push('证券资料');
 return [...map.values()].sort((a,b)=>a.priority-b.priority||(b.score||0)-(a.score||0)||a.code.localeCompare(b.code));
}

const order=['持仓','自选','手动关注','个人设置','红利质量'];
export function selectFocus(rows,choices){
 const ranked=[];
 for(const item of rows){
  if(item.type!=='股票')continue;
  const selected=choices.get(item.code);
  if(selected===1)item.sources.push('手动关注');
  const priority=order.findIndex(k=>item.sources.includes(k));
  item.managed=priority===0||priority===1;
  if(priority<0||(!item.managed&&selected===0))continue;
  item.reason=order[priority];
  ranked.push({item,priority});
 }
 ranked.sort((a,b)=>a.priority-b.priority||a.item.code.localeCompare(b.item.code));
 const stocks=ranked.slice(0,200).map(({item})=>item);
 for(const x of stocks)x.focus=true;
 return {stocks,overflow:ranked.length-stocks.length};
}
export function watchPool(store,catalog,funds){
 const rows=watchDirectory(store,catalog,funds);
 const choices=new Map(store.db.prepare('SELECT code,included FROM watch_choices').all().map(x=>[x.code,x.included]));
 const known=new Set(rows.map(x=>x.code));
 for(const [code,included] of choices)if(included&&!known.has(code))rows.push({code,name:code,type:'股票',sources:[]});
 const {stocks,overflow}=selectFocus(rows,choices);
 return {rows,stocks,overflow};
}
export function watchState(pool,funds,query){
 const {rows,stocks,overflow}=pool;
 const etfs=rows.filter(x=>x.type==='ETF');
 const q=query.trim().toLowerCase();
 const matches=q?rows.filter(x=>(x.name+x.code).toLowerCase().includes(q)):[...stocks,...etfs];
 const byCode=new Map(stocks.map(x=>[x.code,x]));
 const state=funds.state();
 for(const [label,records] of [['临时披露',state.latest?.rows],['最近季报',state.reports[0]?.rows]]){
  for(const r of records||[]){
   const x=byCode.get(r.code);
   if(!x||!Number.isFinite(r.delta)||r.delta===0)continue;
   const change=r.delta>0?'增持':'减持';
   const key=label+change;
   x.moves??={};
   if(!x.moves[key]||x.moves[key].notice<r.notice)
    x.moves[key]={notice:r.notice,group:r.group,change,label,delta:r.delta};
  }
 }
 return {rows:matches,total:stocks.length,etfs:etfs.length,overflow};
}
export function changeFocus(store,pool,{code,include}){
 const item=pool.rows.find(x=>x.code===code);
 if(!item||item.type!=='股票'||typeof include!=='boolean')throw Error('请选择目录内的股票');
 if(item.managed)throw Error('持仓和自选由持仓管理维护');
 if(include&&!item.focus&&pool.stocks.length>=200)throw Error('已达200只，请先移出其他股票');
 store.db.prepare('INSERT OR REPLACE INTO watch_choices VALUES(?,?)').run(code,include?1:0);
}
