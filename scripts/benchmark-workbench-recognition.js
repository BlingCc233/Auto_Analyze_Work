import fs from 'node:fs';
import {classifyPhotoBatch,batchSummary} from '../src/photo-classifier.js';
import {normalizePlace} from '../src/recognition-features.js';
const files=['data/workbench/recognition/live-multiroute.json','data/workbench/recognition/261211-final.json'];
const truth=[...JSON.parse(fs.readFileSync('data/known-daily-ground-truth.json')),...JSON.parse(fs.readFileSync('data/recent-daily-ground-truth.json'))];
const rows=files.flatMap(file=>JSON.parse(fs.readFileSync(file,'utf8'))),folders=[...new Set(rows.map(p=>p.file.split('/')[1]))];
const reports=[];
for(const folder of folders){const date=`20${folder.slice(0,2)}-${folder.slice(2,4)}-${folder.slice(4)}`,photos=rows.filter(p=>p.file.includes(`/${folder}/`));const results=classifyPhotoBatch(photos,{excludeDate:date});
 const cases=results.map((p,i)=>{const label=truth.find(t=>photos[i].file===`daily/${t[0]}/${t[1]}`);return {file:photos[i].file,time:p.time,road:p.road,place:p.place,accepted:p.recognition.autoAccepted,issues:p.recognition.issues,expected:label?{time:label[2],road:label[3],place:normalizePlace(label[4])}:null,timeCorrect:label?p.time===label[2]:null,roadCorrect:label?p.road===label[3]:null,placeCorrect:label?normalizePlace(p.place).replace(/（[左右]幅）/g,'')===normalizePlace(label[4]).replace(/（[左右]幅）/g,''):null};});
 reports.push({folder,...batchSummary(results),labelled:cases.filter(p=>p.expected).length,acceptedRoadErrors:cases.filter(p=>p.accepted&&p.expected&&!p.roadCorrect).length,acceptedTimeErrors:cases.filter(p=>p.accepted&&p.expected&&!p.timeCorrect).length,cases});
}
fs.writeFileSync('data/workbench/recognition/multiroute-report.json',JSON.stringify({generatedAt:new Date().toISOString(),reports},null,2));
for(const {cases,...report}of reports){console.log(JSON.stringify(report));for(const p of cases.filter(p=>p.accepted&&p.expected&&(!p.roadCorrect||!p.timeCorrect||!p.placeCorrect)))console.log('CHECK',JSON.stringify(p));}
