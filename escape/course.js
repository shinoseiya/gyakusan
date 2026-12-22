import { parseEquation, formatEquation } from '../src/ast.js';
import { makePractice, categories } from '../src/problems.js';
import { verifyWitness } from './gate.js';

const L=(...path)=>['left',...path], R=(...path)=>['right',...path];
const T=(card,action,...paths)=>({type:'transform',card,action,paths});
const scale=(card,k)=>({type:'scale',card,k});
const combine=(source,target,op)=>({type:'combine',source,target,op});
const substitute=(source,target,variable)=>({type:'substitute',source,target,variable});
export const fixedSeed='equation-escape-v1';
export const labels={...categories,ratio:'相当算・比',allocation:'分配算',sumdiff:'和差算',sumdiff2:'和差算・代入',crane:'つるかめ算',eliminate:'消去算',boss:'最終二重ロック'};
const schedules={
  easy:['add','multiply','subtractor','divisor','mixed','batch','mixed','batch','expand','gather','grouped','nested','allocation','ratio','allocation'],
  medium:['add','multiply','divisor','subtractor','mixed','batch','complex','batch','expand','gather','nested','grouped','allocation','ratio','allocation'],
  hard:['multiply','subtractor','divisor','add','batch','mixed','complex','batch','gather','expand','nested','nested','allocation','ratio','allocation']
};
const last=['sumdiff','sumdiff2','crane','eliminate','boss'];
export const courseTypes=[...new Set([...Object.values(schedules).flat(),...last])];
export const areaNames=['地下収容区画','地下通路','実験研究区画','エネルギー制御区画','動力制御区画','主動力炉区画','中央制御室','緊急脱出口'];
export function area(gate){return gate<=4?0:gate<=8?1:gate<=12?2:gate<=15?3:gate<=17?4:gate===18?5:gate===19?6:7;}
function rng(seed){
  let h=2166136261;
  for(const c of seed)h=Math.imul(h^c.codePointAt(0),16777619);
  return (lo,hi)=>{h=(h+0x6d2b79f5)|0;let z=Math.imul(h^(h>>>15),1|h);z^=z+Math.imul(z^(z>>>7),61|z);return lo+(((z^(z>>>14))>>>0)%(hi-lo+1));};
}
function special(type,r,level){
  let x=r(3,level==='easy'?9:15),y=r(2,level==='easy'?8:12);
  if(x===y)y++;
  if(type==='allocation'){
    const a=r(2,4),b=r(2,5);
    return {cards:[parseEquation(`□*${a}+□*${b}=${x*(a+b)}`)],solution:x,
      witness:[T(0,'gather',L(0,0),L(1,0)),T(0,'right',L(1))]};
  }
  if(type==='ratio'){
    const d=r(2,5),n=r(2,5);x=d*r(2,5);
    return {cards:[parseEquation(`□/${d}*${n}=${x/d*n}`)],solution:x,witness:[T(0,'right',L(1),L(2))]};
  }
  let lines,witness;
  if(type==='sumdiff'){
    lines=[`□+△=${x+y}`,`□-△=${x-y}`];
    witness=[combine(0,1,'+'),T(1,'right',L(1)),substitute(1,0,'x'),T(0,'right',L(0))];
  }else if(type==='sumdiff2'){
    lines=[`□+△=${x+y}`,`□-△=${x-y}`];
    witness=[combine(1,0,'-'),T(0,'right',L(1)),substitute(0,1,'y'),T(1,'right',L(1))];
  }else if(type==='crane'){
    lines=[`□+△=${x+y}`,`□*2+△*4=${x*2+y*4}`];
    witness=[scale(0,1),combine(0,1,'-'),T(1,'right',L(1)),substitute(1,0,'y'),T(0,'right',L(1)),T(0,'right',L(1))];
  }else if(type==='eliminate'){
    lines=[`□*2+△*3=${x*2+y*3}`,`□*3+△*2=${x*3+y*2}`];
    witness=[scale(0,2),scale(1,1),combine(1,0,'-'),T(0,'right',L(1)),substitute(0,1,'y'),T(1,'right',L(1)),T(1,'right',L(1))];
  }else{
    lines=[`(□+△)*3=${(x+y)*3}`,`□*4+△*2=${x*4+y*2}`];
    witness=[T(0,'right',L(1)),scale(0,1),combine(0,1,'-'),T(1,'right',L(1)),substitute(1,0,'x'),T(0,'right',L(0)),T(0,'right',L(1))];
  }
  return {cards:lines.map(parseEquation),solution:[x,y],witness};
}
function generate(type,level,seed,number){
  let data;
  if(last.includes(type)||['allocation','ratio'].includes(type))data=special(type,rng(seed),level);
  else{
    const p=makePractice(type,seed);
    data={cards:[p.equation],solution:p.solution,witness:p.route.map(([action,...paths])=>T(0,action,...paths))};
  }
  const reverseChance=level==='hard'?2:level==='medium'?3:4;
  if(data.cards.length===1&&number>1&&rng(seed+'/orientation')(1,reverseChance)===1){
    const eq=data.cards[0];
    data.cards=[{...eq,left:eq.right,right:eq.left}];
    data.witness=[T(0,'swap'),...data.witness];
  }
  const result={...data,number,template:type,level,label:labels[type],source:data.cards.map(formatEquation).join(' / ')};
  result.reference=verifyWitness(result);
  return result;
}
export function makeEscapeCourse(level,seed){
  const seen=new Set();
  return [...schedules[level],...last].map((type,i)=>{
    for(let attempt=0;attempt<100;attempt++){
      const problem=generate(type,level,`${seed}/${level}/${i}/${attempt}`,i+1);
      if(!seen.has(problem.source)){seen.add(problem.source);return problem;}
    }
    throw Error('重複しない問題を生成できません。');
  });
}
export function makeEscapePractice(type,level,seed){
  const position=[...schedules[level],...last].indexOf(type);
  return generate(type,level,seed,Math.max(1,position+1));
}
