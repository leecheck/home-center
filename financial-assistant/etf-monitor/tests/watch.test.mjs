import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectFocus,changeFocus,watchState} from '../watch.mjs';
test('daily list caps stocks, prioritizes holdings, protects manual choices and excludes ETFs',()=>{
 const rows=Array.from({length:204},(_,i)=>({code:String(600000+i),type:'股票',sources:['红利质量']}));
 rows[203].sources=['持仓'];rows[202].sources=['季报覆盖'];
 rows.push({code:'510300',type:'ETF',sources:['持仓']});
 const pool={rows,...selectFocus(rows,new Map([['600000',0],['600203',0],['600202',1]]))};
 assert.equal(pool.stocks.length,200);assert.equal(pool.overflow,3);
 assert.deepEqual(pool.stocks.slice(0,2).map(x=>x.code),['600203','600202']);
 assert.equal(rows[0].focus,undefined);
 assert.throws(()=>changeFocus(null,pool,{code:'600000',include:true}),/200/);
 assert.throws(()=>changeFocus(null,pool,{code:'600203',include:false}),/持仓/);
});
test('separate positive and negative changes without turning missing positions into sales',()=>{
 const x={code:'600001',name:'A',type:'股票'};
 const fake={state:()=>({latest:{rows:[-10,5,null].map(delta=>({code:x.code,delta}))},reports:[]})};
 const r=watchState({rows:[x],stocks:[x]},fake,'');
 assert.deepEqual(Object.values(r.rows[0].moves).map(m=>m.delta),[-10,5]);
});
