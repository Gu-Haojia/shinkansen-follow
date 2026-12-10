import test from 'node:test';
import assert from 'node:assert/strict';
import { accuracyRange, drift, geolocationCommand, basicGeolocationCommand, mobileCommands, desktopCommands, chromeMajor, seedOf, UNAVAILABLE } from '../src/emulation.js';

const value={coords:{latitude:35.1,longitude:139.2,accuracy:10000,speed:70,heading:245,altitude:120,altitudeAccuracy:null},timestamp:1};
const T=1.7e12,series=(v,options={},n=600)=>Array.from({length:n},(_,i)=>geolocationCommand(v,{...options,now:T+i*1000}).params);
const span=list=>Math.max(...list)-Math.min(...list);

test('every fix carries position, accuracy, heading, speed and altitude',()=>{
  for(const p of series(value)){
    for(const key of ['latitude','longitude','accuracy','heading','speed','altitude','altitudeAccuracy'])assert(Number.isFinite(p[key]),key);
    assert(Math.abs(p.latitude-35.1)*111320<2.6);assert(Math.abs(p.speed-70)<.3);
    assert(Math.abs(p.heading-245)<1.3);assert(Math.abs(p.altitude-120)<6.1);assert(p.altitudeAccuracy>=3);
  }
});

test('accuracy wanders inside the chosen range and never reaches the forbidden 1 m',()=>{
  for(const range of [[8,25],[40,60],[3,3.5]]){
    const values=series(value,{range}).map(p=>p.accuracy);
    assert(Math.min(...values)>=range[0] && Math.max(...values)<=range[1],`${range}: ${Math.min(...values)}..${Math.max(...values)}`);
    assert(span(values)>(range[1]-range[0])*.4);assert(new Set(values).size>100);
  }
  assert.deepEqual(accuracyRange([30,10]),[10,30]);assert.deepEqual(accuracyRange(['0','0.5']),[1.5,1.5]);
  assert.deepEqual(accuracyRange(undefined),[8,25]);assert.deepEqual(accuracyRange([5,99999]),[5,10000]);
  const estimated=series(value,{mode:'estimated'}).map(p=>p.accuracy);
  assert(Math.min(...estimated)>=9000 && Math.max(...estimated)<=11000 && span(estimated)>300);
});

test('a train standing at a platform still reports live-looking fixes',()=>{
  const fixes=series({coords:{...value.coords,speed:0}});
  assert.equal(new Set(fixes.map(f=>f.latitude+','+f.longitude)).size,fixes.length);
  assert(span(fixes.map(f=>f.latitude))>1e-6);
  for(const f of fixes){assert(f.speed>0 && f.speed<.2);assert(Math.abs(f.heading-245)<4.1);assert(Number.isFinite(f.altitude));}
  for(let i=1;i<fixes.length;i++)assert(Math.abs(fixes[i].latitude-fixes[i-1].latitude)*111320<1.5,'position should wander, not jump');
});

test('the wander is repeatable per moment and seed, bounded, and has no dominant period',()=>{
  assert.deepEqual(geolocationCommand(value,{now:T,seed:7}),geolocationCommand(value,{now:T,seed:7}));
  assert.notDeepEqual(geolocationCommand(value,{now:T,seed:7}),geolocationCommand(value,{now:T,seed:8}));
  assert.notEqual(seedOf('a'),seedOf('b'));
  const signal=Array.from({length:4096},(_,i)=>drift(i,3));
  assert(signal.every(v=>v>=-1 && v<=1));assert(Math.abs(signal.reduce((a,b)=>a+b)/signal.length)<.1);
  // Autocorrelation at long lags stays small: nothing like a sine wave hiding in there.
  const mean=signal.reduce((a,b)=>a+b)/signal.length,energy=signal.reduce((a,v)=>a+(v-mean)**2,0);
  for(const lag of [60,97,180,333,720]){
    let sum=0;for(let i=lag;i<signal.length;i++)sum+=(signal[i]-mean)*(signal[i-lag]-mean);
    assert(Math.abs(sum/energy)<.25,`lag ${lag}: ${sum/energy}`);
  }
});

test('errors and invalid coordinates become position unavailable, never the real location',()=>{
  for(const bad of [null,{error:'已暂停'},{coords:{latitude:NaN,longitude:1}},{coords:{latitude:1}},{...value,error:'过期'}]){
    assert.deepEqual(geolocationCommand(bad),UNAVAILABLE);
  }
  assert.deepEqual(UNAVAILABLE.params,{});
});

test('basic fallback keeps only the fields every Chrome accepts',()=>{
  assert.deepEqual(Object.keys(basicGeolocationCommand(geolocationCommand(value)).params),['latitude','longitude','accuracy']);
  assert.deepEqual(basicGeolocationCommand(UNAVAILABLE),UNAVAILABLE);
});

test('mobile mode overrides UA, client hints, viewport and touch; desktop reverts each',()=>{
  assert.equal(chromeMajor('Mozilla/5.0 (Macintosh) Chrome/141.0.7390.55 Safari/537.36'),'141');
  const commands=mobileCommands({major:'141',brands:[{brand:'Chromium',version:'141',extra:1}]});
  const by=Object.fromEntries(commands.map(c=>[c.method,c.params]));
  assert.match(by['Emulation.setUserAgentOverride'].userAgent,/Android.*Chrome\/141\.0\.0\.0 Mobile Safari/);
  assert.deepEqual(by['Emulation.setUserAgentOverride'].userAgentMetadata.brands,[{brand:'Chromium',version:'141'}]);
  assert.equal(by['Emulation.setUserAgentOverride'].userAgentMetadata.mobile,true);
  assert.deepEqual(by['Emulation.setDeviceMetricsOverride'],{width:412,height:0,deviceScaleFactor:2.625,mobile:true,screenWidth:412,screenHeight:915});
  assert.equal(by['Emulation.setTouchEmulationEnabled'].enabled,true);
  assert.equal(by['Emulation.setEmitTouchEventsForMouse'].configuration,'mobile');
  assert.equal('brands' in mobileCommands().find(c=>c.method==='Emulation.setUserAgentOverride').params.userAgentMetadata,false);
  const reverted=desktopCommands().map(c=>c.method);
  assert(reverted.includes('Emulation.clearDeviceMetricsOverride'));
  assert.equal(desktopCommands().find(c=>c.method==='Emulation.setUserAgentOverride').params.userAgent,'');
});
