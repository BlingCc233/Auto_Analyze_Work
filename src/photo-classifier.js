import knowledge from './place-knowledge.js';
import locationKnowledge from './location-knowledge.js';
import {locationEvidence,resolveLocation,photoCoordinates} from './recognition-location.js';
import {applyRouteContext} from './recognition-context.js';
import {applyLearnedPatrolSequence} from './patrol-sequence.js';
import {applyPatrolTrajectory} from './patrol-trajectory.js';
import {classifyPatrolScene} from './patrol-photo-model.js';
import {POINTS,ROADS} from './workbench-model.js';
import {readDate,selectClockEvidence} from './time-evidence.js';
import {cleanRecognitionText,nearestPlace,normalizePlace} from './recognition-features.js';
const aliases=[
 {place:'朝阳互通立交区',roads:['g6','west'],point:'chaoyang',stake:'K1800+500',pattern:/兴海路79号院|鲁青水上公园|锦绣江南/},
 {place:'朝阳互通立交区',road:'g6',point:'chaoyang',stake:'K1800+500',pattern:/朝阳东路[\s\S]*朝阳物流|朝阳物流[\s\S]*园区/},
 {place:'高速入口',roads:['g6','west'],pattern:/同仁路小区|寺台子安置小区|祁连路派出所|万方城/},
 {place:'柴达木路高速路口',roads:['g6','west'],pattern:/朝阳绿岛公园|柴达木路[\s\S]*(?:海湖路|通海路)/},
 {place:'海东主线收费站',road:'g6',point:'haidong',stake:'K1779+800',pattern:/永庆路|(?:海东|海[东冬])(?:主线)?收费站/},
 {place:'平安收费站',road:'g6',point:'pingan',stake:'K1766+600',pattern:/平安区体育公园|平安区安居小区|东部农副产品综合市场|平安收费站/},
 {place:'大酉山隧道',road:'west',pattern:/万佳家博园|格桑花生物|天津路|和泰居|盛华景苑|大[酉西面画菌百]山(?:隧道|丝造|缝道)?|长度25[456]\d/},
 {place:'西宁西收费站',road:'west',point:'xiningxi',pattern:/西宁[西曲]|西[沉品]西|广达凤凰|多巴凤凰|109国道/},
 {place:'西钢匝道',road:'west',point:'xigang',pattern:/西宁特殊钢|西宁市城北区阳光宝贝|西钢(?:匝道|出口)/},
 {place:'曹家堡机场匝道',road:'g6',pattern:/曹家堡[东西]|曹家堡机场|家堡机场|堡机场/},
 {place:'曹家堡收费站',road:'g6',pattern:/曹家堡收费站/},
 {place:'峡口立交',road:'g6',pattern:/峡口立交|峡口匝道/},
 {place:'站西巷匝道',road:'g6',pattern:/站西巷/},
 {place:'西宁东收费站',road:'g6',pattern:/西宁东收费站/},
 {place:'塘川匝道',road:'s101',point:'tangchuan',pattern:/塘川|塘二视/},
 {place:'韵家口匝道入口',road:'s101',pattern:/毛纺小区西院|互助路[\s\S]*宁互路|宁互路[\s\S]*互助|韵家口[\s\S]*S10[1I]/},
 {place:'互助主线收费站',road:'s101',point:'huzhu-main',stake:'K4+500',pattern:/纬七路|海北花菜籽油|机动车驾[驶限]人考|互助主线收费站/},
 {place:'互助南收费站',road:'s101',point:'huzhu-s',pattern:/[互马瓦真五医磊愿]助南|助南收费|互助出口[\s\S]*西互高速/},
 {place:'互助东收费站',road:'s101',point:'huzhu-e',pattern:/[互瓦迎亚]助东|定安东路|251县道/},
 {place:'韵家口匝道出口',road:'s101',pattern:/S101西互高速出口|韵家口高架桥|西互高速[\s\S]*(?:湟源|兰州)/}
];
function sceneRows(result){
 const geometry=result.geometry||{},lines=(geometry.lines||[]).filter(p=>p.y>geometry.height*.15&&p.y<geometry.height*.66&&p.score>.5&&p.height>geometry.height*.008);
 const rows=[];
 for(const line of lines.sort((a,b)=>a.y-b.y||a.x-b.x)){const row=rows.find(row=>Math.abs(row.y-line.y)<Math.max(row.height,line.height)*.5);if(row){if(!row.items.some(p=>Math.abs(p.x-line.x)<15&&Math.abs(p.y-line.y)<15&&p.text===line.text))row.items.push(line);}else rows.push({y:line.y,height:line.height,items:[line]});}
 return rows.map(row=>row.items.sort((a,b)=>a.x-b.x).map(p=>p.text).join('')).join('\n');
}
function evidenceText(result){
 const raw=String(result.ocrText||'');const lines=raw.normalize('NFKC').split(/\r?\n/);let inRemark=false;
 return lines.filter(line=>{if(/(?:西宁市|海东市)[·.：:\s]/.test(line))return true;if(/备[注往話游浙]|工作.{0,2}位|线路名|执法|热法|支队|大队|京藏|S10[1I]/i.test(line)){inRemark=true;return false;}if(inRemark&&/^(?:[SG6]\d|口大队)/.test(line.trim()))return false;inRemark=false;return !/海拔|防伪|今日水印|相机真实/.test(line);}).join('\n');
}
function kindFromText(text){
 if(/联席会|联席会议|路警企/.test(text))return '其他工作';
 if(/施工现场|养护作业|施工监管|占用(?:行车道|超车道)|作业区|运维工作站|公安监控|机电施工|交安设施|光缆施工/.test(text))return '施工监管';
 if(/开展.{0,8}治超|治超检查|超限治理|查验货运车辆/.test(text))return '治超检查';
 if(/隐患排查|风险排查|高边坡检查/.test(text))return '隐患排查';
 if(/交通事故|事故处置|追尾/.test(text))return '事故处置';
 if(/除雪保通|应急保通|交通疏导|融雪剂|防滑料|积雪结冰/.test(text))return '应急保通';
 return '日常巡查';
}
function coordinateEvidence(text){
 const normalized=String(text).replace(/[，。]/g,'.');
 const lat=normalized.match(/(?:^|[^\d])(3[5-7]\.\d{4,8})/),lng=normalized.match(/(?:^|[^\d])(10[0-3]\.\d{4,8})/);
 return lat&&lng?{lat:Number(lat[1]),lng:Number(lng[1])}:null;
}
const coordinates=[
 {lat:36.631247,lng:101.765038,place:'高速入口',roads:['g6','west'],radius:.4},
 {lat:36.6402,lng:101.7719,place:'朝阳互通立交区',road:'g6',point:'chaoyang',stake:'K1800+500',radius:.35},
 {lat:36.665311,lng:101.743038,place:'大酉山隧道',road:'west',radius:.55},
 {lat:36.65846,lng:101.443211,place:'西宁西收费站',road:'west',point:'xiningxi',radius:.8},
 {lat:36.667062,lng:101.709946,place:'大酉山隧道',road:'west',radius:.55},
 {lat:36.545,lng:101.9664,place:'海东主线收费站',road:'g6',point:'haidong',stake:'K1779+800',radius:.55},
 {lat:36.50975,lng:102.09982,place:'平安收费站',road:'g6',point:'pingan',stake:'K1766+600',radius:.55},
 {lat:36.610839,lng:101.883107,place:'互助主线收费站',road:'s101',point:'huzhu-main',stake:'K4+500',radius:.5},
 {lat:36.80259,lng:101.942986,place:'互助南收费站',road:'s101',point:'huzhu-s',radius:.55},
 {lat:36.812735,lng:102.006112,place:'互助东收费站',road:'s101',point:'huzhu-e',radius:.55}
];
export function classifyPhoto(result={},name='',options={}){
 const raw=result.ocrText||'',source=evidenceText(result),compact=source.replace(/\s/g,''),scene=sceneRows(result).replace(/\s/g,'');
 const location=locationEvidence(raw);
 const locationLine=location.raw;
 const clockContextCandidates=()=>time.candidates?.filter(c=>c.confidence>=.6).map(c=>({value:c.value,confidence:c.confidence}))||[];
 const time=result.geometry?selectClockEvidence({...result.geometry,ocrText:raw,timeOcrText:result.timeOcrText||''}):result.timeEvidence||selectClockEvidence({ocrText:raw,timeOcrText:result.timeOcrText||''});
 const coord=photoCoordinates(raw);
 const matches=aliases.filter(a=>a.pattern.test(compact)).filter(a=>a.place!=='西宁西收费站'||a.pattern.test(locationLine)||/西宁[西曲]|西[沉品]西|广达凤凰|多巴凤凰|109国道/.test(source)).map(a=>a.place==='西宁东收费站'||/万方城|祁连路派出所/.test(locationLine)&&a.place==='高速入口'?{...a,tentative:true}:a);
 if(/北山美丽园/.test(locationLine)&&/火车站/.test(source)&&/1[.．]8\s*km/i.test(source))matches.unshift({place:'站西巷匝道',road:'g6'});
 if(/西宁[西曲疗的]|凤凰新型农村/.test(locationLine)&&/ETC/i.test(source))matches.unshift({place:'西宁西收费站',road:'west',point:'xiningxi'});
 if(/西宁市[·.\s]*G[0O]?611/.test(locationLine)&&/[湟澳]源|格尔[木术]/.test(compact)&&!/S10[1I]/.test(compact))matches.unshift({place:'西宁西方向',road:'west'});
 if(/事故多发路段/.test(compact)&&/选材|造经典/.test(compact))matches.unshift({place:'西宁西方向',road:'west'});
 if(/河湟新区|河冷新区/.test(compact)&&/西/.test(compact)&&/ETC|客车|车道/i.test(compact))matches.unshift({place:'海东主线收费站',road:'g6',point:'haidong',stake:'K1779+800'});
 if(/互.*助南/.test(scene)&&/收费站|TollGate|ETC/i.test(source))matches.unshift({place:'互助南收费站',road:'s101',point:'huzhu-s'});
 if(/互助/.test(scene)&&!/互助[南东]/.test(scene)&&/ETC|自助取卡/i.test(source)&&!matches.some(p=>p.road==='s101'))matches.push({place:'互助主线收费站',road:'s101',point:'huzhu-main',stake:'K4+500'});
 const sceneText=(result.geometry?.lines||[]).filter(line=>line.y>result.geometry.height*.1&&line.y<result.geometry.height*.65).map(line=>line.text).join(' ');
 if(!matches.length&&/(?:大通|Datong)/i.test(sceneText)&&/(?:兰州|Lanzhou)/i.test(sceneText)&&/(?:湟源|Huangyuan)/i.test(sceneText))matches.unshift({place:'朝阳互通立交区',road:'g6',point:'chaoyang'});
 const facilityLines=(result.geometry?.lines||[]).filter(line=>['server-scene-rec','red-facility-name','facility-lettering'].includes(line.source)&&line.score>=.85);
 if(facilityLines.some(line=>/^西宁东$/.test(line.text)))matches.unshift({place:'西宁东收费站',road:'g6'});
 if(facilityLines.some(line=>/^西宁$/.test(line.text))&&/海东市/.test(locationLine))matches.unshift({place:'西宁东收费站',road:'g6',tentative:true});
 if(facilityLines.some(line=>/^海东$/.test(line.text)))matches.unshift({place:'海东主线收费站',road:'g6',point:'haidong'});
 if(facilityLines.some(line=>/^互助$/.test(line.text))&&/西互高速/.test(locationLine))matches.unshift({place:'互助主线收费站',road:'s101',point:'huzhu-main'});
 if((result.geometry?.lines||[]).some(line=>line.source==='facility-lettering'&&line.score>=.75&&/^西宁[东车室玉]$/.test(line.text))){
  const tollScene=result.sceneEvidence?.kind==='toll'||/ETC|TC|车道|收费/i.test(source);
  matches.unshift({place:'西宁东收费站',road:'g6',tentative:!tollScene});
 }
 if(facilityLines.some(line=>/西宁西/.test(line.text)))matches.unshift({place:'西宁西收费站',road:'west',point:'xiningxi'});
 if((result.geometry?.lines||[]).some(line=>line.source==='red-facility-name'&&line.score>=.80&&/^西宁东$/.test(line.text))&&/车道|ETC|自助/i.test(source))matches.unshift({place:'西宁东收费站',road:'g6'});
 if(facilityLines.some(line=>/^平安$/.test(line.text))&&/ETC|自助缴费/i.test(source))matches.unshift({place:'平安收费站',road:'g6',point:'pingan',stake:'K1766+600'});
 if(facilityLines.some(line=>/^安$/.test(line.text)&&line.score>=.9&&line.y<(result.geometry?.height||2000)*.52)&&/自助缴费/.test(source)&&/ETC/i.test(source))matches.unshift({place:'平安收费站',road:'g6',point:'pingan',stake:'K1766+600'});
 if(/民和路/.test(compact)&&/互助路/.test(compact)&&/八一路/.test(compact)&&/500m/i.test(compact))matches.unshift({place:'韵家口匝道出口',road:'s101'});
 if(/朝阳北/.test(scene)&&/平安/.test(scene)&&/互助/.test(scene)&&/祁连路|胜利路/.test(scene)&&!/ETC/i.test(source))matches.push({place:'朝阳互通立交区',roads:['west','g6'],point:'chaoyang',stake:'K1800+500',transition:true});
 for(const point of POINTS){if(point.aliases.some(a=>compact.includes(a.replace(/\s/g,'')))&&!matches.some(a=>a.place===point.name))matches.push({place:point.name,road:point.road,point:point.id,stake:point.stake});}
 const gps=coord?coordinates.map(c=>({...c,distance:Math.hypot((c.lat-coord.lat)*111,(c.lng-coord.lng)*90)})).filter(c=>c.distance<c.radius).sort((a,b)=>a.distance-b.distance)[0]:null;
 const learnedLocation=resolveLocation(raw,options.locationKnowledge||locationKnowledge,{excludeDate:options.excludeDate||'',excludeHashes:options.excludeHashes||[]});
 let match=matches[0],method=match?'地点名称与道路设施特征':'',pointConfidence=match ? (match.tentative?.88:.96) : 0;
 let strongLocation=false;
 if(!match&&learnedLocation.best?.confidence>=.78){
  const routeOptions=new Set((learnedLocation.alternatives||[]).map(candidate=>candidate.road).filter(Boolean));
  const placeOptions=new Set((learnedLocation.alternatives||[]).map(candidate=>candidate.place).filter(Boolean));
  if(routeOptions.size===1&&placeOptions.size===1){const candidate=learnedLocation.best;match={place:candidate.place,road:candidate.road,point:'',stake:'',tentative:true};pointConfidence=Math.min(.89,candidate.confidence);method='跨日期地点候选，仅用于路线参考';}
 }
 if(learnedLocation.best?.confidence>=.93&&!/鲸油能源|万方城|北山美丽园|祁连路派出所/.test(locationLine)){
  const learned=learnedLocation.best;
  const name=learned.place==='朝阳立交'?'朝阳互通立交区':learned.place==='同仁路口驶入高速'?'高速入口':learned.place;
  const point=POINTS.find(p=>p.name===name&&p.road===learned.road);
  match={place:name,road:learned.road,point:point?.id||'',stake:point?.stake||''};pointConfidence=learned.confidence;method=learned.method;strongLocation=true;
 }
 // 位置水印优先于画面中远处的方向指示牌，坐标仅在核对半径内使用。
 if(gps&&!strongLocation){match=gps;method='照片坐标与已核对点位距离匹配';pointConfidence=.98;}
 const conflicting=matches.filter(m=>m.road&&match?.road&&m.road!==match.road);
 if(conflicting.length&&locationLine&&!strongLocation){const local=aliases.find(a=>a.pattern.test(locationLine));if(local){match=local;pointConfidence=.96;method='实际位置水印';}}
 const ambiguousSharedRoad=Boolean(match?.roads?.length>1&&!gps&&!strongLocation);
 const ambiguity=Boolean(!gps&&!strongLocation&&((conflicting.length&&!aliases.some(a=>a.place===match?.place&&a.pattern.test(locationLine)))||ambiguousSharedRoad));
 const learned=nearestPlace(source,knowledge,{excludeDate:options.excludeDate||''});
 // 相似样本提供候选，只有跨日期的稳定位置映射才自动采用。
 if(!match&&location.specific&&learned&&learned.locationScore>=.97){
  const support=knowledge.filter(p=>normalizePlace(p.place)===learned.place&&p.location&&p.location===learned.location&&(!options.excludeDate||p.date!==options.excludeDate));
  const supportRoads=new Set(support.map(p=>p.road));
  const opponents=knowledge.filter(p=>p.location===learned.location&&normalizePlace(p.place)!==learned.place);
  const exactLocation=cleanRecognitionText(locationLine);
  if(exactLocation&&exactLocation===learned.location&&support.length&&!opponents.length&&supportRoads.size===1){match={place:learned.place,road:learned.road};method='历史样本位置映射';pointConfidence=new Set(support.map(p=>p.date)).size>=2?.96:.88;}
 }
 const date=readDate(raw);
 const visualScene=classifyPatrolScene(result.sceneEvidence?.features,options.excludeDate||date||'');
 const visualTop=visualScene?.top?.[0]?{...visualScene.vocabulary[visualScene.top[0].state],score:visualScene.top[0].score,margin:visualScene.top[0].score-(visualScene.top[1]?.score||0)}:null;
 const canopyHasHai=(result.geometry?.lines||[]).some(line=>line.y<(result.geometry?.height||2000)*.58&&line.score>=.6&&/海/.test(line.text));
 if(!match&&visualScene?.reliable&&visualTop?.road&&visualTop.place!=='沿途工作现场'&&visualTop.score>=.72&&visualTop.margin>=.30&&!location.specific&&(visualTop.place!=='海东主线收费站'||canopyHasHai)){
  const point=POINTS.find(p=>p.name===visualTop.place&&p.road===visualTop.road);
  match={place:visualTop.place,road:visualTop.road,point:point?.id||'',stake:point?.stake||''};
  method='照片场景与设施特征识别';pointConfidence=.95;
 }
 const directStation=matches.find(m=>/收费站$/.test(m.place)&&source.includes(m.place));
 if(directStation){match=directStation;method='照片明确地点名称';pointConfidence=.96;}
 const explicitStake=source.match(/K\s*(\d{1,4})\s*\+\s*(\d{1,3})/i);
 let kind=kindFromText(source);
 const fieldPhoto=visualTop?.place==='沿途工作现场'&&visualTop.score>=.55&&result.sceneEvidence?.kind==='field';
 if(kind==='日常巡查'&&fieldPhoto&&!match&&!time.reliable)kind='隐患排查';
 const venue=kind==='其他工作'&&/联席会/.test(source)?source.match(/互助[南东](?=综合管理站)/)?.[0]:'';
 if(venue){match={place:`${venue}收费站`,road:'s101',point:venue==='互助南'?'huzhu-s':'huzhu-e'};pointConfidence=.96;method='会议场所单位名称';}
 const road=ambiguity?'':match?.road||'';
 const place=kind==='其他工作'&&/联席会/.test(source)&&!venue?'':match?.place||locationLine||'';
 const issues=[];
 if(!date)issues.push('照片日期需要确认');
 if(!time.reliable)issues.push(time.reason||'时间识别需要核对');
 if(!road)issues.push(ambiguity&&conflicting.length?'路线证据冲突':'路线需要确认');
 if(!place||pointConfidence<.93)issues.push('地点证据不足');
 if(coord&&!gps&&/曹家堡|国际机场/.test(source)&&kind==='日常巡查'&&pointConfidence<.93)issues.push('沿途地点不属于常态打卡点');
 const accepted=issues.length===0&&kind==='日常巡查';
 return {time:time.value,date,road,transition:Boolean(match?.transition),routeOptions:match?.roads|| (road?[road]:[]),point:match?.point||'',place,stake:explicitStake?`K${Number(explicitStake[1])}+${explicitStake[2].padStart(3,'0')}`:match?.stake||'',stakeSource:explicitStake?'photo':match?.stake?'verified-point':'',lat:coord?.lat||'',lng:coord?.lng||'',kind,confirmed:false,
 text:kind==='其他工作'&&/联席会/.test(source)?'参加路警企联席会议，留存会议现场照片。':kind==='日常巡查'&&place?`巡查至${place}，留存现场巡查照片。`:'',
 recognition:{version:3,method,locationAlternatives:learnedLocation.alternatives,locationKey:location.key,clockContextCandidates:clockContextCandidates(),timeConfidence:time.confidence,pointConfidence,directRoadConfidence:road?pointConfidence:0,autoAccepted:accepted,issues,alternatives:learned?.alternatives||[],timeCandidates:time.candidates?.slice(0,3)||[]},
 reason:issues.length?issues.join('，'):`${method}，水印时间识别一致`};
}
function propagateRouteContext(items){
 const ordered=[...items].filter(item=>item.date&&item.time).sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
 for(let index=0;index<ordered.length;index++){
  const item=ordered[index];if(item.source?.confirmedFields)continue;
  const before=ordered.slice(0,index).reverse().find(candidate=>candidate.date===item.date&&candidate.road&&candidate.recognition.directRoadConfidence>=.78&&candidate.recognition.issues.every(issue=>!/(?:路线证据冲突|路线需要确认)/.test(issue))&&Math.abs(clockMinutes(item.time)-clockMinutes(candidate.time))<=45);
  const after=ordered.slice(index+1).find(candidate=>candidate.date===item.date&&candidate.road&&candidate.recognition.directRoadConfidence>=.78&&candidate.recognition.issues.every(issue=>!/(?:路线证据冲突|路线需要确认)/.test(issue))&&Math.abs(clockMinutes(candidate.time)-clockMinutes(item.time))<=45);
  let inferred='';
  if(before&&after&&before.road===after.road)inferred=before.road;
  else if(before&&after&&before.road!==after.road)continue;
  else if(before&&Math.abs(clockMinutes(item.time)-clockMinutes(before.time))<=20)inferred=before.road;
  else if(after&&Math.abs(clockMinutes(after.time)-clockMinutes(item.time))<=20)inferred=after.road;
  if(!inferred||item.road&&item.road!==inferred)continue;
  const routeChoices=new Set([...(item.routeOptions||[]),...(item.recognition.locationAlternatives||[]).map(candidate=>candidate.road)].filter(Boolean));
  if(routeChoices.size&&!routeChoices.has(inferred))continue;
  item.road=inferred;
  item.recognition.routeContext=inferred;
  item.recognition.issues=item.recognition.issues.filter(issue=>issue!=='路线需要确认');
  item.recognition.method=[item.recognition.method,'相邻照片路线连续性'].filter(Boolean).join(' · ');
  item.recognition.autoAccepted=item.recognition.issues.length===0;
  item.reason=item.recognition.issues.length?item.recognition.issues.join('，'):item.recognition.method;
 }
}
const clockMinutes=time=>Number(time?.slice(0,2))*60+Number(time?.slice(3));
export function classifyPhotoBatch(photos,options={}){
 const items=photos.map(p=>{const guess=classifyPhoto(p,p.name||p.fileName||'',options);return {...guess,...p.confirmedFields,recognition:p.confirmedFields?{...guess.recognition,pointConfidence:1,timeConfidence:1,autoAccepted:false,method:'本机已核对事项',issues:[]}:guess.recognition,source:p};});
 const counts=new Map();for(const item of items)if(item.date)counts.set(item.date,(counts.get(item.date)||0)+1);
 const dominant=[...counts].sort((a,b)=>b[1]-a[1])[0];
 if(dominant&&dominant[1]>=2&&dominant[1]>=items.filter(p=>p.time).length*.6){for(const item of items)if(!item.date){item.date=dominant[0];item.recognition.dateSource='batch-consensus';item.recognition.issues=item.recognition.issues.filter(issue=>issue!=='照片日期需要确认');item.recognition.autoAccepted=item.recognition.issues.length===0&&item.kind==='日常巡查';}}
 const meetings=items.filter(item=>item.kind==='其他工作'&&/联席会/.test(item.text));
 const venue=meetings.find(item=>item.recognition.method==='会议场所单位名称');
 if(venue){const arrival=items.find(item=>item.time&&item.place===venue.place&&item.kind==='日常巡查');for(const meeting of meetings){if(!meeting.place){meeting.place=venue.place;meeting.road=venue.road;meeting.recognition.method='同批会议场所线索';}if(!meeting.time&&arrival){meeting.time=arrival.time;meeting.recognition.timeSource='同批到达照片推定';meeting.recognition.issues.push('会议时间按到达照片推定，请核对');}meeting.recognition.autoAccepted=false;}}
 const sorted=[...items].sort((a,b)=>(a.date||'').localeCompare(b.date||'')||a.time.localeCompare(b.time));
 for(let i=0;i<sorted.length;i++){
  const item=sorted[i];if(item.road||!item.place)continue;
  const prior=sorted.slice(0,i).reverse().find(p=>p.date===item.date&&p.road&&p.recognition.pointConfidence>=.93&&Math.abs(clockMinutes(p.time)-clockMinutes(item.time))<=45),next=sorted.slice(i+1).find(p=>p.date===item.date&&p.road&&p.recognition.pointConfidence>=.93&&Math.abs(clockMinutes(p.time)-clockMinutes(item.time))<=45);
  const possibilities=item.routeOptions;
  let road=prior&&next&&prior.road===next.road?prior.road:!next?prior?.road:!prior?next?.road:'';
  if(item.transition&&prior&&next&&prior.road!==next.road&&possibilities.includes(prior.road)&&possibilities.includes(next.road)){road=next.road;item.recognition.transitionFrom=prior.road;item.recognition.transitionTo=next.road;}

  if(item.recognition.pointConfidence<.93)road='';
  if(road&&possibilities.length&&!possibilities.includes(road))road='';
  // 仅共享入口、出口允许邻接路线补足，未知地点不借用路线。
  if(road&&possibilities.length){item.road=road;item.recognition.method+=' + 相邻路线锚点';item.recognition.issues=item.recognition.issues.filter(i=>i!=='路线需要确认');item.recognition.autoAccepted=item.recognition.issues.length===0;item.reason=item.recognition.issues.length?item.recognition.issues.join('，'):item.recognition.method;}
 }
 propagateRouteContext(items);
 applyRouteContext(items);
 for(const item of items)if(/^(?:朝阳立交|朝阳互通立交区|柴达木路高速路口|高速入口)$/.test(item.place)&&item.recognition.pointConfidence>=.93)item.recognition.sharedPlace=item.place;
 applyLearnedPatrolSequence(items);
 applyPatrolTrajectory(items);
 // 隧道左右幅由通往收费站的相对时序决定，不使用照片文件名。
 for(const item of sorted){if(item.place==='大酉山隧道'&&item.road==='west'){const toll=sorted.filter(p=>p.date===item.date&&p.place==='西宁西收费站');const later=toll.find(p=>p.time>item.time),earlier=toll.filter(p=>p.time<item.time).at(-1);if(later||earlier){item.direction=later?'西宁往湟源':'湟源往西宁';item.place=`大酉山隧道（${later?'右':'左'}幅）`;}}}
 return items;
}
export function acceptedEvent(event){return Boolean(event.confirmed||event.recognition?.autoAccepted);}
export function routeSegments(events){
 const sorted=[...events].filter(e=>e.time).sort((a,b)=>(a.date||'').localeCompare(b.date||'')||a.time.localeCompare(b.time));const segments=[];
 const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
 for(const event of sorted){const last=segments.at(-1),gap=last?minutes(event.time)-minutes(last.end):0;
  if(!last||last.road!==event.road||last.date!==event.date||gap>90){segments.push({road:event.road||'',date:event.date||'',start:event.time,end:event.time,events:[event]});}
  else{last.end=event.time;last.events.push(event);}
 }
 return segments;
}
export function batchSummary(items){
 const times=items.filter(p=>p.time).map(p=>p.time).sort();const dates=items.map(p=>p.date).filter(Boolean);const date=[...new Set(dates)].length===1?dates[0]:'';
 const roads=[...new Set(items.map(p=>p.road).filter(Boolean))];
 let knownDistance=0,segments=0;
 const byTime=[...items].filter(p=>p.time).sort((a,b)=>a.time.localeCompare(b.time));
 for(let i=1;i<byTime.length;i++){const a=byTime[i-1],b=byTime[i];if(a.road!==b.road||!a.stake||!b.stake)continue;const stake=s=>{const m=s.match(/K(\d+)\+(\d+)/);return m?Number(m[1])+Number(m[2])/1000:null;};const left=stake(a.stake),right=stake(b.stake);if(left!=null&&right!=null){knownDistance+=Math.abs(right-left);segments++;}}
 return {count:items.length,accepted:items.filter(p=>p.recognition?.autoAccepted).length,needsReview:items.filter(p=>!p.recognition?.autoAccepted).length,date,start:times[0]||'',end:times.at(-1)||'',roads,coveredDistance:segments?Number(knownDistance.toFixed(1)):null,distanceNote:'仅累加相邻已知桩号区间，缺少起终点或绕行时会低估，不等于实际车辆里程'};
}
