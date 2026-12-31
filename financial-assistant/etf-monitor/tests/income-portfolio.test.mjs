import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolioIncome} from '../income-portfolio.mjs';
const plan={period:'2025-12-31',implemented:true,perShare:1,recordDate:'2026-06-09',exDate:'2026-06-10',paymentDate:null};
const holding={code:'600036',name:'测试股票',shares:100,plansAt:1,plans:[plan],summary:{forecasts:[]}};
test('portfolio calendar excludes zero-share watchlist and never invents payment dates',()=>{
 const s=portfolioIncome([holding,{...holding,code:'000001',shares:0}],'2026-10-28');assert.equal(s.holdingCount,1);assert.equal(s.events.length,2);assert.deepEqual(s.events.map(e=>e.type),['record','ex']);assert.equal(s.reference,100);assert.equal(s.payment,0);assert.equal(s.months[5].reference,100);
});
test('payment dates control month and year when known; no double-count of record and ex dates',()=>{
 const s=portfolioIncome([{...holding,plans:[{...plan,exDate:'2025-12-31',paymentDate:'2026-01-05'}]}],'2026-10-28');assert.equal(s.total,100);assert.equal(s.months[0].payment,100);assert.equal(s.reference,0);assert.equal(s.entries.length,1);
});
test('annual projection keeps unknown amounts separate and suppresses duplicate or undated phases',()=>{
 const forecast={phase:'12-31',month:'2026-11'};
 const s=portfolioIncome([{...holding,plans:[{...plan,perShare:null}],summary:{forecasts:[forecast]}},{...holding,code:'000001',plans:[{...plan,period:'2026-06-30',exDate:null,recordDate:null,announcementDate:'2026-08-01'}],summary:{forecasts:[{phase:'06-30',month:'2026-11'}]}}],'2026-10-28');
 assert.equal(s.total,0);assert.equal(s.unknownAmounts,1);assert.equal(s.undated.length,1);assert.equal(s.forecast,0);
});
test('future historical phase contributes only in selected current year and uses current shares',()=>{
 const s=portfolioIncome([{...holding,plans:[{...plan,period:'2024-06-30',exDate:'2025-11-10'}],summary:{forecasts:[{phase:'06-30',month:'2026-11'},{phase:'12-31',month:'2027-06'}]}}],'2026-10-28');assert.equal(s.forecast,100);assert.equal(s.months[10].forecast,100);assert.equal(s.entries.length,1);
});
