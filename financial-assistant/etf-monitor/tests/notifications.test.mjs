import test from 'node:test';
import assert from 'node:assert/strict';
import {createNotifications} from '../public/notifications.mjs';
function fixture({secure=true,permission='default',saved='0'}={}) {
  const values=new Map([['etf-notifications',saved]]), sent=[];
  let requests=0;
  class Notification {
    static permission=permission;
    static async requestPermission(){requests++;return this.permission='granted';}
    constructor(){sent.push(this);}
    close(){this.closed=true;}
  }
  const button={setAttribute(k,v){this[k]=v;}},hint={};
  const env={isSecureContext:secure,Notification,localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},addEventListener(){}};
  return {controller:createNotifications(button,hint,env),button,hint,values,sent,requests:()=>requests};
}
test('authorized notifications can be disabled, close outstanding notifications and persist opt-out',async()=>{
  const f=fixture({permission:'granted',saved:'1'});
  assert.equal(f.button.textContent,'关闭桌面提醒');
  f.controller.notify('test',{});assert.equal(f.sent.length,1);
  await f.controller.toggle();
  assert.equal(f.values.get('etf-notifications'),'0');assert.equal(f.sent[0].closed,true);
  f.controller.notify('test',{});assert.equal(f.sent.length,1);
  assert.match(f.hint.textContent,/已关闭/);
  await f.controller.toggle();assert.equal(f.requests(),0);
  assert.equal(f.button.textContent,'关闭桌面提醒');
});
test('home HTTP shows unauthorised and never attempts permission request',async()=>{
  const f=fixture({secure:false,saved:'1'});
  assert.equal(f.button.textContent,'桌面提醒未授权');assert.equal(f.button.disabled,true);
  assert.match(f.hint.textContent,/HTTPS/);
  await f.controller.toggle();f.controller.notify('test',{});
  assert.equal(f.requests(),0);assert.equal(f.sent.length,0);
});
test('default permission requests on click while denied permission explains site settings',async()=>{
  const f=fixture();assert.equal(f.requests(),0);
  await f.controller.toggle();assert.equal(f.requests(),1);assert.equal(f.values.get('etf-notifications'),'1');
  const denied=fixture({permission:'denied'});await denied.controller.toggle();
  assert.equal(denied.requests(),0);assert.match(denied.hint.textContent,/站点设置/);
});
