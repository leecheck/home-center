import test from 'node:test';import assert from 'node:assert/strict';
import {attention} from '../income-attention.mjs';import {selectPools,parseStockQuotes} from '../income-catalog.mjs';
test('attention thresholds, stale quotes, ex dates and missing factors',()=>{
 const now=new Date('2026-10-30T10:30:00+08:00'),row={quoteTime:'20261030102000',dayChange:-5,plansAt:1};
 assert.equal(attention(row,[],now).score,50);assert.equal(attention({...row,dayChange:-5.01},[],now).rank,2);
 assert.equal(attention({...row,fiveDayChange:-6,annualDeviation:-8},[],now).score,75);
 assert.equal(attention({...row,dayChange:-6,quoteTime:'20261029102000'},[],now).rank,0);
 assert.equal(attention({...row,dayChange:-6},[{exDate:'2026-10-30'}],now).rank,0);
 assert.equal(attention(row,[],now).missing.length,2);
 assert.equal(attention({...row,dayChange:null},[],now).score,0);
});
test('all constituents retained without quotes and small pool can overlap',()=>{
 const rows=Array.from({length:100},(_,i)=>({code:String(i),indexMember:true,marketCap:50,summary:{perShare:1}}));rows[0].marketCap=null;
 const pools=selectPools(rows);assert.equal(pools.filter(r=>r.autoPools.includes('large')).length,100);assert.equal(pools.filter(r=>r.autoPools.includes('small')).length,25);
 const f=Array(46).fill('');Object.assign(f,{1:'同力股份',2:'920599',3:'10',4:'11',30:'20261030102000'});assert.equal(parseStockQuotes(`v="${f.join('~')}";`)[0].code,'920599');
});

test('small differences distinguish reviews and downside scores are capped',()=>{
 const score=dayChange=>attention({dayChange}).score;
 assert.equal(score(-4),37.5);assert.equal(score(-4.1),38.8);
 assert.equal(score(-20),60);assert.equal(score(1),0);
});
