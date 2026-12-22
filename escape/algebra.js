import { containsUnknown, copy, equation, group, materializeGroups, number, product, sum, unit, unknown, variableOf, visit, format } from '../src/ast.js';

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a,b] = [b,a%b];
  return a || 1n;
}
export function fraction(n,d=1n) {
  n=BigInt(n); d=BigInt(d);
  if (!d) throw Error('0では割れません。');
  const g=gcd(n,d)*(d<0n?-1n:1n);
  return [n/g,d/g];
}
export const zero=fraction(0), one=fraction(1);
export const plus=(a,b)=>fraction(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
export const neg=a=>fraction(-a[0],a[1]);
export const minus=(a,b)=>plus(a,neg(b));
export const times=(a,b)=>fraction(a[0]*b[0],a[1]*b[1]);
export const divide=(a,b)=>fraction(a[0]*b[1],a[1]*b[0]);
export const isZero=a=>a[0]===0n;
export const equal=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const hasVars=a=>!isZero(a[0])||!isZero(a[1]);
const constant=a=>[zero,zero,a];
const scale=(a,f)=>a.map(v=>times(v,f));
const addRows=(a,b)=>a.map((v,i)=>plus(v,b[i]));
export function linear(node) {
  if(node.kind==='number') return constant(fraction(node.value));
  if(node.kind==='unknown') return variableOf(node)==='y'?[zero,one,zero]:[one,zero,zero];
  if(node.kind==='group') return linear(node.inner);
  if(node.kind==='sum') return node.parts.reduce((a,p)=>addRows(a,scale(linear(p.node),p.op==='-'?neg(one):one)),constant(zero));
  return node.parts.reduce((a,p)=>{
    const b=linear(p.node);
    if(p.op==='/'){
      if(containsUnknown(p.node)) throw Error('二条件では未知数を除数にできません。');
      return scale(a,divide(one,b[2]));
    }
    if(hasVars(a)&&hasVars(b)) throw Error('未知数同士の積は扱えません。');
    return hasVars(b)?scale(b,a[2]):scale(a,b[2]);
  },constant(one));
}
export function row(eq) {
  return addRows(linear(eq.left),scale(linear(eq.right),neg(one)));
}
export function systemSolution(cards) {
  const [a,b]=cards.map(row);
  const det=minus(times(a[0],b[1]),times(a[1],b[0]));
  if(isZero(det)) throw Error('2つの独立した条件が必要です。');
  return [divide(minus(times(a[1],b[2]),times(a[2],b[1])),det),
    divide(minus(times(a[2],b[0]),times(a[0],b[2])),det)];
}
export const sameSolution=(a,b)=>a.every((v,i)=>equal(v,b[i]));
export const constantValue=node=>{
  if(containsUnknown(node)) throw Error('未知数が残っています。');
  return linear(node)[2];
};
const clone=node=>copy(node,[]);
function joinSum(a,b,op='+'){
  if(!a&&!b)return null;
  if(!b)return a;
  if(!a&&op==='+')return b;
  return sum([...(a?.kind==='sum'?a.parts:a?[unit(a)]:[]),unit(b.kind==='sum'?group(b):b,op)]);
}
function constantPart(node){
  if(!containsUnknown(node))return node;
  if(node.kind==='unknown')return null;
  if(node.kind==='group'){
    const inner=constantPart(node.inner);
    return inner?group(inner):null;
  }
  if(node.kind==='sum')return node.parts.reduce((a,p)=>joinSum(a,constantPart(p.node),p.op),null);
  const parts=node.parts.map(p=>unit(constantPart(p.node),p.op));
  return parts.some(p=>!p.node)?null:product(parts);
}
function safeNumber(n){
  if(n>1000000000n||n<0n)throw Error('係数が大きすぎます。');
  return number(Number(n));
}
function coefficientTerm(variable,f){
  const n=f[0]<0n?-f[0]:f[0], d=f[1];
  const factors=[unit(unknown(variable),'*')];
  if(n!==1n)factors.push(unit(safeNumber(n),'*'));
  if(d!==1n)factors.push(unit(safeNumber(d),'/'));
  return unit(product(factors),f[0]<0n?'-':'+');
}
function normalized(coeff,constantNode){
  const parts=coeff.slice(0,2).flatMap((f,i)=>isZero(f)?[]:[coefficientTerm(i?'y':'x',f)]);
  if(constantNode)parts.push(...(constantNode.kind==='sum'?constantNode.parts:[unit(constantNode)]));
  return sum(parts);
}
function scaledConstant(node,f){
  if(!node)return null;
  if(equal(f,one))return node;
  const parts=[unit(node.kind==='sum'?group(node):node,'*')];
  if(f[0]!==1n)parts.push(unit(safeNumber(f[0]),'*'));
  if(f[1]!==1n)parts.push(unit(safeNumber(f[1]),'/'));
  return product(parts);
}
export const factorFor=k=>k<0?fraction(1,1-k):fraction(k+1);
export function scaleEquation(eq,k){
  if(k===0)return eq;
  const f=factorFor(k);
  const side=node=>containsUnknown(node)?normalized(scale(linear(node),f),scaledConstant(constantPart(node),f)):scaledConstant(node,f);
  return equation(side(eq.left),side(eq.right));
}
export function combineEquations(target,source,op){
  if(!['+','-'].includes(op))throw Error('加算または減算を選んでください。');
  const s=op==='-'?neg(one):one;
  const side=(a,b)=>normalized(addRows(linear(a),scale(linear(b),s)),joinSum(constantPart(a),constantPart(clone(b)),op));
  return equation(side(target.left,source.left),side(target.right,source.right));
}
export function definition(eq){
  if(eq.left.kind!=='unknown') return null;
  const variable=variableOf(eq.left);
  let self=false;
  visit(eq.right,n=>{if(n.kind==='unknown'&&variableOf(n)===variable)self=true;});
  return self?null:{variable,expr:eq.right};
}
export function substituteEquation(target,def,expected){
  if(!def||expected&&expected!==def.variable)throw Error('対応する未知数を選んでください。');
  let replaced=0;
  function replace(node){
    if(node.kind==='unknown'&&variableOf(node)===def.variable){replaced++;return clone(def.expr);}
    if(node.kind==='group')return {...node,inner:replace(node.inner)};
    if(node.parts)return {...node,parts:node.parts.map(p=>unit(replace(p.node),p.op))};
    return node;
  }
  const left=materializeGroups(replace(target.left)),right=materializeGroups(replace(target.right));
  if(!replaced)throw Error('代入先に対応する未知数がありません。');
  return equation(left,right);
}
export function bounded(cards){
  for(const eq of cards)for(const node of [eq.left,eq.right]){
    let count=0;
    function walk(n,depth){
      if(++count>240||depth>18)throw Error('式が長くなりすぎました。一手戻すで整理してください。');
      if(n.inner)walk(n.inner,depth+1);
      n.parts?.forEach(p=>walk(p.node,depth+1));
    }
    walk(node,0);
    if(format(node).length>300)throw Error('式が長くなりすぎました。');
  }
}