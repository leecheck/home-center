import {chinaTime} from './config.mjs';
// Review priority only. Correlated price factors are not independent evidence.
export function attention(row,plans=[],now=new Date()){
 const today=chinaTime(now).date,q=row.quoteTime||'',date=q.length===14?`${q.slice(0,4)}-${q.slice(4,6)}-${q.slice(6,8)}`:'';
 const at=Date.parse(`${date}T${q.slice(8,10)}:${q.slice(10,12)}:${q.slice(12,14)}+08:00`),age=now.getTime()-at;
 const fresh=date===today&&age>=-30000&&(age<=90*60000||q.slice(8,12)>='1500');
 const reasons=[],missing=[],warnings=[];let score=0;
 function add(label,value,anchors){
  const x=-value;
  let bonus=anchors.at(-1)[1];
  for(let i=1;i<anchors.length;i++){
   const [left,low]=anchors[i-1],[right,high]=anchors[i];
   if(x<=right){bonus=low+(high-low)*(x-left)/(right-left);break;}
  }
  bonus=Math.round(bonus*10)/10;
  if(bonus>0){score+=bonus;reasons.push(`${label} ${value.toFixed(2)}% · +${bonus.toFixed(1)}`);}
 }
 for(const [key,label,anchors] of [
  ['dayChange','当日跌幅',[[0,0],[3,25],[5,50],[10,60]]],
  ['fiveDayChange','5日跌幅',[[0,0],[10,25],[20,30]]],
  ['annualDeviation','低于年线',[[0,0],[8,10],[15,15],[35,25]]]
 ]){
  const value=row[key];
  if(!Number.isFinite(value)){missing.push(label);continue;}
  if(value<0)add(label,value,anchors);
 }
 const targetDeviation=Number.isFinite(row.price)&&row.price>0&&Number.isFinite(row.targetPrice)&&row.targetPrice>0?(row.price/row.targetPrice-1)*100:null;
 if(targetDeviation!==null&&row.price<=row.targetPrice*1.05)
  add('目标价偏离',targetDeviation,[[-5,10],[0,20],[10,24]]);
 if(row.stars>0){
  score+=row.stars*3;
  reasons.push(`个人评级 ${row.stars}星 · +${row.stars*3}`);
 }
 score=Math.round(score*10)/10;
 const corporate=plans.some(p=>!p.cancelled&&p.exDate===date);
 if(corporate)warnings.push('当日除息/送转，请先复核价格口径');
 if(!row.plansAt)warnings.push('分红事件资料不完整');
 if(!fresh)warnings.push('行情过期或日期不匹配，不参与关注置顶');
 const rank=fresh&&!corporate?(score>=50?2:score>=30?1:0):0;
 return {targetDeviation,score,rank,label:!fresh?'行情待更新':corporate?'除息待复核':rank===2?'重点关注':rank===1?'关注':'普通',reasons,missing,warnings};
}
