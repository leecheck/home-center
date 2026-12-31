export function createNotifications(button, hint, env=window) {
  let enabled=false, pending=false;
  const active=new Set();
  try { enabled=env.localStorage.getItem('etf-notifications')==='1'; } catch {}
  const supported=()=>env.isSecureContext&&typeof env.Notification==='function';
  const save=()=>{try{env.localStorage.setItem('etf-notifications',enabled?'1':'0');}catch{}};
  function render() {
    const granted=supported()&&env.Notification.permission==='granted';
    if(enabled&&!granted){enabled=false;save();}
    button.disabled=pending||!supported();
    button.setAttribute('aria-pressed',String(enabled));
    button.textContent=enabled?'关闭桌面提醒':!granted?'桌面提醒未授权':'开启桌面提醒';
    hint.textContent=!env.isSecureContext?'当前 HTTP 地址无法申请桌面通知权限，需使用 HTTPS；页面内标红仍正常。':
      !supported()?'此浏览器不支持桌面通知；页面内标红仍正常。':
      env.Notification.permission==='denied'?'浏览器已阻止通知，请在站点设置中允许后重新开启。':
      enabled?'桌面提醒已开启，点击可关闭。':granted?'桌面提醒已关闭，页面内标红仍正常。':'点击申请通知权限，授权后可随时关闭。';
    button.title=hint.textContent;
  }
  async function toggle() {
    if(pending)return;
    if(enabled){enabled=false;save();for(const n of active){try{n.close();}catch{}}active.clear();render();return;}
    if(!supported()){render();return;}
    if(env.Notification.permission==='denied'){render();return;}
    pending=true;render();
    try { enabled=(env.Notification.permission==='granted'? 'granted':await env.Notification.requestPermission())==='granted';save(); }
    catch { enabled=false;save(); }
    finally {pending=false;render();}
  }
  function notify(title,options) {
    render();
    if(!enabled)return;
    try {const n=new env.Notification(title,options);active.add(n);n.onclose=()=>active.delete(n);}
    catch {enabled=false;save();render();hint.textContent='浏览器无法发送桌面通知，已关闭；页面内标红仍正常。';}
  }
  button.onclick=toggle;
  env.addEventListener('focus',render);
  env.addEventListener('storage',e=>{if(e.key==='etf-notifications'){enabled=e.newValue==='1';render();}});
  render();
  return {notify,toggle};
}
