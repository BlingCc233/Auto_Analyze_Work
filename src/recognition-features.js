export function cleanRecognitionText(text='') {
  let remark=false;
  const lines=String(text).normalize('NFKC').split(/\r?\n/).filter(line=>{
    if(/^\s*[【\[]?(?:备[注往]|工作.{0,2}位|防伪|今日水印|相机真实|海拔|星期|未授权位置)/.test(line)){remark=/备[注往]/.test(line);return false;}
    if(remark&&/^(?:[SG6]\d|口大队)/.test(line.trim()))return false;
    remark=false;
    return !/20\d{2}[-/.年]|^[\d:：.\s]{2,12}$/.test(line);
  });
  return lines.join(' ').replace(/[A-Z0-9]{10,}/gi,' ').replace(/青[A-Z][·.\s]?[A-Z0-9]{5,6}/gi,' ').replace(/\d+(?:\.\d+)?°?[NE]/gi,' ').replace(/[\s，,。；;：:（）()【】\[\]°·\-]/g,'').toLowerCase();
}
export function textTokens(text='') {
  const s=cleanRecognitionText(text);const out=new Set();
  for(let n=2;n<=3;n++)for(let i=0;i<=s.length-n;i++){const t=s.slice(i,i+n);if(!/^\d+$/.test(t))out.add(t);}
  return out;
}
export function similarityScore(left,right) {
  if(!left.size||!right.size)return 0;
  let intersection=0;for(const t of left)if(right.has(t))intersection++;
  return .65*intersection/Math.min(left.size,right.size)+.35*2*intersection/(left.size+right.size);
}
export function normalizePlace(place='') {
  const aliases={'海东收费站入口':'海东主线收费站','海东收费站出口':'海东主线收费站','朝阳立交':'朝阳互通立交区','互助匝道入口':'韵家口匝道入口','韵家口匝道入口':'韵家口匝道入口','互助匝道出口':'韵家口匝道出口','韵家口匝道出口':'韵家口匝道出口','西宁东收费口':'西宁东收费站'};
  return aliases[place]||place;
}
export function nearestPlace(text, prototypes, {excludeDate='',locationHint=''}={}) {
  const tokens=textTokens(text);
  const location=locationHint||cleanRecognitionText(String(text).split(/\r?\n/).find(line=>/(?:西宁市|海东市)[·.：:\s]/.test(line))||'');
  const matches=prototypes.filter(p=>!excludeDate||p.date!==excludeDate).map(p=>{const base=similarityScore(tokens,p.tokens||textTokens(p.text));const locationScore=location&&p.location?similarityScore(textTokens(location),textTokens(p.location)):0;return {...p,place:normalizePlace(p.place),score:locationScore>.70?locationScore*.82+base*.18:base*.72,locationScore};}).filter(p=>p.score>=.42).sort((a,b)=>b.score-a.score);
  const bestByPoint=new Map();for(const item of matches){const key=`${item.road}|${item.place}`;if(!bestByPoint.has(key))bestByPoint.set(key,item);}
  const ranked=[...bestByPoint.values()];const best=ranked[0];
  if(!best)return null;
  return {...best,margin:best.score-(ranked[1]?.score||0),alternatives:ranked.slice(0,3).map(p=>({place:p.place,road:p.road,score:p.score}))};
}
