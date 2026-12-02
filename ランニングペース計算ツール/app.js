
'use strict';
const el = id => document.getElementById(id);
const clean = value => value.normalize('NFKC').trim();
function seconds(value) {
  let s = clean(value).replace(/\s/g,'');
  const jp = /^(?:(\d+)時間)?(?:(\d+)分)?(?:(\d+(?:\.\d+)?)秒)?$/.exec(s);
  if (jp && s) return (Number(jp[1]||0)*3600 + Number(jp[2]||0)*60 + Number(jp[3]||0)) || NaN;
  if (!/^(?:\d+:)?\d+:\d{2}(?:\.\d+)?$/.test(s)) return NaN;
  const parts = s.split(':').map(Number);
  if (parts.slice(1).some(n=>n>=60)) return NaN;
  return parts.reduce((a,n)=>60*a+n,0);
}
let attempted=false;
function render() {
  const d=clean(el('distance').value), t=clean(el('duration').value);
  const n=/^\d+(?:\.\d+)?$/.test(d)?Number(d):NaN;
  const sec=seconds(t), km=n/(el('unit').value==='m'?1000:1);
  const pace=Math.round(sec/km);
  const valid=n>0 && sec>0 && Number.isSafeInteger(pace);
  el('derr').textContent=(d||attempted)&&!(n>0)?'0より大きい距離を入力してください。':'';
  el('terr').textContent=(t||attempted)&&!(sec>0)?'時間を分:秒または時:分:秒で入力してください。':'';
  el('pace').textContent=valid?Math.floor(pace/60)+'分'+String(pace%60).padStart(2,'0')+'秒/km':'—';
  el('basis').textContent=valid?d+' '+el('unit').value+' ／ '+t:'距離とタイムを入力してください。';
  el('reset').hidden=!(d||t||el('preview').src);
}
const labels=[
  ['移動時間',/移動時間|moving\s*time/i],['経過時間',/経過時間|elapsed\s*time/i],
  ['合計タイム',/合計|総時間|total|stopwatch|ストップウォッチ/i],
  ['走行タイム',/走行時間|タイム|duration|running\s*time|workout\s*time|^time$|^time\b/i],
  ['ラップ',/ラップ|lap\b|split/i],['ペース',/ペース|pace|\/\s*km/i]
];
function getLabel(s){return labels.find(([,re])=>re.test(s))?.[0]||''}
function ocrLines(data) {
  return (data.blocks || []).flatMap(block => block.paragraphs.flatMap(p => p.lines));
}
function splitTime(text) {
  const match = clean(text).replace(/\s/g,'').match(/^(\d{1,3})['′’‘:](\d{2})(?:["″”’']{0,2})(?:\/km)?$/i);
  return match && +match[2]<60 ? +match[1]*60 + +match[2] : 0;
}
function clock(total) {
  return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
}
async function readSplits(data, local, file, id) {
  const lines=ocrLines(data);
  const compact=line=>clean(line.text).replace(/\s/g,'');
  const paceHeader=lines.find(l=>/^(平均ペース|(?:average|avg\.?)?pace)$/i.test(compact(l)));
  if (!paceHeader) return null;
  const p=paceHeader.bbox;
  const distanceHeader=lines.find(l=>/^km$/i.test(compact(l)) && l.bbox.x1<p.x0 && Math.abs(l.bbox.y0-p.y0)<p.y1-p.y0);
  if (!distanceHeader) return null;
  const x=distanceHeader.bbox, right=Math.floor((x.x1+p.x0)/2);
  const top=Math.max(x.y1,p.y1)+1;
  const height=el('preview').naturalHeight-top;
  if(height<=0)return [];
  el('status').textContent='スプリット表の距離とペースを照合しています…';
  await local.setParameters({tessedit_pageseg_mode:'6',tessedit_char_whitelist:'0123456789.,'});
  const col=await local.recognize(file,{rectangle:{left:0,top,width:right,height}}, {blocks:true,text:true});
  if(id!==version)return [];
  const kmRows=ocrLines(col.data);
  const paceLines=lines.filter(l=>l.bbox.y0>=top && l.bbox.x0>=right && l.bbox.x0<=p.x1+(p.x1-p.x0)/2);
  if(!kmRows.length || kmRows.length!==paceLines.length)return [];
  const rows=[];
  for (const kmLine of kmRows) {
    const k=kmLine.bbox;
    const matching=paceLines.filter(l=>l.bbox.y1>=k.y0 && l.bbox.y0<=k.y1);
    const marker=Number(compact(kmLine).replace(',','.'));
    const sec=matching.length===1 && splitTime(matching[0].text);
    // Integer kilometre markers identify complete one-kilometre splits.
    // Fractional labels differ between apps; require manual distance/time for these.
    if(marker!==rows.length+1 || !sec)return [];
    rows.push({marker,sec});
  }
  return rows;
}

function extract(data) {
  const lines=(data.blocks||[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines)).map(l=>({s:clean(l.text),b:l.bbox}));
  const times=[],distances=[];
  function near(line,filter) {
    const b=line.b, h=b.y1-b.y0;
    return lines.filter(l=>l!==line && filter(l.s)).map(l=>{
      const a=l.b, overlap=Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0);
      const dy=Math.max(0,b.y0-a.y1,a.y0-b.y1);
      return {s:l.s,score:overlap>0 && dy<h*2.8?dy+Math.abs((a.x0+a.x1-b.x0-b.x1)/2)*.1:Infinity};
    }).filter(l=>Number.isFinite(l.score)).sort((a,b)=>a.score-b.score)[0]?.s||'';
  }
  for(const l of lines){
    const s=l.s.replace(/(?<=[\u3000-\u9fff])\s+(?=[\u3000-\u9fff])/gu,'');
    const distanceLabel=/距離|distance/i;
    const ds=[...s.matchAll(/(\d+(?:[.,]\d+)?)\s*(km|m|キロメートル|メートル)(?![a-z]|\s*\/)/gi)];
    if(!ds.length && /^\d+(?:[.,]\d+)?$/.test(s)){
      const label=near(l,x=>distanceLabel.test(x)||/^k?m$/i.test(x));
      const unit=label.match(/\b(km|m)\b/i)?.[1];
      if(unit)ds.push([s,s,unit]);
    }
    for(const m of ds)distances.push({value:m[1].replace(',','.'),unit:/^km$|キロ/i.test(m[2])?'km':'m',rank:distanceLabel.test(s)?2:1});
    const matches=[...s.matchAll(/(?<![\d:])(?:\d+\s*:\s*)?\d+\s*:\s*\d{2}(?:[.,]\d+)?(?!\d)|(?:\d+時間(?:\s*\d+分)?(?:\s*\d+(?:\.\d+)?秒)?|\d+分(?:\s*\d+(?:\.\d+)?秒)?|\d+(?:\.\d+)?秒)/g)];
    for(const m of matches){
      const value=m[0].replace(/\s/g,'').replace(',','.');
      const adjacent=near(l,x=>!!getLabel(x)&&!/[0-9]/.test(x));
      const label=getLabel(s)||getLabel(adjacent);
      if(seconds(value)>0 && !['ラップ','ペース'].includes(label))times.push({label:label||'タイム候補',value});
    }
  }
  const identified=times.filter(x=>x.label!=='タイム候補');
  return {distance:distances.sort((a,b)=>b.rank-a.rank)[0],times:(identified.length?identified:times).filter((x,i,a)=>a.findIndex(y=>x.value===y.value&&x.label===y.label)===i)};
}
const bytes=id=>Uint8Array.from(atob(el(id).textContent.trim()),c=>c.charCodeAt(0));
let version=0,worker=null,previewURL='',workerURL='';
function clearRecord(){
  version++;if(worker){worker.terminate();worker=null}
  if(previewURL)URL.revokeObjectURL(previewURL);
  previewURL='';el('preview').removeAttribute('src');el('preview').hidden=true;
  el('distance').value=el('duration').value=el('file').value=el('raw').textContent='';
  el('splitInfo').hidden=true;el('splitRows').replaceChildren();el('unit').value='km';el('candidate').replaceChildren();
  el('details').hidden=el('choices').hidden=el('progress').hidden=true;
  el('status').textContent='画像の読み取りは端末内で完結します。';attempted=false;render();
}
async function readFile(file){
  if(!file)return;
  clearRecord();const id=version;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)){el('status').textContent='PNG・JPEG・WebPの画像を選んでください。';return}
  previewURL=URL.createObjectURL(file);el('preview').src=previewURL;el('preview').hidden=false;
  el('reset').hidden=false;el('status').textContent='文字認識を準備しています…';el('progress').hidden=false;el('progress').removeAttribute('value');
  let local;
  try{
    await el('preview').decode();if(id!==version)return;
    if(!workerURL)workerURL=URL.createObjectURL(new Blob([bytes('engine')],{type:'text/javascript'}));
    local=await Tesseract.createWorker(['eng','jpn'].map(code=>({code,data:bytes(code)})),1,{
      workerPath:workerURL,workerBlobURL:false,cacheMethod:'none',
      logger:m=>{if(id===version&&m.status==='recognizing text'){el('status').textContent='画像の文字を読み取っています…';el('progress').value=m.progress}},
      errorHandler:()=>{}
    });
    if(id!==version)return;worker=local;
    await local.setParameters({tessedit_pageseg_mode:'11'});
    const {data}=await local.recognize(file,{}, {blocks:true,text:true});
    if(id!==version)return;
    const splits=await readSplits(data,local,file,id);
    if(id!==version)return;
    if(splits!==null){
      el('raw').textContent=data.text.trim();el('details').hidden=false;
      if(splits.length){
        const total=splits.reduce((sum,row)=>sum+row.sec,0);
        for(const row of splits){
          const li=document.createElement('li');li.textContent=row.marker+' km目　'+clock(row.sec)+'/km';el('splitRows').append(li);
        }
        el('splitInfo').hidden=false;
        if(!el('distance').value){el('unit').value='km';el('distance').value=splits.length}
        if(!el('duration').value)el('duration').value=clock(total);
        el('status').textContent=splits.length+'区間を読み取りました。表示された区間のペースから合計時間を算出しています。';
      }else{
        el('status').textContent='スプリット表を検出しましたが、全行の距離とペースを照合できませんでした。距離とタイムを入力してください。';
      }
      attempted=true;render();return;
    }
    const {distance,times}=extract(data);
    el('raw').textContent=data.text.trim();el('details').hidden=!data.text.trim();
    if(distance&&!el('distance').value){el('distance').value=distance.value;el('unit').value=distance.unit}
    if(times.length>1){
      const select=el('candidate');select.add(new Option('タイムを選択してください',''));
      for(const item of times)select.add(new Option(item.label+'　'+item.value,item.value));
      el('choices').hidden=false;
    }else if(times.length&&!el('duration').value)el('duration').value=times[0].value;
    el('status').textContent=times.length>1?'複数のタイムが見つかりました。使用するタイムを選んでください。':'読み取りが完了しました。画像と入力欄を見比べてください。';
    attempted=true;render();
  }catch(e){if(id===version){el('status').textContent='画像を読み取れませんでした。別の画像を選ぶか、距離とタイムを入力してください。';attempted=true;render()}}
  finally{if(local&&(worker===local||id!==version))await local.terminate();if(id===version){worker=null;el('progress').hidden=true}}
}
el('choose').onclick=()=>el('file').click();el('file').onchange=e=>readFile(e.target.files[0]);
el('candidate').onchange=e=>{el('duration').value=e.target.value;render()};
el('duration').oninput=()=>{el('candidate').value=el('duration').value;render()};
el('distance').oninput=el('unit').onchange=render;el('reset').onclick=clearRecord;
for(const name of ['dragover','dragleave','drop'])el('drop').addEventListener(name,e=>{
  e.preventDefault();el('drop').classList.toggle('over',name==='dragover');
  if(name==='drop'){if(e.dataTransfer.files.length===1)readFile(e.dataTransfer.files[0]);else el('status').textContent='画像は1枚ずつ選んでください。'}
});

