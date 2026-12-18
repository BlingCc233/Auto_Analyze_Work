import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {sceneEvidence} from '../server/scene-vision.mjs';
import {recordAuthorship} from '../electron/history-authorship.cjs';
import {readDate} from '../src/time-evidence.js';
import {canonicalTrajectoryPlace} from '../src/trajectory-network.js';
const directory='data/workbench/recognition';
const read=(file,fallback=[])=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):fallback;
const save=(file,value)=>fs.writeFileSync(file,JSON.stringify(value));
const history=read('data/workbench/history-all.json');
const eligible=history.filter(row=>recordAuthorship(row).trainingEligible&&!['1','true'].includes(String(row.isDelete)));
const byRecord=new Map(history.map(row=>[String(row.recordNum).padStart(5,'0'),row]));
const route=row=>/西过境/.test(row.roadNum)?'west':/S101/.test(row.roadNum)?'s101':/G6|京藏/.test(row.roadNum)?'g6':'';
const canon=value=>canonicalTrajectoryPlace(String(value||'')).replace(/^海东收费站$/,'海东主线收费站').replace(/^互助收费站$/,'互助主线收费站');
const kind=value=>({construction:'施工监管',construction_supervision:'施工监管',overload:'治超检查',overload_control:'治超检查',accident:'事故处置'})[value]||'日常巡查';
const minute=value=>{const m=String(value).match(/(\d{1,2})[:时](\d{2})/);return m?Number(m[1])*60+Number(m[2]):null;};
const matchers=[
 ['柴达木路高速路口',/柴达木路高速路口/],['朝阳互通立交区',/朝阳(?:互通立交区|互通|立交)/],
 ['海东主线收费站',/海东(?:主线)?收费站/],['西宁东收费站',/西宁东收费站/],['平安收费站',/平安收费站/],['曹家堡西收费站',/曹家堡西收费站/],
 ['韵家口匝道入口',/(?:韵家口|互助)匝道入口/],['韵家口匝道出口',/(?:韵家口|互助)匝道出口/],
 ['互助主线收费站',/互助(?:主线)?收费站/],['互助东收费站',/互助东收费站/],['互助南收费站',/互助南收费站/],['塘川匝道',/塘川(?:收费站|匝道)/],
 ['大酉山隧道（右幅）',/大酉山隧道\s*[（(]?右(?:幅)?/],['大酉山隧道（左幅）',/大酉山隧道\s*[（(]?左(?:幅)?/],
 ['西宁西收费站',/西宁西收费站/],['西钢匝道',/西钢(?:匝道|收费站|出口)/],['西过境出口',/西过境(?:匝道)?出口/],
 ['高速入口',/同仁路口驶入高速|西过境匝道入口/],['站西巷匝道',/站西巷(?:匝道)?/],
];
function siteRoad(road,place){
 if(/互助(?:主线|南|东)收费站|韵家口匝道|塘川/.test(place))return 's101';
 if(/大酉山隧道|西宁西收费站|西钢|西过境出口/.test(place))return 'west';
 if(/海东主线收费站|西宁东收费站|平安收费站|曹家堡|站西巷/.test(place))return 'g6';
 return road;
}
function extract(record){
 const road=route(record);if(!road)return [];
 const text=String(record.describes||''),times=[...text.matchAll(/(\d{1,2})[时:：](\d{1,2})(?:分)?/g)],points=[];
 for(let i=0;i<times.length;i++){
  const t=times[i],time=Number(t[1])*60+Number(t[2]);if(Number(t[1])>23||Number(t[2])>59)continue;
  const clause=text.slice(t.index+t[0].length,times[i+1]?.index??text.length).split(/巡查期间/)[0];
  let place=matchers.map(([name,pattern])=>({name,match:pattern.exec(clause)})).filter(p=>p.match).sort((a,b)=>a.match.index-b.match.index)[0]?.name;
  if(!place&&/进入(?:管辖路段)?\s*(?:S101|西宁高速)/.test(clause)&&road==='s101')place='韵家口匝道入口';
  if(!place&&/驶离S101|离开S101/.test(clause)&&road==='s101')place='韵家口匝道出口';
  if(!place&&/进入管辖路段|进入G6|驶入高速/.test(clause))place='高速入口';
  if(!place&&/驶离|离开管辖路段/.test(clause)&&road==='west')place='西过境出口';
  if(!place)continue;
  points.push({time,road:siteRoad(road,place),place:canon(place),recordNum:record.recordNum,kind:/联席会|参加.*会议/.test(clause)?'其他工作':'日常巡查'});
 }
 return points;
}
const traces=[];
const crews=new Map();
for(const record of eligible){
 const date=record.checkStartTime?.slice(0,10),people=String(record.personIds||record.personNames||'').split(/[;,、]/).map(s=>s.trim()).filter(Boolean).sort().join('|');
 if(!date||!people)continue;
 const points=extract(record);if(!points.length)continue;
 const key=date+'|'+people;if(!crews.has(key))crews.set(key,{date,points:[]});crews.get(key).points.push(...points);
}
for(const group of crews.values()){
 const sorted=group.points.sort((a,b)=>a.time-b.time),parts=[];
 for(const point of sorted){const part=parts.at(-1);if(!part||point.time-part.at(-1).time>150)parts.push([point]);else part.push(point);}
 for(const points of parts)if(points.length>=2)traces.push({date:group.date,points});
}
const ocr=new Map();
for(const file of ['corpus-ocr.json','daily-expanded-0.json','daily-expanded-1.json','261027-native-current.json','261211-native.json','261218-lettering-v3.json','all-daily-current.json','corpus-current.json'])for(const row of read(directory+'/'+file))if(row.ok!==false)ocr.set(row.file,row);
for(const prefix of ['known-daily','recent-daily'])for(const row of read(`data/${prefix}-ppocrv6-ocr.json`))if(!ocr.has(row.file))ocr.set(row.file,row);
for(const folder of ['history','history-corpus'])for(const row of read(`data/${folder}/ppocrv6-ocr.json`))if(!ocr.has(row.file))ocr.set(row.file,row);
const labels=new Map();
for(const folder of ['history','history-corpus'])for(const truth of read(`data/${folder}/ground-truth.json`)){
 const author=byRecord.get(String(truth.recordId).padStart(5,'0'));if(!truth.include||!truth.benchmarkPoint||!author||!recordAuthorship(author).trainingEligible)continue;
 labels.set(`data/${folder}/${truth.recordId}/${truth.file}`,{date:truth.expectedTime?.slice(0,10),road:truth.route,place:canon(truth.benchmarkPoint),kind:kind(truth.eventType),source:'manual-official'});
}
for(const prefix of ['known-daily','recent-daily'])for(const [folder,name,time,road,place,include,,event]of read(`data/${prefix}-ground-truth.json`)){
 if(include&&place)labels.set(`daily/${folder}/${name}`,{date:`20${folder.slice(0,2)}-${folder.slice(2,4)}-${folder.slice(4)}`,road,place:canon(place),kind:kind(event),source:'manual-local'});
}
const manifests=[...read(directory+'/corpus-manifest.json'),...read(directory+'/official-expanded-manifest.json')].filter(row=>row.trainingEligible);
for(const row of manifests){
 if(labels.has(row.file))continue;
 const image=ocr.get(row.file),time=minute(image?.timeEvidence?.value||image?.timeOcrText);if(time===null||image?.timeEvidence?.conflict)continue;
 const record=byRecord.get(String(row.recordNum).padStart(5,'0'));if(!record||!recordAuthorship(record).trainingEligible)continue;
 const candidates=extract(record).map(p=>({...p,gap:Math.abs(p.time-time)})).filter(p=>p.gap<=3).sort((a,b)=>a.gap-b.gap);
 if(candidates.length&&(!candidates[1]||candidates[1].place===candidates[0].place||candidates[1].gap>candidates[0].gap+1)){
  const p=candidates[0];labels.set(row.file,{date:row.date,road:p.road,place:p.place,kind:p.kind,source:'official-attachment-time'});
 }
}
const files=new Set(manifests.map(row=>row.file));
function walk(folder){for(const entry of fs.readdirSync(folder,{withFileTypes:true})){const file=folder+'/'+entry.name;if(entry.isDirectory())walk(file);else if(/\.(jpe?g|png)$/i.test(entry.name))files.add(file);}}
walk('daily');for(const file of labels.keys())files.add(file);
// Local photos can inherit a label only from an unambiguous, creator-eligible
// official checkpoint at the independently recognized capture date and time.
for(const file of files){
 if(!file.startsWith('daily/')||labels.has(file))continue;
 const row=ocr.get(file),date=row?.timeEvidence?.date||readDate(row?.ocrText||''),time=minute(row?.timeEvidence?.value||row?.timeOcrText);
 if(!date||time===null||!row?.timeEvidence?.reliable)continue;
 const matches=traces.filter(t=>t.date===date).flatMap(t=>t.points).filter(p=>Math.abs(p.time-time)<=2);
 const unique=[...new Map(matches.map(p=>[p.road+'|'+p.place,p])).values()];
 if(unique.length===1){const p=unique[0];labels.set(file,{date,road:p.road,place:p.place,kind:p.kind,source:'unique-official-time'});}
}
let correctedLabels=0,rejectedManualConflicts=0;
for(const [file,label]of labels){
 label.road=siteRoad(label.road,label.place);
 const lines=(ocr.get(file)?.geometry?.lines||[]).filter(p=>['facility-lettering','red-facility-name','server-scene-rec'].includes(p.source));
 let name=lines.find(p=>p.score>=.85&&/^(?:海东|西宁东|西宁西|互助东|互助南)(?:收费站)?$/.test(p.text))?.text;
 if(!name&&lines.some(p=>p.score>=.75&&/^西宁.$/.test(p.text)))name=label.road==='g6'?'西宁东':label.road==='west'?'西宁西':'';
 const place=name?canon(name.replace(/收费站$/,'')==='海东'?'海东主线收费站':name.replace(/收费站$/,'')+'收费站'):'';
 if(place&&place!==label.place){
  if(label.source.startsWith('manual')){labels.delete(file);rejectedManualConflicts++;}
  else {label.place=place;label.road=siteRoad(label.road,place);label.source='official-time-scene-corrected';correctedLabels++;}
 }
}
console.log(JSON.stringify({stage:'indexed',officialRecords:eligible.length,trips:traces.length,imageFiles:files.size,initialLabels:labels.size}));
const cacheFile=directory+'/patrol-image-features.json',cache=new Map(read(cacheFile).filter(row=>row.features?.length===1536).map(row=>[row.hash,row]));
const imageRows=[];let computed=0,missing=0,index=0;
for(const file of files){
 index++;if(!fs.existsSync(file)){missing++;continue;}
 const buffer=fs.readFileSync(file),hash=crypto.createHash('sha256').update(buffer).digest('hex');let cached=cache.get(hash);
 if(!cached){
  const evidence=await sceneEvidence(buffer,/\.png$/i.test(file)?'image/png':'image/jpeg');
  if(!evidence?.features?.length)throw Error('Visual feature model unavailable');
  cached={hash,features:evidence.features,scene:evidence.kind,margin:evidence.margin};cache.set(hash,cached);computed++;
  if(computed%10===0){save(cacheFile,[...cache.values()]);console.log(JSON.stringify({stage:'visual-features',processed:index,total:files.size,computed,cached:cache.size}));}
 }
 const row=ocr.get(file),label=labels.get(file);imageRows.push({file,hash,...cached,label,date:label?.date||row?.timeEvidence?.date||readDate(row?.ocrText||''),time:minute(row?.timeEvidence?.value||row?.timeOcrText)});
}
save(cacheFile,[...cache.values()]);save(directory+'/patrol-image-training.json',imageRows);
// Insert independently labelled local stops into the unique matching crew's
// timeline. This includes legitimate extra stops absent from routine templates.
for(const image of imageRows){
 if(!image.label||!image.label.source.startsWith('manual')||image.time===null)continue;
 const possible=traces.filter(t=>t.date===image.label.date&&t.points.some(p=>p.road===image.label.road)&&image.time>=t.points[0].time-5&&image.time<=t.points.at(-1).time+5);
 if(possible.length!==1)continue;
 const trace=possible[0],near=trace.points.filter(p=>Math.abs(p.time-image.time)<=2&&p.road===image.label.road);
 if(near.length===1){near[0].place=image.label.place;near[0].kind=image.label.kind;}
 else if(!near.length)trace.points.push({time:image.time,road:image.label.road,place:image.label.place,kind:image.label.kind});
}
const vocabulary=[],stateIds=new Map();
function state(point){const place=canon(point.place),road=siteRoad(point.road,place),key=road+'|'+place;if(!stateIds.has(key)){stateIds.set(key,vocabulary.length);vocabulary.push({road,place,scene:/隧道/.test(place)?'tunnel':/收费站/.test(place)?'toll':/入口/.test(place)?'entry':/出口|高速路口/.test(place)?'exit':/匝道/.test(place)?'ramp':'road'});}return stateIds.get(key);}
const skeletons=new Map();
for(const trace of traces){
 const sorted=trace.points.sort((a,b)=>a.time-b.time),points=[];
 for(const p of sorted){if(p.kind!=='日常巡查'&&p.kind!=='其他工作')continue;const previous=points.at(-1);if(previous&&p.road===previous.road&&p.place===previous.place&&p.time-previous.time<=3)continue;points.push(p);}
 if(points.length<2)continue;
 const states=points.map(state),key=states.join(',');if(!skeletons.has(key))skeletons.set(key,{states,observations:[]});
 skeletons.get(key).observations.push({date:trace.date,deltas:points.slice(1).map((p,i)=>Math.max(1,p.time-points[i].time))});
}
const conflicts=new Map();for(const image of imageRows.filter(p=>p.label)){const key=image.label.road+'|'+image.label.place;if(!conflicts.has(image.hash))conflicts.set(image.hash,new Set());conflicts.get(image.hash).add(key);}
const visual=[];
for(const image of imageRows){
 if(!image.label||conflicts.get(image.hash)?.size!==1)continue;
 const work=/施工|监管|事故|治超|隐患|处理点/.test(image.label.place)||image.label.kind!=='日常巡查';
 const id=work?state({road:'',place:'沿途工作现场'}):state(image.label);if(visual.some(p=>p.hash===image.hash&&p.state===id))continue;
 const bytes=Buffer.from(image.features.map(value=>(Math.max(-127,Math.min(127,Math.round(value*127)))+256)%256));
 visual.push({state:id,date:image.label.date,hash:image.hash,vector:bytes.toString('base64')});
}
const templates=[...skeletons.values()];
const model={version:1,featureModel:'CLIP-ViT-B-32-three-crops',vocabulary,templates,visual,training:{eligibleRecords:eligible.length,trips:traces.length,templates:templates.length,imageFiles:imageRows.length,labelledImages:imageRows.filter(p=>p.label).length,visualExamples:visual.length,unlabelledImages:imageRows.filter(p=>!p.label).length,conflictingImageHashes:[...conflicts.values()].filter(v=>v.size>1).length}};
fs.writeFileSync('src/patrol-sequence-knowledge.js','// Learned whole-trip checkpoint sequences and masked-scene image features.\nexport default '+JSON.stringify(model)+';\n');
save(directory+'/patrol-sequence-training-report.json',{...model.training,missingFiles:missing,correctedLabels,rejectedManualConflicts,computedFeatures:computed,localDailyFiles:imageRows.filter(p=>p.file.startsWith('daily/')).length,labelSources:imageRows.filter(p=>p.label).reduce((a,p)=>(a[p.label.source]=(a[p.label.source]||0)+1,a),{})});
console.log(JSON.stringify({stage:'trained',...read(directory+'/patrol-sequence-training-report.json')},null,2));
