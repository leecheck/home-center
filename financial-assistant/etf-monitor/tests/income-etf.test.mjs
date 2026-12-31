import test from 'node:test';
import assert from 'node:assert/strict';
import {isEtf,parseEtfDividends} from '../income-etf.mjs';
import {IncomeMonitor,incomeSummary,validInstrument} from '../income.mjs';
import {portfolioIncome} from '../income-portfolio.mjs';
import {parseStockQuotes,selectPools} from '../income-catalog.mjs';
import {Store} from '../store.mjs';
const html='<title>红利ETF(510880)基金分红送配</title><table class="cfxq"><thead>每10份分红 分红发放日</thead><tr><td>2026年</td><td>2026-01-20</td><td>2026-01-21</td><td>每10份派现金1.4300元</td><td>2026-01-26</td></tr></table>';
test('ETF cash per ten units and payment date reach annual portfolio without duplicate forecasts',()=>{
 const plans=parseEtfDividends(html,'510880');assert.equal(plans[0].perShare,.143);assert.equal(plans[0].paymentDate,'2026-01-26');
 const summary=incomeSummary(plans,1000,new Date('2026-10-28T00:00:00Z'));assert.equal(summary.annualEstimate,143);assert.equal(summary.forecasts.length,0);
 const p=portfolioIncome([{code:'510880',shares:1000,plansAt:1,plans,summary}],'2026-10-28');assert.equal(p.payment,143);assert.equal(p.events.length,3);
 assert.throws(()=>parseEtfDividends(html,'159915'));assert.throws(()=>parseEtfDividends('<title>ETF(510880)</title>','510880'));
});
test('ETF holdings persist, edit and remove while unknown prefixes remain rejected',()=>{
 const s=new Store(':memory:');try{const m=new IncomeMonitor(s);for(const code of ['510880','512100','588000','159915']){assert.ok(isEtf(code));assert.ok(validInstrument(code));m.save({code,shares:1000,cost:1.2});}assert.equal(m.holdings().length,4);assert.equal(m.state('510880').selected.assetType,'etf');m.save({code:'510880',shares:2000});assert.equal(m.state('510880').selected.shares,2000);m.remove('510880');assert.equal(m.holdings().length,3);assert.equal(validInstrument('123456'),false);}finally{s.close();}
});
test('ETF quotes are accepted but never assigned stock capitalization or small-cap pool',()=>{
 const f=Array(46).fill('');Object.assign(f,{1:'红利ETF',2:'510880',3:'3.1',30:'20261028110000',45:'50'});const [q]=parseStockQuotes(`v_sh510880="${f.join('~')}";`);assert.equal(q.price,3.1);assert.equal(q.marketCap,null);assert.equal(selectPools([{...q,marketCap:50,summary:{perShare:1}}])[0].pool,'other');
});
