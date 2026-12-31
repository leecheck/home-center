import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStockQuotes,selectPools,IncomeCatalog} from '../income-catalog.mjs';
import {Store} from '../store.mjs';
import {IncomeMonitor} from '../income.mjs';
test('quote parser uses total capitalization rather than circulating capitalization',()=>{
  const f=Array(46).fill('');Object.assign(f,{1:'健盛集团',2:'603558',3:'12.10',30:'20261028105810',44:'30',45:'38.97'});
  const [q]=parseStockQuotes(`v_sh603558="${f.join('~')}";`);assert.equal(q.marketCap,38.97);assert.equal(q.price,12.1);f[3]='0';assert.equal(parseStockQuotes(`v_sh603558="${f.join('~')}";`).length,0);
});
test('large pool takes all index members; small pool requires paid dividends and cap limit',()=>{
  const members=Array.from({length:60},(_,i)=>({code:String(i),indexMember:true,marketCap:1000-i*16,summary:{perShare:1}}));
  const result=selectPools([...members,{code:'603558',indexMember:false,marketCap:39,summary:{perShare:.65}},{code:'missing',indexMember:false,marketCap:20,summary:{perShare:null}},{code:'large-extra',indexMember:false,marketCap:2000,summary:{perShare:1}}]);
  assert.equal(result.filter(r=>r.pool==='large').length,60);assert.equal(result.find(r=>r.code==='603558').pool,'small');assert.equal(result.find(r=>r.code==='missing').pool,'other');assert.equal(result.find(r=>r.code==='large-extra').pool,'other');
});
test('catalog retains saved snapshots and includes off-index holdings without inventing price',()=>{
 const store=new Store(':memory:');try{const income=new IncomeMonitor(store);income.save({code:'600036',shares:100});const catalog=new IncomeCatalog(income);const state=catalog.state();assert.equal(state.rows[0].holding,true);assert.equal(state.rows[0].price,null);assert.equal(state.rows[0].dividendYield,null);assert.equal(state.rows[0].summary.perShare,null);}finally{store.close();}
});
