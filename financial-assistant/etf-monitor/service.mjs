import {UNIVERSE,THRESHOLDS,chinaTime,inSession,previousWeekdays} from './config.mjs';
import {fetchQuotes,fetchBars,fetchSseShares,fetchSzseShares,fetchNavs} from './sources.mjs';
import {analyze,shareChanges,intradaySignals,reconcileQuote} from './signals.mjs';
import {projectCurrentWindow} from './projection.mjs';

export class Monitor {
  constructor(store) {this.store=store;this.busy=null;this.lastMinuteBucket=null;this.lastSharesAttempt=0;}
  async run(name,fn) {
    if(this.busy)return {accepted:false,busy:this.busy};
    this.busy=name;this.store.job(name,'running',{});
    try {const detail=await fn();this.store.job(name,detail.warnings?.length?'partial':'success',detail);return {accepted:true,...detail};}
    catch(e) {this.store.job(name,'failed',{error:e.message});throw e;}
    finally {this.busy=null;this.recordEvents();}
  }
  async quotes() {
    const {rows,warnings}=await fetchQuotes();this.store.saveQuotes(rows);this.store.prune();
    return {records:rows.length,warnings};
  }
  async minutes() {
    let records=0;const warnings=[];
    // Small, sequential requests avoid hammering the free upstream.
    for(const item of UNIVERSE)try {const rows=await fetchBars(item);this.store.saveBars(item.code,rows);records+=rows.length;}catch(e){warnings.push(`${item.code}：${e.message}`);}
    if(!records)throw new Error(warnings.join('；')||'分钟同步为空');
    return {records,warnings};
  }
  recordEvents(now=new Date()) {
    const byTime=new Map();
    for(const item of UNIVERSE)for(const signal of intradaySignals(this.store.bars(item.code),now)) {
      const age=(now.getTime()-Date.parse(signal.time+':00+08:00'))/1000;
      const quote=this.store.quote(item.code),quoteAge=quote?(now.getTime()/1000-quote.quoted_at):Infinity;
      const quality=reconcileQuote(quote,signal,now);
      const replay=age>420||!inSession(now)||quoteAge>180||quoteAge< -30||quality.status==='warning';
      this.store.event(item.code,signal.time,'volume',{...signal,replay,quality,label:'分钟记录显示放量，非买方身份确认'});
      if(!byTime.has(signal.time))byTime.set(signal.time,[]);
      byTime.get(signal.time).push({...item,replay});
    }
    for(const [time,members] of byTime) {
      const replay=(now.getTime()-Date.parse(time+':00+08:00'))>420000||!inSession(now);
      for(const group of [...new Set(members.map(x=>x.group))]) {
        const matches=members.filter(x=>x.group===group);
        if(matches.length>=THRESHOLDS.groupCount)this.store.event(group,time,'group',{synchronous:matches.length,codes:matches.map(x=>x.code),replay:replay||matches.filter(x=>!x.replay).length<THRESHOLDS.groupCount});
      }
      if(new Set(members.map(x=>x.group)).size>=2)this.store.event('跨宽基',time,'cross',{synchronous:members.length,codes:members.map(x=>x.code),groups:[...new Set(members.map(x=>x.group))],replay:replay||new Set(members.filter(x=>!x.replay).map(x=>x.group)).size<2});
    }
  }
  async shares() {
    const now=chinaTime(),dates=previousWeekdays(now.date,8),warnings=[];let records=0,navs=0;
    // History query dates are explicit. An empty current-date response is normal before publication.
    for(const date of dates)try {const rows=await fetchSseShares(date);this.store.saveShares(rows);records+=rows.length;}catch(e){warnings.push(`沪市${date}：${e.message}`);}
    try {const rows=await fetchSzseShares(dates[0],dates.at(-1));this.store.saveShares(rows);records+=rows.length;}catch(e){warnings.push(`深市份额：${e.message}`);}
    for(const item of UNIVERSE)try {const rows=await fetchNavs(item.code);this.store.saveNavs(item.code,rows);navs+=rows.length;}catch(e){warnings.push(`净值：${e.message}`);}
    const missing=UNIVERSE.filter(x=>!this.store.shares(x.code).length).map(x=>x.code);
    if(missing.length)warnings.push(`尚无份额：${missing.join(',')}`);
    if(!records)throw new Error(warnings.join('；')||'份额尚未发布');
    return {records,navs,warnings};
  }
  sync(kind='all') {
    return this.run(kind,async()=>{
      let records=0;const warnings=[];
      const steps=kind==='all'?['quotes','minutes','shares']:[kind];
      for(const step of steps) {
        try {const r=await this[step]();records+=r.records||0;warnings.push(...(r.warnings||[]));}
        catch(e){warnings.push(`${step}：${e.message}`);}
      }
      if(!records)throw new Error(warnings.join('；'));
      return {records,warnings};
    });
  }
  state(now=new Date()) {
    const items=UNIVERSE.map(item=>{
      const quote=this.store.quote(item.code),signal=analyze(this.store.bars(item.code),now);
      const quality=reconcileQuote(quote,signal,now);
      const age=quote?(now.getTime()/1000-quote.quoted_at):null;
      const fresh=age!=null&&age>=-30&&age<=180;
      if(!fresh&&signal.triggered){signal.triggered=false;signal.reason='实时行情过期，暂停信号';}
      if(quality.status==='warning'&&signal.triggered){signal.triggered=false;signal.reason='两源金额差异，待核对';}
      const projection=projectCurrentWindow(signal,quote,this.store.recentSnapshots(item.code,now.getTime()),now);
      return {...item,quote,quoteFresh:fresh,signal,quality,projection,share:shareChanges(this.store.shares(item.code))};
    });
    const groups=[...new Set(UNIVERSE.map(x=>x.group))].map(name=>{
      const members=items.filter(x=>x.group===name),active=members.filter(x=>x.signal.triggered);
      const time=active.map(x=>x.signal.time).sort().at(-1)||null;
      const synchronous=active.filter(x=>x.signal.time===time).length;
      return {name,time,synchronous,observed:members.filter(x=>x.signal.observed).length,amount:members.reduce((n,x)=>n+(x.quote?.amount||0),0),coverage:members.filter(x=>x.quote).length,total:members.length};
    });
    return {now:now.toISOString(),busy:this.busy,thresholds:THRESHOLDS,items,groups,events:this.store.events(),jobs:this.store.jobs(),counts:this.store.counts(),inSession:inSession(now),marketFilter:false};
  }
  async tick(now=new Date()) {
    if(this.busy)return;
    const c=chinaTime(now),afterClose=c.weekday>0&&c.weekday<6&&((c.time>='11:30'&&c.time<='11:40')||(c.time>='15:00'&&c.time<='15:10'));
    if(inSession(now)||afterClose) {
      await this.run('quotes',()=>this.quotes());
      const bucket=`${c.date}-${Math.floor((Number(c.time.slice(0,2))*60+Number(c.time.slice(3)))/5)}`;
      if(bucket!==this.lastMinuteBucket&&now.getUTCSeconds()>=15) {
        this.lastMinuteBucket=bucket;await this.run('minutes',()=>this.minutes());
      }
    }
    if(c.weekday>0&&c.weekday<6&&c.time>='16:00'&&c.time<='23:00'&&now.getTime()-this.lastSharesAttempt>30*60_000) {
      this.lastSharesAttempt=now.getTime();await this.run('shares',()=>this.shares());
    }
  }
}
