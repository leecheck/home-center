import test from 'node:test';
import assert from 'node:assert/strict';
import {portfolioYield} from '../public/income.js';
test('portfolio yield is value weighted, excludes zero-share watchlist and rejects incomplete data',()=>{
 const rows=[{shares:100,price:10,summary:{annualEstimate:100}},{shares:100,price:30,summary:{annualEstimate:100}},{shares:0,price:null,summary:{annualEstimate:null}}];
 assert.equal(portfolioYield(rows).value,5);assert.equal(portfolioYield([]).value,null);assert.equal(portfolioYield([{shares:1,price:10,summary:{annualEstimate:null}}]).value,null);assert.equal(portfolioYield([{shares:1,price:null,summary:{annualEstimate:1}}]).value,null);assert.equal(portfolioYield([{shares:1,price:10,summary:{annualEstimate:0}}]).value,0);
});
