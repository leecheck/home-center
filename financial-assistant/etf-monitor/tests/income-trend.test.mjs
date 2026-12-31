import test from 'node:test';
import assert from 'node:assert/strict';
import {annualLine,deviation} from '../income-trend.mjs';
test('MA250 excludes unfinished day, sorts and deduplicates, rejects short history',()=>{
 const rows=Array.from({length:250},(_,i)=>[new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),'9','10']);
 const result=annualLine([...rows.reverse(),rows[0],['2026-10-28','100','100']], '2026-10-28');assert.equal(result.count,250);assert.equal(result.ma250,10);assert.equal(annualLine(rows.slice(0,249),'2026-10-28').ma250,null);
 assert.ok(Math.abs(deviation(9,'20261028110000',result)+10)<1e-8);assert.equal(deviation(9,'20261029110000',result),null);assert.equal(deviation(null,'20261028110000',result),null);
});
