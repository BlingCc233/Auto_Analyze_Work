const pad = value => String(value).padStart(2, '0');
export function readDate(text = '') {
  const source=String(text).normalize('NFKC').replace(/[Il|]/g,'1');
  const patterns=[/(20\d{2})[-=./年:](\d{1,2})[-=./月:](\d{1,2})(?![\dA-Za-z])/,/(20\d{2})-(\d{2})(\d{2})(?!\d)/,/(20\d{2})(\d{2})-(\d{2})(?!\d)/];
  for(const pattern of patterns){const m=source.match(pattern);if(!m)continue;const value=`${m[1]}-${pad(m[2])}-${pad(m[3])}`;const date=new Date(`${value}T00:00:00Z`);if(!Number.isNaN(date.valueOf())&&date.toISOString().slice(0,10)===value)return value;}
  return '';
}
export function clockCandidates(text = '') {
  const source=String(text).normalize('NFKC').replace(/[Oo]/g,'0').replace(/[Il|]/g,'1').replace(/(?<=\d)[Ee](?=\d)/g,':').trim();
  if(readDate(source)||/^(?:19|20)\d{2}$/.test(source)||/海拔|经度|纬度|km|公里|K\d|防伪|星期|℃|°C/i.test(source))return [];
  const result=[];
  const add=(h,m,quality,reason)=>{if(Number(h)>23||Number(m)>59)return;const value=`${pad(Number(h))}:${pad(m)}`;if(!result.some(c=>c.value===value))result.push({value,quality,reason});};
  const exact=source.match(/^(?:[^\d]{0,2})([0-2]?\d)\s*[:：.·]\s*([0-5]\d)(?:[1丨|])?[^\d]*$/);
  if(exact)add(exact[1],exact[2],.99,'完整时钟');
  const fused=source.match(/^([0-2]\d)([0-5]\d)(?:1)?$/);
  if(fused)add(fused[1],fused[2],.85,'时钟分隔符缺失');
  const extra=source.match(/^1([0-2]\d)[.:：·]+([0-5]\d)(?:1)?$/);
  if(extra)add(extra[1],extra[2],.78,'时钟前缘多识别字符');
  const punctuation=source.replace(/[.:：·]+/g,':').match(/^([0-2]?\d):([0-5]\d)(?:1)?$/);
  if(punctuation)add(punctuation[1],punctuation[2],.88,'时钟标点归一化');
  return result;
}
export function selectClockEvidence({lines=[],timeLines=[],width=0,height=0,ocrText='',timeOcrText=''}={}) {
  const dates=lines.filter(line=>readDate(line.text)&&Number(line.score??1)>=.55).sort((a,b)=>(b.score||0)-(a.score||0));
  const date=dates[0];
  const candidates=[];
  for(const line of lines){
    if(date&&width&&height&&(line.x>Math.max(date.x+width*.04,width*.22)||Math.abs(line.y-date.y)>height*.085))continue;
    if(!date&&width&&height&&(line.x>width*.24||line.y<height*.42||line.y>height*.82))continue;
    for(const c of clockCandidates(line.text))candidates.push({...c,score:Number(line.score??.8)*c.quality,group:line.source||'full',spatial:Boolean(date),raw:line.text});
  }
  for(const line of timeLines){for(const c of clockCandidates(line.text))candidates.push({...c,score:Number(line.score??.8)*c.quality,group:line.source||'clock',spatial:Boolean(line.anchored),raw:line.text});}
  if(!lines.length){const rows=String(ocrText).split(/\r?\n/);const dateIndex=rows.findIndex(row=>readDate(row));const nearby=dateIndex>=0?rows.slice(Math.max(0,dateIndex-2),dateIndex+1):rows.slice(0,2);for(const row of nearby)for(const c of clockCandidates(row))candidates.push({...c,score:c.quality,group:'text-watermark',spatial:dateIndex>=0,raw:row});for(const c of clockCandidates(timeOcrText))candidates.push({...c,score:c.quality*.88,group:'legacy-clock',spatial:false,raw:timeOcrText});}
  const votes=new Map();
  for(const c of candidates){if(!votes.has(c.value))votes.set(c.value,[]);votes.get(c.value).push(c);}
  const ranked=[...votes].map(([value,items])=>{const groups=[...new Set(items.map(i=>i.group.replace(/(?:-\d+(?:\.\d+)?)$/,'')))];const best=Math.max(...items.map(i=>i.score));const anchored=items.some(i=>i.spatial);return {value,score:best+(groups.length>1?.23:0)+(anchored?.12:0),confidence:Math.min(.995,best+(groups.length>1?.08:0)),groups,evidence:items,anchored};}).sort((a,b)=>b.score-a.score);
  const best=ranked[0];
  const conflict=Boolean(ranked[1]&&ranked[1].score>best.score-.16);
  return {value:best?.value||'',confidence:best?.confidence||0,reliable:Boolean(best&&!conflict&&best.anchored&&best.confidence>=.90),conflict,candidates:ranked,date:date?readDate(date.text):readDate(ocrText),reason:!best?'没有可靠水印时钟':conflict?'独立时钟识别结果冲突':best.groups.length>1?'多个裁剪结果一致':'水印区域时钟'};
}
