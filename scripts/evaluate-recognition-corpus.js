import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {classifyPhotoBatch,batchSummary} from '../src/photo-classifier.js';
import {normalizePlace} from '../src/recognition-features.js';
export function canonicalPlace(value=''){
 const aliases={'高速入口':'同仁路口驶入高速','朝阳互通立交区':'朝阳立交','西钢出口':'西钢匝道','塘川匝道':'塘川收费站','峡口匝道':'峡口立交'};
 const p=normalizePlace(value).replace(/（[左右]幅）|\([左右]幅\)/g,'');return aliases[p]||p;
}
export function labelledSamples(){
 const output=[];
 for(const prefix of ['known-daily','recent-daily']){
  const truth=JSON.parse(fs.readFileSync(`data/${prefix}-ground-truth.json`));const cache=JSON.parse(fs.readFileSync(`data/${prefix}-ppocrv6-ocr.json`));
  for(const [folder,name,time,road,place,include,group,kind]of truth){if(!include||!place)continue;const file=`daily/${folder}/${name}`,entry=cache.find(p=>p.file===file);if(entry)output.push({file,date:`20${folder.slice(0,2)}-${folder.slice(2,4)}-${folder.slice(4)}`,expected:{time,road,place:canonicalPlace(place)},photo:{...entry,ocrText:entry.text,timeOcrText:entry.timeText}});}
 }
 for(const directory of ['history','history-corpus']){
  const truth=JSON.parse(fs.readFileSync(`data/${directory}/ground-truth.json`));
  const p=`data/${directory}/${directory==='history'?'ppocrv6':'vision'}-ocr.json`,cache=JSON.parse(fs.readFileSync(p));
  for(const row of truth){if(!row.include||!row.benchmarkPoint||!row.expectedTime)continue;const file=`data/${directory}/${row.recordId}/${row.file}`,entry=cache.find(p=>p.file===file);if(entry)output.push({file,batch:`${directory}/${row.recordId}`,date:row.expectedTime.slice(0,10),expected:{time:row.expectedTime.slice(11,16),road:row.route,place:canonicalPlace(row.benchmarkPoint)},photo:{...entry,ocrText:entry.text,timeOcrText:entry.timeText}});}
 }
 // Native OCR supersedes old text-only captures, while labels stay unchanged.
 for(const file of ['data/workbench/recognition/live-multiroute.json','data/workbench/recognition/261211-final.json','data/workbench/recognition/corpus-ocr.json','data/workbench/recognition/daily-expanded-0.json','data/workbench/recognition/daily-expanded-1.json','data/workbench/recognition/reviewed-0.json','data/workbench/recognition/reviewed-1.json']){
  if(!fs.existsSync(file))continue;for(const photo of JSON.parse(fs.readFileSync(file))){const row=output.find(p=>p.file===photo.file);if(row)row.photo=photo;}
 }
 const sceneFile='data/workbench/recognition/scene-types.json';
 if(fs.existsSync(sceneFile))for(const scene of JSON.parse(fs.readFileSync(sceneFile))){const row=output.find(p=>p.file===scene.file);if(row)row.photo={...row.photo,sceneEvidence:scene};}
 for(const row of output){if(fs.existsSync(row.file))row.imageHash=createHash('sha256').update(fs.readFileSync(row.file)).digest('hex');}
 return output;
}
export function evaluate(samples,options={},classifier=classifyPhotoBatch){
 const dates=[...new Set(samples.map(p=>p.date))],batches=[...new Set(samples.map(p=>p.batch||p.date))],cases=[];
 for(const batch of batches){const rows=samples.filter(p=>(p.batch||p.date)===batch),date=rows[0].date,predictions=classifier(rows.map(p=>p.photo),{excludeDate:date,excludeHashes:samples.filter(p=>p.date===date).map(p=>p.imageHash).filter(Boolean),...options});
  for(const [i,actual]of predictions.entries()){const {file,expected}=rows[i];cases.push({file,date,expected,actual:{time:actual.time,road:actual.road,place:canonicalPlace(actual.place)},accepted:actual.recognition.autoAccepted,method:actual.recognition.method,issues:actual.recognition.issues,timeCorrect:actual.time===expected.time,roadCorrect:actual.road===expected.road,placeCorrect:canonicalPlace(actual.place)===expected.place});}
 }
 const accepted=cases.filter(p=>p.accepted);const summary={samples:cases.length,dates:dates.length,accepted:accepted.length,acceptedAllCorrect:accepted.filter(p=>p.timeCorrect&&p.roadCorrect&&p.placeCorrect).length,timeCorrect:cases.filter(p=>p.timeCorrect).length,roadCorrect:cases.filter(p=>p.roadCorrect).length,placeCorrect:cases.filter(p=>p.placeCorrect).length,acceptedErrors:accepted.filter(p=>!p.timeCorrect||!p.roadCorrect||!p.placeCorrect).length};return {summary,cases};
}
if(process.argv[1]?.endsWith('evaluate-recognition-corpus.js')){
 const classifier=process.env.BASELINE_CLASSIFIER?(await import('../data/workbench/recognition/baseline-photo-classifier.js')).classifyPhotoBatch:classifyPhotoBatch;
 const result=evaluate(labelledSamples(),{},classifier);const file=process.env.EVALUATION_OUTPUT||'data/workbench/recognition/expanded-baseline.json';fs.writeFileSync(file,JSON.stringify(result,null,2));console.log(JSON.stringify(result.summary,null,2));for(const c of result.cases.filter(p=>p.accepted&&(!p.timeCorrect||!p.roadCorrect||!p.placeCorrect)))console.log('ERROR',JSON.stringify(c));
}
