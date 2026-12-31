import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import * as XLSX from 'xlsx';
import {UNIVERSE,SLOTS,previousWeekdays,inSession} from '../config.mjs';
import {analyze,shareChanges,intradaySignals,reconcileQuote} from '../signals.mjs';
import {parseTencent,parseBars,parseSzseWorkbook,fetchQuotes} from '../sources.mjs';
import {Store} from '../store.mjs';
import {Monitor} from '../service.mjs';
import {importBars} from '../import-bars.mjs';

const now=new Date('2026-10-22T10:06:00+08:00');
function fixtures() {
  const prior=previousWeekdays('2026-10-21',10);
  const bars=prior.flatMap(d=>SLOTS.map(t=>({time:`${d} ${t}`,open:4,close:4,high:4,low:4,volume:1,amount:100_000_000,source:'test'})));
  bars.push(...SLOTS.filter(t=>t<='10:05').map(t=>({time:`2026-10-22 ${t}`,open:4,close:4,high:4,low:4,volume:1,amount:500_000_000,source:'test'})));
  return bars;
}
function tencent(code='510300',amount='368713',exact='4.12/8907477/3687127777') {
  const f=Array(50).fill('');Object.assign(f,{2:code,3:'4.12',6:'8907477',30:'20261022100600',32:'-1.2',35:exact,37:amount});
  return `v_sh${code}="${f.join('~')}";`;
}

test('Tencent exact amount is yuan; fallback converts 10,000 yuan and missing amounts are rejected',()=>{
  assert.equal(parseTencent(tencent())[0].amount,3687127777);
  assert.equal(parseTencent(tencent('510300','368713',''))[0].amount,3687130000);
  assert.equal(parseTencent(tencent('510300','-','')).length,0);
  assert.equal(parseTencent(tencent('999999')).length,0);
});
test('minutes exclude unfinished bars and lunch; invalid amount is never treated as zero',()=>{
  const lines=['2026-10-22 10:05,4,4,4,4,1,100','2026-10-22 10:10,4,4,4,4,1,500','2026-10-22 12:00,4,4,4,4,1,500','2026-10-22 10:00,4,4,4,4,1,-'];
  const rows=parseBars(lines,now);assert.equal(rows.length,1);assert.equal(rows[0].amount,100);
});
test('10-day same-slot median excludes today and produces known 5x ratios',()=>{
  const s=analyze(fixtures(),now);
  assert.equal(s.baselineDays,10);assert.equal(s.windowRatio,5);assert.equal(s.cumulativeRatio,5);assert.equal(s.triggered,true);
});
test('clean baseline excludes whole burst days and backfills the most recent 10 normal days',()=>{
  const dates=previousWeekdays('2026-10-21',24),spike=dates.at(-2),sustained=dates.at(-3),missing=dates.at(-4);
  const bars=dates.flatMap(d=>SLOTS.filter(s=>d!==missing||s!=='14:00').map(s=>({time:`${d} ${s}`,amount:d===spike&&s==='14:55'?500_000_000:d===sustained?220_000_000:100_000_000})));
  bars.push(...fixtures().filter(x=>x.time.startsWith('2026-10-22')));
  const s=analyze(bars,now);
  assert.deepEqual(s.excludedDates,[sustained,spike]);
  assert.deepEqual(s.baselineDates,dates.filter(d=>![spike,sustained,missing].includes(d)).slice(-10));
  assert.equal(s.windowRatio,5);assert.equal(s.timeline.find(x=>x.time==='14:55').median,100_000_000);
  assert.ok(s.reviews.every(x=>x.baselineMethod==='clean-days-v1'));
  const future=SLOTS.map(t=>({time:`2026-10-23 ${t}`,amount:1}));
  assert.deepEqual(analyze([...bars,...future],now).baselineDates,s.baselineDates);
});
test('exclusion causes insufficient clean history and never falls back to abnormal days',()=>{
  const bars=fixtures(),bad=bars[0].time.slice(0,10);
  bars.find(x=>x.time===`${bad} 14:55`).amount=600_000_000;
  const s=analyze(bars,now);
  assert.equal(s.baselineDays,9);assert.equal(s.excludedDays,1);assert.equal(s.ready,false);
  assert.match(s.reason,/无异常完整交易日不足/);assert.equal(s.timeline[0].median,null);
  assert.equal(intradaySignals(bars,now).length,0);
  // History corrections must invalidate the cached selection.
  bars.find(x=>x.time===`${bad} 14:55`).amount=100_000_000;
  assert.equal(analyze(bars,now).baselineDays,10);
});
test('missing historical day, intraday gap, zero baseline, stale data and lunch suppress alerts',()=>{
  const f=fixtures();
  assert.equal(analyze(f.filter(x=>!x.time.startsWith(f[0].time.slice(0,10))),now).ready,false);
  assert.equal(analyze(f.filter(x=>x.time!=='2026-10-22 09:40'),now).triggered,false);
  assert.equal(analyze(f.map(x=>({...x,amount:x.time.startsWith('2026-10-22')?x.amount:0})),now).ready,false);
  assert.equal(analyze(f,new Date('2026-10-22T10:20:00+08:00')).triggered,false);
  assert.equal(analyze(f,new Date('2026-10-22T12:00:00+08:00')).triggered,false);
  assert.equal(inSession(new Date('2026-10-24T10:06:00+08:00')),false);
});
function noonFixtures() {
  return [...fixtures().filter(x=>!x.time.startsWith('2026-10-22')), ...SLOTS.slice(0,24).map(t=>({time:`2026-10-22 ${t}`,open:4,close:4,high:4,low:4,volume:1,amount:['11:20','11:25'].includes(t)?600_000_000:100_000_000,source:'test'}))];
}
test('15-minute accumulation detects bursts even when the last bar and day cumulative ratios are below thresholds',()=>{
  const s=analyze(noonFixtures(),new Date('2026-10-22T11:30:30+08:00'));
  assert.equal(s.windowRatio,1);assert.ok(s.cumulativeRatio<2);assert.ok(Math.abs(s.fifteenRatio-13/3)<1e-9);assert.equal(s.triggered,true);
});
test('lunch retains observed burst and morning summary without sending a new live alert; afternoon window does not cross lunch',()=>{
  const bars=noonFixtures(),s=analyze(bars,new Date('2026-10-22T12:00:00+08:00'));
  assert.equal(s.observed,true);assert.equal(s.triggered,false);assert.match(s.reason,/午盘已放量/);assert.equal(s.morning.fifteenAmount,1300000000);
  bars.push({time:'2026-10-22 13:05',open:4,close:4,high:4,low:4,volume:1,amount:100000000,source:'test'});
  const afternoon=analyze(bars,new Date('2026-10-22T13:06:00+08:00'));
  assert.equal(afternoon.fifteenRatio,null);assert.equal(afternoon.morning.observed,true);
});
test('intraday review advances into the afternoon, retains selectable past intervals and leaves future bars empty',()=>{
  const bars=noonFixtures();
  for(const time of ['13:05','13:10','13:15','13:20'])bars.push({time:'2026-10-22 '+time,open:4,close:4,high:4,low:4,volume:1,amount:200000000,source:'test'});
  const first=analyze(bars,new Date('2026-10-22T13:16:00+08:00'));
  assert.equal(first.time,'2026-10-22 13:15');assert.equal(first.fifteenStart,'13:00');assert.equal(first.fifteenAmount,600000000);
  assert.equal(first.timeline.length,48);assert.equal(first.timeline.find(x=>x.time==='13:15').amount,200000000);
  assert.equal(first.timeline.find(x=>x.time==='13:20').amount,null);assert.ok(first.reviews.some(x=>x.time.endsWith('11:30')));
  assert.ok(!first.reviews.some(x=>x.time.endsWith('13:20')));
  const next=analyze(bars,new Date('2026-10-22T13:21:00+08:00'));
  assert.equal(next.time,'2026-10-22 13:20');assert.equal(next.fifteenStart,'13:05');assert.ok(next.reviews.some(x=>x.time.endsWith('13:20')));
});
test('noon comparison exposes mismatched cumulative totals but does not compare unrelated intraday times',()=>{
  const clock=new Date('2026-10-22T12:00:00+08:00'),s=analyze(noonFixtures(),clock);
  const q={amount:s.cumulativeAmount*1.3,quoted_at:clock.getTime()/1000};
  assert.equal(reconcileQuote(q,s,clock).status,'warning');
  assert.ok(Math.abs(reconcileQuote(q,s,clock).differencePct-30)<1e-9);
  assert.equal(reconcileQuote({...q,amount:s.cumulativeAmount},s,clock).status,'consistent');
  assert.equal(reconcileQuote(q,{...s,time:'2026-10-22 11:20'},clock).status,'unaligned');
});
test('cached noon events and cross-index bursts replay idempotently even if minute upstream is offline',()=>{
  const db=new Store(':memory:'),m=new Monitor(db),clock=new Date('2026-10-22T12:00:00+08:00');
  try {
    for(const code of ['510500','512100'])db.saveBars(code,noonFixtures());
    assert.ok(intradaySignals(noonFixtures(),clock).some(x=>x.time.endsWith('11:30')));
    m.recordEvents(clock);const count=db.counts().events;m.recordEvents(clock);assert.equal(db.counts().events,count);
    assert.ok(db.events().some(e=>e.kind==='cross'&&e.time.endsWith('11:30')&&e.detail.codes.includes('510500')&&e.detail.codes.includes('512100')));
    assert.ok(db.events().every(e=>e.detail.replay));
    assert.ok(db.events()[0].time.endsWith('11:30'));
  }finally{db.close();}
});
test('official workbook parsing preserves dates and converts comma-separated shares',()=>{
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([
    {'日期':'2026-10-21','基金代码':'159919','基金规模(份)':'7,565,616,676'},
    {'日期':'2026-10-21','基金代码':'999999','基金规模(份)':'100'},
  ]),'份额');
  const rows=parseSzseWorkbook(XLSX.write(book,{type:'buffer',bookType:'xlsx'}));
  assert.equal(rows.length,1);assert.equal(rows[0].shares,7565616676);assert.equal(rows[0].date,'2026-10-21');
});
test('share estimate uses matched NAV; history shortage never produces a five-interval change',()=>{
  assert.equal(shareChanges([{date:'2026-10-21',shares:110},{date:'2026-10-20',shares:100}]).estimatedSubscription,null);
  const s=shareChanges([{date:'2026-10-21',shares:110,nav:4},{date:'2026-10-20',shares:100}]);
  assert.equal(s.delta,10);assert.equal(s.estimatedSubscription,40);assert.equal(s.fiveIntervalDelta,null);
});
test('SQLite restart preserves history, upserts are idempotent, old quotes cannot replace newer ones',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'etf-test-')),file=path.join(dir,'monitor.sqlite');
  let db=new Store(file);
  try {
    const rows=fixtures();db.saveBars('510300',rows);db.saveBars('510300',rows);
    assert.equal(db.counts().bars,rows.length);
    const q={code:'510300',price:4,change:0,amount:1234567,volume:1,source:'eastmoney',quotedAt:1792634760};
    db.saveQuotes([q]);db.saveQuotes([{...q,amount:999,quotedAt:q.quotedAt-10,source:'tencent'}]);
    assert.equal(db.quote(q.code).amount,1234567);
    assert.equal(db.event('510300','2026-10-22 10:05','volume',{windowRatio:5}),1);
    assert.equal(db.event('510300','2026-10-22 10:05','volume',{windowRatio:5}),0);
    db.saveShares([{code:'510300',date:'2026-10-21',shares:110,source:'sse',rawUnit:'万份'},{code:'510300',date:'2026-10-20',shares:100,source:'sse',rawUnit:'万份'}]);
    db.saveNavs('510300',[{date:'2026-10-20',nav:4}]);
    assert.equal(shareChanges(db.shares('510300')).estimatedSubscription,null);
    db.close();db=new Store(file);assert.equal(db.counts().bars,rows.length);assert.equal(db.events().length,1);
    const monitor=new Monitor(db);assert.equal(monitor.state(now).items[0].signal.triggered,true);
    assert.equal(monitor.state(new Date('2026-10-22T10:20:00+08:00')).items[0].signal.triggered,false);
  }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('partial primary quotes trigger per-code Tencent fallback',async()=>{
  const original=globalThis.fetch,seen=[];
  globalThis.fetch=async url=>{
    seen.push(String(url));
    if(String(url).includes('eastmoney'))return new Response(JSON.stringify({data:{diff:[{f12:'510300',f2:4,f3:0,f6:1e9,f5:1,f124:Date.now()/1000}]}}));
    const stamp=new Date(Date.now()+8*3600000).toISOString().slice(0,19).replace(/[-:T]/g,'');
    return new Response(tencent('159919').replace('20261022100600',stamp));
  };
  try{const r=await fetchQuotes();assert.equal(r.rows.length,2);assert.equal(r.rows.find(x=>x.code==='159919').amount,3687127777);assert.ok(seen[1].includes('sz159919'));assert.ok(!seen[1].includes('sh510300'));assert.ok(r.warnings.some(x=>x.includes('缺失')));}finally{globalThis.fetch=original;}
});
test('job mutex prevents overlapping collectors and records failures',async()=>{
  const db=new Store(':memory:'),monitor=new Monitor(db);let release;
  const first=monitor.run('first',()=>new Promise(resolve=>{release=()=>resolve({records:1});}));
  assert.equal((await monitor.run('second',async()=>({}))).accepted,false);
  release();await first;assert.equal(monitor.busy,null);
  await assert.rejects(monitor.run('failure',async()=>{throw new Error('offline');}));
  assert.equal(db.jobs().find(j=>j.name==='failure').status,'failed');db.close();
});
test('group signal requires simultaneous fresh members and ignores expired quotes',()=>{
  const db=new Store(':memory:'),monitor=new Monitor(db);
  try {
    for(const code of ['510300','510310']) {
      db.saveBars(code,fixtures());
      db.saveQuotes([{code,price:4,change:0,amount:1e9,volume:1,source:'tencent',quotedAt:now.getTime()/1000}]);
    }
    assert.equal(monitor.state(now).groups.find(x=>x.name==='沪深300').synchronous,2);
    assert.equal(monitor.state(new Date(now.getTime()+181000)).groups.find(x=>x.name==='沪深300').synchronous,0);
  }finally{db.close();}
});
test('offline backfill validates input before writes and imports real downloaded bar format idempotently',async()=>{
  const db=new Store(':memory:');
  const payload={source:'eastmoney',series:[{code:'510300',klines:['2026-10-22 10:05,4,4,4,4,1,100']} ]};
  try {
    await assert.rejects(importBars(db,{...payload,series:[...payload.series,{code:'invalid',klines:[]}]},now));
    assert.equal(db.counts().bars,0);
    assert.equal((await importBars(db,payload,now)).records,1);
    await importBars(db,payload,now);assert.equal(db.counts().bars,1);
    db.saveBars('510300',[{...db.bars('510300')[0],amount:900}]);
    await importBars(db,payload,now);assert.equal(db.bars('510300')[0].amount,900);
    const early={source:'eastmoney',capturedAt:'2026-10-22T10:02:00+08:00',series:[{code:'159919',klines:['2026-10-22 10:00,4,4,4,4,1,100','2026-10-22 10:05,4,4,4,4,1,500']}]};
    await importBars(db,early,now);assert.equal(db.bars('159919').length,1);
  }finally{db.close();}
});
test('local HTTP serves UI and JSON, rejects foreign origins and invalid sync types',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'etf-http-'));
  const reservation=net.createServer();reservation.listen(0,'127.0.0.1');await once(reservation,'listening');const port=reservation.address().port;await new Promise(r=>reservation.close(r));
  const child=spawn(process.execPath,[new URL('../server.mjs',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1')],{env:{...process.env,ETF_MONITOR_PORT:String(port),ETF_MONITOR_DB:path.join(dir,'test.sqlite'),ETF_MONITOR_AUTOSYNC:'0',ETF_MONITOR_ALLOWED_HOSTS:'finance.test:8443',ETF_MONITOR_PUBLIC_ORIGIN:'https://finance.test:8443'},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let stderr='';child.stderr.on('data',x=>{stderr+=x;});
  const ready=new Promise((resolve,reject)=>{child.stdout.on('data',b=>{if(String(b).includes('http://'))resolve();});child.once('exit',code=>reject(new Error(`server ${code}: ${stderr}`)));child.once('error',reject);});
  const timeout=setTimeout(()=>child.kill(),15000);
  try {
    await ready;const base=`http://127.0.0.1:${port}`;
    assert.match(await(await fetch(base)).text(),/宽基 ETF 资金雷达/);
    const state=await(await fetch(base+'/api/state')).json();assert.equal(state.items.length,UNIVERSE.length);assert.equal(state.counts.bars,0);
    const http=await import('node:http');
    const foreignHostStatus=await new Promise((resolve,reject)=>{http.get(base+'/api/state',{headers:{Host:`untrusted.example:${port}`}},r=>{r.resume();resolve(r.statusCode);}).on('error',reject);});
    assert.equal(foreignHostStatus,403);
    const proxyRequest=origin=>new Promise((resolve,reject)=>{
      const req=http.request(base+'/api/sync?kind=invalid',{method:'POST',headers:{Host:'finance.test:8443',Origin:origin}},r=>{r.resume();resolve(r.statusCode);});req.on('error',reject);req.end();
    });
    assert.equal(await proxyRequest('https://finance.test:8443'),400);
    assert.equal(await proxyRequest('http://finance.test:8443'),403);
    assert.equal(await proxyRequest('https://evil.test'),403);
    const bad=await fetch(base+'/api/sync',{method:'POST',headers:{Origin:'https://example.com'}});assert.equal(bad.status,403);
    const invalid=await fetch(base+'/api/sync?kind=invalid',{method:'POST',headers:{Origin:base}});assert.equal(invalid.status,400);
    assert.equal((await fetch(base+'/styles.css')).status,200);
    assert.equal((await fetch(base+'/macro.js')).status,200);
    assert.equal((await fetch(base+'/income.js')).status,200);
    assert.equal((await fetch(base+'/api/income?code=123456')).status,400);
    const holding={code:'600036',shares:1000,cost:30};
    assert.equal((await fetch(base+'/api/income/holding',{method:'POST',headers:{Origin:'https://evil.test'},body:JSON.stringify(holding)})).status,403);
    assert.equal((await fetch(base+'/api/income/holding',{method:'POST',headers:{Origin:base},body:JSON.stringify(holding)})).status,200);
    const income=await(await fetch(base+'/api/income?code=600036')).json();
    assert.equal(income.holdings[0].shares,1000);assert.equal(income.selected.summary.annualEstimate,null);
    const macro=await(await fetch(base+'/api/macro?period=month')).json();
    assert.equal(macro.period,'month');assert.equal(macro.indexes.length,4);assert.equal(macro.eventCoverage.count,0);
    assert.equal((await fetch(base+'/api/macro?period=invalid')).status,400);
  }finally{clearTimeout(timeout);const done=once(child,'exit');child.kill();await done;fs.rmSync(dir,{recursive:true,force:true});}
});

test('asset size uses only aligned NAVs and reflects price changes with flat units',()=>{
 const result=shareChanges([{shares:120,nav:null},{shares:100,nav:2},{shares:100,nav:1.5}]);
 assert.deepEqual(result.sizes.map(x=>x.value),[200,150]);
});
