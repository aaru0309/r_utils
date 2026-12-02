'use strict';
const $ = id => document.getElementById(id);
const icons = {
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.6 2.6 0 0 1 5 .8c0 2-2.5 2-2.5 4M12 17h.01"/>',
  folder:'<path d="M3 7V5a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v2M3 9h18l-3 10H4z"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8" r="1"/><path d="m3.5 17 5-5 3.5 3 4.5-6 4.5 5"/>',
  undo:'<path d="m9 5-5 5 5 5M4 10h10a6 6 0 0 1 6 6v2"/>',
  redo:'<path d="m15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2"/>',
  file:'<path d="M6 3h8l5 5v13H6zM14 3v6h5M9 17l2-3 2 2 1-1 2 2"/>',
  minus:'<path d="M5 12h14"/>',plus:'<path d="M5 12h14M12 5v14"/>',
  sliders:'<path d="M3 7h7m5 0h6M3 17h3m5 0h10"/><circle cx="12.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  rect:'<rect x="3" y="4" width="18" height="16" rx="1.5" stroke-dasharray="4 3"/>',
  brush:'<path d="M11 13c1-3 7-10 9-10 2 1-3 9-7 12zM11 14c-4-2-5 1-5 3 0 1-1 2-3 2 4 3 10 1 9-3"/>',
  shield:'<path d="m12 2 8 3v6c0 5-4 8-8 11-4-3-8-6-8-11V5z"/><path d="m8.5 11.5 2.5 2.5 4.5-5"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>'
};
document.querySelectorAll('[data-icon]').forEach(el => {
  el.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+icons[el.dataset.icon]+'</svg>';
});
const canvas=$('canvas'), ctx=canvas.getContext('2d'), stage=$('stage');
let source, name='', operations=[], past=[], future=[], tool='rect', draft=null, pointer=null, comparing=false, zoom=1, busy=false, ticket=0, frame=0;
const pixelCache=new Map();
function message(value){$('notice').textContent=value}
function remember(next){
  past.push(operations);
  if(past.length>100)past.shift();
  operations=next; future=[]; refresh();
}
function refresh(){
  $('undo').disabled=!past.length;
  $('redo').disabled=!future.length;
  $('save').disabled=!source || busy;
  $('compare').setAttribute('aria-checked',String(comparing));
  const last=operations.at(-1);
  if(last) $('block').value=last.block;
  rangeLabel($('block'),$('blockVal'));
  draw();
}
function rangeLabel(input,out){
  out.textContent=input.value+' px';
  input.style.setProperty('--fill',100*(input.value-input.min)/(input.max-input.min)+'%');
}
function fit(){
  if(!source)return;
  const pad=parseFloat(getComputedStyle(stage).paddingLeft)*2;
  const f=Math.min((stage.clientWidth-pad)/canvas.width,(stage.clientHeight-pad)/canvas.height)*zoom;
  $('sheet').style.width=Math.max(1,canvas.width*f)+'px'; $('sheet').style.height=Math.max(1,canvas.height*f)+'px';
  $('percent').textContent=Math.round(zoom*100)+'%';$('minus').disabled=zoom<=0.5;$('plus').disabled=zoom>=3;
}
function pixels(block){
  if(pixelCache.has(block))return pixelCache.get(block);
  const tile=document.createElement('canvas');
  tile.width=Math.ceil(canvas.width/block); tile.height=Math.ceil(canvas.height/block);
  const tc=tile.getContext('2d');tc.imageSmoothingQuality='high';tc.drawImage(source,0,0,tile.width,tile.height);
  if(pixelCache.size>=3)pixelCache.delete(pixelCache.keys().next().value);
  pixelCache.set(block,tile);return tile;
}
function paint(op){
  const path=new Path2D(), pts=op.points, first=pts[0], last=pts.at(-1);
  if(op.tool==='rect')path.rect(first.x,first.y,last.x-first.x,last.y-first.y);
  else{
    const r=op.width/2;
    pts.forEach((p,i)=>{
      path.moveTo(p.x+r,p.y);path.arc(p.x,p.y,r,0,2*Math.PI);path.closePath();
      if(!i)return;
      const a=pts[i-1], dx=p.x-a.x,dy=p.y-a.y,len=Math.hypot(dx,dy);
      if(!len)return;
      const nx=-dy*r/len,ny=dx*r/len;
      path.moveTo(a.x+nx,a.y+ny);path.lineTo(a.x-nx,a.y-ny);path.lineTo(p.x-nx,p.y-ny);path.lineTo(p.x+nx,p.y+ny);path.closePath();
    });
  }
  ctx.save();ctx.clip(path);ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.imageSmoothingEnabled=false;ctx.drawImage(pixels(op.block),0,0,canvas.width,canvas.height);ctx.restore();
}
function draw(){
  if(!source)return;
  ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0);
  if(!comparing){operations.forEach(paint);if(draft)paint(draft)}
  const selected=draft||operations.at(-1),outline=$('outline');
  outline.hidden=comparing||!selected||selected.tool!=='rect';
  if(!outline.hidden){
    const [a,b]=selected.points;
    Object.assign(outline.style,{left:Math.min(a.x,b.x)/canvas.width*100+'%',top:Math.min(a.y,b.y)/canvas.height*100+'%',width:Math.abs(a.x-b.x)/canvas.width*100+'%',height:Math.abs(a.y-b.y)/canvas.height*100+'%'});
  }
}
function schedule(){if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw()})}
function point(e){
  const b=canvas.getBoundingClientRect();
  return {x:Math.max(0,Math.min(canvas.width,(e.clientX-b.left)*canvas.width/b.width)),y:Math.max(0,Math.min(canvas.height,(e.clientY-b.top)*canvas.height/b.height))};
}
canvas.onpointerdown=e=>{
  if(!source||busy||comparing||draft||e.button!==0)return;
  const p=point(e);pointer=e.pointerId;
  draft={tool,block:+$('block').value,width:+$('width').value,points:tool==='rect'?[p,p]:[p]};
  canvas.setPointerCapture(pointer);schedule();
};
function updatePoint(e){if(tool==='rect')draft.points[1]=point(e);else draft.points.push(point(e))}
canvas.onpointermove=e=>{if(draft&&pointer===e.pointerId){updatePoint(e);schedule()}};
canvas.onpointerup=e=>{
  if(!draft||pointer!==e.pointerId)return;
  updatePoint(e);const op=draft;draft=null;pointer=null;
  if(op.tool==='rect'&&(Math.abs(op.points[0].x-op.points[1].x)<1||Math.abs(op.points[0].y-op.points[1].y)<1)){draw();return}
  remember([...operations,op]);message('');
};
canvas.onlostpointercapture=canvas.onpointercancel=()=>{if(draft){draft=null;pointer=null;draw()}};
function setTool(mode){
  tool=mode;for(const id of ['rect','brush'])$(id).setAttribute('aria-pressed',String(mode===id));
  $('brushSettings').hidden=mode!=='brush';
  $('hint').textContent=mode==='rect'?'ドラッグして四角形の範囲を選択します。':'指やマウスでなぞった部分を加工します。';
}
$('rect').onclick=()=>setTool('rect');$('brush').onclick=()=>setTool('brush');
let sliderStart=null;
$('block').oninput=()=>{
  rangeLabel($('block'),$('blockVal'));if(!operations.length)return;
  sliderStart??=operations;operations=[...operations.slice(0,-1),{...operations.at(-1),block:+$('block').value}];schedule();
};
$('block').onchange=()=>{if(sliderStart){const next=operations;operations=sliderStart;sliderStart=null;remember(next)}};
$('width').oninput=()=>rangeLabel($('width'),$('widthVal'));$('width').oninput();
$('compare').onclick=()=>{comparing=!comparing;refresh();message(comparing?'元画像を表示しています。編集を再開するには比較をオフにしてください。':'')};
function historyStep(from,to){if(!from.length)return;to.push(operations);operations=from.pop();comparing=false;refresh();message('')}
$('undo').onclick=()=>historyStep(past,future);$('redo').onclick=()=>historyStep(future,past);
document.addEventListener('keydown',e=>{if($('guide').open||!source)return;if((e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();$(e.shiftKey||e.key.toLowerCase()==='y'?'redo':'undo').click()}});
$('plus').onclick=()=>{zoom=Math.min(3,zoom+.25);fit()};$('minus').onclick=()=>{zoom=Math.max(.5,zoom-.25);fit()};$('percent').onclick=()=>{zoom=1;fit()};
new ResizeObserver(fit).observe(stage);
async function loadImage(url,filename,sample=false){
  const current=++ticket;busy=true;$('save').disabled=true;
  try{
    const img=new Image();img.src=url;await img.decode();
    if(current!==ticket)return;
    if(img.naturalWidth*img.naturalHeight>32000000||Math.max(img.naturalWidth,img.naturalHeight)>16384)throw Error('画像が大きすぎます。長辺16,384px・3,200万画素以内の画像を選んでください。');
    source=img;canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;name=filename;
    pixelCache.clear();past=[];future=[];operations=[];draft=null;sliderStart=null;pointer=null;comparing=false;zoom=1;
    $('filename').textContent=name;$('dimensions').textContent=(sample?'サンプル画像　·　':'')+canvas.width+' × '+canvas.height+' px';
    if(sample){past=[[]];operations=[{tool:'rect',block:32,points:[{x:1114,y:540},{x:1330,y:657}]}]}
    fit();message('');
  }catch(err){if(current===ticket)message(err.message.includes('16,384')?err.message:'画像を読み込めませんでした。JPEG、PNG、WebPなどの画像を選んでください。')}
  finally{if(current===ticket){busy=false;refresh()}}
}
async function openFile(file){
  if(!file)return;
  const url=URL.createObjectURL(file);try{await loadImage(url,file.name)}finally{URL.revokeObjectURL(url)}
}
$('open').onclick=()=>$('upload').click();$('upload').onchange=e=>{openFile(e.target.files[0]);e.target.value=''};
stage.ondragover=e=>{e.preventDefault();stage.classList.add('drag')};stage.ondragleave=()=>stage.classList.remove('drag');stage.ondrop=e=>{e.preventDefault();stage.classList.remove('drag');openFile(e.dataTransfer.files[0])};
$('save').onclick=()=>{
  if(!source||busy)return;
  const compareState=comparing,outputName=name.replace(/\.[^.]+$/,'')+'-mosaic.png';comparing=false;draw();
  canvas.toBlob(blob=>{if(!blob){message('画像を保存できませんでした。');return}const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=outputName;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),60000);message('加工したPNG画像を書き出しました。')},'image/png');
  comparing=compareState;draw();
};
$('help').onclick=()=>$('guide').showModal();$('close').onclick=()=>$('guide').close();
if (location.protocol === 'file:') {
  $('filename').textContent = '画像が選択されていません';
  $('dimensions').textContent = '「画像を開く」から選択してください。';
  refresh();
} else {
  loadImage('tokyo-taxi.jpg', 'tokyo-taxi.jpg', true);
}
