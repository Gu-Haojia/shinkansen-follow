import test from 'node:test';
import assert from 'node:assert/strict';
import { installGeolocation, WAKE } from '../src/geolocation.js';
import { installPermission } from '../src/permission.js';
// A receiver that is already awake, for tests about something else.
const AWAKE={cold:{wait:[0,0],rough:[0,0]},warm:{wait:[0,0],rough:[0,0]},idle:1e9,settle:1,lag:[0,0]};

test('missing position reports error asynchronously without touching native methods',async()=>{
  let native=0;const geo={getCurrentPosition(){native++;},watchPosition(){native++;},clearWatch(){native++;}};
  const w={navigator:{geolocation:geo}};
  const h=installGeolocation(w,()=>({error:'no train'}));
  let synchronous=true;
  const p=new Promise(resolve=>geo.getCurrentPosition(()=>assert.fail('unexpected position'),e=>{assert.equal(synchronous,false);resolve(e);}));
  synchronous=false;assert.equal((await p).code,2);assert.equal(native,0);assert(h.status().installed);
  assert.throws(()=>geo.getCurrentPosition(null),TypeError);h.dispose();
});
test('failed calculation also blocks real position and methods cannot be replaced',async()=>{
  let native=0;const geo={getCurrentPosition(){native++;}};const w={navigator:{geolocation:geo}};
  const h=installGeolocation(w,()=>{throw new Error('bad route');});
  const e=await new Promise(resolve=>geo.getCurrentPosition(()=>assert.fail(),resolve));
  assert.equal(e.code,2);assert.equal(native,0);assert.throws(()=>{geo.getCurrentPosition=()=>{};},TypeError);h.dispose();
});
test('clearing a watch before its first callback prevents delivery',async()=>{
  const geo={};const h=installGeolocation({navigator:{geolocation:geo}},()=>({error:'unavailable'}));
  let callbacks=0;const id=geo.watchPosition(()=>callbacks++,()=>callbacks++);geo.clearWatch(id);
  await new Promise(r=>setTimeout(r,20));assert.equal(callbacks,0);h.dispose();
});

test('diagnostics distinguish requests, subscriptions and delivered callbacks',async()=>{
  const geo={};const h=installGeolocation({navigator:{geolocation:geo}},()=>({coords:{latitude:35,longitude:138,accuracy:1234},timestamp:1}),{},AWAKE);
  try {
    const p=await new Promise(r=>geo.getCurrentPosition(r));assert.equal(p.coords.accuracy,1234);
    let id;await new Promise(r=>{id=geo.watchPosition(r);});
    assert.equal(h.status().gets,1);assert.equal(h.status().watchCalls,1);
    assert.equal(h.status().activeWatches,1);assert.equal(h.status().successes,2);
    assert.equal(h.status().failures,0);geo.clearWatch(id);assert.equal(h.status().activeWatches,0);
  } finally {h.dispose();}
});

test('fixes arrive on an uneven receiver clock, stamped when measured, shared by every caller',async()=>{
  const geo={},at=[];const h=installGeolocation({navigator:{geolocation:geo}},t=>{return {coords:{latitude:35+t/1e13,longitude:138,accuracy:6},timestamp:t};},{},{...AWAKE,lag:[40,260]});
  try {
    const seen=[],other=[];
    const id=geo.watchPosition(p=>seen.push({at:Date.now(),t:p.timestamp,lat:p.coords.latitude}));geo.watchPosition(p=>other.push(p.timestamp));
    await new Promise(r=>setTimeout(r,300));
    // Between fixes a one-shot request gets the fix the watches already have.
    const once=await new Promise(r=>geo.getCurrentPosition(p=>r(p.timestamp)));
    assert.equal(seen.length,1);assert.equal(once,seen[0].t);assert.deepEqual(other,[seen[0].t]);
    await new Promise(r=>setTimeout(r,4700));
    assert(seen.length>=3 && seen.length<=6,'fixes in 5 s: '+seen.length);assert.deepEqual(other,seen.map(s=>s.t));
    for(const s of seen){const lag=s.at-s.t;assert(lag>=38 && lag<300,'lag '+lag);assert.equal(s.lat,35+s.t/1e13,'position belongs to its timestamp');assert(Number.isInteger(s.t));}
    for(let i=1;i<seen.length;i++){const gap=seen[i].t-seen[i-1].t;assert(gap>=998 && gap<=2003,'gap '+gap);}
    geo.clearWatch(id);const count=seen.length;await new Promise(r=>setTimeout(r,2300));assert.equal(seen.length,count);
  } finally {h.dispose();}
});
const quick={cold:{wait:[120,120],rough:[50,50]},warm:{wait:[40,40],rough:[10,10]},idle:300,settle:200,lag:[5,5]};
const receiver=(wake=quick)=>{const geo={};const h=installGeolocation({navigator:{geolocation:geo}},t=>({coords:{latitude:35,longitude:138,accuracy:6,altitudeAccuracy:4},timestamp:t}),{},wake);
  const get=options=>new Promise(r=>{const from=Date.now();geo.getCurrentPosition(p=>r({ms:Date.now()-from,acc:p.coords.accuracy,off:Math.abs(p.coords.latitude-35)+Math.abs(p.coords.longitude-138)}),e=>r({ms:Date.now()-from,code:e.code}),options);});return {geo,h,get};};
test('the first fix takes a moment and is coarse, then closes in; high accuracy waits longer',async()=>{
  const {h,get}=receiver();
  try{
    const [first,fine]=await Promise.all([get(),get({enableHighAccuracy:true})]);
    assert(first.ms>=110 && first.ms<220,'waited '+first.ms);assert(first.acc>45 && first.acc<57,'accuracy '+first.acc);assert(first.off>1e-5);
    assert(fine.ms>=300 && fine.ms<420,'settled '+fine.ms);assert(fine.acc<first.acc/1.8);
    await new Promise(r=>setTimeout(r,1500));
    // Idle for longer than the limit: a shorter, finer wake-up.
    const again=await get();assert(again.ms>=35 && again.ms<110,'warm '+again.ms);assert(again.acc>12 && again.acc<17);
  }finally{h.dispose();}
});
test('page timeouts are honoured while the receiver wakes up',async()=>{
  const a=receiver(),b=receiver(),c=receiver();
  try{
    const [late,cut,none]=await Promise.all([a.get({timeout:60}),b.get({enableHighAccuracy:true,timeout:220}),c.get({timeout:0})]);
    assert.equal(late.code,3);assert(late.ms>=55 && late.ms<110);assert.equal(none.code,3);
    assert(cut.acc>20 && cut.ms<230,'what it has just before the deadline');
  }finally{for(const r of [a,b,c])r.h.dispose();}
});
test('a watch starts coarse and converges; WAKE keeps plausible bounds',async()=>{
  const {geo,h}=receiver({...quick,idle:1e9}),seen=[];
  try{geo.watchPosition(p=>seen.push(p.coords.accuracy));await new Promise(r=>setTimeout(r,2400));
    assert(seen.length>=2);assert(seen[0]>45);assert(seen.at(-1)<7);
  }finally{h.dispose();}
  assert(WAKE.cold.wait[0]>=500 && WAKE.lag[0]>0);
});

function permissionWindow(initial){
  class PermissionStatus extends EventTarget{#s=initial;get state(){return this.#s;}}
  class Permissions{query(d){if(!d)return Promise.reject(new TypeError('bad'));return Promise.resolve(new PermissionStatus());}}
  return {Permissions,PermissionStatus,Event,navigator:{permissions:new Permissions()}};
}
test('permission reads prompt until the page is answered, then granted with a change event',async()=>{
  for(const initial of ['prompt','denied']){
    const w=permissionWindow(initial),p=installPermission(w),query=name=>w.navigator.permissions.query({name});
    const status=await query('geolocation'),camera=await query('camera');let changes=0;status.addEventListener('change',()=>changes++);
    assert.equal(status.state,'prompt');assert.equal(camera.state,initial);
    p.answered();p.answered();
    assert.equal(status.state,'granted');assert.equal(changes,1);assert.equal((await query('geolocation')).state,'granted');assert.equal(camera.state,initial);
    await assert.rejects(w.navigator.permissions.query());assert.equal(w.Permissions.prototype.query.name,'query');
  }
  const w=permissionWindow('granted'),p=installPermission(w),status=await w.navigator.permissions.query({name:'geolocation'});let changes=0;status.addEventListener('change',()=>changes++);
  assert.equal(status.state,'granted');p.answered();assert.equal(changes,0);
  assert.doesNotThrow(()=>installPermission({}).answered());
});
