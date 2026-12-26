import test from 'node:test';
import assert from 'node:assert/strict';
import {journeyStatus,formatCountdown,filterTrainRows,nowIndex} from '../src/journey.js';
const t=1_000_000;
function trip(mode='schedule') {return {mode,route:{length:100},stops:[{name:'A',arrival:t,departure:t,meters:0},{name:'B',arrival:t+600000,departure:t+720000,meters:30},{name:'C',arrival:t+1800000,departure:t+1800000,meters:100}],waypoints:[{name:'A',meters:0},{name:'B',meters:30},{name:'X',meters:50},{name:'C',meters:100}],live:{from:'A',to:'B',delay:0,atStation:false,observedAt:t+590000}};}
const position={coords:{speed:60},progress:.1};
test('direction and text filters combine without changing the original list',()=>{
 const rows=[{name:'のぞみ1号',bound:'2'},{name:'のぞみ2号',bound:'1'},{name:'ひかり3号',bound:'2'}];
 assert.deepEqual(filterTrainRows(rows,'のぞみ','2'),[rows[0]]);assert.deepEqual(filterTrainRows(rows,'','1'),[rows[1]]);assert.equal(filterTrainRows(rows).length,3);assert.equal(rows.length,3);
});
test('countdown follows timetable, dwell and known delay',()=>{
 const a=trip();assert.equal(journeyStatus(a,position,t+300000).remainingMs,300000);
 const dwell=journeyStatus(a,{...position,progress:.3},t+650000);assert.equal(dwell.phase,'dwell');assert.equal(dwell.remainingMs,70000);assert.equal(dwell.station,'B');
 a.manualDelay=2;assert.equal(journeyStatus(a,position,t+300000).remainingMs,420000);
 a.clockOffset=5000;assert.equal(journeyStatus(a,position,t+300000).remainingMs,415000);
 assert.equal(journeyStatus(trip(),position,t+720000).station,'C');
});
test('old interval enters scheduled dwell while a new departure report takes priority',()=>{
 const a=trip('live'),v={coords:{speed:0},progress:.3};
 assert.equal(journeyStatus(a,v,t+650000).phase,'dwell');assert.equal(journeyStatus(a,v,t+650000).station,'B');
 a.live={...a.live,from:'B',to:'X',observedAt:t+650000};const p=journeyStatus(a,v,t+650000);assert.equal(p.phase,'running');assert.equal(p.station,'C');
});
test('official station dwell does not invent a negative departure countdown',()=>{
 const a=trip('live');a.live={from:'B',to:'B',atStation:true,delay:1,observedAt:t+720000};
 assert.equal(journeyStatus(a,position,t+730000).remainingMs,50000);
 const p=journeyStatus(a,position,t+790000);assert.equal(p.phase,'running');assert.equal(p.station,'C');assert(p.remainingMs>0);
 a.live={from:'X',to:'X',atStation:true,delay:0,observedAt:t+790000};assert.equal(journeyStatus(a,position,t+800000).station,'C');assert.equal(journeyStatus(a,position,t+800000).phase,'running');
});
test('unavailable positions hide countdowns and terminal dwell ends the trip display',()=>{
 assert.equal(journeyStatus(trip(),{error:'stale'},t).phase,'unavailable');
 const a=trip('live');a.live={from:'C',to:'C',atStation:true,delay:0,observedAt:t+1800000};assert.equal(journeyStatus(a,{...position,progress:1},t+1800000).phase,'arrived');
});
test('countdown formats minutes, hours and missing values',()=>{
 assert.equal(formatCountdown(61001),'01:02');assert.equal(formatCountdown(3661000),'1:01:01');assert.equal(formatCountdown(null),'—');
});
test('now sits before the first train at midnight, between trains by day, and after the last',()=>{
 const rows=[{hour:6,minute:0},{hour:6,minute:6},{hour:23,minute:30},{hour:24,minute:10}];
 assert.equal(nowIndex(rows,3),0);assert.equal(nowIndex(rows,360),1);assert.equal(nowIndex(rows,362),1);assert.equal(nowIndex(rows,1435),3);assert.equal(nowIndex(rows.slice(0,3),1435),3);assert.equal(nowIndex([],3),0);
});
