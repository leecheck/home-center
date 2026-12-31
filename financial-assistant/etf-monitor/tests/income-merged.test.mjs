import test from 'node:test';import assert from 'node:assert/strict';import {Store} from '../store.mjs';import {IncomeMonitor} from '../income.mjs';import {IncomeCatalog} from '../income-catalog.mjs';import {securityLinks} from '../public/income.js';
test('merged pool preserves old union and applies new exclusion without changing holdings',()=>{const s=new Store(':memory:');try{const i=new IncomeMonitor(s),c=new IncomeCatalog(i);c.snapshot={rows:[{code:'600036',indexMember:true,marketCap:1000}]};c.changeMember({pool:'large',code:'600036',remove:true});assert.ok(!c.state().rows[0].pools.includes('dividend'));c.changeMember({pool:'small',code:'600036'});assert.ok(c.state().rows[0].pools.includes('dividend'));assert.throws(()=>c.changeMember({pool:'dividend',code:'600036'}));c.changeMember({pool:'dividend',code:'600036',remove:true});assert.ok(!c.state().rows[0].pools.includes('dividend'));c.changeMember({pool:'dividend',code:'600036'});assert.equal(c.state().rows.length,1);assert.equal(i.holdings().length,0);}finally{s.close();}});
test('research links use market code and reject non-code input',()=>{for(const [code,symbol] of [['600036','SH600036'],['000001','SZ000001'],['920599','BJ920599'],['510880','SH510880']]){const html=securityLinks(code);assert.ok(html.includes('/S/'+symbol));assert.ok(html.includes('list,'+code+'.html'));assert.ok(html.includes('noopener noreferrer'));}assert.equal(securityLinks('<script>'),'');});

test('monthly cache, unavailable source, retention and manual exclusion',async t=>{
 const s=new Store(':memory:');t.after(()=>s.close());
 const i=new IncomeMonitor(s),c=new IncomeCatalog(i);
 let requests=0;
 t.mock.method(globalThis,'fetch',async()=>{requests++;throw Error('offline')});
 const rows=Array.from({length:100},(_,j)=>({code:String(600000+j),indexMember:true}));
 c.snapshot={rows,checkedMonth:'2026-12'};
 c.retainDividend();
 await c.constituents('2026-12-31');assert.equal(requests,0);
 assert.equal((await c.constituents('2027-01-01')).checkedMonth,'2026-12');
 assert.equal(requests,1);
 c.snapshot={rows:[{code:'600100',indexMember:true}]};c.retainDividend();
 const list=()=>c.state().rows.filter(r=>r.pools.includes('dividend'));
 assert.equal(list().length,101);
 c.changeMember({pool:'dividend',code:'600000',remove:true});
 c.snapshot={rows};c.retainDividend();assert.equal(list().length,100);
 c.changeMember({pool:'dividend',code:'600000'});assert.equal(list().length,101);
});

test('stars persist across restarts, add to total and clear independently',()=>{
 const s=new Store(':memory:');try{
 const i=new IncomeMonitor(s),c=new IncomeCatalog(i),code='600900';
 c.changeMember({pool:'dividend',code});c.setStars({code,stars:5});
 assert.equal(new IncomeCatalog(i).state().rows[0].attention.score,15);
 for(const stars of [-1,2.5,6])assert.throws(()=>c.setStars({code,stars}));
 assert.throws(()=>c.setStars({code:'510300',stars:5}));
 c.setStars({code,stars:0});assert.equal(c.state().rows[0].attention.score,0);
 }finally{s.close();}
});
