import test from 'node:test';import assert from 'node:assert/strict';import {Store} from '../store.mjs';
test('snapshot retention preserves seven days, history, and skips repeat daily deletion',()=>{
 const s=new Store(':memory:'),now=Date.parse('2026-11-02T04:00:00Z'),cut=now/1000-7*86400;
 try{for(const t of [cut-1,cut,now/1000])s.db.prepare('INSERT INTO snapshots VALUES(?,?,?,?,?)').run('510500',t,'test',1,1);
 s.saveBars('510500',[{time:'2026-01-01 09:35',open:1,close:1,high:1,low:1,volume:1,amount:1,source:'test'}]);
 assert.equal(s.prune(now),1);assert.equal(s.prune(now),0);assert.equal(s.db.prepare('SELECT count(*) n FROM snapshots').get().n,2);assert.equal(s.bars('510500').length,1);
 }finally{s.close();}
});
