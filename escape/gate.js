import { containsUnknown, formatEquation, variableOf, children } from '../src/ast.js';
import { transform } from '../src/transform.js';
import { verifyProblem } from '../src/math.js';
import { bounded, constantValue, equal, fraction, systemSolution, sameSolution, scaleEquation, combineEquations, definition, substituteEquation } from './algebra.js';

export const rules=Object.freeze({version:'escape-1', scaleLimit:8, doorMs:820, transformMs:250,
  times:{easy:300,normal:240,hard:180}, profiles:{standard:{doorMs:820,transformMs:250},slow:{doorMs:1250,transformMs:500}}});
const counters=()=>({steps:0,selections:0,mistakes:0,undos:0,multipliers:0,combinations:0,substitutions:0});
export function idsAt(eq,paths) {
  return paths.map(([side,...path])=>path.length===0?side:path.reduce((node,i)=>children(node)[i].node,eq[side]).id);
}
export class Gate {
  constructor(problem){
    this.problem=problem;
    this.cards=problem.cards;
    this.multi=this.cards.length===2;
    this.solution=this.multi?systemSolution(this.cards):[fraction(problem.solution)];
    if(this.solution.some(v=>v[0]<=0n||v[1]!==1n))throw Error('正の整数の一意解が必要です。');
    if(!this.multi&&!verifyProblem(this.cards[0],problem.solution))throw Error('一意解を検証できません。');
    this.keys={};
    this.history=[];
    this.proof=[];
    this.stats=counters();
    this.edit=null;
    this.checkKeys();
  }
  get solved(){return !!this.keys.x&&(!this.multi||!!this.keys.y);}
  snapshot(){return {cards:this.cards,keys:this.keys,proof:this.proof};}
  restore(s){this.cards=s.cards;this.keys=s.keys;this.proof=s.proof;}
  select(){this.stats.selections++;}
  reject(message,prompt=false){if(!prompt)this.stats.mistakes++;return {error:message,prompt};}
  validate(cards){
    bounded(cards);
    if(this.multi&&!sameSolution(systemSolution(cards),this.solution))throw Error('元の2条件と同じ解を保てません。');
  }
  checkKeys(){
    let keys={...this.keys};
    this.cards.forEach((eq,card)=>{
      const def=definition(eq);
      if(!def||containsUnknown(def.expr))return;
      if(equal(constantValue(def.expr),this.solution[def.variable==='y'?1:0])) {
        if(!keys[def.variable]) keys[def.variable]={...def,eq,card,proof:[...this.proof]};
      }
    });
    this.keys=keys;
  }
  commit(cards,rule,details={}){
    this.validate(cards);
    this.history.push(this.snapshot());
    this.cards=cards;
    this.proof=[...this.proof,{rule,...details}];
    this.stats.steps++;
    this.checkKeys();
    return {ok:true,rule};
  }
  replace(card,eq){return this.cards.map((item,i)=>i===card?eq:item);}
  transform(card,action,ids,destination){
    this.commitScale();
    if(!this.cards[card])return this.reject('条件式を選んでください。',true);
    const result=transform(this.cards[card],action,ids,destination);
    if(result.error)return this.reject(result.error,result.prompt);
    if(result.choices)return result;
    try{
      this.commit(this.replace(card,result.equation),action,{card,ids});
      return {ok:true,rule:action,animation:result.animation,card};
    }catch(error){return this.reject(error.message);}
  }
  beginScale(card){
    if(!this.multi||!this.cards[card])return this.reject('条件式全体を選んでください。',true);
    if(this.edit?.card===card)return {ok:true};
    this.commitScale();
    this.edit={card,k:0,baseline:this.cards[card],snapshot:this.snapshot()};
    return {ok:true};
  }
  step(delta){
    if(!this.edit)return this.reject('条件式全体を選んでください。',true);
    const e=this.edit;
    const k=Math.max(-rules.scaleLimit,Math.min(rules.scaleLimit,e.k+delta));
    if(k===e.k)return {ok:true};
    try{
      const cards=this.replace(e.card,scaleEquation(e.baseline,k));
      this.validate(cards);
      e.k=k;
      this.cards=cards;
      this.stats.multipliers++;
      return {ok:true,rule:'scale-preview',card:e.card};
    }catch(error){return this.reject(error.message);}
  }
  commitScale(){
    if(!this.edit)return;
    const e=this.edit;
    this.edit=null;
    if(e.k===0)return;
    this.history.push(e.snapshot);
    this.stats.steps++;
    this.proof=[...this.proof,{rule:'scale',card:e.card,k:e.k}];
    this.checkKeys();
  }
  combine(source,target,op){
    this.commitScale();
    if(!this.multi||source===target||!this.cards[source]||!this.cards[target])return this.reject('異なる2枚の条件式を選んでください。');
    try{
      const next=combineEquations(this.cards[target],this.cards[source],op);
      this.commit(this.replace(target,next),'combine',{source,target,op});
      this.stats.combinations++;
      return {ok:true,rule:'combine',source,target};
    }catch(error){return this.reject(error.message);}
  }
  substitute(source,target,variable){
    this.commitScale();
    const key=typeof source==='string'?this.keys[source]:null;
    const def=key??(this.cards[source]?definition(this.cards[source]):null);
    if(!def||source===target||!this.cards[target])return this.reject('別の条件式に代入してください。');
    try{
      this.commit(this.replace(target,substituteEquation(this.cards[target],def,variable)),'substitute',{source,target,variable:def.variable});
      this.stats.substitutions++;
      return {ok:true,rule:'substitute',source,target};
    }catch(error){return this.reject(error.message);}
  }
  undo(){
    if(this.edit){
      const e=this.edit;
      this.edit=null;
      this.restore(e.snapshot);
      if(e.k!==0){this.stats.undos++;return true;}
      return false;
    }
    if(!this.history.length)return false;
    this.restore(this.history.pop());
    this.stats.undos++;
    return true;
  }
  witness(action){
    if(action.type==='transform')return this.transform(action.card,action.action,idsAt(this.cards[action.card],action.paths));
    if(action.type==='scale'){
      this.beginScale(action.card);
      let r;
      for(let i=0;i<Math.abs(action.k);i++)r=this.step(Math.sign(action.k));
      this.commitScale();
      return r??{ok:true};
    }
    if(action.type==='combine')return this.combine(action.source,action.target,action.op);
    if(action.type==='substitute')return this.substitute(action.source,action.target,action.variable);
  }
}
export function verifyWitness(problem){
  const gate=new Gate(problem);
  for(const action of problem.witness){
    const result=gate.witness(action);
    if(!result?.ok)throw Error(problem.template+': '+(result?.error??'曖昧な変形')+' '+gate.cards.map(formatEquation).join(' / '));
  }
  if(!gate.solved)throw Error(problem.template+': 認証キー未完成 '+gate.cards.map(formatEquation).join(' / '));
  return gate.stats.steps;
}
