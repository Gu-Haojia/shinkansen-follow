import { standIn } from './native.js';

// Keeps navigator.permissions in step with what the page experiences. A page that has been
// answered must have been allowed, so from its first answer the state reads 'granted' and a
// change event fires; until then it reads 'prompt'. No dialog is shown and the browser's own
// permission is neither requested nor altered.
export function installPermission(win, realm = {}) {
  let answered=false;const statuses=new Set();
  const wrap=(native,handler)=>realm.export?realm.export(function(...args){return handler(this,args);},win):standIn(win,native,handler);
  const tracked=new WeakSet();
  try {
    const query=Object.getOwnPropertyDescriptor(win.Permissions.prototype,'query'), state=Object.getOwnPropertyDescriptor(win.PermissionStatus.prototype,'state');
    Object.defineProperty(win.PermissionStatus.prototype,'state',{...state,get:wrap(state.get,(self,args)=>{
      const real=Reflect.apply(state.get,self,args);
      return !tracked.has(self) || real==='granted'?real:answered?'granted':'prompt';
    })});
    Object.defineProperty(win.Permissions.prototype,'query',{...query,value:wrap(query.value,(self,args)=>{
      const result=Reflect.apply(query.value,self,args);let name;
      try{name=args[0]?.name;}catch{/* The native call reports it. */}
      return name==='geolocation'?result.then(status=>{tracked.add(status);statuses.add(status);return status;}):result;
    })});
  } catch { /* No Permissions API here. */ }
  return {answered(){
    if (answered) return;
    const changed=[...statuses].filter(status=>status.state!=='granted');
    answered=true;statuses.clear();
    for (const status of changed) try{status.dispatchEvent(new win.Event('change'));}catch{/* The page is going away. */}
  }};
}
