const minute=t=>Number(t?.slice(0,2))*60+Number(t?.slice(3));
function textOf(item){return String(item.source?.ocrText||'').normalize('NFKC');}
function usable(item){return item.time&&item.date&&item.recognition.timeConfidence>=.9;}
function apply(item,changes,method){
 Object.assign(item,changes);item.recognition.pointConfidence=Math.max(item.recognition.pointConfidence||0,.95);
 if(changes.road)item.recognition.directRoadConfidence=Math.max(item.recognition.directRoadConfidence||0,.95);
 item.recognition.method=method;
 item.recognition.issues=item.recognition.issues.filter(issue=>!['路线需要确认','路线证据冲突','地点证据不足'].includes(issue));
 item.recognition.autoAccepted=item.recognition.issues.length===0;
 item.reason=item.recognition.issues.length?item.recognition.issues.join('，'):method;
 if(changes.place&&item.kind==='日常巡查')item.text=`巡查至${changes.place}，留存现场巡查照片。`;
}
export function applyRouteContext(items){
 for(const item of items.filter(p=>p.time)){
  if(item.source?.confirmedFields)continue;
  const candidates=item.recognition.clockContextCandidates||[];
  const currentSupport=items.filter(p=>p!==item&&p.date===item.date&&p.time&&p.recognition.timeConfidence>=.95&&Math.abs(minute(p.time)-minute(item.time))<=90).length;
  const supported=candidates.filter(candidate=>candidate.value!==item.time&&candidate.confidence>=.6).map(candidate=>({...candidate,support:items.filter(p=>p!==item&&p.date===item.date&&p.time&&p.recognition.timeConfidence>=.95&&Math.abs(minute(p.time)-minute(candidate.value))<=90).length})).sort((a,b)=>b.support-a.support);
  if(!currentSupport&&supported[0]?.support>=2&&(!supported[1]||supported[0].support>supported[1].support)&&Math.abs(minute(supported[0].value)-minute(item.time))>=180){
   item.recognition.originalClock=item.time;item.time=supported[0].value;item.recognition.timeConfidence=.95;item.recognition.timeSource='独立时钟候选与整批时段一致';
   item.recognition.issues=item.recognition.issues.filter(issue=>!/时钟|时间识别|裁剪结果/.test(issue));
  }
 }
 // A weak clock may be resolved only by independently read alternatives bounded by nearby reliable photos.
 for(const item of items.filter(p=>p.time&&!p.source?.confirmedFields)){
  const alternatives=item.recognition.clockContextCandidates||[];
  const valid=alternatives.filter(candidate=>{const before=items.filter(p=>p!==item&&p.date===item.date&&p.recognition.timeConfidence>=.95&&minute(p.time)<=minute(candidate.value)&&minute(candidate.value)-minute(p.time)<=45),after=items.filter(p=>p!==item&&p.date===item.date&&p.recognition.timeConfidence>=.95&&minute(p.time)>=minute(candidate.value)&&minute(p.time)-minute(candidate.value)<=45);return before.length&&after.length;});
  if(valid.length===1&&valid[0].value!==item.time&&(!item.recognition.autoAccepted||item.recognition.timeConfidence<.95)){item.time=valid[0].value;item.recognition.timeConfidence=.95;item.recognition.timeSource='独立时钟候选与同批前后时间一致';item.recognition.issues=item.recognition.issues.filter(issue=>!/时钟|时间识别|裁剪结果/.test(issue));item.recognition.autoAccepted=item.recognition.issues.length===0;}
 }
 const dates=[...new Set(items.map(p=>p.date).filter(Boolean))];
 for(const date of dates){
  const sorted=items.filter(p=>p.date===date&&usable(p)).sort((a,b)=>a.time.localeCompare(b.time));
  for(let index=0;index<sorted.length;index++){
   const item=sorted[index],text=textOf(item),before=sorted.slice(0,index),after=sorted.slice(index+1);
   if(item.source?.confirmedFields)continue;
   const prior=before.slice().reverse().find(p=>p.road&&p.recognition.pointConfidence>=.93&&minute(item.time)-minute(p.time)<=45);
   const next=after.find(p=>p.road&&p.recognition.pointConfidence>=.93&&minute(p.time)-minute(item.time)<=45);
   const visual=item.source?.sceneEvidence;
   if(!item.recognition.autoAccepted&&visual?.kind==='tunnel'&&visual.score>=.265&&visual.margin>=.015&&(prior?.road==='west'||next?.road==='west')){
    apply(item,{road:'west',place:'大酉山隧道',point:'',stake:''},'隧道画面特征与相邻西过境点位');
   }
   const booth=/ETC|自助取卡|自助缴费|收费站|客车.{0,4}车道|货车.{0,4}车道/i.test(text);
   const partialHuzhu=/(?:\n|^)[互助]{1,2}(?:\n|$)/.test(text);
   if((!item.road||item.recognition.pointConfidence<.93)&&booth){
    if(prior?.road==='west'&&next?.road==='west'&&/大酉山隧道/.test(prior.place)&&/大酉山隧道/.test(next.place)&&minute(next.time)-minute(prior.time)<=100){apply(item,{road:'west',place:'西宁西收费站',point:'xiningxi'},'隧道往返顺序与收费设施文字');}
    else if(partialHuzhu&&prior?.road==='s101'&&next?.road==='s101'&&/韵家口匝道|互助[南东]/.test(prior.place)&&/韵家口匝道|互助[南东]/.test(next.place)){apply(item,{road:'s101',place:'互助主线收费站',point:'huzhu-main',stake:'K4+500'},'S101 前后点位与收费设施文字');}
   }
   if(!item.road&&/G[0O]?611|ST?1113|宁贵高速/.test(text)&&/湟源|格尔[木术]|闽宁钢材|西宁北站/.test(text)&&next?.road==='west'&&/大酉山隧道/.test(next.place)&&minute(next.time)-minute(item.time)<=15){apply(item,{road:'west',place:/北山美丽园|朝阳/.test(text)?'朝阳互通立交区':'西宁西方向'},'西行指示与相邻隧道');}
   const connector=/S[T1]?113|S1113|宁贵高速|南辅路|同仁路|祁连路派出所|万方城/.test(text);
   if(index===0&&/锦绣江南|北山美丽园/.test(text)&&item.place==='朝阳互通立交区'){
    item.recognition.autoAccepted=false;item.recognition.issues.push('共用入口与朝阳立交位置需要核对');
   }
   if(index===0&&connector&&next&&['g6','west'].includes(next.road)&&minute(next.time)-minute(item.time)<=20){apply(item,{road:next.road,place:'高速入口',point:'',stake:''},'同批出发位置与首个路线点位');}
   if(item.place==='高速入口'&&prior?.place==='高速入口'&&prior.road==='g6'&&minute(item.time)-minute(prior.time)<=8&&/万方城/.test(text)){apply(item,{road:'g6',place:'朝阳互通立交区',point:'chaoyang',stake:'K1800+500'},'驶入高速后的朝阳立交位置');}
   const returned=before.slice().reverse().find(p=>p.road==='west'&&/西宁西收费站/.test(p.place)&&minute(item.time)-minute(p.time)<=45);
   if(item.transition&&returned&&(!next||next.road!=='west')&&minute(item.time)-minute(returned.time)>=8){apply(item,{road:'west',place:'西过境出口',point:'',stake:''},'西宁西返程后的共用出口位置');}
   const exitSign=/大型车靠右/.test(text)&&minute(item.time)-minute(prior?.time||item.time)<=12;
   if(prior?.road==='west'&&(/大酉山隧道|西过境出口/.test(prior.place))&&minute(item.time)-minute(prior.time)<=45&&(connector||exitSign||item.place==='朝阳互通立交区')&&(!next||next.road!=='west'||!next.place||/西过境出口|高速入口/.test(next.place))){apply(item,{road:'west',place:'西过境出口',point:'',stake:''},'返程隧道后的驶离位置');}
  }
 }
 return items;
}
