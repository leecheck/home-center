import {UNIVERSE} from './config.mjs';
import {watchPool,watchState,changeFocus} from './watch.mjs';
import {Funds} from './funds.mjs';
import {gunzipSync} from 'node:zlib';
import {existsSync,readFileSync} from 'node:fs';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store} from './store.mjs';
import {Monitor} from './service.mjs';
import {MacroMonitor} from './macro.mjs';
import {IncomeMonitor,validInstrument} from './income.mjs';
import {IncomeCatalog,stockQuotes} from './income-catalog.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const port=Number(process.env.ETF_MONITOR_PORT||8766);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('ETF_MONITOR_PORT无效');
const bind=process.env.ETF_MONITOR_BIND||'127.0.0.1';
const allowedHosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`,...(process.env.ETF_MONITOR_ALLOWED_HOSTS||'').split(',').map(s=>s.trim()).filter(Boolean)]);
const publicOrigin=process.env.ETF_MONITOR_PUBLIC_ORIGIN||'';
if(publicOrigin&&(new URL(publicOrigin).protocol!=='https:'||new URL(publicOrigin).origin!==publicOrigin))throw new Error('ETF_MONITOR_PUBLIC_ORIGIN必须是完整HTTPS来源（不含路径）');
const dbPath=process.env.ETF_MONITOR_DB||path.join(root,'data','monitor.sqlite');
const store=new Store(dbPath),monitor=new Monitor(store);
const seed=path.join(root,'fund-seed.json.gz');
const funds=new Funds(store.db,existsSync(seed)?()=>JSON.parse(gunzipSync(readFileSync(seed))):null);
const macro=new MacroMonitor(store);
const income=new IncomeMonitor(store);
const catalog=new IncomeCatalog(income);
store.db.exec('CREATE TABLE IF NOT EXISTS watch_choices(code TEXT PRIMARY KEY,included INTEGER NOT NULL)');
const focusPool=()=>watchPool(store,catalog,funds);
catalog.extraSecurities=()=>[...focusPool().stocks,...UNIVERSE];
function overview(){
  const watch=watchState(focusPool(),funds,'');
  const byCode=new Map(watch.rows.map(x=>[x.code,x]));
  const result=catalog.state(new Date(),watch.rows);
  for(const row of result.rows){
    const item=byCode.get(row.code);
    if(!item)continue;
    row.focus=Boolean(item.focus);
    row.moves=item.moves;
    row.radar=item.sources.includes('宽基雷达');
    if(row.radar&&!row.pools.includes('etf'))row.pools.push('etf');
    if(row.radar&&!row.price&&item.price){row.price=item.price;row.quoteTime=item.quoteTime;}
  }
  return {...result,total:watch.total,overflow:watch.overflow};
}
async function body(req){let data='';for await(const chunk of req){data+=chunk;if(Buffer.byteLength(data)>16384)throw new Error('请求内容过长');}return JSON.parse(data||'{}');}
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
const assets={'/funds.js':['funds.js','text/javascript; charset=utf-8'],'/income.js':['income.js','text/javascript; charset=utf-8'],'/notifications.mjs':['notifications.mjs','text/javascript; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/macro.js':['macro.js','text/javascript; charset=utf-8'],'/styles.css':['styles.css','text/css; charset=utf-8']};
const server=http.createServer(async(req,res)=>{
  try {
    const host=req.headers.host;
    if(!allowedHosts.has(host))return send(res,403,{error:'访问地址不在允许列表中'});
    const url=new URL(req.url,`http://${host}`);
    if(req.method==='GET'&&url.pathname==='/api/watch')return send(res,200,watchState(focusPool(),funds,url.searchParams.get('q')||''));
    if(url.pathname.startsWith('/api/income')) {
      const code=url.searchParams.get('code');
      if(code&&!validInstrument(code))return send(res,400,{error:'暂支持沪深及北交所92开头股票与ETF六位代码'});
      if(req.method==='GET'&&url.pathname==='/api/income/lookup'){
        if(!code)return send(res,400,{error:'请输入代码'});
        const [quote]=await stockQuotes([code]);return quote?send(res,200,quote):send(res,404,{error:'未找到该证券的有效行情，无法添加'});
      }
      if(req.method==='GET'&&url.pathname==='/api/income')return send(res,200,{...income.state(code),catalog:overview()});
      if(req.method==='POST') {
        const expected=publicOrigin&&new URL(publicOrigin).host===host?publicOrigin:`http://${host}`;
        if(req.headers.origin!==expected)return send(res,403,{error:'请求必须来自同源看板'});
        if(url.pathname==='/api/income/focus'){
          try{const input=await body(req);changeFocus(store,focusPool(),input);if(input.include){if(catalog.busy)catalog.refreshNeeded=true;else if(process.env.ETF_MONITOR_AUTOSYNC!=='0')catalog.sync().catch(console.error);}return send(res,200,{ok:true});}
          catch(e){return send(res,400,{error:e.message});}
        }
        if(url.pathname==='/api/income/stars'){try{catalog.setStars(await body(req));return send(res,200,{ok:true});}catch(e){return send(res,400,{error:e.message});}}
        if(url.pathname==='/api/income/target'){try{catalog.setTarget(await body(req));return send(res,200,{ok:true});}catch(e){return send(res,400,{error:e.message});}}
        if(url.pathname==='/api/income/member'){
          try{catalog.changeMember(await body(req));catalog.sync().catch(console.error);return send(res,200,{ok:true});}
          catch(e){return send(res,400,{error:e.message});}
        }
        if(url.pathname==='/api/income/catalog-sync'){if(catalog.busy)return send(res,409,{error:'股票池正在更新'});catalog.sync(true).catch(console.error);return send(res,202,{accepted:true});}
        if(url.pathname==='/api/income/sync') {
          if(!code)return send(res,400,{error:'请选择股票'});
          if(income.busy)return send(res,409,{error:'已有股票正在同步'});
          income.sync(code).catch(e=>console.error('分红同步失败',e.message));return send(res,202,{accepted:true});
        }
        if(url.pathname==='/api/income/holding') {
          try {const input=await body(req);if(input.remove===true)income.remove(input.code);else income.save(input);catalog.sync().catch(console.error);return send(res,200,{ok:true});}
          catch(e){return send(res,400,{error:e.message});}
        }
      }
      return send(res,404,{error:'接口不存在'});
    }
    if(req.method==='GET'&&url.pathname==='/api/funds')return send(res,200,{...funds.state(),focus:focusPool().stocks.map(x=>x.code)});
    if(req.method==='GET'&&url.pathname==='/api/state')return send(res,200,monitor.state());
    if(req.method==='GET'&&url.pathname==='/api/macro') {
      const period=url.searchParams.get('period')||'day';
      if(!['day','month'].includes(period))return send(res,400,{error:'仅支持日线或月线'});
      return send(res,200,macro.state(period));
    }
    if(req.method==='POST'&&url.pathname==='/api/sync') {
      const expectedOrigin=publicOrigin&&new URL(publicOrigin).host===host?publicOrigin:`http://${host}`;
      if(req.headers.origin!==expectedOrigin)return send(res,403,{error:'同步请求必须来自同源看板'});
      const kind=url.searchParams.get('kind')||'all';
      if(kind==='funds'){funds.sync(true);return send(res,202,{accepted:true});}
      if(kind==='indexes') {
        if(macro.busy)return send(res,409,{error:'指数正在同步'});
        macro.sync().catch(e=>console.error('指数同步失败：',e.message));
        return send(res,202,{accepted:true});
      }
      if(!['all','quotes','minutes','shares'].includes(kind))return send(res,400,{error:'同步类型无效'});
      if(monitor.busy)return send(res,409,{error:`正在执行${monitor.busy}`});
      monitor.sync(kind).catch(e=>console.error('同步失败：',e.message));
      if(kind==='all')macro.sync().catch(e=>console.error('指数同步失败：',e.message));
      return send(res,202,{accepted:true});
    }
    if(req.method==='GET'&&assets[url.pathname]) {
      const [file,type]=assets[url.pathname];const data=await fs.readFile(path.join(root,'public',file));
      res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'self'"});return res.end(data);
    }
    return send(res,404,{error:'接口不存在'});
  }catch(e){console.error(e);return send(res,500,{error:e.message});}
});
let timer;
server.on('error',e=>{console.error(e.message);store.close();process.exitCode=1;});
server.listen(port,bind,()=>{
  monitor.recordEvents();
  console.log(`宽基ETF监控：http://127.0.0.1:${port}\nSQLite：${dbPath}`);
  if(process.env.ETF_MONITOR_AUTOSYNC!=='0') {
    monitor.sync(store.counts().bars?'quotes':'all').catch(e=>console.error(e.message));
    macro.tick()?.catch(e=>console.error(e.message));
    funds.tick();catalog.tick()?.catch(e=>console.error(e.message));income.tick().catch(e=>console.error(e.message));
    timer=setInterval(()=>{funds.tick();catalog.tick()?.catch(e=>console.error(e.message));income.tick().catch(e=>console.error(e.message));monitor.tick().catch(e=>console.error(e.message));macro.tick()?.catch(e=>console.error(e.message));},30_000);
  }
});
let stopping=false;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{
  if(stopping)return;stopping=true;clearInterval(timer);
  server.close(()=>{
    const wait=setInterval(()=>{if(!funds.busy&&!funds.checking&&!monitor.busy&&!macro.busy&&!income.busy&&!catalog.busy){clearInterval(wait);store.close();process.exit(0);}},100);
  });
});
