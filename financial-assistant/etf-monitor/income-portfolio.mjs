const money=n=>Math.round((n+Number.EPSILON)*100)/100;
export function portfolioIncome(holdings,today) {
  const year=Number(today.slice(0,4)),events=[],entries=[],undated=[],missing=[];
  const owned=holdings.filter(h=>h.shares>0);
  for(const h of owned){
    const plans=(h.plans||[]).filter(p=>!p.cancelled&&p.perShare!==0),base={code:h.code,name:h.name,shares:h.shares};
    if(!h.plansAt)missing.push(h.code);
    for(const p of plans){
      for(const [field,type,label] of [['recordDate','record','股权登记'],['exDate','ex','除权除息'],['paymentDate','payment','股息发放']])if(p[field])events.push({...base,date:p[field],type,label,period:p.period});
      const date=p.paymentDate||p.exDate;
      if(date?.startsWith(year+'-'))entries.push({...base,period:p.period,date,month:Number(date.slice(5,7)),kind:p.paymentDate?'payment':'reference',amount:p.perShare==null?null:money(p.perShare*h.shares),perShare:p.perShare,shareChange:p.bonusSharesPerTen>0});
      if(!date&&(p.announcementDate||p.planDate||p.period)>=`${year-1}-01-01`)undated.push({...base,period:p.period,amount:p.perShare==null?null:money(p.perShare*h.shares),label:'方案日期待定，未计入年度合计'});
    }
    for(const f of h.summary?.forecasts||[]){
      if(!f.month.startsWith(year+'-')||f.month<today.slice(0,7))continue;
      // Do not add a second estimate for an already scheduled or unresolved phase.
      if(entries.some(e=>e.code===h.code&&e.period.slice(5)===f.phase)||undated.some(e=>e.code===h.code&&e.period.slice(5)===f.phase))continue;
      const sample=plans.filter(p=>p.implemented&&p.period.slice(5)===f.phase&&p.perShare>0&&p.exDate<=today).sort((a,b)=>b.exDate.localeCompare(a.exDate))[0];
      if(sample)entries.push({...base,period:sample.period,date:null,month:Number(f.month.slice(5,7)),kind:'forecast',amount:money(sample.perShare*h.shares),perShare:sample.perShare,shareChange:sample.bonusSharesPerTen>0});
    }
  }
  const months=Array.from({length:12},(_,i)=>({month:i+1,payment:0,reference:0,forecast:0,unknown:0}));
  for(const e of entries){if(e.amount==null)months[e.month-1].unknown++;else months[e.month-1][e.kind]=money(months[e.month-1][e.kind]+e.amount);}
  const sum=kind=>money(months.reduce((n,m)=>n+m[kind],0));
  return {year,today,holdingCount:owned.length,events:events.sort((a,b)=>a.date.localeCompare(b.date)),entries,undated,missing,months,
    payment:sum('payment'),reference:sum('reference'),forecast:sum('forecast'),total:money(sum('payment')+sum('reference')+sum('forecast')),
    unknownAmounts:entries.filter(e=>e.amount==null).length,staleCount:owned.filter(h=>h.stale).length,
    forecasts:owned.flatMap(h=>(h.summary?.forecasts||[]).map(f=>({code:h.code,name:h.name,month:f.month}))),
    basis:'按当前股数测算自然年税前分红，不代表实际到账或登记日持股资格。已披露方案优先按发放日归月；缺少发放日时单列除息月参考。历史预测仅补充本年尚未覆盖的未来批次，日期待定方案不计入合计。'};
}
