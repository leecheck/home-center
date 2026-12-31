export const isEtf=code=>typeof code==='string'&&/^(?:(?:51|52|53|56|58)\d{4}|159\d{3})$/.test(code);
const date=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s:null;
export function parseEtfDividends(html,code){
  const title=html.match(/<title>(.*?)<\/title>/s)?.[1]||'';
  if(!title.includes(`(${code})`))throw Error('基金页面代码校验失败');
  const table=html.match(/<table[^>]*\bcfxq\b[^>]*>[\s\S]*?<\/table>/)?.[0];
  if(!table||!table.includes('每10份分红')||!table.includes('分红发放日'))throw Error('基金分红页面结构变化，保留缓存');
  const name=title.split(`(${code})`)[0].trim(),seen=new Set(),rows=[];
  for(const match of table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)){
    const cells=[...match[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m=>m[1].replace(/<[^>]+>/g,'').trim());
    if(cells.length!==5)continue;
    const [,record,ex,cash,payment]=cells,amount=cash.match(/每10份派现金([\d.]+)元/),exDate=date(ex);
    if(!exDate||!amount||!Number.isFinite(Number(amount[1])))throw Error('基金分红记录不完整，保留缓存');
    if(seen.has(exDate))throw Error('基金分红日期重复，需核对原文');seen.add(exDate);
    rows.push({id:exDate,code,name,assetType:'etf',period:exDate,status:'基金分红记录',implemented:true,cancelled:false,perShare:Number(amount[1])/10,recordDate:date(record),exDate,paymentDate:date(payment),announcementDate:null,planDate:null,bonusSharesPerTen:null,description:cash,sourceUrl:`https://fundf10.eastmoney.com/fhsp_${code}.html`});
  }
  if(!rows.length&&!table.includes('暂无分红信息'))throw Error('未识别到基金分红记录');
  return rows.sort((a,b)=>b.exDate.localeCompare(a.exDate));
}
export async function fetchEtfPlans(code){
  if(!isEtf(code))throw Error('ETF代码无效');
  const r=await fetch(`https://fundf10.eastmoney.com/fhsp_${code}.html`,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(`基金数据源 HTTP ${r.status}`);return parseEtfDividends(await r.text(),code);
}
