// One world, one camera. The original score follows each chapter.
import { at, beats, colorLerp, cameraPath, ease, keys, layer, lerp, pulse, roundRect, springs, withCamera } from '@mografy/runtime';
import type { Context2D as Ctx, FrameContext } from '@mografy/runtime';
const CJK_SANS='Noto Sans CJK TC', CJK_SERIF='Noto Serif CJK TC';
import { film } from './timing.js';

const BG='#FAF9F5', WARM='#F3ECE0', PAPER='#FFFDF8', ORANGE='#D97757', DEEP='#BE5C39', SOFT='#F8E6DA', INK='#26241F', GREEN='#5E8B6A';
const BODY='Arial,"'+CJK_SANS+'",sans-serif', DISPLAY='Arial,"'+CJK_SERIF+'",serif', CODE='Menlo,Monaco,monospace';
export const BEATS = beats(film.map((s,i)=>({title:'S0'+(i+1)+' '+s.title, end:s.end, stop:s.stop, handoff:i===film.length-1?0:s.handoff, note:s.note})));
export const meta = {width:1080, height:1920, duration:BEATS.duration, fps:24, tempo:{bpm:80,beatsPerBar:4}, background:BG, shots:BEATS.shots};
export const params = {};
const D=1080, CX=519, Y=960;
const SIDE={codex:273,claude:765};
const camera=cameraPath(film.flatMap((s,i)=>[
  [i?s.start+.40:s.start,540+D*i,Y,1],
  [i===5?s.end:s.end-.4,540+D*i,Y,1]
] as [number,number,number,number][]));
const stepX=keys(film.flatMap((s,i)=>[
  [i?s.start+.4:s.start,99+i*168], [i===5?s.end:s.end-.4,99+i*168]
] as [number,number][]));

function box(c:Ctx,x:number,y:number,w:number,h:number,r:number,fill:string,stroke='',line=4) {
  const path=roundRect(x,y,w,h,r);
  if(fill){c.fillStyle=fill; c.fill(path)}
  if(stroke){c.strokeStyle=stroke; c.lineWidth=line; c.stroke(path)}
}
function dot(c:Ctx,x:number,y:number,r:number,fill:string,stroke='',line=4){
  if(r<=0)return;
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=fill;c.fill();
  if(stroke){c.strokeStyle=stroke;c.lineWidth=line;c.stroke()}
}
function line(c:Ctx,points:number[],color=INK,w=6){
  c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(points[0],points[1]);
  for(let k=2;k<points.length;k+=2)c.lineTo(points[k],points[k+1]);c.stroke()
}
function txt(c:Ctx,str:string,x:number,y:number,sz:number,col=INK,weight=500,align:CanvasTextAlign='center',family=BODY,max=890){
  c.font=weight+' '+sz+'px '+family;c.textAlign=align;c.textBaseline='middle';
  const measured = c.measureText(str).width;
  if(measured>max)c.font=weight+' '+(sz*max/measured)+'px '+family;
  c.fillStyle=col;c.fillText(str,x,y)
}
function local(c:Ctx,x:number,y:number,s:number,angle:number,draw:()=>void){
  if(s<=0)return;
  c.save();c.translate(x,y);c.scale(s,s);c.rotate(angle);draw();c.restore()
}
function check(c:Ctx,x:number,y:number,s:number,fill=GREEN){
  local(c,x,y,s,0,()=>{dot(c,0,0,36,fill,INK,4);line(c,[-16,0,-5,12,18,-14],PAPER,8)})
}
function mail(c:Ctx,x:number,y:number,s:number,angle=0,fill=ORANGE){
  local(c,x,y,s,angle,()=>{
    box(c,-45,-30,90,60,9,fill,INK,5);
    line(c,[-40,24,-4,-4,40,24],INK,3.5);
    c.beginPath();c.moveTo(-41,-25);c.lineTo(0,7);c.lineTo(41,-25);c.fillStyle=PAPER;c.fill();
    line(c,[-42,-25,0,7,42,-25],INK,4.5)
  })
}
function spark(c:Ctx,x:number,y:number,s:number){
  local(c,x,y,s,0,()=>{
    c.fillStyle=ORANGE;c.beginPath();c.moveTo(0,-35);
    for(let i=0;i<4;i++){c.quadraticCurveTo(2,-2,35,0);c.rotate(Math.PI/2)}
    c.fill()
  })
}
function robot(c:Ctx,x:number,y:number,s:number,second:boolean,blink=0,tilt=0){
  const tint=second?GREEN:ORANGE;
  local(c,x,y,s,tilt,()=>{
    c.beginPath();c.ellipse(0,151,130,17,0,0,Math.PI*2);c.fillStyle=WARM;c.fill();
    for(const sign of [-1,1]){
      box(c,sign*43-29,88,58,57,17,PAPER,INK,6);
      box(c,sign*43-32,126,64,23,10,tint,INK,5);
      box(c,sign*88-18,53,36,53,17,tint,INK,5)
    }
    box(c,-73,15,146,99,35,tint,INK,6);
    dot(c,0,81,13,PAPER,INK,4);
    for(const sign of [-1,1])box(c,sign*117-19,-55,38,68,17,INK,INK);
    if(second){
      line(c,[-14,-103,-39,-139],INK,6);line(c,[14,-103,39,-139],INK,6);
      dot(c,-41,-143,13,tint,INK,5);dot(c,41,-143,13,tint,INK,5)
    }else{line(c,[0,-106,0,-145],INK,7);dot(c,0,-147,18,tint,INK,6)}
    box(c,-119,-112,238,171,second?64:40,tint,INK,7);
    box(c,-101,-99,202,141,second?58:29,PAPER);
    for(const sign of [-1,1]){
      const xx=sign*44+(second?-5:5);
      box(c,xx-11,-29-(1-blink)*19,22,8+(1-blink)*38,11,INK);
      line(c,[xx-15,7,xx+12,7],SOFT,9)
    }
    c.strokeStyle=INK;c.lineWidth=6;c.beginPath();c.arc(0,-14,15,.28,Math.PI-.28);c.stroke();
  })
}
function opening(c:Ctx,t:number) {
  const a=film[0].sub[1].start,b=film[0].sub[2].start;
  const p=at(t,.48,a+.15,ease.inOutCubic),q=at(t,b-.18,b+.82,ease.inOutCubic);
  box(c,70,490,898,688,100,WARM);
  box(c,80,478,878,688,100,PAPER,INK,5);
  const pos=lerp(SIDE.codex,SIDE.claude,p-q);
  c.save();c.setLineDash([7,18]);line(c,[SIDE.codex,708,SIDE.codex,618,SIDE.claude,618,SIDE.claude,708],DEEP,4);c.restore();
  mail(c,pos,665-45*Math.sin(Math.PI*(p-q)),1.50,-.12*Math.cos(Math.PI*(p+q)),colorLerp(ORANGE,GREEN,at(t,b-.5,b-.1,ease.inOutCubic)));
  robot(c,SIDE.codex,891,.98,false,pulse(t,.57,.10),-.05*pulse(t,.48,.34));
  robot(c,SIDE.claude,891,.98,true,pulse(t,a+.3,.10),.06*pulse(t,a+.40,.4));
  txt(c,'Codex',SIDE.codex,1091,49,INK,700);txt(c,'Claude Code',SIDE.claude,1091,48,INK,700);
  const returned=at(t,b+.51,b+.90,springs.pop);
  if(returned>0)local(c,520,873,returned,0,()=>{dot(c,0,0,72,GREEN,INK,5);txt(c,'42',0,0,72,PAPER,700)});
  else {txt(c,'19 + 23',520,859,46,DEEP,700);line(c,[430,903,598,903,576,882],DEEP,7);line(c,[598,903,576,924],DEEP,7)}
  spark(c,501,547,.76*at(t,.07,.8,springs.pop));spark(c,568,558,.40*at(t,.28,.87,springs.pop))
}
function cloud(c:Ctx,t:number){
  const sh=film[2],p=at(t,sh.sub[1].start-.32,sh.sub[1].start+.29,springs.pop);
  box(c,147,515,402,277,37,PAPER,INK,5);line(c,[151,579,545,579],INK,4);
  for(const k of [0,1,2])dot(c,189+k*35,546,10,[ORANGE,WARM,GREEN][k],INK,2);
  txt(c,'登入授權',345,686,50,INK,500);check(c,503,761,1.26*at(t,sh.sub[0].start+1.45,sh.sub[0].start+2,springs.pop));
  const arrow=at(t,sh.sub[1].start-.69,sh.sub[1].start-.15,springs.out);
  line(c,[576,653,576+arrow*119,653],DEEP,7);
  if(arrow>.94)line(c,[672,632,696,653,672,674],DEEP,7);
  local(c,818,646,p,0,()=>{
    for(let i=0;i<2;i++){
      const gap=i?0:6, color=i?SOFT:INK;
      dot(c,-37,13,60+gap,color);dot(c,8,-27,70+gap,color);dot(c,72,20,53+gap,color);
      box(c,-36-gap,-11,111+2*gap,84+gap,5,color)
    }
    mail(c,10,0,.95)
  })
}
function keysPair(c:Ctx,t:number) {
  const sh=film[3];
  [0,1].forEach(i=>{
    const x=i?SIDE.claude:SIDE.codex, u=sh.start+.42+i*.77, p=at(t,u,u+.61,springs.pop);
    local(c,x,580,.79,0,()=>{
      dot(c,0,0,147,WARM);
      local(c,0,0,p,-.67,()=>{
        box(c,-73,-21,210,41,13,INK);box(c,73,1,26,61,6,INK);box(c,110,1,26,45,6,INK);
        dot(c,-69,0,67,i?GREEN:ORANGE,INK,6);dot(c,-80,0,22,PAPER,INK,5)
      })
    });
    txt(c,i?'claude':'codex',x,737,44,INK,700,'center',CODE)
  })
}
function laptop(c:Ctx,t:number){
  const s=film[4];
  box(c,205,468,628,325,28,INK);box(c,220,485,598,295,18,PAPER);
  box(c,156,778,726,29,13,WARM,INK,6);
  [0,1].forEach(i=>{
    const x=280,y=571+i*116,p=at(t,s.sub[2].start+i*.23-.55,s.sub[2].start+i*.23-.06,springs.pop);
    txt(c,i?'claude':'codex',x,y,44,INK,700,'left',CODE);
    dot(c,552,y,13,p>.75?GREEN:WARM);
    if(p>0)txt(c,'running',590,y,43,INK,700,'left',CODE)
  })
}
function tools(c:Ctx,t:number){
  const s=film[1];
  box(c,95,483,848,388,45,WARM);
  box(c,95,467,848,388,45,PAPER,INK,5);
  ['Node.js 22+','Codex CLI','Claude Code'].forEach((value,i)=>{
    const y=537+i*123,u=s.start+.32+i*.52;
    if(i<2)line(c,[160,y+62,881,y+62],WARM,4);
    dot(c,178,y,29,WARM,INK,4);check(c,178,y,.9*at(t,u,u+.42,springs.pop));
    txt(c,value,250,y,57,INK,700,'left')
  });
  const p=at(t,s.sub[1].start-.13,s.sub[1].start+.38,springs.out);
  const q=at(t,s.sub[2].start-.39,s.sub[2].start+.15,springs.pop);
  local(c,166,965,1,0,()=>{
    box(c,-59,-46,70,52,10,SOFT,INK,5);
    box(c,-59,-24,118,73,11,ORANGE,INK,5);
    local(c,0,-12-28*p+33*q,p,-.10+.10*q,()=>{
      box(c,-37,-37,74,74,9,PAPER,INK,4);txt(c,'ZIP',0,1,31,INK,700)
    })
  });
  txt(c,'Code',285,963,48,INK,700,'left');
  const x=424+105*p;line(c,[424,962,x,962],DEEP,6);
  if(p>.9)line(c,[x-20,942,x,962,x-20,982],DEEP,6);
  txt(c,'Download ZIP',572,963,48,INK,700,'left',BODY,362)
}
function both(c:Ctx,t:number){
  const s=film[5];
  [0,1].forEach(i=>{
    const x=i?SIDE.codex:SIDE.claude, u=s.sub[i].start;
    const r=at(t,u+1.58,u+2.08,springs.pop),p=at(t,u+.31,u+.74,springs.out);
    box(c,x-207,480,414,338,46,WARM);
    box(c,x-207,465,414,338,46,PAPER,INK,5);
    txt(c,i?'Codex':'Claude Code',x,542,47,INK,700);
    if(t<u+1.58){
      txt(c,'19 + 23',x,650,64,INK,700);
      if(p>.1)txt(c,'pending',x,746,37,DEEP,700,'center',CODE)
    }else{
      local(c,x,646,r,0,()=>{txt(c,'42',0,0,115,INK,700);check(c,-114,105,.60);txt(c,'completed',30,105,35,INK,700,'center',CODE)})
    }
  })
}
function terminal(c:Ctx,t:number,i:number){
  const s=film[i], rows=s.commands, single=rows.length===1, many=rows.length===4;
  const h=single?157:many?449:320,y=single?1061:many?800:891;
  box(c,49,y+14,940,h,37,WARM);box(c,49,y,940,h,37,PAPER,INK,5);
  const header=single?0:67;
  if(!single){
    line(c,[55,y+header,984,y+header],INK,3);
    for(const k of [0,1,2])dot(c,96+k*32,y+33,10,[ORANGE,WARM,GREEN][k],INK,2);
    txt(c,'終端機',CX,y+33,34,INK)
  }
  const step=(h-header-22)/rows.length;
  const active=single?0:many?2*at(t,s.start+6.17,s.start+6.67,springs.out):at(t,s.start+2.9,s.start+3.42,springs.out);
  const markerTop=y+header+14+step*active, markerH=step*(many?2:1)-6;
  box(c,69,markerTop,900,markerH,19,SOFT);
  box(c,69,markerTop+18,8,markerH-36,4,DEEP);
  rows.forEach((value,j)=>{
    const size=many?37:i===5?48:53;
    txt(c,value,91,y+header+12+(j+.5)*step,size,INK,700,'left',CODE,856)
  })
}
function page(c:Ctx,i:number,t:number){
  const s=film[i];
  txt(c,s.tag,88,266,41,DEEP,700,'left',BODY,690);
  txt(c,'0'+(i+1)+' / 06',950,266,38,INK,500,'right',CODE);
  txt(c,s.title,CX,377,i===0?88:84,INK,700,'center',DISPLAY,886);
  [opening,tools,cloud,keysPair,laptop,both][i](c,t);
  if(i>=1)terminal(c,t,i);
  txt(c,s.note,CX,1329,46,DEEP,500,'center',BODY,898)
}
function overlay(c:Ctx,t:number){
  const pos=stepX(t);
  line(c,[99,173,939,173],WARM,8);line(c,[99,173,pos,173],ORANGE,8);
  film.forEach((_,i)=>dot(c,99+168*i,173,10,99+168*i<=pos?DEEP:WARM));
  mail(c,pos,173,.73,0,colorLerp(ORANGE,GREEN,at(t,film[5].sub[2].start-.2,film[5].sub[2].start+.28,springs.out)));
  line(c,[88,1413,950,1413],WARM,5);
  const s=film.find(s=>s.start<=t&&t<s.end);
  const cue=s?.sub.find(q=>q.start<=t&&t<q.end);
  if(!cue)return;
  const k=cue.start===0?1:at(t,cue.start,cue.start+.27,springs.out);
  const lines=cue.line.split('|');
  layer(c,'type',k,d=>{
    lines.forEach((line,j)=>txt(d,line,CX,1521+(j-(lines.length-1)/2)*80+20*(1-k),62,INK,700,'center',BODY,907));
  },{bounds:[48,1426,965,213]});
}
export function renderFrame(ctx:FrameContext,t:number){
  ctx.withCanvas(c=>{
    c.fillStyle=BG;c.fillRect(0,0,ctx.width,ctx.height);c.lineCap='round';c.lineJoin='round';
    const cam=camera(t);
    withCamera(c,cam,w=>{
      film.forEach((_,i)=>{
        if(Math.abs(540+i*D-cam.x)>D)return;
        local(w,i*D,0,1,0,()=>page(w,i,t))
      })
    });
    overlay(c,t)
  })
}
