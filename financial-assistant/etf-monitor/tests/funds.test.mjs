import {test} from 'node:test';
import assert from 'node:assert/strict';
import {identify,compare,periods} from '../funds.mjs';
test('match specific institutions without confusing similarly named holders',()=>{
 assert.equal(identify('中国新纪元有限公司'),undefined);
 assert.equal(identify('北京诚通金控投资有限公司'),'诚通');
 assert.deepEqual(periods('2027-01-02').slice(0,2),['2026-12-31','2026-09-30']);
});
test('account-level differences, absent reports and unknown positions',()=>{
 const report=(nums,mask=1023)=>({stocks:{600000:{mask}},rows:nums.map(([holder,num])=>({code:'600000',holder,num}))});
 const a=report([['a',15],['b',10]]),b=report([['a',10],['c',8]]);
 const rows=compare(a,b).rows;
 assert.deepEqual(rows.map(x=>[x.status,x.delta]),[['增持',5],['新上榜',null],['退出前十',null]]);
 assert.equal(compare(report([],1),b).rows.length,0);
 assert.equal(compare(a,report([],1)).rows[0].status,'缺上期');
});

import {normalize} from '../fund-disclosures.mjs';
test('interim list and transaction reports use different units and no false zero',()=>{
 const row={HOLDER_NAME:'国新产业资本管理有限公司',SECURITY_CODE:'000792',HOLD_NUM_CHANGE:'6704600',HOLD_NUM:109148528};
 assert.equal(normalize(row,false,identify).group,'国新');
 assert.equal(normalize(row,false,identify).delta,6704600);
 assert.equal(normalize({...row,HOLD_NUM_CHANGE:'新进'},false,identify).delta,null);
 const trade=normalize({...row,CHANGE_NUM_SYMBOL:386.368,AFTER_HOLDER_NUM:null},true,identify);
 assert.equal(trade.delta,3863680);assert.equal(trade.current,null);
});

import {Funds} from '../funds.mjs';
import {DatabaseSync} from 'node:sqlite';
test('daily checks run once at 21:00 Shanghai even across server restarts',()=>{
 const db=new DatabaseSync(':memory:');
 let n=0;
 for(const time of ['2026-12-29T21:01','2026-12-30T20:59','2026-12-30T21:00','2026-12-30T23:00']){
  const f=new Funds(db);f.sync=()=>n++;f.tick(new Date(time+':00+08:00'));
 }
 assert.equal(n,2);db.close();
});
