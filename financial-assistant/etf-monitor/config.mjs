export const UNIVERSE = [
  ['510300','沪深300ETF华泰柏瑞','沪深300'], ['510310','沪深300ETF易方达','沪深300'],
  ['510330','沪深300ETF华夏','沪深300'], ['159919','沪深300ETF嘉实','沪深300'],
  ['510050','上证50ETF华夏','上证50'], ['510500','中证500ETF南方','中证500'],
  ['159922','中证500ETF嘉实','中证500'], ['512100','中证1000ETF南方','中证1000'],
  ['159845','中证1000ETF华夏','中证1000'],
  ['159915','创业板ETF易方达','创业板'], ['159952','创业板ETF广发','创业板'],
  ['159977','创业板ETF天弘','创业板'], ['588080','科创50ETF易方达','科创50'],
  ['588050','科创50ETF工银','科创50'],
  ['588000','科创50ETF华夏','科创50','成交参照；本次未核实汇金持仓'],
].map(([code,name,group,observationNote])=>({code,name,group,observationNote:observationNote||null,market:code.startsWith('5')?'1':'0'}));
export const THRESHOLDS = Object.freeze({baselineDays:10,cumulative:2,window:3,fifteen:3,minAmount:20_000_000,groupCount:2});
export function chinaTime(now = new Date()) {
  const s = new Date(now.getTime()+8*3600_000).toISOString();
  return {date:s.slice(0,10),time:s.slice(11,16),weekday:new Date(s.slice(0,10)).getUTCDay()};
}
export function inSession(now=new Date()) {
  const {time,weekday}=chinaTime(now);
  return weekday>0&&weekday<6&&((time>='09:30'&&time<='11:30')||(time>='13:00'&&time<='15:00'));
}
export const SLOTS = [...Array.from({length:24},(_,i)=>575+i*5),...Array.from({length:24},(_,i)=>785+i*5)]
  .map(m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`);
export function previousWeekdays(date,count=6) {
  const out=[], d=new Date(date+'T00:00:00Z');
  while(out.length<count) {if(d.getUTCDay()>0&&d.getUTCDay()<6) out.push(d.toISOString().slice(0,10));d.setUTCDate(d.getUTCDate()-1);}
  return out.reverse();
}
