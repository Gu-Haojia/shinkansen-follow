import test from 'node:test';
import assert from 'node:assert/strict';
import { Provider } from '../src/providers.js';

const snapshot=at=>JSON.stringify({trainLocationInfo:{datetime:at/1000,atStation:{bounds:{1:[],2:[]}},betweenStation:{bounds:{1:[],2:[]}}}});

test('manual live refresh bypasses cache and failed refresh keeps last valid data',async()=>{
  const base=Date.now();let calls=0,fail=false;
  const provider=new Provider(async url=>{
    calls++;assert.match(url,/train_location_info\.json\?timestamp=\d+$/);
    if(fail)throw new Error('offline');
    return snapshot(base+calls*1000);
  },{});
  const first=await provider.live();
  assert.equal(await provider.live(),first);assert.equal(calls,1);
  const refreshed=await provider.live({force:true});
  assert.equal(calls,2);assert(refreshed.observedAt>first.observedAt);
  assert.equal(await provider.live(),refreshed);
  fail=true;await assert.rejects(provider.live({force:true}),/offline/);
  assert.equal(calls,3);assert.equal(await provider.live(),refreshed);
});

test('late older response cannot undo a newer live refresh',async()=>{
  const requests=[],base=Date.now();
  const provider=new Provider(()=>new Promise(resolve=>requests.push(resolve)),{});
  const older=provider.live(),newer=provider.live({force:true});
  requests[1](snapshot(base+60000));const latest=await newer;
  requests[0](snapshot(base));assert.equal(await older,latest);
  assert.equal(await provider.live(),latest);assert.equal(requests.length,2);
});
