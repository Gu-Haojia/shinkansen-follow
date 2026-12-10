// Pure builders for the Chrome DevTools Protocol commands this extension sends.
// Nothing here touches chrome.*; see debugger.js for the transport.

// Accuracy the page is told. 'range' wanders inside limits the user picks so a map draws a
// usable marker; 'estimated' passes the route estimate's own uncertainty through.
export const DEFAULT_ACCURACY_RANGE=[8,25];
export function accuracyRange(range) {
  const [a,b]=Array.isArray(range)?range.map(Number):[];
  if (!Number.isFinite(a) || !Number.isFinite(b)) return DEFAULT_ACCURACY_RANGE;
  const lo=Math.max(1.5,Math.min(a,b)), hi=Math.min(10000,Math.max(a,b,lo));
  return [lo,hi];
}

const GEO='Emulation.setGeolocationOverride';
// Omitting the coordinates makes Chrome report POSITION_UNAVAILABLE instead of the real location.
export const UNAVAILABLE={method:GEO,params:{}};

// Smooth pseudo-random signal in [-1,1]: hashed lattice values, eased between, summed over
// several time scales. Unlike a few sine waves it never repeats and has no spectral peaks.
function lattice(n,channel) {
  let h=Math.imul(n^Math.imul(channel+1,0x9E3779B1),0x85EBCA6B);
  h^=h>>>13;h=Math.imul(h,0xC2B2AE35);h^=h>>>16;
  return (h>>>0)/2147483648-1;
}
export function drift(seconds,channel,scale=8) {
  let sum=0,weight=0;
  for (let octave=0,amplitude=1;octave<4;octave++,amplitude*=.55) {
    const x=seconds/(scale/2**octave), n=Math.floor(x), t=x-n, ease=t*t*(3-2*t), c=channel*8+octave;
    sum+=amplitude*(lattice(n,c)+(lattice(n+1,c)-lattice(n,c))*ease);weight+=amplitude;
  }
  return sum/weight;
}
// Stretches the bell-shaped signal so the whole chosen range gets used, without flat spots at the ends.
const spread=x=>Math.tanh(2.4*x)/Math.tanh(2.4);

// What a receiver riding the train would report at `now`: the estimate plus the wander every
// real fix has. Position moves within a couple of metres, accuracy drifts inside its range,
// heading and speed jitter, altitude follows the rail profile with the looser vertical error.
// It is a pure function of time and seed, so every tab reads the same fix, and a train
// standing at a platform still produces a fresh one each second.
export function geolocationCommand(value, {mode='range',range,now=Date.now(),seed=0}={}) {
  const c=value?.coords;
  if (!value || value.error || !Number.isFinite(c?.latitude) || !Number.isFinite(c?.longitude)) return UNAVAILABLE;
  const t=now/1000, ch=(seed>>>0)%1000*10, [lo,hi]=accuracyRange(range);
  const accuracy=mode==='estimated'&&Number.isFinite(c.accuracy)?c.accuracy*(1+.1*drift(t,ch,25)):lo+(hi-lo)*(.5+.5*spread(drift(t,ch,25)));
  // Horizontal wander grows with the stated accuracy but stays far inside it.
  const wander=Math.min(2.5,Math.max(.8,accuracy*.12));
  const params={
    latitude:c.latitude+drift(t,ch+1)*wander/111320,
    longitude:c.longitude+drift(t,ch+2)*wander/(111320*Math.cos(c.latitude*Math.PI/180)),
    accuracy,
  };
  const speed=Number.isFinite(c.speed)?c.speed:0;
  // Standing still a receiver still reads a few cm/s, and its bearing is loosest when slow.
  params.speed=speed>1?Math.max(0,speed+.25*drift(t,ch+3,5)):Math.abs(.12*drift(t,ch+3,5))+.01;
  if (Number.isFinite(c.heading)) params.heading=((c.heading+(speed>5?1.2:4)*drift(t,ch+4,6))%360+360)%360;
  if (Number.isFinite(c.altitude)) {
    params.altitude=c.altitude+Math.min(6,Math.max(2,accuracy*.3))*drift(t,ch+5,20);
    params.altitudeAccuracy=Math.max(3,accuracy*(1.4+.2*drift(t,ch+6,30)));
  }
  return {method:GEO,params};
}
// Chrome releases before heading/speed/altitude support reject the extra fields.
export function basicGeolocationCommand(command) {
  const {latitude,longitude,accuracy}=command.params;
  return latitude===undefined?UNAVAILABLE:{method:GEO,params:{latitude,longitude,accuracy}};
}
export const seedOf=text=>{let h=2166136261;for(const ch of String(text))h=Math.imul(h^ch.charCodeAt(0),16777619);return h>>>0;};

// Height 0 keeps the real window height, so the phone-width page fills the tab vertically.
export const MOBILE_PROFILE={model:'Pixel 7',platformVersion:'14.0.0',width:412,height:0,screenHeight:915,deviceScaleFactor:2.625};

export function chromeMajor(userAgent) {
  return /Chrome\/(\d+)/.exec(userAgent||'')?.[1] || '140';
}
export function mobileCommands({major='140',brands}={}, profile=MOBILE_PROFILE) {
  const userAgentMetadata={platform:'Android',platformVersion:profile.platformVersion,architecture:'',model:profile.model,mobile:true,bitness:'',wow64:false};
  if (brands?.length) userAgentMetadata.brands=brands.map(({brand,version})=>({brand,version}));
  return [
    {method:'Emulation.setUserAgentOverride',params:{userAgent:`Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Mobile Safari/537.36`,platform:'Linux armv8l',userAgentMetadata}},
    {method:'Emulation.setDeviceMetricsOverride',params:{width:profile.width,height:profile.height,deviceScaleFactor:profile.deviceScaleFactor,mobile:true,screenWidth:profile.width,screenHeight:profile.screenHeight}},
    {method:'Emulation.setTouchEmulationEnabled',params:{enabled:true,maxTouchPoints:5}},
    {method:'Emulation.setEmitTouchEventsForMouse',params:{enabled:true,configuration:'mobile'}},
  ];
}
export function desktopCommands() {
  return [
    {method:'Emulation.setEmitTouchEventsForMouse',params:{enabled:false}},
    {method:'Emulation.setTouchEmulationEnabled',params:{enabled:false}},
    {method:'Emulation.clearDeviceMetricsOverride',params:{}},
    {method:'Emulation.setUserAgentOverride',params:{userAgent:''}},
  ];
}

// Chrome answers a pending position request with POSITION_UNAVAILABLE each time the override
// is replaced, right before delivering the new fix. A moving override would therefore fire
// every watchPosition error callback once per update. This page-side filter, installed through
// the debugger, holds such errors briefly and drops them when a fix follows; a lasting
// failure (paused, expired trip) still reaches the page.
//
// The page must not be able to tell the filter is there: the three methods are replaced by
// Proxies of the native functions (same name, length and property attributes), nothing is
// left on the prototype, and Function.prototype.toString reports each one as the native
// function it stands in for.
function geolocationFilter() {
  const proto=globalThis.Geolocation?.prototype;
  if (!proto) return;
  const call=Reflect.apply, stands=new WeakMap(), held=new Map(), HOLD=400;
  const replace=(owner,name,handler)=>{
    const descriptor=Object.getOwnPropertyDescriptor(owner,name), native=descriptor.value;
    const proxy=new Proxy(native,{apply:(target,self,args)=>handler(target,self,args)});
    stands.set(proxy,native);
    Object.defineProperty(owner,name,{...descriptor,value:proxy});
  };
  // Another frame of the page has its own copy of this filter and cannot see this one's
  // table, so a stand-in from elsewhere is recognised by its shape: a nameless native body
  // under one of the wrapped names.
  const NAMES=new Set(['watchPosition','getCurrentPosition','clearWatch','toString']);
  replace(Function.prototype,'toString',(target,self,args)=>{
    const text=call(target,stands.get(self)||self,args);
    return text==='function () { [native code] }' && typeof self==='function' && NAMES.has(self.name)?`function ${self.name}() { [native code] }`:text;
  });
  replace(proto,'watchPosition',(target,self,args)=>{
    const [success,error,options]=args;
    if (typeof success!=='function' || typeof error!=='function') return call(target,self,args);
    const state={timer:0};
    const id=call(target,self,[position=>{clearTimeout(state.timer);state.timer=0;success(position);},failure=>{
      if (failure.code!==2) { error(failure); return; }
      clearTimeout(state.timer);state.timer=setTimeout(()=>{state.timer=0;error(failure);},HOLD);
    },options]);
    held.set(id,state); return id;
  });
  replace(proto,'clearWatch',(target,self,args)=>{
    const state=held.get(args[0]);
    if (state) { clearTimeout(state.timer); held.delete(args[0]); }
    return call(target,self,args);
  });
  replace(proto,'getCurrentPosition',(target,self,args)=>{
    const [success,error,options]=args;
    if (typeof success!=='function') return call(target,self,args);
    // The fix that displaced this request arrives right behind the error, so ask again and
    // accept that one even when the page wanted nothing cached.
    let attempts=0;
    const fresh={...(options||{}),maximumAge:Math.max(1500,Number(options?.maximumAge)||0)};
    const fail=failure=>{
      if (failure.code===2 && attempts++<3) { setTimeout(()=>call(target,self,[success,fail,fresh]),40); return; }
      if (typeof error==='function') error(failure);
    };
    return call(target,self,[success,fail,options]);
  });
}
export const GEOLOCATION_FILTER=`(${geolocationFilter})();`;
