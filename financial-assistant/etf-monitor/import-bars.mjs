import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Store} from './store.mjs';
import {parseBars} from './sources.mjs';
import {UNIVERSE} from './config.mjs';

// Import genuine previously downloaded history when a free upstream is unavailable.
// Format: { source: 'eastmoney', series: [{ code: '510300', klines: ['YYYY-MM-DD HH:mm,open,close,high,low,volume,amount'] }] }
export async function importBars(store,payload,now=new Date()) {
  if(payload.source!=='eastmoney'||!Array.isArray(payload.series)||!payload.series.length||payload.series.length>UNIVERSE.length)throw new Error('仅接受声明为eastmoney的已下载K线series数组');
  const parsed=payload.series.map(item=>{
    if(!UNIVERSE.some(x=>x.code===item.code)||!Array.isArray(item.klines)||item.klines.length>10000||item.klines.some(x=>typeof x!=='string'))throw new Error('代码或K线格式无效');
    const capturedAt=item.capturedAt||payload.capturedAt;
    const captured=capturedAt?new Date(capturedAt):now;
    if(!Number.isFinite(captured.getTime()))throw new Error('capturedAt日期格式无效');
    const rows=parseBars(item.klines,new Date(Math.min(now.getTime(),captured.getTime())));
    if(!rows.length)throw new Error(`${item.code}没有可导入的有效已完成K线`);
    return {code:item.code,rows};
  });
  let records=0;
  // Cached history must never replace a newer, finalized online bar.
  for(const item of parsed){store.saveBars(item.code,item.rows,false);records+=item.rows.length;}
  store.job('import','success',{records,source:'eastmoney/download-cache'});
  return {records,codes:parsed.map(x=>x.code)};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(!process.argv[2])throw new Error('用法：node etf-monitor/import-bars.mjs <history.json>');
  const root=path.dirname(fileURLToPath(import.meta.url));
  const store=new Store(process.env.ETF_MONITOR_DB||path.join(root,'data','monitor.sqlite'));
  try {console.log(JSON.stringify(await importBars(store,JSON.parse(await fs.readFile(process.argv[2],'utf8')))));}finally{store.close();}
}
