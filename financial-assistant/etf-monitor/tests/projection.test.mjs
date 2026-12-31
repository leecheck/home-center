import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCurrentWindow} from '../projection.mjs';
const at=t=>Date.parse(`2026-10-22T${t}+08:00`)/1000;
const signal={time:'2026-10-22 14:00',windowRatio:0.5,timeline:[{time:'14:05',median:100000000}]};
const samples=[{quoted_at:at('14:00:10'),amount:100000000,source:'tencent'},{quoted_at:at('14:01:10'),amount:130000000,source:'tencent'}];
const quote={quoted_at:at('14:02:10'),amount:160000000,source:'tencent'};
const now=new Date('2026-10-22T14:02:20+08:00');
test('current projection uses actual same-source coverage and reports normalized intensity change',()=>{
  const p=projectCurrentWindow(signal,quote,samples,now);
  assert.equal(p.available,true);assert.equal(p.start,'14:00');assert.equal(p.end,'14:05');
  assert.equal(p.coverageSeconds,120);assert.equal(p.elapsedSeconds,130);assert.equal(p.partialAmount,60000000);
  assert.equal(p.projectedAmount,150000000);assert.equal(p.projectedRatio,1.5);assert.equal(p.changePct,200);assert.equal(p.trend,'增强');
});
test('source switches and interrupted sampling suppress projection; late samples disclose partial coverage',()=>{
  assert.equal(projectCurrentWindow(signal,{...quote,source:'eastmoney'},samples,now).available,false);
  const late=projectCurrentWindow(signal,quote,[samples[1]],now);assert.equal(late.available,true);assert.equal(late.partialCoverage,true);assert.equal(late.coverageSeconds,60);
  assert.equal(projectCurrentWindow(signal,quote,[samples[0]],now).available,false);
});
test('short coverage, stale snapshots, cumulative resets and lunch suppress estimates',()=>{
  const short={...quote,quoted_at:at('14:00:20')};
  assert.equal(projectCurrentWindow(signal,short,samples,new Date('2026-10-22T14:00:25+08:00')).available,false);
  assert.equal(projectCurrentWindow(signal,quote,samples,new Date('2026-10-22T14:04:00+08:00')).available,false);
  assert.equal(projectCurrentWindow(signal,{...quote,amount:120000000},samples,now).available,false);
  assert.equal(projectCurrentWindow(signal,quote,samples,new Date('2026-10-22T12:00:00+08:00')).available,false);
});
test('weaker normalized intensity is distinguished from no valid prior-period comparison',()=>{
  const p=projectCurrentWindow({...signal,windowRatio:3},quote,samples,now);assert.equal(p.trend,'减弱');assert.equal(p.changePct,-50);
  assert.equal(projectCurrentWindow({...signal,time:'2026-10-22 13:55'},quote,samples,now).changePct,null);
});
