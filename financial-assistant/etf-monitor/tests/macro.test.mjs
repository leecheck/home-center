import test from 'node:test';
import assert from 'node:assert/strict';
import {INDEXES,aggregateEvents,parseIndexBars,MacroMonitor} from '../macro.mjs';
import {Store} from '../store.mjs';
const now=new Date('2026-10-26T14:00:00+08:00');
const event=(code,time,amount=100)=>({code,time,kind:'volume',detail:{amount,volume:20,windowRatio:4,fifteenAmount:amount*3,cumulativeAmount:amount*10}});
test('macro groups only eligible ETF events, deduplicates and never sums overlapping 15m or cumulative amounts',()=>{
  const one=event('510300','2026-10-22 10:05'),two=event('510500','2026-10-22 10:10',200);
  const events=[one,one,two,{...one,kind:'group'},event('159915','2026-10-22 10:05',999)];
  const [b]=aggregateEvents(events,INDEXES[0],'day');
  assert.equal(b.count,2);assert.equal(b.amount,300);assert.equal(b.volume,40);assert.equal(b.maxRatio,4);
  assert.equal(aggregateEvents(events,INDEXES[2],'day')[0].amount,999);
  assert.equal(aggregateEvents(events,INDEXES[3],'day').length,0);
});
test('month overlay preserves dates and distinguishes missing values from zero',()=>{
  const a=event('510300','2026-09-30 10:05',100),b=event('510500','2026-10-22 10:05',200);
  const c=event('510300','2026-10-23 10:05',null);c.detail.volume=null;
  const rows=aggregateEvents([a,b,c],INDEXES[1],'month');
  assert.equal(rows.length,2);assert.equal(rows[1].amount,200);assert.equal(rows[1].missingAmounts,1);
  assert.equal(rows[1].missingVolumes,1);assert.equal(rows[1].days.length,2);assert.equal(rows[1].count,2);
});
test('index parser validates OHLC and volume, rejects future/missing values and normalizes monthly keys',()=>{
  const valid=['2026-10-26','100','110','120','90','1234'];
  const payload={code:0,data:{sh000001:{month:[valid,['2026-11-01',100,110,120,90,100],['2026-09-30',100,110,105,90,10],['2026-08-31',100,110,120,90,'']]}}};
  const rows=parseIndexBars(payload,'sh000001','month',now);
  assert.equal(rows.length,1);assert.equal(rows[0].date,'2026-10');assert.equal(rows[0].asOf,'2026-10-26');
  assert.equal(rows[0].volume,1234);assert.equal(rows[0].close,110);
  assert.throws(()=>parseIndexBars({code:1},'sh000001','day',now));
});
test('macro reads more than 100 persisted records and retrieves old event volume from exact minute bar',()=>{
  const db=new Store(':memory:');
  try {
    for(let i=0;i<150;i++)db.event('510300',`2026-10-22 ${String(Math.floor(i/60)).padStart(2,'0')}:${String(i%60).padStart(2,'0')}`,'volume',{amount:100});
    db.saveBars('510300',[{time:'2026-10-22 00:00',open:4,close:4.5,high:5,low:4,volume:120,amount:100,source:'test'}]);
    const all=db.volumeEvents();assert.equal(all.length,150);assert.equal(db.events().length,100);
    assert.equal(all[0].barVolume,120);
    const [bucket]=aggregateEvents(all,INDEXES[0],'day');assert.equal(bucket.count,150);assert.equal(bucket.amount,15000);
    assert.equal(bucket.events[0].price,4.5);assert.equal(bucket.missingVolumes,149);
  }finally{db.close();}
});
test('index cache replaces an unfinished month, retains history on failed refresh, and reports unmatched event dates',async()=>{
  const db=new Store(':memory:');
  const row={date:'2026-10',asOf:'2026-10-22',open:100,close:110,high:120,low:90,volume:1000,source:'test'};
  try {
    db.saveIndexBars('sh000001','month',[row]);db.saveIndexBars('sh000001','month',[{...row,asOf:'2026-10-26',close:115}]);
    assert.equal(db.indexBars('sh000001','month').length,1);
    db.event('510300','2026-10-22 10:05','volume',{amount:100});
    db.event('510300','2026-09-22 10:05','volume',{amount:200});
    const monitor=new MacroMonitor(db,async()=>{throw new Error('offline');});
    const running=monitor.sync(now);assert.equal((await monitor.sync(now)).accepted,false);await running;
    const state=monitor.state('month',now);assert.equal(state.job.status,'failed');assert.equal(state.indexes[0].bars[0].close,115);
    assert.equal(state.indexes[0].markers.length,1);assert.equal(state.indexes[0].unplaced.length,1);
    assert.equal(state.eventCoverage.count,2);assert.equal(monitor.busy,false);
  }finally{db.close();}
});
