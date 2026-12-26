import test from 'node:test';
import assert from 'node:assert/strict';
import { installGeolocation } from '../src/geolocation.js';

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
  const geo={};const h=installGeolocation({navigator:{geolocation:geo}},()=>({coords:{latitude:35,longitude:138,accuracy:1234},timestamp:1}));
  try {
    const p=await new Promise(r=>geo.getCurrentPosition(r));assert.equal(p.coords.accuracy,1234);
    let id;await new Promise(r=>{id=geo.watchPosition(r);});
    assert.equal(h.status().gets,1);assert.equal(h.status().watchCalls,1);
    assert.equal(h.status().activeWatches,1);assert.equal(h.status().successes,2);
    assert.equal(h.status().failures,0);geo.clearWatch(id);assert.equal(h.status().activeWatches,0);
  } finally {h.dispose();}
});

test('fixes arrive on an uneven receiver clock and every caller shares the latest one',async()=>{
  const geo={};let n=0;const h=installGeolocation({navigator:{geolocation:geo}},()=>({coords:{latitude:35+(++n)/1e4,longitude:138,accuracy:6},timestamp:Date.now()}));
  try {
    const seen=[],other=[];
    const id=geo.watchPosition(p=>seen.push({at:Date.now(),lat:p.coords.latitude}));geo.watchPosition(p=>other.push(p.coords.latitude));
    await new Promise(r=>setTimeout(r,300));
    // Between fixes a one-shot request gets the fix the watches already have.
    const once=await new Promise(r=>geo.getCurrentPosition(p=>r(p.coords.latitude)));
    assert.equal(seen.length,1);assert.equal(once,seen[0].lat);assert.deepEqual(other,[seen[0].lat]);
    await new Promise(r=>setTimeout(r,4400));
    assert(seen.length>=3 && seen.length<=5,'fixes in 4.7 s: '+seen.length);
    assert.deepEqual(other,seen.map(s=>s.lat));
    for(let i=1;i<seen.length;i++){const gap=seen[i].at-seen[i-1].at;assert(gap>=980 && gap<=2060,'gap '+gap);}
    geo.clearWatch(id);const count=seen.length;await new Promise(r=>setTimeout(r,2200));assert.equal(seen.length,count);
  } finally {h.dispose();}
});
