import { Gate, rules } from './gate.js';

export class EscapeRun{
  constructor(problems,config,now=()=>performance.now()){
    this.problems=problems;this.config=config;this.now=now;
    this.index=0;this.phase='countdown';this.results=[];
    this.gate=new Gate(problems[0]);this.duration=config.mode==='escape'?rules.times[config.time]*1000:Infinity;
    this.profile=rules.profiles[config.profile]??rules.profiles.standard;
    this.countdownAt=now()+3000;
  }
  start(){
    if(this.phase!=='countdown')return;
    this.phase='active';this.started=this.gateStarted=this.now();
  }
  elapsed(){return this.started===undefined?0:Math.max(0,(this.ended??this.now())-this.started);}
  remaining(){return Math.max(0,this.duration-this.elapsed());}
  progress(){return this.results.length;}
  check(){
    const now=this.now();
    if(this.phase==='countdown'&&now>=this.countdownAt){this.start();return true;}
    if(['active','opening'].includes(this.phase)&&this.remaining()<=0){this.ended=this.started+this.duration;this.phase='failed';return true;}
    if(this.phase==='opening'&&now>=this.openUntil){
      this.index++;this.gate=new Gate(this.problems[this.index]);this.gateStarted=now;this.phase='active';return true;
    }
    return false;
  }
  operate(action){
    this.check();
    if(this.phase!=='active')return null;
    const result=action(this.gate);
    const now=this.now();
    if(this.duration!==Infinity&&now-this.started>=this.duration){this.ended=this.started+this.duration;this.phase='failed';return result;}
    if(this.gate.solved){
      this.results.push({number:this.gate.problem.number,type:this.gate.problem.template,ms:now-this.gateStarted,reference:this.gate.problem.reference,...this.gate.stats});
      if(this.index===this.problems.length-1){this.phase='success';this.ended=now;}
      else{this.phase='opening';this.openUntil=now+this.profile.doorMs;}
    }
    return result;
  }
  abort(){
    if(['active','opening','countdown'].includes(this.phase)){
      this.ended=this.now();this.phase='aborted';
    }
  }
  restartLesson(){
    if(this.config.mode!=='tutorial'||this.phase!=='active')return false;
    this.gate=new Gate(this.problems[this.index]);
    this.gateStarted=this.now();
    return true;
  }
  record(){
    const partial=['failed','aborted'].includes(this.phase)&&this.results.length===this.index&&this.started!==undefined
      ?{number:this.gate.problem.number,type:this.gate.problem.template,ms:Math.max(0,this.ended-this.gateStarted),...this.gate.stats}:null;
    return {...this.config,version:rules.version,profile:this.config.profile??'standard',date:new Date().toISOString(),outcome:this.phase,
      ms:Math.floor(this.elapsed()),reached:this.results.length,questions:this.results,partial};
  }
}
const storageKey='equation-escape.history.v1';
export function records(storage){
  try{
    const parsed=JSON.parse((storage??localStorage).getItem(storageKey)||'[]');
    return Array.isArray(parsed)?parsed.filter(r=>r&&Array.isArray(r.questions)&&
      r.questions.every(q=>q&&Number.isFinite(q.ms)&&typeof q.type==='string')&&
      Number.isFinite(r.ms)&&typeof r.seed==='string'&&['success','failed','aborted'].includes(r.outcome)):[];
  }
  catch{return [];}
}
export const recordKey=r=>JSON.stringify([r.mode,r.level,r.mode==='escape'?r.time:'unlimited',r.mode==='practice'?r.type:null,r.seed,r.version,r.profile]);
export function saveEscape(record,storage){
  if(record.mode==='tutorial')return {best:Infinity,previous:Infinity,stored:false};
  const runs=records(storage);
  const best=runs.filter(r=>r.outcome==='success'&&recordKey(r)===recordKey(record)).reduce((v,r)=>Math.min(v,r.ms),Infinity);
  let stored=false;
  try{(storage??localStorage).setItem(storageKey,JSON.stringify([record,...runs]));stored=true;}catch{}
  return {best:Math.min(record.outcome==='success'?record.ms:Infinity,best),previous:best,stored};
}
