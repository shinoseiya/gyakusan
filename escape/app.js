import { blockIndex, Selection } from '../src/selection.js';
import { formulaHTML, paintSelection, escapeHTML as esc } from '../src/render.js';
import { formatEquation, format, variableOf } from '../src/ast.js';
import { capture, animate } from '../src/animation.js';
import { randomSeed } from '../src/problems.js';
import { formatTime } from '../src/session.js';
import { makeEscapeCourse, makeEscapePractice, labels, courseTypes, area, areaNames, fixedSeed } from './course.js';
import { EscapeRun, records, saveEscape } from './run.js';
import { definition, row, isZero } from './algebra.js';
import { rules } from './gate.js';
import { sceneHTML, image, preload, sound } from './scene.js';
import { makeTutorialCourse, tutorialStep, tutorialCue } from './tutorial.js';

const root=document.querySelector('#escapeApp'), dialog=document.querySelector('#choiceDialog');
function isLegacyLaunch(hash){
  const params=new URLSearchParams(hash.slice(1));
  return ['bbs','session_id','ticket'].some(key=>params.has(key));
}
const previousBbsLaunch=isLegacyLaunch(location.hash);
if(previousBbsLaunch)window.history.replaceState(window.history.state,'',location.pathname+location.search);
let config={mode:'escape',level:'medium',time:'normal',seedMode:'fixed',type:'sumdiff',audio:true,volume:.5,profile:'standard'};
try{
  const stored=JSON.parse(localStorage.getItem('equation-escape.settings.v1')||'null');
  const allowed={mode:['escape','attack','practice'],level:['easy','medium','hard'],
    time:['easy','normal','hard'],seedMode:['fixed','random','replay'],type:courseTypes,
    audio:[true,false],volume:[.25,.5,1],profile:['standard','slow']};
  for(const [name,values] of Object.entries(allowed))if(values.includes(stored?.[name]))config[name]=stored[name];
}catch{}
let run=null, screen='home', selection=null, whole=null, keySource=null, busy=false, frame=0, outcomeTimer=0;
let menu=null, lastSeed=records()[0]?.seed??null, warning=0, drag=null, suppressClick=0, hold=null;
const modeLabels={escape:'脱出チャレンジ',attack:'20門タイムアタック',practice:'練習'};
const levels={easy:'初級',medium:'中級',hard:'上級'};
const letter=i=>String.fromCharCode(65+i);
const b=(label,action,cls='',extra='')=>`<button type="button" class="${cls}" data-action="${action}" ${extra}>${label}</button>`;
const opts=(obj,value)=>Object.entries(obj).map(([k,v])=>`<option value="${esc(k)}"${k===String(value)?' selected':''}>${esc(v)}</option>`).join('');
const playSound=kind=>sound(kind,config.audio,config.volume);
const persist=()=>{try{localStorage.setItem('equation-escape.settings.v1',JSON.stringify(config));}catch{}};
const active=()=>screen==='game'&&run?.phase==='active'&&!busy;
const currentGate=()=>run?.gate;
const isTutorial=()=>run?.config.mode==='tutorial';
const selectOptions=(label,name,values)=>`<label class="field"><span>${label}</span><select name="${name}">${opts(values,config[name])}</select></label>`;
function home(){
  cancelAnimationFrame(frame);clearTimeout(outcomeTimer);stopHold();
  screen='home';run=null;selection=whole=keySource=null;busy=false;
  root.innerHTML=`<div class="landing">
    <header class="landing-header">${b('操作チュートリアル','tutorial','tutorial-entry')}${b(config.audio?'音声 ON':'音声 OFF','audio','quiet')}</header>
    <section class="hero-scene"><img src="${image('bg_corridor')}" alt="地下施設への入口">
      <div class="hero-content"><p class="kicker">地下研究施設・緊急脱出</p><h1>EQUATION<br><em>ESCAPE</em></h1><p>数式迷宮からの脱出</p><div class="hero-rule">20の門を、数式変形で開錠せよ。</div></div>
    </section>
    <section class="setup">
      ${previousBbsLaunch?'<p class="standalone-note" role="status">現在、なかまひろばとの連携は停止中です。ゲーム内でのプレイ記録は端末に保存されます。</p>':''}
      <div class="mode-tabs">${Object.entries(modeLabels).map(([k,v])=>b(v,'mode','mode '+(config.mode===k?'chosen':''),`data-value="${k}" aria-pressed="${config.mode===k}"`)).join('')}</div>
      <div class="settings">
        ${selectOptions('数学難度','level',levels)}
        ${config.mode==='escape'?selectOptions('制限時間','time',{easy:'EASY 5分',normal:'NORMAL 4分',hard:'HARD 3分'}):''}
        ${config.mode==='practice'?selectOptions('扉タイプ','type',Object.fromEntries(courseTypes.map(k=>[k,labels[k]]))):selectOptions('コース','seedMode',{fixed:'固定シード',random:'新しいシード',...(lastSeed?{replay:'前回のシード'}:{})})}
        ${selectOptions('音量','volume',{'0.25':'小','0.5':'中','1':'大'})}
      </div>
      ${b(config.mode==='practice'?'練習を開始':'施設に侵入する','start','primary launch')}
      <div class="landing-links">${b('プレイ履歴','history','quiet')}${b('操作ガイド','help','quiet')}</div>
      <details class="advanced-settings"><summary>演出の設定</summary>${selectOptions('変形・開扉速度','profile',{standard:'標準',slow:'ゆっくり'})}</details>
    </section></div>`;
}
function start(){
  if(run&&screen==='game')return;
  const seed=config.seedMode==='fixed'?fixedSeed:config.seedMode==='replay'&&lastSeed?lastSeed:randomSeed();
  lastSeed=seed;
  const problems=config.mode==='practice'?[makeEscapePractice(config.type,config.level,seed)]:makeEscapeCourse(config.level,seed);
  run=new EscapeRun(problems,{mode:config.mode,level:config.level,time:config.time,seed,type:config.type,profile:config.profile});
  warning=0;screen='game';selection=whole=keySource=null;busy=false;
  if(config.mode==='practice')run.start();
  playSound('start');renderGame();tick();
}
function gameNumber(){return currentGate().problem.number;}
function sceneNumber(){return currentGate().problem.scene??gameNumber();}
function startTutorial(){
  if(screen==='game')return;
  stopHold();
  run=new EscapeRun(makeTutorialCourse(),{mode:'tutorial',level:'easy',time:'easy',seed:'tutorial-v1',profile:config.profile});
  screen='game';selection=whole=keySource=null;busy=false;warning=0;
  run.start();playSound('start');renderGame();tick();
}
function displayTime(){
  if(run.phase==='countdown')return Math.ceil(Math.max(0,run.countdownAt-run.now())/1000);
  return formatTime(run.config.mode==='escape'?run.remaining():run.elapsed());
}
function renderGame(){
  const gate=currentGate(),number=gameNumber(),practice=run.config.mode==='practice',tutorial=isTutorial();
  root.innerHTML=`<div class="game-shell ${tutorial?'tutorial':''}">
    <header class="hud"><div><span class="hud-label">${tutorial?'時間制限なし':run.config.mode==='escape'?'残り時間':'経過時間'}</span>${tutorial?'<strong>学習中</strong>':`<strong id="timer">${displayTime()}</strong>`}</div>
      <div class="hud-gate"><span class="hud-label">${tutorial?'操作チュートリアル':practice?'練習':'認証ゲート'}</span><strong>${tutorial?'LESSON '+number+'/'+run.problems.length:'GATE '+String(number).padStart(2,'0')+(practice?'':'/20')}</strong></div>
      <div class="hud-actions">${b(config.audio?'音 ON':'音 OFF','audio','quiet')}${b('中断','leave','quiet')}</div>
      <div class="progress" style="--progress-count:${tutorial?run.problems.length:20}" aria-label="${tutorial?'レッスンの進捗':'20門の進捗'}">${Array.from({length:tutorial?run.problems.length:20},(_,i)=>`<i class="${i<run.progress()?'done':i===run.index?'current':''}"></i>`).join('')}</div>
    </header>
    <section class="scene-zone ${gate.multi?'dual':''}"><div class="scene-caption"><span>${areaNames[area(sceneNumber())]}</span><span>${gate.multi?'二重ロック':'単一ロック'}</span></div>
    <div id="sceneBox">${sceneHTML(sceneNumber(),gate.keys,gate.multi)}</div>
    ${run.phase==='countdown'?'<div id="countdown" class="countdown"></div>':''}</section>
    ${tutorial?`<section class="tutorial-guide"><div class="tutorial-guide-top"><strong id="tutorialProgress">次の操作</strong>${b('このレッスンをやり直す','tutorial-reset','quiet')}</div><p id="tutorialText" aria-live="polite"></p></section>`:''}
    <section class="panel"><div class="panel-heading"><h2>${esc(gate.problem.label)}</h2><span id="authState">認証待機</span></div>
      <div id="selectionInfo" class="selection-info">ブロックを選択</div>
      <div id="notice" aria-live="polite" class="notice"></div><div id="cards"></div><div id="keys" class="keys"></div>
    </section>
    <footer class="control-panel">
      <div id="scalePanel" class="stepper" hidden>${b('−','scale-minus','step')}<strong id="factor">×1</strong>${b('＋','scale-plus','step')}${b('倍率確定','scale-done','quiet')}</div>
      <div class="assist">${b('範囲縮小','shrink')}${b('範囲拡張','enlarge')}${b('選択解除','clear')}${b('一手戻す','undo')}</div>
      <div class="operators">${b('左に移項','left','op blue')}${b('右に移項','right','op blue')}${b('カッコの分解','expand','op amber')}${b('カッコにまとめる','gather','op amber')}</div>
    </footer></div>`;
  renderCards();updateControls();preload(sceneNumber());
  if(practice)notice(gate.multi?'カード全体を選択すると倍率・合成。左辺が単独変数なら代入できます。':'最上位の項や因数を選び、□を一つだけ残しましょう。');
}
function renderCards(){
  const gate=currentGate();
  const cards=root.querySelector('#cards');if(!cards)return;
  const old=Array.from(cards.querySelectorAll('.formula-scroll'),el=>el.scrollLeft);
  cards.innerHTML=gate.cards.map((eq,i)=>`<article class="equation-card ${whole===i?'whole':''}" data-card="${i}">
    <div class="card-top">${b(gate.multi?'条件式 '+letter(i):'条件式','card','card-handle',`data-card-index="${i}" aria-pressed="${whole===i}"`)}
    <div class="side-options">${b('左辺','side','side-btn','data-side="left"')}${b('右辺','side','side-btn','data-side="right"')}</div></div>
    <div class="formula-scroll">${formulaHTML(eq,'formula-'+i)}</div>
  </article>`).join('');
  cards.querySelectorAll('.formula-scroll').forEach((el,i)=>{el.scrollLeft=old[i]??0;});
  if(selection)paintSelection(cards.querySelector(`[data-card="${selection.card}"]`),selection.value);
  root.querySelector('#keys').innerHTML=Object.entries(gate.keys).map(([v,key])=>`<button type="button" data-action="key" data-variable="${v}" class="key ${keySource===v?'chosen':''}" aria-label="${esc(formatEquation(key.eq))} のキー"><span>${v==='x'?'□':'△'} 認証キー</span><strong>${esc(format(key.expr))}</strong></button>`).join('');
  root.querySelector('#sceneBox').innerHTML=sceneHTML(sceneNumber(),gate.keys,gate.multi);
  root.querySelector('#authState').textContent=gate.solved?'認証完了':Object.keys(gate.keys).length?'1 / 2 認証':'認証待機';
}
function updateControls(){
  const gate=currentGate();if(!gate||!root.querySelector('#scalePanel'))return;
  const edit=gate.edit;
  root.querySelector('.game-shell')?.classList.toggle('scaling',Boolean(edit));
  root.querySelector('#scalePanel').hidden=!edit;
  if(edit){
    const k=edit.k;
    root.querySelector('#factor').textContent=k<0?'÷'+(1-k):'×'+(k+1);
    root.querySelector('[data-action="scale-minus"]').disabled=k===-rules.scaleLimit;
    root.querySelector('[data-action="scale-plus"]').disabled=k===rules.scaleLimit;
  }
  const labels=selection?.value.ids.map(id=>selection.value.index.get(id).label)??[];
  root.querySelector('#selectionInfo').textContent=keySource?'キーを代入する未知数を選択':whole!==null?'条件式 '+letter(whole)+' を選択中':labels.length?'選択中　'+labels.join('、'):'ブロックを選択';
  updateTutorial();
}
function updateTutorial(){
  if(!isTutorial())return;
  const gate=currentGate(),label=root.querySelector('#tutorialProgress'),text=root.querySelector('#tutorialText');
  if(!label||!text)return;
  root.querySelectorAll('.tutorial-target').forEach(el=>el.classList.remove('tutorial-target'));
  if(run.phase!=='active'){
    label.textContent='レッスン完了';text.textContent='認証できました。次のレッスンへ進みます。';return;
  }
  const guide=tutorialStep(gate);
  if(!guide){
    label.textContent='自由に変形中';text.textContent=gate.problem.explanation+' 迷ったら、一手戻すかレッスンをやり直してください。';return;
  }
  label.textContent=`操作 ${guide.index+1} / ${gate.problem.guide.length}`;
  if(text.textContent!==guide.text)text.textContent=guide.text;
  const cue=tutorialCue(gate,{selection:selection?{card:selection.card,ids:selection.value.ids}:null,whole,keySource});
  if(!cue)return;
  const mark=selector=>root.querySelectorAll(selector).forEach(el=>el.classList.add('tutorial-target'));
  const card=cue.card===undefined?'':`[data-card="${cue.card}"] `;
  if(cue.type==='action')mark(card+`[data-action="${cue.action}"]`);
  else if(cue.type==='header')mark(card+'[data-action="card"]');
  else if(cue.type==='blocks')cue.ids.forEach(id=>mark(card+`[data-block="${id}"]`));
  else if(cue.type==='variable')mark(card+`.token.variable-${cue.variable}`);
  else if(cue.type==='key')mark(`[data-action="key"][data-variable="${cue.variable}"]`);
}
function notice(message,error=false){
  const el=root.querySelector('#notice');if(!el)return;
  el.textContent=message;el.classList.toggle('error',error);
}
function showError(result){
  notice(run.config.mode==='practice'||isTutorial()?result.error:result.prompt?result.error:'その変形はできません。',!result.prompt);
  if(!result.prompt){playSound('error');root.querySelectorAll('.block.selected,.equation-card.whole').forEach(el=>{el.classList.add('wrong');setTimeout(()=>el.classList.remove('wrong'),250);});}
}
function clearSelection(){selection=whole=keySource=null;}
function scrollSelection(){
  if(!selection?.value.ids.length)return;
  const card=root.querySelector(`[data-card="${selection.card}"]`);
  const scroll=card.querySelector('.formula-scroll');
  const id=selection.value.ids.at(-1);
  const block=card.querySelector(`[data-block="${id}"]`);
  if(!block)return;
  const box=block.getBoundingClientRect(),bounds=scroll.getBoundingClientRect();
  if(box.left<bounds.left)scroll.scrollLeft+=box.left-bounds.left;
  else if(box.right>bounds.right&&box.width<=bounds.width)scroll.scrollLeft+=box.right-bounds.right;
}
function syncAfter(){
  if(run.phase==='failed'){finish();return;}
  if(run.phase==='opening'||run.phase==='success'){
    clearSelection();renderCards();updateControls();
    const scene=root.querySelector('.scene');
    scene?.style.setProperty('--opening-time',run.profile.doorMs+'ms');
    scene?.classList.add('opening');
    root.querySelector('#authState').textContent='認証成功';
    notice('✓ ロック解除');playSound(run.phase==='success'?'success':'open');
    if(run.phase==='success'){cancelAnimationFrame(frame);outcomeTimer=setTimeout(finish,run.profile.doorMs);}
  }
}
function tick(){
  if(screen!=='game')return;
  const changed=run.check();
  if(run.phase==='failed'){finish();return;}
  if(changed){clearSelection();busy=false;renderGame();}
  const timer=root.querySelector('#timer');if(timer)timer.textContent=displayTime();
  const counter=root.querySelector('#countdown');if(counter)counter.textContent=displayTime();
  if(run.config.mode==='escape'&&run.phase!=='countdown'){
    const left=run.remaining();
    const next=left<=10000?3:left<=30000?2:left<=run.duration/2?1:0;
    root.querySelector('.game-shell')?.setAttribute('data-alert',String(next));
    if(next>warning){warning=next;playSound('warning');}
  }
  if(run.phase!=='success')frame=requestAnimationFrame(tick);
}
function commitSelection(){
  run.operate(g=>g.commitScale());
  if(run.phase!=='active')syncAfter();
}
function selectBlock(card,id){
  const gate=currentGate();
  if((whole!==null&&whole!==card)||keySource){
    const source=keySource??whole;
    const def=typeof source==='string'?gate.keys[source]:definition(gate.cards[source]);
    const node=blockIndex(gate.cards[card]).get(id)?.node;
    if(def&&node?.kind==='unknown'){
      openSubstitution(source,card,variableOf(node));return;
    }
  }
  commitSelection();if(run.phase!=='active')return;
  whole=keySource=null;
  if(selection?.card!==card)selection={card,value:new Selection(blockIndex(gate.cards[card]))};
  if(selection.value.toggle(id))gate.select();
  for(const item of root.querySelectorAll('.equation-card')){
    if(Number(item.dataset.card)!==card){
      item.querySelectorAll('.selected').forEach(el=>el.classList.remove('selected'));
      item.querySelectorAll('[aria-pressed="true"]').forEach(el=>el.setAttribute('aria-pressed','false'));
    }
  }
  paintSelection(root.querySelector(`[data-card="${card}"]`),selection.value);
  root.querySelectorAll('.equation-card.whole,.key.chosen').forEach(el=>el.classList.remove('whole','chosen'));
  updateControls();scrollSelection();notice('');
}
function chooseCard(card){
  const gate=currentGate();
  if(!gate.multi){
    selection=keySource=null;
    whole=whole===card?null:card;
    gate.select();renderCards();updateControls();return;
  }
  if(whole===card){commitSelection();clearSelection();renderCards();updateControls();return;}
  if(whole!==null&&whole!==card){openCombine(whole,card);return;}
  commitSelection();if(run.phase!=='active')return;
  selection=keySource=null;whole=card;
  run.operate(g=>{g.select();return g.beginScale(card);});renderCards();updateControls();
}
function changeScale(delta){
  if(!active())return;
  const result=run.operate(g=>g.step(delta));
  if(result?.error){showError(result);return;}
  renderCards();updateControls();
  const card=root.querySelector(`[data-card="${whole}"] .formula`);
  if(card&&!matchMedia('(prefers-reduced-motion: reduce)').matches)card.animate([{opacity:.55,transform:'scale(.97)'},{opacity:1,transform:'scale(1)'}],{duration:160});
  playSound('tap');
}
function showDialog(title,body,choices){
  menu=choices;
  dialog.innerHTML=`<h2 id="choiceTitle">${esc(title)}</h2><p>${esc(body)}</p><div class="dialog-actions">${choices.map((c,i)=>b(esc(c.label),'dialog-choice',c.primary?'primary':'quiet',`data-value="${i}"`)).join('')}${b('キャンセル','dialog-cancel','quiet')}</div>`;
  if(!dialog.open)dialog.showModal();
}
function openCombine(source,target){
  commitSelection();if(run.phase!=='active')return;
  currentGate().select();
  showDialog('条件式を合成',letter(target)+' を置き換え、'+letter(source)+' は保持します。',[
    {label:'足す　'+letter(target)+'＋'+letter(source),fn:()=>cardAction('combine',source,target,'+')},
    {label:'引く　'+letter(target)+'−'+letter(source),fn:()=>cardAction('combine',source,target,'-')}]);
  const expected=isTutorial()?tutorialStep(currentGate())?.action:null;
  if(expected?.type==='combine'&&source===expected.source&&target===expected.target){
    dialog.querySelector(`[data-value="${expected.op==='+'?0:1}"]`)?.classList.add('tutorial-target');
  }
}
function openSubstitution(source,target,variable){
  commitSelection();if(run.phase!=='active')return;
  currentGate().select();
  showDialog('代入', (variable==='x'?'□':'△')+' のすべての出現を置き換えます。',[
    {label:'代入する',primary:true,fn:()=>cardAction('substitute',source,target,variable)}]);
}
function cardAction(action,source,target,value){
  const targetEl=root.querySelector(`[data-card="${target}"]`);
  const srcEl=typeof source==='string'?root.querySelector(`[data-variable="${source}"]`):root.querySelector(`[data-card="${source}"]`);
  const sourceRect=srcEl?.getBoundingClientRect(),targetRect=targetEl?.getBoundingClientRect();
  const text=srcEl?.querySelector('.formula')?.textContent??srcEl?.textContent;
  const coefficients=action==='combine'?row(currentGate().cards[target]):null;
  const tokens=action==='combine'?[...targetEl.querySelectorAll('.token.variable-x,.token.variable-y')].map(el=>({
    text:el.textContent,variable:el.classList.contains('variable-y')?1:0,rect:el.getBoundingClientRect()
  })):[];
  const result=run.operate(g=>action==='combine'?g.combine(source,target,value):g.substitute(source,target,value));
  if(!result)return;
  if(result.error){showError(result);return;}
  clearSelection();renderCards();updateControls();
  if(sourceRect&&targetRect&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const ghost=document.createElement('div');ghost.className='card-ghost';ghost.textContent=text;
    Object.assign(ghost.style,{left:sourceRect.left+'px',top:sourceRect.top+'px',width:sourceRect.width+'px'});
    document.body.append(ghost);
    ghost.animate([{transform:'translate(0,0)',opacity:.8},{transform:`translate(${targetRect.left-sourceRect.left}px,${targetRect.top-sourceRect.top}px)`,opacity:0}],{duration:run.profile.transformMs}).finished.catch(()=>{}).finally(()=>ghost.remove());
    if(coefficients){
      const next=row(currentGate().cards[target]);
      for(const token of tokens.filter(t=>!isZero(coefficients[t.variable])&&isZero(next[t.variable]))){
        const cancel=document.createElement('span');
        cancel.className='cancel-token';cancel.textContent=token.text;
        Object.assign(cancel.style,{left:token.rect.left+'px',top:token.rect.top+'px',width:token.rect.width+'px',height:token.rect.height+'px'});
        document.body.append(cancel);
        cancel.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.15) rotate(-12deg)'}],{duration:run.profile.transformMs}).finished.catch(()=>{}).finally(()=>cancel.remove());
      }
    }
  }
  playSound('tap');syncAfter();
}
async function apply(action,card=selection?.card,ids=selection?.value.ids??[],destination){
  if(!active())return;
  commitSelection();if(run.phase!=='active')return;
  if(card===undefined){showError({error:'ブロックを選んでください。',prompt:true});return;}
  const before=capture(root.querySelector(`[data-card="${card}"]`));
  const result=run.operate(g=>g.transform(card,action,ids,destination));
  if(!result)return;
  if(result.choices){
    showDialog('まとめ方を選択','どちらのまとめ方も使用できます。',result.choices.map(c=>({label:c.label,fn:()=>apply(c.action,card,ids)})));return;
  }
  if(result.error){showError(result);return;}
  clearSelection();renderCards();updateControls();notice('');
  const complete=run.phase==='opening'||run.phase==='success';
  if(complete)syncAfter();
  if(run.phase==='failed'){finish();return;}
  busy=true;playSound('tap');
  const session=run;
  if(result.animation)await animate(root.querySelector(`[data-card="${card}"]`),before,result.animation,run.profile.transformMs).catch(()=>{});
  if(session!==run||screen!=='game')return;
  busy=false;
}
function sumStats(record,key){return record.questions.reduce((s,q)=>s+(q[key]??0),0)+(record.partial?.[key]??0);}
function resultHTML(record,info){
  const success=record.outcome==='success',practice=record.mode==='practice';
  const groups=new Map();
  record.questions.forEach(q=>{if(!groups.has(q.type))groups.set(q.type,[]);groups.get(q.type).push(q.ms);});
  const stat=(label,value)=>`<div><small>${label}</small><strong>${value}</strong></div>`;
  return `<section class="result-page ${success?'success':'failure'}">
    <div class="result-art"><img src="${image(success?'bg_escape':'bg_final')}" alt=""><div><span class="kicker">${practice?'TRAINING':success?'ESCAPED':'SESSION ENDED'}</span><h1>${practice&&success?'認証完了':success?'脱出成功':record.outcome==='failed'?'脱出失敗':'ミッション中断'}</h1><p>${record.reached} / ${practice?1:20} 門を突破</p></div></div>
    <div class="report"><div class="report-clock">${formatTime(record.ms)}</div>
    ${!practice&&Number.isFinite(info?.best)?`<p>自己ベスト ${formatTime(info.best)}${success&&Number.isFinite(info.previous)?'　前回差 '+((record.ms-info.previous)/1000).toFixed(2)+'秒':''}</p>`:''}
    <div class="stats">${stat('変形手数',sumStats(record,'steps'))}${stat('選択回数',sumStats(record,'selections'))}${stat('ミス',sumStats(record,'mistakes'))}${stat('一手戻す',sumStats(record,'undos'))}${stat('倍率調整',sumStats(record,'multipliers'))}${stat('カード合成',sumStats(record,'combinations'))}${stat('代入',sumStats(record,'substitutions'))}</div>
    ${info?.stored===false?'<p>端末に記録を保存できませんでした。</p>':''}
    <div class="result-buttons">${b('同じコースで再挑戦','replay','primary')}${b('新しいコース','new-seed','quiet')}${b('タイトル','home','quiet')}</div>
    <details><summary>門ごとの記録</summary>${record.questions.map(q=>`<div class="record-row"><span>${q.number}　${esc(labels[q.type])}</span><strong>${formatTime(q.ms)}・${q.steps}手 / 参考${q.reference}手</strong></div>`).join('')}${record.partial?'<p>未突破の門の操作も集計しました。</p>':''}</details>
    <details><summary>タイプ別の成績</summary>${Array.from(groups,([type,values])=>{const sorted=[...values].sort((a,b)=>a-b);const median=(sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;return `<div class="record-row"><span>${esc(labels[type])}</span><span>平均 ${formatTime(values.reduce((a,b)=>a+b,0)/values.length)}　中央値 ${formatTime(median)}</span></div>`;}).join('')}</details>
    <p class="seed">SEED ${esc(record.seed)}</p></div></section>`;
}
function finish(){
  if(screen!=='game')return;
  cancelAnimationFrame(frame);clearTimeout(outcomeTimer);stopHold();dialog.close();
  const record=run.record();
  if(isTutorial()){
    const success=record.outcome==='success',total=run.problems.length;run=null;screen='result';
    root.innerHTML=`<section class="result-page ${success?'success':'failure'}"><div class="result-art"><img src="${image(success?'bg_escape':'bg_corridor')}" alt=""><div><span class="kicker">TUTORIAL</span><h1>${success?'チュートリアル完了':'レッスン終了'}</h1><p>${record.reached} / ${total} レッスン</p></div></div><div class="report"><p>${success?total+'つの操作レッスンを完了しました。本編で20門の脱出に挑戦できます。':'チュートリアルは何度でもやり直せます。'}</p><div class="result-buttons">${b('本編のモード選択へ','home','primary')}${b('チュートリアルをもう一度','tutorial','quiet')}</div></div></section>`;return;
  }
  const info=saveEscape(record);
  if(record.outcome==='failed')playSound('fail');
  lastSeed=record.seed;screen='result';root.innerHTML=resultHTML(record,info);run=null;
}
function history(){
  screen='history';root.innerHTML=`<section class="history-page"><h1>プレイ履歴</h1>${records().map((r,i)=>`<button class="history-row" data-action="record" data-value="${i}"><span>${esc(modeLabels[r.mode]??r.mode)}　${esc(levels[r.level]??r.level)}　${r.reached}門</span><strong>${formatTime(r.ms)}</strong></button>`).join('')||'<p>まだ記録がありません。</p>'}${b('タイトルに戻る','home','primary')}</section>`;
}
function stopHold(){if(hold){clearTimeout(hold.timeout);clearInterval(hold.interval);if(hold.repeated)suppressClick=performance.now()+300;hold=null;}}
root.addEventListener('change',event=>{
  const {name,value}=event.target;
  if(!['level','mode','time','seedMode','type','volume','profile'].includes(name))return;
  config[name]=name==='volume'?Number(value):value;persist();
});
document.addEventListener('click',event=>{
  const target=event.target.closest('button');if(!target||target.disabled)return;
  if(performance.now()<suppressClick&&(target.dataset.action?.startsWith('scale')||target.dataset.action==='card'||target.dataset.action==='key'))return;
  const {action,value,pick}=target.dataset;
  if(action==='dialog-cancel'){dialog.close();menu=null;return;}
  if(action==='dialog-choice'){const choice=menu?.[Number(value)];dialog.close();menu=null;choice?.fn();return;}
  if(action==='home'){home();return;}
  if(action==='tutorial'){startTutorial();return;}
  if(action==='tutorial-reset'&&active()&&isTutorial()){
    run.restartLesson();clearSelection();renderGame();notice('レッスンを最初からやり直します。');return;
  }
  if(action==='mode'){config.mode=value;persist();home();return;}
  if(action==='audio'){config.audio=!config.audio;persist();target.textContent=(screen==='game'?'音 ':'音声 ')+(config.audio?'ON':'OFF');return;}
  if(action==='start'){start();return;}
  if(action==='history'){history();return;}
  if(action==='record'){const record=records()[Number(value)];if(record){lastSeed=record.seed;
    for(const name of ['mode','level','time','type','profile'])if(record[name]!==undefined)config[name]=record[name];
    screen='result';root.innerHTML=resultHTML(record,{});}return;}
  if(action==='replay'||action==='new-seed'){config.seedMode=action==='replay'?'replay':'random';start();return;}
  if(action==='help'){showDialog('操作ガイド','□・△、項、因数をタップ。移項・分解・まとめで左辺を未知数だけにします。二条件ではカード見出しを選ぶと倍率を変更でき、別カードに重ねて合成できます。完成キーまたは左辺が未知数だけの条件式を、別カードの対応する未知数に代入できます。',[{label:'閉じる',fn:()=>{}}]);return;}
  if(action==='leave'){showDialog(isTutorial()?'レッスンを終了':'ミッションを中断',isTutorial()?'チュートリアルはタイトルから何度でもやり直せます。':'到達した門までの成績を保存します。',[{label:'中断する',fn:()=>{run.abort();finish();}}]);return;}
  if(!active())return;
  const card=Number(target.closest('[data-card]')?.dataset.card);
  if(pick){selectBlock(card,pick);return;}
  if(action==='card'){chooseCard(card);return;}
  if(action==='key'){commitSelection();clearSelection();keySource=target.dataset.variable;currentGate().select();renderCards();updateControls();return;}
  if(action==='side'){selectBlock(card,target.dataset.side);return;}
  if(action==='scale-minus'||action==='scale-plus'){changeScale(action==='scale-minus'?-1:1);return;}
  if(action==='scale-done'||action==='clear'){commitSelection();clearSelection();renderCards();updateControls();return;}
  if(action==='undo'){run.operate(g=>g.undo());clearSelection();renderCards();updateControls();notice('一手戻しました。');return;}
  if(action==='shrink'||action==='enlarge'){if(selection?.value[action==='shrink'?'shrink':'expand']()){currentGate().select();renderCards();updateControls();scrollSelection();}return;}
  if(action==='swap'){void apply('swap',card,[]);return;}
  if(['left','right','expand','gather'].includes(action))void apply(action);
});
root.addEventListener('pointerdown',event=>{
  if(!active()||!event.isPrimary||event.button!==0)return;
  const target=event.target.closest('button');if(!target)return;
  if(target.dataset.action?.startsWith('scale-')&&target.dataset.action!=='scale-done'){
    hold={repeated:false,timeout:setTimeout(()=>{if(!hold)return;hold.repeated=true;const d=target.dataset.action==='scale-plus'?1:-1;changeScale(d);hold.interval=setInterval(()=>changeScale(d),130);},350)};return;
  }
  if(!currentGate().multi||!['card','key'].includes(target.dataset.action))return;
  drag={button:target,pointer:event.pointerId,x:event.clientX,y:event.clientY,source:target.dataset.action==='key'?target.dataset.variable:Number(target.closest('[data-card]').dataset.card),moved:false};
  target.setPointerCapture(event.pointerId);
});
root.addEventListener('pointermove',event=>{
  if(!drag||drag.pointer!==event.pointerId)return;
  if(!drag.moved&&Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>12){
    drag.moved=true;
    commitSelection();
    if(run.phase!=='active'){drag=null;return;}
    currentGate().select();
    updateControls();
  }
  if(!drag.moved)return;
  root.querySelectorAll('.drop-target').forEach(el=>el.classList.remove('drop-target'));
  const hit=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-card]');
  if(hit&&Number(hit.dataset.card)!==drag.source)hit.classList.add('drop-target');
});
function endPointer(event){
  stopHold();
  if(!drag||drag.pointer!==event.pointerId)return;
  const d=drag;drag=null;
  root.querySelectorAll('.drop-target').forEach(el=>el.classList.remove('drop-target'));
  if(!d.moved||event.type==='pointercancel')return;
  suppressClick=performance.now()+350;
  const hit=document.elementFromPoint(event.clientX,event.clientY);
  const card=hit?.closest('[data-card]');if(!card)return;
  const target=Number(card.dataset.card);
  if(target===d.source)return;
  const token=hit.closest('[data-pick]');
  if(token){
    const node=blockIndex(currentGate().cards[target]).get(token.dataset.pick)?.node;
    if(node?.kind==='unknown'){openSubstitution(d.source,target,variableOf(node));return;}
  }
  if(typeof d.source==='number')openCombine(d.source,target);
}
document.addEventListener('pointerup',endPointer);
document.addEventListener('pointercancel',endPointer);
window.addEventListener('blur',stopHold);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopHold();else if(screen==='game'&&run.phase!=='success'){cancelAnimationFrame(frame);tick();}});
window.addEventListener('pagehide',()=>{
  if(screen==='game'&&run){
    if(['active','opening','countdown'].includes(run.phase))run.abort();
    finish();
  }
});
window.addEventListener('hashchange',()=>{
  if(isLegacyLaunch(location.hash))location.reload();
});
home();
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
