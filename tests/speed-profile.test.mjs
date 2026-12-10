import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionMotion, motion, speedCurve } from '../src/core.js';

// Tokyo–Shin-Yokohama-like and Nagoya–Kyoto-like runs: [meters, seconds].
const runs=[[25500,18*60],[134000,34*60],[68000,15*60],[9000,6*60]];
const speedAt=(f,seconds,meters,seed)=>meters/seconds*sectionMotion(f,seconds,meters,seed).derivative;

test('every run starts and ends at rest and covers exactly its distance on time',()=>{
  for(const [meters,seconds] of runs){
    assert.equal(sectionMotion(0,seconds,meters,'a').progress,0);
    assert(Math.abs(sectionMotion(1,seconds,meters,'a').progress-1)<1e-9);
    assert.equal(speedAt(0,seconds,meters,'a'),0);assert(Math.abs(speedAt(1,seconds,meters,'a'))<1e-9);
    // Integrating the reported speed must reproduce the reported position.
    let travelled=0;const steps=seconds*4;
    for(let i=0;i<steps;i++)travelled+=speedAt((i+.5)/steps,seconds,meters,'a')*seconds/steps;
    assert(Math.abs(travelled-meters)<meters*1e-4,`integrated ${travelled} of ${meters}`);
  }
});

test('progress never runs backwards and speed stays continuous',()=>{
  for(const [meters,seconds] of runs){
    let previous=sectionMotion(0,seconds,meters,'b'),last=0;
    for(let t=1;t<=seconds;t++){
      const now=sectionMotion(t/seconds,seconds,meters,'b'),v=meters/seconds*now.derivative;
      assert(now.progress>previous.progress);
      assert(Math.abs(v-last)<=.75,`speed jumped ${v-last} m/s in one second`);
      previous=now;last=v;
    }
  }
});

test('acceleration eases off with speed and braking is steady, like a real train',()=>{
  const [meters,seconds]=runs[1];
  const v=t=>speedAt(t/seconds,seconds,meters,'c');
  assert(Math.abs(v(10)-7.2)<.01);                       // 2.6 km/h/s from rest
  assert(v(100)-v(90)<(v(20)-v(10))/2);                  // power-limited at speed
  assert(Math.abs((v(seconds-40)-v(seconds-30))-5)<.01); // 1.8 km/h/s service brake
  const cruise=v(seconds/2)*3.6;assert(cruise>230 && cruise<300,`cruise ${cruise} km/h`);
});

test('cruise speed wanders by a few km/h, repeatably per train and section',()=>{
  const [meters,seconds]=runs[1];
  const sample=seed=>Array.from({length:600},(_,i)=>speedAt(.3+.4*i/600,seconds,meters,seed)*3.6);
  const a=sample('のぞみ1号|名古屋|京都'),spread=Math.max(...a)-Math.min(...a);
  assert(spread>3 && spread<30,`spread ${spread} km/h`);
  assert.deepEqual(sample('のぞみ1号|名古屋|京都'),a);
  assert.notDeepEqual(sample('のぞみ3号|名古屋|京都'),a);
});

test('timetables no train could keep fall back to the plain profile',()=>{
  assert.deepEqual(sectionMotion(.3,60,30000,'x'),motion(.3,60));
  assert.deepEqual(sectionMotion(.3,0,0,'x'),motion(.3,0));
});

test('speedCurve samples the run that ends at the given stop',()=>{
  const trip={name:'t',stops:[{name:'A',departure:0,arrival:0,meters:0},{name:'B',arrival:900000,departure:960000,meters:60000}]};
  const curve=speedCurve(trip,1,30);
  assert.equal(curve.length,31);assert.equal(curve[0].speed,0);assert(curve[15].speed>50);
  assert.deepEqual(speedCurve(trip,0),[]);
});
