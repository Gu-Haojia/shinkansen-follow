import test from 'node:test';
import assert from 'node:assert/strict';
import { followAction, trainSelectionKey } from '../src/follow.js';

const row={name:'のぞみ31号',observedAt:1788597600000};
const trip={name:row.name,mode:'live',selectionKey:trainSelectionKey(row)};

test('selected train starts directly and the same button pauses or resumes it',()=>{
  assert.equal(followAction(null,null),'none');
  assert.equal(followAction(null,row),'load');
  assert.equal(followAction({active:true,trip},row),'pause');
  assert.equal(followAction({active:false,trip},row),'resume');
  assert.equal(followAction({active:true,trip},null),'pause');
  assert.equal(followAction({active:false,trip},null),'resume');
});

test('choosing another train loads it directly even when following is active',()=>{
  const other={...row,name:'のぞみ33号'};
  assert.equal(followAction({active:true,trip},other),'load');
  assert.equal(followAction({active:false,trip},other),'load');
  const schedule={name:row.name,id:'1/100/123',date:'2026-09-05'};
  assert.equal(followAction({active:true,trip},schedule),'load');
  const saved={active:true,trip:{name:schedule.name,mode:'schedule',selectionKey:trainSelectionKey(schedule)}};
  assert.equal(followAction(saved,{...schedule,date:'2026-09-06'}),'load');
});

test('installed sessions without a selection key still support pause and resume',()=>{
  const legacy={name:row.name,mode:'live'};
  assert.equal(followAction({active:true,trip:legacy},row),'pause');
  assert.equal(followAction({active:false,trip:legacy},row),'resume');
  assert.equal(followAction({active:true,trip:legacy},{...row,name:'ひかり1号'}),'load');
});
