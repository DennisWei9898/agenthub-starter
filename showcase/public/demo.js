const button=document.querySelector('#send'),statusText=document.querySelector('#status');
const letter=document.querySelector('#letter');
let reverse=false;
button.addEventListener('click',()=>{
  const [from,to]=reverse?['Claude Code','Codex']:['Codex','Claude Code'];
  const dir=reverse?-1:1;
  button.disabled=true;
  button.textContent='傳送中…';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const go=(x,y)=>`translate(${dir*x}px,${y}px)`;
  if(!reduced)letter.animate([go(-126,-49),go(0,0),go(126,-49),go(126,-49),go(0,0),go(-126,-49),go(0,0)]
    .map(transform=>({transform})),{duration:3300,easing:'ease-in-out'});
  letter.setAttribute('fill',reverse?'#5E8B6A':'#D97757');
  statusText.textContent=from+' 派出 19 ＋ 23';
  setTimeout(()=>{statusText.textContent=to+' 接單計算中';},1100);
  setTimeout(()=>{letter.setAttribute('fill',reverse?'#D97757':'#5E8B6A');statusText.textContent=to+' 回傳 42';},1850);
  setTimeout(()=>{statusText.textContent=from+' 收到結果 42';button.disabled=false;button.textContent='反向試一次';reverse=!reverse;},3300);
});
