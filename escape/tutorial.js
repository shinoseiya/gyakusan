import { parseEquation, formatEquation, variableOf } from '../src/ast.js';
import { blockIndex, Selection } from '../src/selection.js';
import { Gate, idsAt } from './gate.js';

const left=(...path)=>['left',...path];
const right=(...path)=>['right',...path];
const transform=(card,action,...paths)=>({type:'transform',card,action,paths});
const scale=(card,k)=>({type:'scale',card,k});
const combine=(source,target,op)=>({type:'combine',source,target,op});
const substitute=(source,target,variable)=>({type:'substitute',source,target,variable});
const step=(action,text)=>({action,text});
const lessons=[
  {
    title:'移項の基本',lines:['□+4=12'],solution:8,scene:1,
    explanation:'項をタップで選び、反対側へ移します。移項すると符号が逆になります。',
    steps:[step(transform(0,'right',left(1)),'＋4を選んで「右に移項」。□＝12−4 の形で認証できます。')]
  },
  {
    title:'複数の項をまとめて移項',lines:['8+□*3-5=30'],solution:9,scene:5,
    explanation:'離れた項も追加選択できます。もう一度タップすると解除されます。',
    steps:[step(transform(0,'right',left(0),left(2)),'先頭の8と−5を両方タップし、「右に移項」。'),
      step(transform(0,'right',left(1)),'×3を選んで「右に移項」。右辺の式全体を3で割ります。')]
  },
  {
    title:'カッコの分解',lines:['(□+4)*3=36'],solution:8,scene:9,
    explanation:'カッコの外の因数を内側の各項に分配できます。',
    steps:[step(transform(0,'expand',left(0)),'（□＋4）のカッコを選び、「カッコの分解」。'),
      step(transform(0,'right',left(1)),'＋4×3全体を選択します。4または×3から「範囲拡張」で全体を選び、右へ移項。'),
      step(transform(0,'right',left(1)),'残った×3を選んで右に移項。答えの計算は不要です。')]
  },
  {
    title:'共通因数でまとめる',lines:['□*3+4*3=36'],solution:8,scene:10,
    explanation:'2つの項に共通する因数を選べば、カッコにまとめられます。',
    steps:[step(transform(0,'gather',left(0,1),left(1,1)),'2つの×3を選択し、「カッコにまとめる」。'),
      step(transform(0,'right',left(1)),'×3を右に移項して、カッコの中身だけを残します。'),
      step(transform(0,'right',left(1)),'＋4を右へ。選択を間違えたら「一手戻す」も使えます。')]
  },
  {
    title:'左右を入れ替える',lines:['20-□=8'],solution:12,scene:12,
    explanation:'右辺に未知数が残ったら、等号をタップして左右を交換できます。',
    steps:[step(transform(0,'right',left(1)),'−□を選び、右に移項。'),
      step(transform(0,'left',right(0)),'右辺の8を選び、左に移項。'),
      step(transform(0,'swap'),'等号（＝）をタップして、□を左辺にします。')]
  },
  {
    title:'二つの条件式を合成',lines:['□+△=12','□-△=4'],scene:16,
    explanation:'別々の条件式を足す・引くと、同じ変数の係数を整理できます。',
    steps:[step(combine(0,1,'+'),'条件式Aの見出しをタップし、条件式Bの見出しをタップ。「足す B＋A」を選びます。'),
      step(transform(1,'right',left(1)),'条件式Bの×2を右へ移項し、□の認証キーを作ります。'),
      step(substitute('x',0,'x'),'□のキーを選び、条件式Aの□をタップして代入します。'),
      step(transform(0,'right',left(0)),'Aに代入された値の式全体を選んで右へ移項。△の認証キーが完成します。')]
  },
  {
    title:'倍率調整と二重ロック',lines:['□+△=10','□*2+△*4=28'],scene:18,
    explanation:'条件式の倍率をそろえると、片方の変数を消してもう片方を求められます。',
    steps:[step(scale(0,1),'条件式Aの見出しを選び、倍率の＋を1回押して×2にします。「倍率確定」を押してください。'),
      step(combine(0,1,'-'),'条件式Aを選択し、条件式Bを押して「引く B−A」。ドラッグでも操作できます。'),
      step(transform(1,'right',left(1)),'条件式Bの×2を右へ移項し、△のキーを完成させます。'),
      step(substitute('y',0,'y'),'△のキーを選び、条件式Aの△を押して代入してください。'),
      step(transform(0,'right',left(1)),'Aの△に代入された項全体を選び、右に移項します。必要なら範囲拡張してください。'),
      step(transform(0,'right',left(1)),'Aに残った×2を右へ移項します。二重ロックを解除！')]
  }
];

export const tutorialSignature=cards=>cards.map(formatEquation).join(' / ');
function structure(node){
  if(node.kind==='group')return ['group',structure(node.inner)];
  if(node.kind==='number')return ['number',node.value,Boolean(node.identity)];
  if(node.kind==='unknown')return ['unknown',variableOf(node)];
  return [node.kind,node.parts.map(part=>[part.op,structure(part.node)])];
}
const stateSignature=cards=>JSON.stringify(cards.map(eq=>[structure(eq.left),structure(eq.right)]));

export function makeTutorialCourse(){
  return lessons.map((lesson,index)=>{
    const cards=lesson.lines.map(parseEquation);
    const problem={number:index+1,template:'tutorial-'+(index+1),label:lesson.title,scene:lesson.scene,
      explanation:lesson.explanation,cards,solution:lesson.solution,source:tutorialSignature(cards),
      reference:lesson.steps.length,witness:lesson.steps.map(s=>s.action),guide:[]};
    const gate=new Gate(problem);
    for(const item of lesson.steps){
      problem.guide.push({...item,before:stateSignature(gate.cards)});
      const result=gate.witness(item.action);
      if(!result?.ok)throw Error('チュートリアルの操作が成立しません: '+lesson.title+' '+(result?.error??''));
    }
    if(!gate.solved)throw Error('チュートリアルを完了できません: '+lesson.title);
    return problem;
  });
}
export function tutorialStep(gate){
  const signature=stateSignature(gate.edit?.snapshot.cards??gate.cards);
  const index=gate.problem.guide?.findIndex(step=>step.before===signature)??-1;
  if(index<0)return null;
  const step=gate.problem.guide[index];
  if(gate.edit?.k&&step.action.type!=='scale')return null;
  return {...step,index};
}
export function tutorialCue(gate,ui={}){
  const guide=tutorialStep(gate);
  if(!guide)return null;
  const action=guide.action;
  if(action.type==='transform'){
    if(action.action==='swap')return {type:'action',card:action.card,action:'swap'};
    const ids=idsAt(gate.cards[action.card],action.paths);
    const picked=ui.selection?.card===action.card?ui.selection.ids:[];
    if(ids.length===picked.length&&ids.every(id=>picked.includes(id)))return {type:'action',action:action.action};
    if(ids.length===1&&picked.length===1){
      const hierarchy=new Selection(blockIndex(gate.cards[action.card]));
      if(hierarchy.isAncestor(ids[0],picked[0]))return {type:'action',action:'enlarge'};
    }
    return {type:'blocks',card:action.card,ids};
  }
  if(action.type==='scale'){
    if(ui.whole!==action.card||!gate.edit)return {type:'header',card:action.card};
    const k=gate.edit.k;
    return {type:'action',action:k===action.k?'scale-done':k<action.k?'scale-plus':'scale-minus'};
  }
  if(action.type==='combine')return {type:'header',card:ui.whole===action.source?action.target:action.source};
  if(action.type==='substitute'){
    const key=gate.keys[action.variable];
    const chosen=ui.keySource===action.variable||(key&&ui.whole===key.card);
    return chosen?{type:'variable',card:action.target,variable:action.variable}:{type:'key',variable:action.variable};
  }
  return null;
}
