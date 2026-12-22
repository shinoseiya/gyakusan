export const image=name=>'./assets/web/'+name+'.webp';
const scenes={
  corridor:{bg:'bg_corridor',rect:[27.3,14.6,45.4,72.1],fit:[124.25,103.36,-11.48,-1.71]},
  lab:{bg:'bg_lab',rect:[27.1,11.7,45.8,70.8],fit:[124.25,103.36,-11.48,-1.71]},
  reactor:{bg:'bg_reactor',rect:[27,14.6,46,68.5],fit:[124.25,103.36,-11.48,-1.71]},
  final:{bg:'bg_final',rect:[29.6,21.4,41,61.7],fit:[116.1,102.78,-7.85,-1.16],boss:true}
};
const sceneFor=n=>n<=8?scenes.corridor:n<=12?scenes.lab:n<=19?scenes.reactor:scenes.final;
export function sceneHTML(number,keys={},multi=false){
  const scene=sceneFor(number);
  const [x,y,w,h]=scene.rect;
  const [iw,ih,il,it]=scene.fit;
  const leaf=image(scene.boss?'boss_leaf':'door_leaf');
  const lock=v=>`<div class="latch ${keys[v]?'unlocked':''}"><img src="${image('lock_module')}" alt=""><span>${v==='x'?'□':'△'}</span></div>`;
  return `<div class="scene ${multi?'compact':''} ${Object.keys(keys).length?'has-key':''}" style="--portal-x:${x}%;--portal-y:${y}%;--portal-w:${w}%;--portal-h:${h}%;--leaf-w:${iw}%;--leaf-h:${ih}%;--leaf-x:${il}%;--leaf-y:${it}%">
    <img class="environment" src="${image(scene.bg)}" alt="研究施設の門">
    <div class="portal"><div class="leaf left-leaf"><img src="${leaf}" alt=""></div><div class="leaf right-leaf"><img src="${leaf}" alt=""></div>
    <div class="latches">${lock('x')}${multi?lock('y'):''}</div></div>
  </div>`;
}
export function preload(number){const next=sceneFor(number+1);if(next!==sceneFor(number)){const img=new Image();img.src=image(next.bg);}}
let context;
export function sound(kind,enabled,volume=.5){
  if(!enabled)return;
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    context??=new Audio();
    if(context.state==='suspended')void context.resume();
    const notes={tap:[420],error:[140,100],open:[285,440,680],success:[392,523,659,784],fail:[160,100,60],warning:[720,520],start:[330,440]};
    (notes[kind]??notes.tap).forEach((frequency,i)=>{
      const oscillator=context.createOscillator(),gain=context.createGain();
      oscillator.type=kind==='fail'?'triangle':'sine';
      oscillator.frequency.value=frequency;
      const t=context.currentTime+i*.105;
      gain.gain.setValueAtTime(.0001,t);
      gain.gain.exponentialRampToValueAtTime(Math.max(.0002,.07*volume),t+.018);
      gain.gain.exponentialRampToValueAtTime(.0001,t+.13);
      oscillator.connect(gain);gain.connect(context.destination);oscillator.start(t);oscillator.stop(t+.14);
    });
  }catch{}
}
