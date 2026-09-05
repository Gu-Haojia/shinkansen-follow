import test from 'node:test';
import assert from 'node:assert/strict';
import { installGeolocation, positionForWeb } from '../src/geolocation.js';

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

// Regression from Google Maps: large route uncertainty yields a coarse-location
// warning. Marker mode must change only the synthetic accuracy, not the estimate.
test('map marker presentation preserves source uncertainty and coordinates',()=>{
  const source={coords:{latitude:35,longitude:138,accuracy:48000,speed:70},timestamp:123};
  const marker=positionForWeb(source,'marker');
  assert.equal(marker.coords.accuracy,30);assert.equal(source.coords.accuracy,48000);
  assert.deepEqual({...marker.coords,accuracy:48000},source.coords);
  assert.equal(marker.timestamp,123);assert.equal(positionForWeb(source,'estimated'),source);
});
test('map presentation cannot turn a missing or stale position into a success',()=>{
  const error={error:'stale'};assert.equal(positionForWeb(error,'marker'),error);
  assert.equal(positionForWeb(null,'marker'),null);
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
