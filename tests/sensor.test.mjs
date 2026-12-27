import test from 'node:test';
import assert from 'node:assert/strict';
import { observe, drift, receiverAccuracy, seedOf, accuracyRange, DEFAULT_RANGE } from '../src/sensor.js';
import { distance, bearing } from '../src/core.js';

// A train heading due west at 73 m/s, as in the recorded trace.
const at=(seconds)=>({coords:{latitude:35.155,longitude:138.76-73*seconds/91020,accuracy:10000,speed:73,heading:270,altitude:40,altitudeAccuracy:null},meters:100000+73*seconds,progress:.3,timestamp:0});
const T=1.7e12,run=(n=600,step=1,options={})=>Array.from({length:n},(_,i)=>observe(at(i*step),{now:T+i*step*1000,seed:5,...options}));
const range=a=>[Math.min(...a),Math.max(...a)],span=a=>range(a)[1]-range(a)[0];

test('accuracy is receiver grade: a 5–6 m floor with rises that settle, never constant',()=>{
  const values=run(1800).map(p=>p.coords.accuracy),[lo,hi]=range(values);
  assert(lo>=4.2 && lo<5.2,'floor '+lo);assert(hi>7 && hi<10.5,'peak '+hi);
  assert.equal(new Set(values).size,values.length);
  const mean=values.reduce((a,b)=>a+b)/values.length;assert(mean>5.2 && mean<7,'mean '+mean);
  // Rises are abrupt, recoveries gradual.
  const steps=values.slice(1).map((v,i)=>v-values[i]);
  assert(Math.max(...steps)>1.2,'largest rise '+Math.max(...steps));assert(Math.min(...steps)>-1.2,'largest fall '+Math.min(...steps));
  assert.equal(receiverAccuracy(123.4,7),receiverAccuracy(123.4,7));
});

test('fixes sit off the saved line by metres and slide from side to side along the route',()=>{
  const fixes=run(600);
  // Heading is due west, so the offset across the track is the latitude error.
  const across=fixes.map((p,i)=>(p.coords.latitude-at(i).coords.latitude)*111320);
  assert(span(across)>14 && Math.max(...across.map(Math.abs))<21,'across '+range(across));
  // Over the 16 s of the recorded trace the slide is steady, not a jitter.
  const short=across.slice(0,17);for(let i=1;i<short.length;i++)assert(Math.abs(short[i]-short[i-1])<3.5);
  const ahead=fixes.map((p,i)=>(at(i).coords.longitude-p.coords.longitude)*91020);
  assert(Math.max(...ahead.map(Math.abs))<1.5 && span(ahead)>.8);
});

test('speed between fixes wanders by a couple of km/h like the recorded trace',()=>{
  const fixes=run(300,2),derived=fixes.slice(1).map((p,i)=>distance([fixes[i].coords.longitude,fixes[i].coords.latitude],[p.coords.longitude,p.coords.latitude])/2*3.6);
  assert(span(derived)>2 && span(derived)<9,'derived speed span '+span(derived));
  const reported=fixes.map(p=>p.coords.speed*3.6);assert(span(reported)>.5 && span(reported)<2.5);
  assert(fixes.every(p=>Math.abs(p.coords.heading-270)<1.01));
});

test('altitude, its accuracy and the fix time are always present',()=>{
  for(const p of run(200)){
    assert(Math.abs(p.coords.altitude-40)<3.01);assert(p.coords.altitudeAccuracy>=2.5 && p.coords.altitudeAccuracy<10);
  }
  assert.equal(observe(at(0),{now:T}).timestamp,T);
  const still=observe({...at(0),coords:{...at(0).coords,speed:0}},{now:T});
  assert(still.coords.speed>0 && still.coords.speed<.12);assert(Math.abs(still.coords.heading-270)<4.01);
});

test('estimated mode keeps the route uncertainty; errors pass through untouched',()=>{
  const values=run(300,1,{mode:'estimated'}).map(p=>p.coords.accuracy);
  assert(Math.min(...values)>=9000 && Math.max(...values)<=11000);
  const error={error:'stale'};assert.equal(observe(error),error);assert.equal(observe(null),null);
  assert.equal(observe({coords:{latitude:NaN,longitude:1}}).timestamp,undefined);
});

test('the same moment, place and train give the same fix; another train does not',()=>{
  assert.deepEqual(observe(at(3),{now:T,seed:seedOf('a')}),observe(at(3),{now:T,seed:seedOf('a')}));
  assert.notDeepEqual(observe(at(3),{now:T,seed:seedOf('a')}).coords,observe(at(3),{now:T,seed:seedOf('b')}).coords);
  const signal=Array.from({length:4096},(_,i)=>drift(i/8,3));
  assert(signal.every(v=>v>=-1 && v<=1));
});

test('accuracy stays inside the chosen range and uses all of it',()=>{
  const spread=range=>run(3600,1,{range}).map(p=>p.coords.accuracy);
  for(const range of [undefined,[20,60],[3,4],[500,100]]){
    const values=spread(range),[low,high]=accuracyRange(range),[lo,hi]=[Math.min(...values),Math.max(...values)];
    assert(lo>low && hi<high,`${range}: ${lo}..${hi}`);assert(hi-lo>(high-low)*.7);assert.equal(new Set(values).size,values.length);
  }
  // The default leaves ordinary readings exactly as the receiver model gives them.
  const plain=run(600).filter(p=>p.coords.accuracy>5.3 && p.coords.accuracy<7.4);assert(plain.length>200);
  assert.deepEqual(accuracyRange(null),DEFAULT_RANGE);assert.deepEqual(accuracyRange(['','8']),DEFAULT_RANGE);assert.deepEqual(accuracyRange(['30','10']),[10,30]);
  assert.deepEqual(accuracyRange([.5,.8]),[2,3]);assert.deepEqual(accuracyRange([9,9]),[9,10]);assert.deepEqual(accuracyRange([1,1e9]),[2,5000]);
});

test('a train waiting at a platform wanders by metres and never repeats a fix',()=>{
  const still={...at(0),coords:{...at(0).coords,speed:0}},fixes=Array.from({length:150},(_,i)=>observe(still,{now:T+i*2000,seed:5}).coords);
  assert.equal(new Set(fixes.map(f=>f.latitude+','+f.longitude)).size,150);
  assert(span(fixes.map(f=>f.latitude))*111320>3 && span(fixes.map(f=>f.latitude))*111320<14);
  assert(span(fixes.map(f=>f.longitude))*91020>3 && span(fixes.map(f=>f.longitude))*91020<14);
  for(let i=1;i<150;i++)assert(distance([fixes[i-1].longitude,fixes[i-1].latitude],[fixes[i].longitude,fixes[i].latitude])<3,'a wander, not a jump');
  for(const key of ['accuracy','altitude','heading','speed'])assert(new Set(fixes.map(f=>f[key])).size>140,key+' varies');
});
