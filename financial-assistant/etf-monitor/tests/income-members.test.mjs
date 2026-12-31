import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../store.mjs';
import {IncomeMonitor} from '../income.mjs';
import {IncomeCatalog,parseStockQuotes} from '../income-catalog.mjs';
import {annualLine,fiveDayChange} from '../income-trend.mjs';
test('pool overrides persist, reject duplicates, preserve holdings and keep removals across refresh',()=>{
 const store=new Store(':memory:');try{
  const income=new IncomeMonitor(store),catalog=new IncomeCatalog(income);
  catalog.snapshot={rows:[{code:'600036',name:'招商银行',indexMember:true,marketCap:1000}]};
  catalog.changeMember({pool:'large',code:'600036',remove:true});
  assert.deepEqual(catalog.state().rows[0].pools,[]);
  catalog.changeMember({pool:'large',code:'600036'});
  assert.throws(()=>catalog.changeMember({pool:'large',code:'600036'}),/重复/);
  catalog.changeMember({pool:'small',code:'600036'});
  assert.equal(catalog.state().rows.filter(r=>r.code==='600036').length,1);
  income.save({code:'600036',shares:100});
  assert.throws(()=>catalog.changeMember({pool:'large',code:'600036',remove:true}),/持仓/);
  assert.throws(()=>catalog.changeMember({pool:'mine',code:'600036'}),/持仓/);
  assert.throws(()=>catalog.changeMember({pool:'etf',code:'600036'}),/ETF/);
  catalog.changeMember({pool:'etf',code:'510880'});
  assert.throws(()=>catalog.changeMember({pool:'etf',code:'510880'}),/重复/);
  assert.equal(income.holdings().length,1);
  assert.ok(new IncomeCatalog(income).state().rows.find(r=>r.code==='510880').pools.includes('etf'));
  catalog.changeMember({pool:'etf',code:'510880',remove:true});
  assert.ok(!catalog.state().rows.some(r=>r.code==='510880'&&r.pools.includes('etf')));
 }finally{store.close();}
});
test('day and five-session returns use correct bases and do not fabricate missing returns',()=>{
 const f=Array(46).fill('');Object.assign(f,{1:'ETF',2:'510880',3:'11',4:'10',30:'20261029103000'});
 assert.ok(Math.abs(parseStockQuotes(`v="${f.join('~')}";`)[0].dayChange-10)<1e-9);
 f[4]='';assert.equal(parseStockQuotes(`v="${f.join('~')}";`)[0].dayChange,null);
 const bars=['2026-10-21','2026-10-22','2026-10-23','2026-10-26','2026-10-27','2026-10-28'].map((d,i)=>[d,0,9+i]);
 const trend=annualLine(bars,'2026-10-29');
 assert.ok(Math.abs(fiveDayChange(11,'20261029103000',trend)-10)<1e-9);
 assert.equal(fiveDayChange(11,'20261030103000',trend),null);
 assert.equal(fiveDayChange(11,'20261029103000',annualLine(bars.slice(-4),'2026-10-29')),null);
 assert.equal(fiveDayChange(null,'20261029103000',trend),null);
});
