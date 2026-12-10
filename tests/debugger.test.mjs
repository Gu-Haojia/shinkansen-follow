import test from 'node:test';
import assert from 'node:assert/strict';
import { TabEmulator } from '../src/debugger.js';
import { geolocationCommand, mobileCommands, UNAVAILABLE } from '../src/emulation.js';

function fakeDebugger({reject={}}={}) {
  const log=[],setup=[];
  return {log,setup,
    attach:async({tabId},version)=>{if(reject.attach)throw new Error(reject.attach);log.push(['attach',tabId,version]);},
    detach:async({tabId})=>{log.push(['detach',tabId]);},
    sendCommand:async({tabId},method,params)=>{
      const error=reject.send?.(tabId,method,params);if(error)throw new Error(error);
      if(/^(Page|Runtime)\./.test(method)){setup.push([method,tabId,params]);return method.includes('addScript')?{identifier:'1'}:{};}
      log.push([method,tabId,params]);
    },
  };
}
const at=(latitude,speed=70)=>geolocationCommand({coords:{latitude,longitude:139,accuracy:30,speed,heading:90}},{now:1.7e12});

test('location override attaches once, pushes changes only, and detaches when switched off',async()=>{
  const api=fakeDebugger(),emulator=new TabEmulator(api);
  await emulator.setGeo(7,true,at(35));
  assert.deepEqual(api.log[0],['attach',7,'1.3']);
  assert.deepEqual(api.log[1],['Emulation.setGeolocationOverride',7,at(35).params]);
  await emulator.broadcast(at(35));assert.equal(api.log.length,2);
  await emulator.broadcast(at(35.01));assert.equal(api.log.length,3);
  await emulator.broadcast(UNAVAILABLE);assert.deepEqual(api.log[3][2],{});
  assert.deepEqual(emulator.snapshot(),{7:{geo:true,mobile:false,filter:'1'}});
  assert.deepEqual(api.setup.map(e=>e[0]),['Page.enable','Page.addScriptToEvaluateOnNewDocument']);assert.equal(api.setup[1][2].runImmediately,true);
  await emulator.setGeo(7,false);
  assert.deepEqual(api.log.at(-1),['detach',7]);assert.deepEqual(emulator.snapshot(),{});
});

test('mobile mode and location share one session; it ends when both are off',async()=>{
  const api=fakeDebugger(),emulator=new TabEmulator(api);
  await emulator.setMobile(3,true,mobileCommands());
  await emulator.setGeo(3,true,at(35));
  assert.equal(api.log.filter(e=>e[0]==='attach').length,1);
  assert.deepEqual(emulator.state(3),{geo:true,mobile:true});
  await emulator.setMobile(3,false);
  assert(api.log.some(e=>e[0]==='Emulation.clearDeviceMetricsOverride'));
  assert.equal(api.log.some(e=>e[0]==='detach'),false);
  assert.deepEqual(emulator.geoTabs(),[3]);
  await emulator.setGeo(3,false);
  assert.deepEqual(api.log.at(-1),['detach',3]);
});

test('turning location off under mobile mode clears only the location override',async()=>{
  const api=fakeDebugger(),emulator=new TabEmulator(api);
  await emulator.setMobile(3,true,mobileCommands());await emulator.setGeo(3,true,at(35));
  await emulator.setGeo(3,false);
  assert.equal(api.log.at(-1)[0],'Emulation.clearGeolocationOverride');
  assert.deepEqual(api.setup.at(-1),['Page.removeScriptToEvaluateOnNewDocument',3,{identifier:'1'}]);
  assert.deepEqual(emulator.state(3),{geo:false,mobile:true});
});

test('restricted pages report a readable error and leave no state behind',async()=>{
  const emulator=new TabEmulator(fakeDebugger({reject:{attach:'Cannot access a chrome:// URL'}}));
  await assert.rejects(emulator.setGeo(1,true,at(35)),/不允许调试接管/);
  assert.deepEqual(emulator.snapshot(),{});
});

test('a session kept by a previous service worker is reused',async()=>{
  const api=fakeDebugger({reject:{attach:'Another debugger is already attached to the tab with id: 5.'}}),emulator=new TabEmulator(api);
  await emulator.setGeo(5,true,at(35));
  assert.deepEqual(emulator.state(5),{geo:true,mobile:false});assert.equal(api.log[0][0],'Emulation.setGeolocationOverride');
  assert.equal(api.setup.length,2,'an unknown session gets the filter');
  const again=fakeDebugger({reject:{attach:'Another debugger is already attached to the tab with id: 5.'}}),restored=new TabEmulator(again);
  restored.inherit(5,'1');await restored.setGeo(5,true,at(35));
  assert.equal(again.setup.length,0,'a session that already has the filter is not given a second one');
});

test('older Chrome rejecting heading/speed falls back to basic coordinates',async()=>{
  const api=fakeDebugger({reject:{send:(_t,_m,p)=>p&&'speed' in p?'Invalid parameters':null}}),emulator=new TabEmulator(api);
  await emulator.setGeo(2,true,at(35));
  assert.deepEqual(Object.keys(api.log.at(-1)[2]),['latitude','longitude','accuracy']);assert.equal(emulator.basicGeo,true);
  await emulator.broadcast(at(36));assert(Math.abs(api.log.at(-1)[2].latitude-36)<1e-4);assert.equal('speed' in api.log.at(-1)[2],false);
});

test('tabs whose session vanished are dropped on the next broadcast',async()=>{
  let dead=false;
  const api=fakeDebugger({reject:{send:tabId=>dead&&tabId===9?'Debugger is not attached to the tab with id: 9.':null}}),emulator=new TabEmulator(api);
  await emulator.setGeo(9,true,at(35));await emulator.setGeo(4,true,at(35));
  dead=true;
  assert.deepEqual(await emulator.broadcast(at(36)),[9]);
  assert.deepEqual(emulator.geoTabs(),[4]);
});
