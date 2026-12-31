import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../store.mjs';
import {normalizePlans,normalizeNotices,incomeSummary,IncomeMonitor} from '../income.mjs';
const now=new Date('2026-10-28T10:00:00+08:00');
const row=(period,cash,ex,status='实施分配')=>({SECURITY_CODE:'600036',REPORT_DATE:period,PRETAX_BONUS_RMB:cash,EX_DIVIDEND_DATE:ex,NOTICE_DATE:ex||'2026-10-01',ASSIGN_PROGRESS:status});
test('plans convert per-ten to per-share, preserve unknowns, select latest revision without duplicates',()=>{
  const rows=[row('2025-12-31',10,'2026-07-10'),row('2025-06-30',null,null,'董事会决议通过'),{...row('2025-12-31',8,null,'董事会决议通过'),NOTICE_DATE:'2026-03-01'},row('2024-12-31',0,'2025-07-10')];
  const p=normalizePlans(rows,'600036');assert.equal(p.length,3);assert.equal(p[0].perShare,1);assert.equal(p[1].perShare,null);assert.equal(p[2].perShare,0);assert.equal(p[0].paymentDate,null);
});
test('annual estimate combines interim and final implemented amounts but excludes proposals, future and cancelled events',()=>{
  const p=normalizePlans([row('2025-12-31',10.03,'2026-07-10'),row('2025-06-30',10.13,'2026-01-16'),row('2026-06-30',12,null,'预披露'),row('2026-09-30',4,'2026-11-01'),row('2024-12-31',20,'2025-07-11')],'600036');
  const s=incomeSummary(p,1000,now);assert.equal(s.perShare,2.016);assert.equal(s.annualEstimate,2016);assert.equal(s.basisCount,2);assert.equal(s.next.date,'2026-11-01');
  assert.equal(incomeSummary([],1000,now,false).annualEstimate,null);
  assert.equal(incomeSummary(normalizePlans([row('2025-12-31',null,'2026-07-10')],'600036'),1000,now).annualEstimate,null);
});
test('prediction needs repeated recent seasonality and remains a month reference',()=>{
  const p=normalizePlans([row('2025-12-31',10,'2026-07-10'),row('2024-12-31',10,'2025-07-11'),row('2023-12-31',10,'2024-07-12')],'600036');
  const s=incomeSummary(p,0,now);assert.equal(s.next.kind,'estimated');assert.equal(s.next.month,'2027-07');assert.equal(s.next.date,undefined);
  assert.equal(incomeSummary(p.slice(0,1),0,now).next.kind,'unknown');
  const pending=normalizePlans([row('2026-06-30',null,null,'预披露')],'600036');assert.equal(incomeSummary([...pending,...p],0,now).next.kind,'pending');
});
test('notice filters isolate requested stock, validate IDs and label H-share scope',()=>{
  const a={art_code:'AN202601010001',title:'H股股息公告',notice_date:'2026-01-01',codes:[{stock_code:'600036'}]};
  const parsed=normalizeNotices([a,a,{...a,art_code:'javascript:evil'},{...a,art_code:'AN2',codes:[{stock_code:'000001'}]}],'600036');
  assert.equal(parsed.length,1);assert.match(parsed[0].market,/港股/);assert.match(parsed[0].url,/^https:\/\/data.eastmoney.com\/notices/);
});
test('holdings persist and failed refresh retains successful cache with explicit error',async()=>{
  const store=new Store(':memory:');let fail=false;
  const monitor=new IncomeMonitor(store,{plans:async()=>{if(fail)throw Error('offline');return normalizePlans([row('2025-12-31',10,'2026-07-10')],'600036');},notices:async()=>({items:[],scanned:100,oldest:'2026-01-01'})});
  try {
    assert.throws(()=>monitor.save({code:'123456',shares:100}));assert.throws(()=>monitor.save({code:'600036',shares:-1}));assert.throws(()=>monitor.save({code:'600036',shares:''}));
    monitor.save({code:'600036',shares:1000,cost:30});await monitor.sync('600036');
    assert.equal(monitor.state('600036',now).knownAnnualEstimate,1000);
    fail=true;await monitor.sync('600036');assert.match(monitor.state('600036',now).selected.error,/offline/);
    assert.equal(monitor.state('600036',now).selected.plans.length,1);
    const next=new IncomeMonitor(store);assert.equal(next.holdings()[0].shares,1000);
    next.save({code:'600036',shares:0});assert.equal(next.holdings()[0].shares,0);
    next.remove('600036');assert.equal(next.holdings().length,0);
  }finally{store.close();}
});

test('already completed annual phase is not predicted again in the same calendar year',()=>{
 const p=normalizePlans([row('2026-06-30',10,'2026-10-26'),row('2025-06-30',10,'2025-11-10'),row('2024-06-30',10,'2024-11-10')],'600036');
 assert.equal(incomeSummary(p,0,now).next.month,'2027-11');
});
