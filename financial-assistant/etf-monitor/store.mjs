import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export class Store {
  constructor(filename) {
    if(filename!==':memory:') fs.mkdirSync(path.dirname(filename),{recursive:true});
    this.db=new DatabaseSync(filename);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS quotes(code TEXT PRIMARY KEY, price REAL NOT NULL, change REAL, amount REAL NOT NULL, volume REAL, source TEXT NOT NULL, quoted_at INTEGER NOT NULL, fetched_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS snapshots(code TEXT NOT NULL,quoted_at INTEGER NOT NULL,source TEXT NOT NULL,amount REAL NOT NULL,price REAL NOT NULL, PRIMARY KEY(code,quoted_at,source));
      CREATE TABLE IF NOT EXISTS bars(code TEXT NOT NULL,time TEXT NOT NULL,open REAL,close REAL,high REAL,low REAL,volume REAL,amount REAL NOT NULL,source TEXT NOT NULL,PRIMARY KEY(code,time));
      CREATE TABLE IF NOT EXISTS shares(code TEXT NOT NULL,date TEXT NOT NULL,shares REAL NOT NULL,source TEXT NOT NULL,raw_unit TEXT NOT NULL,fetched_at INTEGER NOT NULL,PRIMARY KEY(code,date));
      CREATE TABLE IF NOT EXISTS navs(code TEXT NOT NULL,date TEXT NOT NULL,nav REAL NOT NULL,source TEXT NOT NULL,PRIMARY KEY(code,date));
      CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,code TEXT NOT NULL,time TEXT NOT NULL,kind TEXT NOT NULL,detail TEXT NOT NULL,created_at INTEGER NOT NULL,UNIQUE(code,time,kind));
      CREATE TABLE IF NOT EXISTS jobs(name TEXT PRIMARY KEY,status TEXT NOT NULL,detail TEXT NOT NULL,finished_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS index_bars(code TEXT NOT NULL,period TEXT NOT NULL,date TEXT NOT NULL,as_of TEXT NOT NULL,open REAL NOT NULL,close REAL NOT NULL,high REAL NOT NULL,low REAL NOT NULL,volume REAL NOT NULL,source TEXT NOT NULL,fetched_at INTEGER NOT NULL,PRIMARY KEY(code,period,date));
      CREATE INDEX IF NOT EXISTS snapshot_time ON snapshots(quoted_at);
      PRAGMA user_version=1;`);
  }
  transaction(fn) {this.db.exec('BEGIN');try {const value=fn();this.db.exec('COMMIT');return value;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  saveQuotes(rows,now=Date.now()) {
    const q=this.db.prepare(`INSERT INTO quotes VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET price=excluded.price,change=excluded.change,amount=excluded.amount,volume=excluded.volume,source=excluded.source,quoted_at=excluded.quoted_at,fetched_at=excluded.fetched_at WHERE excluded.quoted_at>=quotes.quoted_at`);
    const s=this.db.prepare('INSERT OR REPLACE INTO snapshots VALUES(?,?,?,?,?)');
    this.transaction(()=>{for(const r of rows){q.run(r.code,r.price,r.change,r.amount,r.volume,r.source,r.quotedAt,now);s.run(r.code,r.quotedAt,r.source,r.amount,r.price);}});
  }
  saveBars(code,rows,overwrite=true) {
    const s=this.db.prepare(`INSERT OR ${overwrite?'REPLACE':'IGNORE'} INTO bars VALUES(?,?,?,?,?,?,?,?,?)`);
    this.transaction(()=>{for(const r of rows)s.run(code,r.time,r.open,r.close,r.high,r.low,r.volume,r.amount,r.source);});
  }
  saveShares(rows) {
    const s=this.db.prepare('INSERT OR REPLACE INTO shares VALUES(?,?,?,?,?,?)');
    this.transaction(()=>{for(const r of rows)s.run(r.code,r.date,r.shares,r.source,r.rawUnit,Date.now());});
  }
  saveNavs(code,rows) {
    const s=this.db.prepare('INSERT OR REPLACE INTO navs VALUES(?,?,?,?)');
    this.transaction(()=>{for(const r of rows)s.run(code,r.date,r.nav,'eastmoney/nav');});
  }
  bars(code) {return this.db.prepare('SELECT * FROM (SELECT * FROM bars WHERE code=? ORDER BY time DESC LIMIT 6000) ORDER BY time').all(code);}
  shares(code) {return this.db.prepare('SELECT s.*,n.nav FROM shares s LEFT JOIN navs n ON s.code=n.code AND s.date=n.date WHERE s.code=? ORDER BY s.date DESC LIMIT 30').all(code);}
  quote(code) {return this.db.prepare('SELECT * FROM quotes WHERE code=?').get(code)||null;}
  recentSnapshots(code,now=Date.now()) {return this.db.prepare('SELECT * FROM snapshots WHERE code=? AND quoted_at>=? ORDER BY quoted_at').all(code,Math.floor(now/1000)-600);}
  event(code,time,kind,detail) {return this.db.prepare('INSERT OR IGNORE INTO events(code,time,kind,detail,created_at) VALUES(?,?,?,?,?)').run(code,time,kind,JSON.stringify(detail),Date.now()).changes;}
  events() {return this.db.prepare('SELECT * FROM events ORDER BY time DESC,id DESC LIMIT 100').all().map(r=>({...r,detail:JSON.parse(r.detail)}));}
  volumeEvents() {return this.db.prepare("SELECT e.*,b.volume AS barVolume,b.close AS barClose FROM events e LEFT JOIN bars b ON b.code=e.code AND b.time=e.time WHERE e.kind='volume' ORDER BY e.time,e.id").all().map(r=>({...r,detail:JSON.parse(r.detail)}));}
  saveIndexBars(code,period,rows) {
    const s=this.db.prepare('INSERT OR REPLACE INTO index_bars VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    this.transaction(()=>{for(const r of rows)s.run(code,period,r.date,r.asOf,r.open,r.close,r.high,r.low,r.volume,r.source,Date.now());});
  }
  indexBars(code,period) {return this.db.prepare('SELECT date,as_of AS asOf,open,close,high,low,volume,source,fetched_at AS fetchedAt FROM index_bars WHERE code=? AND period=? ORDER BY date').all(code,period);}
  job(name,status,detail) {this.db.prepare('INSERT OR REPLACE INTO jobs VALUES(?,?,?,?)').run(name,status,JSON.stringify(detail),Date.now());}
  jobs() {return this.db.prepare('SELECT * FROM jobs ORDER BY name').all().map(r=>({...r,detail:JSON.parse(r.detail)}));}
  counts() {return Object.fromEntries(['quotes','bars','shares','navs','events'].map(t=>[t,this.db.prepare(`SELECT count(*) n FROM ${t}`).get().n]));}
  prune(now=Date.now()) {
    const day=Math.floor(now/86400000);
    if(this.lastPruneDay===day)return 0;
    const result=this.db.prepare('DELETE FROM snapshots WHERE quoted_at<?').run(Math.floor(now/1000)-7*86400);
    this.lastPruneDay=day;return Number(result.changes);
  }
  close() {this.db.close();}
}
