import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEquation, formatEquation, variableOf } from '../src/ast.js';
import { Gate, rules, verifyWitness } from '../escape/gate.js';
import { factorFor, fraction, row, systemSolution, sameSolution, substituteEquation, definition } from '../escape/algebra.js';
import { makeEscapeCourse, makeEscapePractice, fixedSeed } from '../escape/course.js';
import { EscapeRun, saveEscape, records, recordKey } from '../escape/run.js';
const pair=(a,b)=>({cards:[parseEquation(a),parseEquation(b)],template:'test',number:18});
const L=(...p)=>['left',...p];
const op=(g,card,action,...paths)=>g.witness({type:'transform',card,action,paths});
const printed=g=>g.cards.map(formatEquation);

test('□と△を別々に扱い、正確な係数と一意解を検証する',()=>{
  assert.equal(variableOf(parseEquation('△=2').left),'y');
  assert.deepEqual(row(parseEquation('□/3+△*2=13')),[fraction(1,3),fraction(2),fraction(-13)]);
  assert.deepEqual(systemSolution(pair('□+△=12','□-△=4').cards),[fraction(8),fraction(4)]);
  assert.throws(()=>new Gate(pair('□+△=10','□*2+△*2=20')));
  assert.throws(()=>new Gate(pair('□/△=2','□+△=9')));
  assert.throws(()=>new Gate(pair('□*△=8','□+△=6')));
});
test('倍率はbaselineに適用し、範囲と1回の確定・undoを管理する',()=>{
  const gate=new Gate(pair('□*3+△*2=15','□+△=6'));
  const original=printed(gate);
  assert.ok(gate.step(1).prompt);
  gate.beginScale(0);gate.step(1);gate.step(1);
  assert.equal(printed(gate)[0],'□×9＋△×6＝15×3');
  assert.equal(gate.stats.steps,0);
  gate.step(-1);gate.step(-1);assert.deepEqual(printed(gate),original);
  gate.commitScale();assert.equal(gate.stats.steps,0);
  gate.beginScale(0);gate.step(-1);gate.step(-1);
  assert.equal(printed(gate)[0],'□＋△×2÷3＝15÷3');
  for(let i=0;i<20;i++)gate.step(-1);
  assert.equal(gate.edit.k,-8);assert.deepEqual(factorFor(-8),fraction(1,9));
  gate.undo();assert.deepEqual(printed(gate),original);
  gate.beginScale(0);gate.step(1);gate.commitScale();assert.equal(gate.stats.steps,1);
  gate.beginScale(0);gate.step(1);gate.commitScale();assert.equal(printed(gate)[0],'□×12＋△×8＝15×2×2');
  assert.ok(gate.undo());assert.equal(printed(gate)[0],'□×6＋△×4＝15×2');
});
test('条件式の合成・代入は元の系を保持し、キーとundoが同期する',()=>{
  const gate=new Gate(pair('□+△=10','□*2+△*4=28'));
  gate.beginScale(0);gate.step(1);gate.commitScale();
  const source=gate.cards[0];
  assert.ok(gate.combine(0,0,'-').error);
  assert.ok(gate.combine(0,1,'-').ok);
  assert.equal(gate.cards[0],source);
  assert.equal(printed(gate)[1],'△×2＝28−10×2');
  assert.ok(op(gate,1,'right',L(1)).ok);
  assert.ok(gate.keys.y);assert.equal(gate.solved,false);
  assert.ok(gate.substitute(1,0,'x').error);
  assert.ok(gate.substitute(1,0,'y').ok);
  assert.ok(op(gate,0,'right',L(1)).ok);assert.ok(op(gate,0,'right',L(1)).ok);
  assert.ok(gate.solved);
  assert.ok(sameSolution(systemSolution(gate.cards),gate.solution));
  assert.ok(gate.undo());assert.equal(gate.solved,false);assert.ok(gate.keys.y);
});
test('変数のある定義カードは鍵ではないが、等価な代入に利用できる',()=>{
  const gate=new Gate(pair('□=12-△','□-△=4'));
  assert.deepEqual(gate.keys,{});
  assert.ok(definition(gate.cards[0]));assert.ok(gate.substitute(0,1,'x').ok);
  assert.equal(printed(gate)[1],'(12−△)−△＝4');
  assert.throws(()=>substituteEquation(gate.cards[1],definition(parseEquation('□=□+1')),'x'));
});
test('3難易度、複数シードの全20門の操作witnessが完走する',()=>{
  for(const level of ['easy','medium','hard']){
    const first=makeEscapeCourse(level,fixedSeed);
    assert.equal(first.length,20);
    assert.deepEqual(makeEscapeCourse(level,fixedSeed).map(p=>p.source),first.map(p=>p.source));
    assert.equal(first.filter(p=>p.cards.length===2).length,5);
    for(let i=0;i<40;i++){
      const problems=makeEscapeCourse(level,'test-'+i);
      assert.equal(new Set(problems.map(p=>p.source)).size,20);
      for(const p of problems){assert.equal(verifyWitness(p),p.reference);}
    }
  }
});
test('共通時計が開扉時間を含み、最終キーで停止する。期限と中断も記録する',()=>{
  const config={mode:'escape',level:'easy',time:'easy',seed:fixedSeed};
  let now=0;const clock=()=>now;
  const run=new EscapeRun(makeEscapeCourse('easy',fixedSeed),config,clock);
  now=2999;run.check();assert.equal(run.phase,'countdown');
  now=3000;run.check();assert.equal(run.elapsed(),0);
  for(const p of run.problems){
    for(const a of p.witness){now+=250;assert.ok(run.operate(g=>g.witness(a)).ok);}
    if(run.phase==='opening'){now+=rules.doorMs;run.check();}
  }
  assert.equal(run.phase,'success');const recorded=run.elapsed();now+=5000;assert.equal(run.elapsed(),recorded);
  assert.equal(run.record().reached,20);
  const fail=new EscapeRun([makeEscapePractice('add','easy','simple')],config,clock);fail.start();
  now+=300000;fail.check();assert.equal(fail.phase,'failed');assert.equal(fail.record().ms,300000);
  const abort=new EscapeRun([makeEscapePractice('add','easy','simple')],config,clock);abort.start();now+=20;abort.abort();assert.equal(abort.record().reached,0);
  const partial=new EscapeRun(makeEscapeCourse('easy',fixedSeed),config,clock);partial.start();
  for(const a of partial.problems[0].witness){now+=250;partial.operate(g=>g.witness(a));}
  assert.equal(partial.phase,'opening');now+=300000;partial.check();
  assert.equal(partial.phase,'failed');assert.equal(partial.record().reached,1);
  const unlimited=new EscapeRun([makeEscapePractice('add','easy','simple')],{...config,mode:'attack'},clock);
  unlimited.start();now+=600000;unlimited.check();assert.equal(unlimited.phase,'active');
});
test('完走PBは同一設定で比較され、失敗と別シードを混ぜない',()=>{
  const values=new Map(),storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const record={mode:'escape',level:'easy',time:'hard',seed:'same',version:rules.version,profile:'standard',outcome:'success',ms:1200,questions:[]};
  assert.equal(saveEscape(record,storage).best,1200);
  assert.equal(saveEscape({...record,outcome:'failed',ms:500},storage).best,1200);
  assert.equal(saveEscape({...record,seed:'other',ms:500},storage).best,500);
  assert.equal(records(storage).length,3);
  assert.notEqual(recordKey(record),recordKey({...record,time:'easy'}));
});
