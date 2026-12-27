import { installPermission } from './permission.js';
import { nativeObjects, replaceMethod } from './native.js';

// How a receiver wakes up, in ms and metres. Cold: the page's first request. Warm: again
// after an idle spell. Estimates, not measurements.
export const WAKE={cold:{wait:[1000,2500],rough:[30,65]},warm:{wait:[300,900],rough:[6,16]},idle:30000,settle:1800,lag:[40,260]};
const within=([low,high])=>low+(high-low)*Math.random();

// The browser's own methods are kept only to reject calls the way it would: they are never
// invoked with arguments that could start a location request.
// resolvePosition(at) returns the simulated fix, or an error, for that moment.
export function installGeolocation(win, resolvePosition, realm = {}, wake = WAKE) {
  const permission=installPermission(win,realm);
  // Script managers that hand objects across a boundary get plain ones, pinned in place.
  const shaped=!realm.export && win.Geolocation?.prototype?nativeObjects(win):null;
  const watches=new Map(); let sequence=0, requests=0, gets=0, watchCalls=0, successes=0, failures=0, lastResult=null;
  const convert=value=>realm.clone ? realm.clone(value,win,{cloneFunctions:true}) : value;
  const expose=fn=>realm.export ? realm.export(fn,win) : fn;
  const error=(code,message)=>shaped?shaped.error(code):convert({code,message,PERMISSION_DENIED:1,POSITION_UNAVAILABLE:2,TIMEOUT:3});
  const later=fn=>setTimeout(fn,0);
  // A receiver produces fixes on its own clock, mostly every other second with the odd
  // one-second or off-beat gap, and every caller sees the latest one until the next arrives.
  let fix=null, nextAt=0, timer=null, planned=0, lastAt=0, lag=0, wakeUp=null, lastUse=0;
  const resolve=at=>{try{return resolvePosition(at);}catch{return {error:'位置推算失败；真实定位已拦截'};}};
  const gap=()=>{const r=Math.random();return (r<.12?1000:r<.2?1400+600*Math.random():2000)+Math.round(3*Math.random()-1.5);};
  // Milliseconds until the receiver has something to say; errors need no waiting.
  function waking() {
    const now=Date.now();
    if (!resolve(now)?.coords) return 0;
    if (!wakeUp || now-lastUse>wake.idle) {
      const kind=wakeUp?wake.warm:wake.cold;
      wakeUp={ready:now+within(kind.wait),rough:within(kind.rough),angle:2*Math.PI*Math.random()};fix=null;planned=0;
    }
    lastUse=now;return Math.max(0,wakeUp.ready-now);
  }
  // The first fixes are coarse and off to one side, closing in over the next few seconds.
  function roughen(value,at) {
    const extra=wakeUp && value?.coords && !value.error?wakeUp.rough*Math.exp(-Math.max(0,at-wakeUp.ready)/wake.settle):0;
    if (extra<.05) return value;
    const c=value.coords, off=.4*extra;
    return {...value,coords:{...c,accuracy:c.accuracy+extra,
      latitude:c.latitude+off*Math.cos(wakeUp.angle)/111320,longitude:c.longitude+off*Math.sin(wakeUp.angle)/(111320*Math.cos(c.latitude*Math.PI/180)),
      ...(Number.isFinite(c.altitudeAccuracy)?{altitudeAccuracy:c.altitudeAccuracy+.6*extra}:{})}};
  }
  function sample() {
    // A fix is measured first and reported a little later: compute it for the earlier moment.
    const now=Date.now(), settling=wakeUp && now-wakeUp.ready<4*wake.settle;
    const at=Math.round(Math.max(lastAt+1,planned && now>=planned && now-planned<500?planned:now-(lag||within(wake.lag))));
    fix=roughen(resolve(at),at);
    if (fix?.coords) {lastAt=at;planned=at+(settling?1000:gap());lag=within(wake.lag);nextAt=planned+lag;}
    else {planned=0;nextAt=now+1000;}
    for (const watch of [...watches.values()]) watch(fix);
    return fix;
  }
  // Only a good fix is held until the next one; a failure is re-checked on every request.
  const current=()=>!fix?.coords || Date.now()>=nextAt ? sample() : fix;
  function run() {
    timer=null;const wait=waking();
    if (wait>0) {timer=setTimeout(run,wait);return;}
    current();schedule();
  }
  function schedule() {
    if (timer!==null || !watches.size) return;
    timer=setTimeout(run,fix?.coords?Math.max(0,nextAt-Date.now()):fix?1000:0);
  }
  // A one-shot request that wants high accuracy lets the receiver settle first, within the
  // page's own timeout; a timeout shorter than the wake-up fails as it would on a device.
  function once(success,failure,options) {
    const wait=waking(), limit=Number.isFinite(options?.timeout)?Math.max(0,options.timeout):Infinity;
    if (limit===0 || wait>limit) {setTimeout(()=>deliver(success,failure,{timeout:0}),limit);return;}
    const settled=wakeUp?wakeUp.ready+wake.settle-Date.now():0;
    const delay=options?.enableHighAccuracy && resolve(Date.now())?.coords?Math.max(wait,Math.min(settled,limit-50)):wait;
    // Having waited for a better fix, take a new one rather than the coarse one still held.
    if (delay>0) setTimeout(()=>deliver(success,failure,options,delay>wait?sample():current()),delay);
    else deliver(success,failure,options,current());
  }
  function check(callback) { if (typeof callback!=='function') throw new TypeError('A success callback is required'); }
  function deliver(success,failure,options,value) {
    requests++;
    if (options?.timeout===0) { failures++; lastResult={error:3}; if (typeof failure==='function') failure(error(3,'Position request timed out')); return 'timeout'; }
    permission.answered();
    if (!value || value.error || !Number.isFinite(value.coords?.latitude) || !Number.isFinite(value.coords?.longitude)) {
      failures++; lastResult={error:2};
      const message=value?.error || '模拟位置不可用；真实定位已拦截';
      if (typeof failure==='function') failure(error(2,message));
      return message;
    }
    const coords={...value.coords};
    successes++;lastResult={accuracy:coords.accuracy,latitude:coords.latitude,longitude:coords.longitude};
    if (shaped) {success(shaped.position(value));return '';}
    coords.toJSON=function(){return convert({latitude:this.latitude,longitude:this.longitude,accuracy:this.accuracy,altitude:this.altitude,altitudeAccuracy:this.altitudeAccuracy,heading:this.heading,speed:this.speed});};
    const position={coords,timestamp:value.timestamp};
    position.toJSON=function(){return convert({coords:this.coords.toJSON(),timestamp:this.timestamp});};
    success(convert(position));
    return '';
  }
  const methods={
    getCurrentPosition:expose(function(success,failure,options){check(success);gets++;if(shaped?.webkit)++sequence;later(()=>once(success,failure,options));}),
    watchPosition:expose(function(success,failure,options){
      check(success); watchCalls++; const id=++sequence; let previousError=null;
      let served=false;
      function tick(value){
        if (!watches.has(id)) return;
        served=true;
        deliver(success,e=>{
          const key=`${e.code}:${value?.error||e.message}`;
          if (key!==previousError && typeof failure==='function') failure(e);
          previousError=key;
        },options,value);
      }
      // Reset error deduplication whenever a successful position arrives.
      const callback=success; success=p=>{previousError=null;callback(p);};
      watches.set(id,tick); // A fix that is due goes to every watch, this one included; otherwise replay the latest.
      later(()=>{if(!served && !waking()){if(!fix || Date.now()>=nextAt)current();else tick(fix);}schedule();}); return id;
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
  const live={};
  if (shaped) {
    // Let the browser itself reject a wrong receiver or wrong arguments. clearWatch is a safe
    // way to ask whether the receiver is genuine; callbacks are blanked before asking.
    const proto=win.Geolocation.prototype, probe=proto.clearWatch, inert=()=>{};
    const missing=v=>v===undefined || v===null, object=v=>typeof v==='object' || typeof v==='function';
    const wrong={
      getCurrentPosition:([success,failure,options])=>typeof success!=='function' || !(missing(failure) || typeof failure==='function') || !(missing(options) || object(options)),
      clearWatch:args=>args.length<1,
    };
    wrong.watchPosition=wrong.getCurrentPosition;
    for (const [name,method] of Object.entries(methods)) live[name]=replaceMethod(win,proto,name,(self,args,native)=>{
      let genuine=true;try{Reflect.apply(probe,self,[0]);}catch{genuine=false;}
      if (!genuine || wrong[name](args)) return Reflect.apply(native,self,args.map(value=>typeof value==='function'?inert:value));
      return method(...args);
    });
  } else {
    const targets=[geo];
    try { if(win.Geolocation?.prototype) targets.push(win.Geolocation.prototype); } catch(e) { errors.push(e.message); }
    for (const target of targets) if(target) for (const [name,method] of Object.entries(methods)) {
      try { Object.defineProperty(target,name,{value:method,writable:false,configurable:false,enumerable:true}); live[name]=method; } catch(e) { errors.push(e.message); }
    }
  }
  const intact=()=>Object.keys(methods).every(name=>live[name] && win.navigator.geolocation[name]===live[name]);
  function status(){
    try { return {installed:intact(),requests,gets,watchCalls,activeWatches:watches.size,successes,failures,lastResult,errors}; }
    catch { return {installed:false,requests,gets,watchCalls,activeWatches:watches.size,successes,failures,lastResult,errors}; }
  }
  // Call when the followed train changes or pauses so no caller is handed the old fix.
  return {status,refresh(){fix=null;},dispose(){watches.clear();if(timer!==null){clearTimeout(timer);timer=null;}}};
}
