import test from 'node:test';
import assert from 'node:assert/strict';
import { Gate, idsAt, rules } from '../escape/gate.js';
import { makeTutorialCourse, tutorialStep, tutorialCue } from '../escape/tutorial.js';
import { EscapeRun, saveEscape, records } from '../escape/run.js';

test('全7レッスンのガイドが実際の変形手順に一致し、全門を認証できる',()=>{
  const course=makeTutorialCourse();
  assert.equal(course.length,7);
  for(const lesson of course){
    const gate=new Gate(lesson);
    for(const [i,action] of lesson.witness.entries()){
      assert.equal(tutorialStep(gate).index,i);
      assert.deepEqual(tutorialStep(gate).action,action);
      assert.ok(tutorialCue(gate));
      assert.equal(gate.witness(action).ok,true);
    }
    assert.equal(gate.solved,true);
    assert.equal(tutorialStep(gate),null);
  }
});

test('ガイドは必要ブロックの選択、倍率プレビュー、合成・キー代入に追従する',()=>{
  const course=makeTutorialCourse();
  let gate=new Gate(course[0]);
  const ids=idsAt(gate.cards[0],[['left',1]]);
  assert.deepEqual(tutorialCue(gate),{type:'blocks',card:0,ids});
  assert.deepEqual(tutorialCue(gate,{selection:{card:0,ids}}),{type:'action',action:'right'});
  gate=new Gate(course[2]);
  gate.witness(course[2].witness[0]);
  const child=idsAt(gate.cards[0],[['left',1,1]]);
  assert.deepEqual(tutorialCue(gate,{selection:{card:0,ids:child}}),{type:'action',action:'enlarge'});
  gate=new Gate(course[6]);
  assert.deepEqual(tutorialCue(gate),{type:'header',card:0});
  gate.beginScale(0);
  assert.deepEqual(tutorialCue(gate,{whole:0}),{type:'action',action:'scale-plus'});
  gate.step(1);
  assert.deepEqual(tutorialCue(gate,{whole:0}),{type:'action',action:'scale-done'});
  gate.commitScale();
  assert.deepEqual(tutorialCue(gate,{whole:0}),{type:'header',card:1});
  gate.witness(course[6].witness[1]);gate.witness(course[6].witness[2]);
  assert.deepEqual(tutorialCue(gate),{type:'key',variable:'y'});
  assert.deepEqual(tutorialCue(gate,{keySource:'y'}),{type:'variable',card:0,variable:'y'});
});

test('自由な別解を受け入れ、レッスンだけのやり直しと記録除外が機能する',()=>{
  const course=makeTutorialCourse();
  let now=0;
  const run=new EscapeRun(course,{mode:'tutorial',level:'easy',seed:'tutorial-v1'},()=>now);
  run.start();
  run.operate(g=>g.transform(0,'swap',[]));
  assert.equal(tutorialStep(run.gate),null);
  assert.equal(run.restartLesson(),true);
  assert.equal(tutorialStep(run.gate).index,0);
  for(const p of course){
    for(const action of p.witness){now+=100;assert.ok(run.operate(g=>g.witness(action)).ok);}
    if(run.phase==='opening'){now+=rules.doorMs;run.check();}
  }
  assert.equal(run.phase,'success');assert.equal(run.progress(),7);
  const store=new Map(),storage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  assert.equal(saveEscape(run.record(),storage).stored,false);
  assert.equal(records(storage).length,0);
});
