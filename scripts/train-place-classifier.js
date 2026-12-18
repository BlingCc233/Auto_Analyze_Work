import fs from 'node:fs';
import { cleanRecognitionText,nearestPlace,normalizePlace } from '../src/recognition-features.js';
import authorshipModule from '../electron/history-authorship.cjs';
const {recordAuthorship}=authorshipModule;
const history=JSON.parse(fs.readFileSync('data/workbench/history-all.json','utf8'));
const numberMap=new Map(history.map(r=>[String(r.recordNum).padStart(5,'0'),r]));
const recordsFor=(date,road)=>history.filter(r=>r.checkStartTime?.startsWith(date)&&(road==='west'?/西过境/.test(r.roadNum):road==='s101'?/S101/.test(r.roadNum):/G6/.test(r.roadNum)&&!/西过境/.test(r.roadNum)));
const prototypes=[];
const add=(entry,label,date,authors)=>{
  if(!authors.length||!authors.every(r=>recordAuthorship(r).trainingEligible))return;
  const text=cleanRecognitionText(entry.text||entry.ocrText||'');if(text.length<4||!label.place)return;
  const location=(entry.text||entry.ocrText||'').split(/\r?\n/).find(line=>/(?:西宁市|海东市)[·.：:\s]/.test(line))||'';
  prototypes.push({text,location:cleanRecognitionText(location),file:entry.file,road:label.road,place:label.place,kind:label.kind||'日常巡查',date,sourceCount:authors.length});
};
const kindFor=event=>({construction:'施工监管',construction_supervision:'施工监管',overload:'治超检查',overload_control:'治超检查',accident:'事故处置'})[event]||'日常巡查';
for(const directory of ['history','history-corpus']){
 const truth=JSON.parse(fs.readFileSync(`data/${directory}/ground-truth.json`,'utf8'));
 for(const source of ['ppocrv6-ocr.json','vision-ocr.json']){
  const path=`data/${directory}/${source}`;if(!fs.existsSync(path))continue;
  const entries=JSON.parse(fs.readFileSync(path,'utf8'));
  for(const row of truth){if(!row.include)continue;const entry=entries.find(e=>e.file===`data/${directory}/${row.recordId}/${row.file}`);if(!entry)continue;const author=numberMap.get(String(row.recordId).padStart(5,'0'));add(entry,{road:row.route,place:row.benchmarkPoint,kind:kindFor(row.eventType)},row.expectedTime?.slice(0,10),author?[author]:[]);}
 }
}
for(const prefix of ['known-daily','recent-daily']){
 const truth=JSON.parse(fs.readFileSync(`data/${prefix}-ground-truth.json`,'utf8'));
 const ocr=JSON.parse(fs.readFileSync(`data/${prefix}-ppocrv6-ocr.json`,'utf8'));
 for(const [folder,name,time,road,place,include,group,event]of truth){if(!include)continue;const entry=ocr.find(e=>e.file===`daily/${folder}/${name}`);if(!entry)continue;const date=`20${folder.slice(0,2)}-${folder.slice(2,4)}-${folder.slice(4,6)}`;add(entry,{road,place,kind:kindFor(event)},date,recordsFor(date,road));}
}
const seen=new Set();const unique=prototypes.filter(p=>{const key=`${p.text}|${p.road}|${p.place}`;if(seen.has(key))return false;seen.add(key);return true;});
fs.writeFileSync('src/place-knowledge.js',`// Generated from creator-filtered, manually labelled historical photos. No time or filename targets.\nexport default ${JSON.stringify(unique,null,2)};\n`);
const results=unique.map(p=>{const prediction=nearestPlace(p.text,unique,{excludeDate:p.date,locationHint:p.location});return {expected:normalizePlace(p.place),road:p.road,actual:prediction?.place||'',predictedRoad:prediction?.road||'',score:prediction?.score||0,margin:prediction?.margin||0,date:p.date};});
const auto=results.filter(r=>r.score>=.78&&r.margin>=.13);
console.log(JSON.stringify({prototypes:unique.length,dates:new Set(unique.map(p=>p.date)).size,leaveDateOut:{samples:results.length,placeCorrect:results.filter(r=>r.expected===r.actual).length,routeCorrect:results.filter(r=>r.road===r.predictedRoad).length,autoCount:auto.length,autoPlaceCorrect:auto.filter(r=>r.expected===r.actual).length}},null,2));
fs.writeFileSync('data/workbench/recognition/training-evaluation.json',JSON.stringify({results,prototypes:unique.length},null,2));
