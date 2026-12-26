// No reference to the original getCurrentPosition/watchPosition is retained or invoked.
export function installGeolocation(win, resolvePosition, realm = {}) {
  const watches=new Map(); let sequence=1000000, requests=0, gets=0, watchCalls=0, successes=0, failures=0, lastResult=null;
  const convert=value=>realm.clone ? realm.clone(value,win,{cloneFunctions:true}) : value;
  const expose=fn=>realm.export ? realm.export(fn,win) : fn;
  const error=(code,message)=>convert({code,message,PERMISSION_DENIED:1,POSITION_UNAVAILABLE:2,TIMEOUT:3});
  const later=fn=>setTimeout(fn,0);
  // A receiver produces fixes on its own clock, mostly every other second with the odd
  // one-second or off-beat gap, and every caller sees the latest one until the next arrives.
  let fix=null, nextAt=0, timer=null;
  const gap=()=>{const r=Math.random();return (r<.12?1000:r<.2?1400+600*Math.random():2000)+Math.round(3*Math.random()-1.5);};
  function sample() {
    try { fix=resolvePosition(); } catch { fix={error:'位置推算失败；真实定位已拦截'}; }
    nextAt=Date.now()+(fix?.coords?gap():1000);
    for (const watch of [...watches.values()]) watch(fix);
    return fix;
  }
  // Only a good fix is held until the next one; a failure is re-checked on every request.
  const current=()=>!fix?.coords || Date.now()>=nextAt ? sample() : fix;
  function schedule() {
    if (timer!==null || !watches.size) return;
    timer=setTimeout(()=>{timer=null;current();schedule();},Math.max(0,nextAt-Date.now()));
  }
  function check(callback) { if (typeof callback!=='function') throw new TypeError('A success callback is required'); }
  function deliver(success,failure,options,value) {
    requests++;
    if (options?.timeout===0) { failures++; lastResult={error:3}; if (typeof failure==='function') failure(error(3,'Position request timed out')); return 'timeout'; }
    if (!value || value.error || !Number.isFinite(value.coords?.latitude) || !Number.isFinite(value.coords?.longitude)) {
      failures++; lastResult={error:2};
      const message=value?.error || '模拟位置不可用；真实定位已拦截';
      if (typeof failure==='function') failure(error(2,message));
      return message;
    }
    const coords={...value.coords};
    successes++;lastResult={accuracy:coords.accuracy,latitude:coords.latitude,longitude:coords.longitude};
    coords.toJSON=function(){return convert({latitude:this.latitude,longitude:this.longitude,accuracy:this.accuracy,altitude:this.altitude,altitudeAccuracy:this.altitudeAccuracy,heading:this.heading,speed:this.speed});};
    const position={coords,timestamp:value.timestamp};
    position.toJSON=function(){return convert({coords:this.coords.toJSON(),timestamp:this.timestamp});};
    success(convert(position));
    return '';
  }
  const methods={
    getCurrentPosition:expose(function(success,failure,options){check(success);gets++;later(()=>deliver(success,failure,options,current()));}),
    watchPosition:expose(function(success,failure,options){
      check(success); watchCalls++; const id=++sequence; let previousError=null;
      let served=false;
      function tick(value){
        if (!watches.has(id)) return;
        served=true;
        deliver(success,e=>{
          const key=`${e.code}:${e.message}`;
          if (key!==previousError && typeof failure==='function') failure(e);
          previousError=key;
        },options,value);
      }
      // Reset error deduplication whenever a successful position arrives.
      const callback=success; success=p=>{previousError=null;callback(p);};
      watches.set(id,tick); // A fix that is due goes to every watch, this one included; otherwise replay the latest.
      later(()=>{if(!served){if(!fix || Date.now()>=nextAt)current();else tick(fix);}schedule();}); return id;
    }),
    clearWatch:expose(function(id){watches.delete(Number(id));if(!watches.size && timer!==null){clearTimeout(timer);timer=null;}}),
  };
  const errors=[];
  let geo;
  try { geo=win.navigator.geolocation; } catch(e) { errors.push(e.message); }
  if (!geo) {
    geo=convert({});
    try { Object.defineProperty(win.navigator,'geolocation',{value:geo,configurable:false,writable:false}); } catch(e) { errors.push(e.message); }
  }
  const targets=[geo];
  try { if(win.Geolocation?.prototype) targets.push(win.Geolocation.prototype); } catch(e) { errors.push(e.message); }
  for (const target of targets) if(target) for (const [name,method] of Object.entries(methods)) {
    try { Object.defineProperty(target,name,{value:method,writable:false,configurable:false,enumerable:true}); } catch(e) { errors.push(e.message); }
  }
  function status(){
    try { return {installed:Object.entries(methods).every(([k,v])=>win.navigator.geolocation[k]===v),requests,gets,watchCalls,activeWatches:watches.size,successes,failures,lastResult,errors}; }
    catch { return {installed:false,requests,gets,watchCalls,activeWatches:watches.size,successes,failures,lastResult,errors}; }
  }
  // Call when the followed train changes or pauses so no caller is handed the old fix.
  return {status,refresh(){fix=null;},dispose(){watches.clear();if(timer!==null){clearTimeout(timer);timer=null;}}};
}
