import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACK_DATA } from '../src/track-data.js';
import { estimate,makeRoute,MINUTE } from '../src/core.js';
import { journeyStatus } from '../src/journey.js';

const base=Date.parse('2026-09-05T05:00:00Z');
function trip(reverse=false){
  const route=makeRoute(reverse?[[140,35],[139.5,35],[139,35]]:[[139,35],[139.5,35],[140,35]]);
  return {id:'projection',name:'test',mode:'live',geometrySource:TRACK_DATA.meta.id,loadedAt:base,route,
    stops:[{name:'A',arrival:base,departure:base,meters:0},{name:'B',arrival:base+10*MINUTE,departure:base+12*MINUTE,meters:route.length/2},{name:'C',arrival:base+30*MINUTE,departure:base+30*MINUTE,meters:route.length}],
    waypoints:[{name:'A',meters:0},{name:'B',meters:route.length/2},{name:'X',meters:route.length*.75},{name:'C',meters:route.length}],
    live:{from:'A',to:'B',atStation:false,delay:0,observedAt:base+9*MINUTE}};
}
const state=(a,now)=>{const position=estimate(a,now);return {position,journey:journeyStatus(a,position,now)};};

test('arrival countdown automatically enters dwell, then departs on timetable',()=>{
  const a=trip();
  const before=state(a,base+10*MINUTE-1);assert.equal(before.journey.phase,'running');
  const arrived=state(a,base+10*MINUTE);assert.equal(arrived.position.progress,.5);assert.equal(arrived.journey.phase,'dwell');assert.equal(arrived.journey.remainingMs,2*MINUTE);
  const departing=state(a,base+12*MINUTE);assert.equal(departing.journey.phase,'running');assert.equal(departing.journey.station,'C');
  const moving=state(a,base+12*MINUTE+10000);assert(moving.position.progress>.5);assert(moving.position.coords.speed>0);
});

test('station report no longer holds train after departure countdown expires',()=>{
  const a=trip();a.live={from:'B',to:'B',atStation:true,delay:0,observedAt:base+11*MINUTE};
  const waiting=state(a,base+12*MINUTE-1);assert.equal(waiting.journey.phase,'dwell');assert.equal(waiting.journey.remainingMs,1);
  const now=base+12*MINUTE+10000,before=state(a,now);
  assert.equal(before.journey.phase,'running');assert.equal(before.journey.station,'C');assert(before.position.progress>.5);
  a.live={...a.live};assert.deepEqual(state(a,now),before);
});

test('new official station and delay synchronize coordinates and countdown together',()=>{
  const a=trip(),now=base+14*MINUTE;
  const projected=state(a,now);assert(projected.position.progress>.5);
  a.live={from:'B',to:'B',atStation:true,delay:3,observedAt:now-10000};
  const synced=state(a,now);assert.equal(synced.position.progress,.5);assert.equal(synced.journey.phase,'dwell');assert.equal(synced.journey.remainingMs,MINUTE);
  assert.equal(synced.journey.delayMinutes,3);
  const left=state(a,base+15*MINUTE+10000);assert(left.position.progress>.5);assert.equal(left.journey.station,'C');
});

test('new overdue station report anchors subsequent motion to its observation time',()=>{
  const a=trip(),now=base+14*MINUTE;
  const before=state(a,now);
  a.live={from:'B',to:'B',atStation:true,delay:0,observedAt:now-10000};
  const synced=state(a,now);assert(synced.position.progress>.5);assert(synced.position.progress<before.position.progress);
  assert.equal(synced.journey.phase,'running');assert.equal(synced.journey.station,'C');
  assert.equal(synced.journey.remainingMs,18*MINUTE-10000);
});

test('old reports continue timetable motion; missing trains and invalid routes still stop',()=>{
  const a=trip(),now=base+14*MINUTE;
  assert(estimate(a,now).coords);
  a.live={missing:true,observedAt:now};assert.match(estimate(a,now).error,/已无/);
  a.live={from:'unknown',to:'C',observedAt:now};assert.match(estimate(a,now).error,/不在/);
});

test('new interval report synchronizes then progresses beyond its boundary in either direction',()=>{
  for(const reverse of [false,true]){
    const a=trip(reverse);a.live={from:'B',to:'X',atStation:false,delay:0,observedAt:base+28*MINUTE};
    const at=state(a,a.live.observedAt);assert(Math.abs(at.position.progress-.75)<1e-8);
    const later=state(a,a.live.observedAt+10000);assert(later.position.progress>.75);assert(later.position.coords.speed>0);assert.equal(later.journey.station,'C');
    assert.equal(later.position.coords.longitude>at.position.coords.longitude,!reverse);
  }
});

test('reaching terminal finishes the countdown and stops output beyond the route',()=>{
  const a=trip(),now=base+30*MINUTE+1;
  const ended=state(a,now);assert.equal(ended.journey.phase,'arrived');assert.equal(ended.journey.remainingMs,null);assert.match(ended.position.error,/终点/);
});

test('all motion phases stay monotonic between reports with a device clock offset',()=>{
  const a=trip();a.clockOffset=5000;
  let last=0;
  for(let elapsed=9*MINUTE;elapsed<=30*MINUTE;elapsed+=1000){
    const now=base+elapsed-a.clockOffset,{position,journey}=state(a,now);
    assert(position.coords);assert(position.progress>=last);last=position.progress;
    assert(!journey.phase.startsWith('awaiting'));
    if(journey.remainingMs!==null)assert(journey.remainingMs>=0);
    if(journey.phase==='dwell'){assert.equal(position.coords.speed,0);assert.equal(position.progress,.5);}
  }
});
