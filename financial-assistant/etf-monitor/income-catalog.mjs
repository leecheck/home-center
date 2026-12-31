import {attention} from './income-attention.mjs';
import {fetchAnnualLine,deviation,fiveDayChange} from './income-trend.mjs';
import {chinaTime} from './config.mjs';
import {isEtf} from './income-etf.mjs';
import * as XLSX from 'xlsx';
import {fetchPlans,incomeSummary,validStock,validInstrument} from './income.mjs';
export const constituentUrl='https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000922cons.xls';
async function get(url){const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(`上游 HTTP ${r.status}`);return r;}
export function parseStockQuotes(text){return text.split(';').flatMap(line=>{const m=line.match(/="(.*)"/);if(!m)return [];const f=m[1].split('~');if(!validInstrument(f[2])||!(Number(f[3])>0)||!/^\d{14}$/.test(f[30]))return [];return [{code:f[2],name:f[1],price:Number(f[3]),dayChange:Number(f[4])>0?(Number(f[3])/Number(f[4])-1)*100:null,marketCap:!isEtf(f[2])&&Number(f[45])>0?Number(f[45]):null,quoteTime:f[30],source:'腾讯行情'}];});}
export async function stockQuotes(codes){const out=[];for(let i=0;i<codes.length;i+=50){const r=await get('https://qt.gtimg.cn/q='+codes.slice(i,i+50).map(c=>(/^92/.test(c)?'bj':/^[56]/.test(c)?'sh':'sz')+c).join(','));out.push(...parseStockQuotes(new TextDecoder('gbk').decode(await r.arrayBuffer())));}return out;}
export function selectPools(rows){
 const small=new Set(rows.filter(r=>!r.watchOnly&&!isEtf(r.code)&&r.marketCap>0&&r.marketCap<=100&&r.summary.perShare>0).sort((a,b)=>a.marketCap-b.marketCap).slice(0,25).map(r=>r.code));
 return rows.map(r=>({...r,pool:r.indexMember?'large':small.has(r.code)?'small':'other',autoPools:[...(r.indexMember?['large']:[]),...(small.has(r.code)?['small']:[])]}));
}
export class IncomeCatalog {
  constructor(income){this.income=income;this.db=income.db;this.busy=false;this.progress='';this.error=null;this.lastAttempt=0;this.db.exec('CREATE TABLE IF NOT EXISTS income_catalog(id INTEGER PRIMARY KEY,payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS income_pool_members(pool TEXT NOT NULL,code TEXT NOT NULL,included INTEGER NOT NULL,PRIMARY KEY(pool,code))');this.db.exec('CREATE TABLE IF NOT EXISTS income_targets(code TEXT PRIMARY KEY,price REAL NOT NULL CHECK(price>0),updated_at INTEGER NOT NULL)');this.db.exec('CREATE TABLE IF NOT EXISTS income_yield_targets(code TEXT PRIMARY KEY,yield REAL NOT NULL CHECK(yield>0),updated_at INTEGER NOT NULL)');this.snapshot=JSON.parse(this.db.prepare('SELECT payload FROM income_catalog WHERE id=1').get()?.payload||'null');
    this.db.exec('CREATE TABLE IF NOT EXISTS income_stars(code TEXT PRIMARY KEY, stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5))');
    this.retainDividend();
    // Freeze legacy exclusions only after preserving the visible union of both lists.
    this.db.exec("INSERT OR IGNORE INTO income_pool_members(pool,code,included) SELECT 'dividend',code,0 FROM income_pool_members WHERE pool IN ('large','small') AND included=0");
  }
  retainDividend(){
    if(!this.snapshot)return;
    const insert=this.db.prepare("INSERT OR IGNORE INTO income_pool_members(pool,code,included) VALUES('dividend',?,1)");
    for(const row of this.state().rows)if(row.pools.includes('dividend'))insert.run(row.code);
  }
  async constituents(today,force){
    const old=this.snapshot;
    const cached=old?.rows.filter(r=>r.indexMember).map(({code,name})=>({code,name,indexMember:true}))||[];
    const month=today.slice(0,7);
    const checked=old?.checkedMonth??(old?.updatedAt?chinaTime(new Date(old.updatedAt)).date.slice(0,7):'');
    const fallback={members:cached,constituentDate:old?.constituentDate,checkedMonth:checked};
    if(!force&&cached.length===100&&checked===month)return fallback;
    try{
      this.progress='读取中证红利成分';const response=await get(constituentUrl),book=XLSX.read(await response.arrayBuffer());const records=XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]]);
      const members=records.map(r=>({code:String(r['成份券代码Constituent Code']).padStart(6,'0'),name:r['成份券名称Constituent Name'],indexMember:true})).filter(r=>validStock(r.code));
      if(records.length!==100||members.length!==100||new Set(members.map(r=>r.code)).size!==members.length)throw Error('成分文件校验失败，保留上次股票池');
      return {members,constituentDate:String(records[0]['日期Date']),checkedMonth:month};
    }catch(e){
      if(cached.length!==100)throw e;
      return {...fallback,warning:'成分同步失败，沿用旧名单：'+e.message};
    }
  }
  setStars({code,stars}){
    if(!validStock(code)||!Number.isInteger(stars)||stars<0||stars>5)throw Error('股票星级必须是0到5的整数');
    if(stars===0)this.db.prepare('DELETE FROM income_stars WHERE code=?').run(code);
    else this.db.prepare('INSERT OR REPLACE INTO income_stars VALUES(?,?)').run(code,stars);
  }
  setTarget({code,targetPrice,targetYield}){
    if(!validInstrument(code))throw Error('证券代码无效');
    if(targetPrice!==undefined&&targetYield!==undefined)throw Error('目标价和目标股息率只能填写一种');
    const isYield=targetYield!==undefined,value=isYield?targetYield:targetPrice;
    if(value!==null&&value!==''&&(!['number','string'].includes(typeof value)||String(value).trim()===''||!Number.isFinite(Number(value))||Number(value)<=0))throw Error('目标必须是大于0的有效数值');
    this.db.exec('BEGIN');try{
      this.db.prepare('DELETE FROM income_targets WHERE code=?').run(code);
      this.db.prepare('DELETE FROM income_yield_targets WHERE code=?').run(code);
      if(value!==null&&value!=='')this.db.prepare(isYield?'INSERT INTO income_yield_targets VALUES(?,?,?)':'INSERT INTO income_targets VALUES(?,?,?)').run(code,Number(value),Date.now());
      this.db.exec('COMMIT');
    }catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  changeMember({pool,code,remove=false}){
    if(!['large','small','dividend','etf'].includes(pool))throw Error('我的持仓由持仓管理自动维护');
    if(!validInstrument(code))throw Error('请输入有效的沪深股票或ETF代码');
    if((pool==='etf')!==isEtf(code))throw Error(pool==='etf'?'ETF标签仅支持ETF':'股票标签仅支持股票');
    const row=this.state().rows.find(r=>r.code===code),exists=row?.pools.includes(pool);
    if(remove){if(row?.watched)throw Error('持仓或自选由持仓管理维护，不可从列表移除');if(!exists)throw Error('证券不在当前标签中');}
    else if(exists)throw Error('该证券已加入当前标签，请勿重复添加');
    this.refreshNeeded=true;
    this.db.prepare('INSERT INTO income_pool_members(pool,code,included) VALUES(?,?,?) ON CONFLICT(pool,code) DO UPDATE SET included=excluded.included').run(pool,code,remove?0:1);
  }
  state(now=new Date(),extra=[]){
    const holdings=this.income.holdings(),byCode=new Map(holdings.map(h=>[h.code,h]));
    const source=new Map((this.snapshot?.rows||[]).map(r=>[r.code,r]));
    for(const {code,name} of extra){
      if(!source.has(code))source.set(code,{code,name,watchOnly:true,indexMember:false});
      else if(source.get(code).name===code)source.set(code,{...source.get(code),name});
    }
    const rows=[...source.values()].map(r=>{const h=byCode.get(r.code),c=this.income.cached(r.code),summary=incomeSummary(c?.plans||[],h?.shares||0,now,Boolean(c?.plans_at));return {...r,annualDeviation:deviation(r.price,r.quoteTime,r.trend),assetType:isEtf(r.code)?'etf':'stock',shares:h?.shares||0,holding:Boolean(h&&h.shares>0),watched:Boolean(h),summary,plansAt:c?.plans_at||null,dividendYield:summary.perShare!=null&&r.price>0?summary.perShare/r.price*100:null};});
    for(const h of holdings.filter(h=>!rows.some(r=>r.code===h.code))){const c=this.income.cached(h.code);rows.push({...h,holding:h.shares>0,watched:true,indexMember:false,summary:incomeSummary(c?.plans||[],h.shares,now,Boolean(c?.plans_at)),price:null,marketCap:null,dividendYield:null});}
    const overrides=this.db.prepare('SELECT * FROM income_pool_members').all();
    for(const o of overrides.filter(o=>o.included&&!rows.some(r=>r.code===o.code))){if(rows.some(r=>r.code===o.code))continue;const c=this.income.cached(o.code);rows.push({code:o.code,name:o.code,assetType:isEtf(o.code)?'etf':'stock',shares:0,holding:false,watched:false,indexMember:false,summary:incomeSummary(c?.plans||[],0,now,Boolean(c?.plans_at)),price:null,marketCap:null,dividendYield:null});}
    const ratings=new Map(this.db.prepare('SELECT * FROM income_stars').all().map(r=>[r.code,r.stars]));
    const targets=new Map(this.db.prepare('SELECT code,price FROM income_targets').all().map(t=>[t.code,t.price]));
    const yields=new Map(this.db.prepare('SELECT code,yield FROM income_yield_targets').all().map(t=>[t.code,t.yield]));
    const result=selectPools(rows).map(r=>{const pools=new Set(r.autoPools);if(r.assetType==='etf'&&r.watched)pools.add('etf');for(const o of overrides.filter(o=>o.code===r.code&&o.pool!=='dividend')){if(o.included)pools.add(o.pool);else pools.delete(o.pool);}if(pools.has('large')||pools.has('small'))pools.add('dividend');const merged=overrides.find(o=>o.code===r.code&&o.pool==='dividend');if(merged){if(merged.included)pools.add('dividend');else pools.delete('dividend');}const row={...r,stars:ratings.get(r.code)||0,targetMode:yields.has(r.code)?'yield':'price',targetPrice:yields.has(r.code)?(r.summary.perShare>0?r.summary.perShare/yields.get(r.code)*100:null):targets.get(r.code)??null,targetYield:yields.has(r.code)?yields.get(r.code):(targets.has(r.code)&&Number.isFinite(r.summary.perShare)?r.summary.perShare/targets.get(r.code)*100:null),pools:[...pools],fiveDayChange:fiveDayChange(r.price,r.quoteTime,r.trend)};return {...row,attention:attention(row,this.income.cached(r.code)?.plans||[],now)};});
    return {constituentCount:result.filter(r=>r.indexMember).length,rows:result,busy:this.busy,progress:this.progress,error:this.error,updatedAt:this.snapshot?.updatedAt||null,constituentDate:this.snapshot?.constituentDate||null,sourceUrl:constituentUrl};
  }
  async sync(force=false){
    if(this.busy)return;this.refreshNeeded=false;this.busy=true;this.lastAttempt=Date.now();this.error=null;
    try{
      this.retainDividend();
      const {members,constituentDate,checkedMonth,warning}=await this.constituents(chinaTime(new Date()).date,force);
      const all=new Map(members.map(r=>[r.code,r]));if(!all.has('603558'))all.set('603558',{code:'603558',name:'健盛集团',indexMember:false});for(const h of this.income.holdings())if(!all.has(h.code))all.set(h.code,{code:h.code,name:h.name,indexMember:false});
      for(const m of this.db.prepare('SELECT DISTINCT code FROM income_pool_members WHERE included=1').all())if(!all.has(m.code))all.set(m.code,{code:m.code,name:m.code,indexMember:false});
      for(const {code,name} of this.extraSecurities?.()||[]){
        if(!all.has(code))all.set(code,{code,name,indexMember:false,watchOnly:true});
      }
      const quotes=await stockQuotes([...all.keys()]),qmap=new Map(quotes.map(q=>[q.code,q]));
      for(const q of quotes)this.db.prepare('UPDATE income_holdings SET name=? WHERE code=? AND name=code').run(q.name,q.code);
      const today=chinaTime(new Date()).date,oldRows=new Map((this.snapshot?.rows||[]).map(r=>[r.code,r])),trends=new Map();
      const errors=[];let finished=0;const jobs=[...all.keys()];
      await Promise.all(Array.from({length:3},async()=>{while(jobs.length){const code=jobs.shift(),c=this.income.cached(code);if(!c?.plans_at||Date.now()-c.plans_at>86400000)try{const plans=await fetchPlans(code);this.db.prepare('INSERT INTO income_cache(code,plans,plans_at) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET plans=excluded.plans,plans_at=excluded.plans_at').run(code,JSON.stringify(plans),Date.now());}catch(e){errors.push(code+': '+e.message);}let trend=oldRows.get(code)?.trend;
        if(trend?.asOf!==today||trend?.error||!trend?.recentCloses)try{trend=await fetchAnnualLine(code);}catch(e){trend={ma250:null,asOf:today,error:e.message};}
        trends.set(code,trend);this.progress=`核对分红及年线 ${++finished}/${all.size}`;}}));
      this.snapshot={rows:[...all.values()].map(r=>({...r,...qmap.get(r.code),trend:trends.get(r.code)})),schemaVersion:3,updatedAt:Date.now(),constituentDate,checkedMonth};
      this.db.prepare('INSERT INTO income_catalog VALUES(1,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(JSON.stringify(this.snapshot));this.retainDividend();
      this.error=warning||(errors.length?`${errors.length}只分红数据更新失败：${errors.join('；')}`:null);
    }catch(e){this.error=e.message;}finally{this.busy=false;this.progress='';if(this.refreshNeeded)queueMicrotask(()=>this.sync());}
  }
  tick(){if(!this.busy&&Date.now()-this.lastAttempt>3600000&&(!this.snapshot||this.snapshot.schemaVersion!==3||this.snapshot.rows.some(r=>!r.trend?.recentCloses||r.dayChange===undefined)||Date.now()-this.snapshot.updatedAt>3600000))return this.sync();}
}
