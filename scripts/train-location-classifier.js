import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {labelledSamples,canonicalPlace} from './evaluate-recognition-corpus.js';
import {locationEvidence,photoCoordinates} from '../src/recognition-location.js';
import {cleanRecognitionText} from '../src/recognition-features.js';
import authorship from '../electron/history-authorship.cjs';
const history=JSON.parse(fs.readFileSync('data/workbench/history-all.json'));
const corpus=JSON.parse(fs.readFileSync('data/workbench/recognition/corpus-manifest.json'));
const native=fs.existsSync('data/workbench/recognition/corpus-ocr.json')?JSON.parse(fs.readFileSync('data/workbench/recognition/corpus-ocr.json')):[];
function roadOf(row){return row.roadNum.includes('西过境')?'west':row.roadNum.includes('S101')?'s101':'g6';}
function permitted(row){const record=corpus.find(p=>p.file===row.file);if(record)return record.trainingEligible;const matches=history.filter(p=>p.checkStartTime.startsWith(row.date)&&roadOf(p)===row.expected.road);return matches.length&&matches.every(p=>authorship.recordAuthorship(p).trainingEligible);}
const points=[
 ['海东主线收费站',/海东(?:主线)?收费站/],['平安收费站',/平安(?:主线)?收费站/],['西宁西收费站',/西宁西收费站/],['西宁东收费站',/西宁东收费[口站]/],['大酉山隧道',/大酉山隧道/],['互助主线收费站',/互助(?:主线)?收费站/],['互助南收费站',/互助南收费站/],['互助东收费站',/互助东收费站/],['塘川收费站',/塘川/],['西钢匝道',/西钢/],['曹家堡西收费站',/曹家堡西收费站/],['曹家堡东收费站',/曹家堡东收费站/],['曹家堡机场匝道',/曹家堡机场匝道/],['峡口立交',/峡口匝道/],['站西巷匝道',/站西巷/],['韵家口匝道入口',/进入s101|s101入口|s101西宁高速互助方向匝道|韵家口立交互助方向|互助匝道入口/i],['韵家口匝道出口',/出s101|互助匝道出口/i],['高速入口',/高速入口|高速路口|同仁路口驶入|从胜利路出发/],['朝阳立交',/朝阳|韩阳/],['柴达木路高速路口',/柴达木路/],['西过境出口',/西过境出口|高速出口/],['韵家口匝道',/韵家口立交/]
];
const output=[];
function add(file,date,road,place,text,verified,source){const location=locationEvidence(text),coordinate=photoCoordinates(text);if(!location.specific&&!coordinate&&cleanRecognitionText(text).length<5)return;if(output.some(p=>p.file===file))return;output.push({file,date,road,place:canonicalPlace(place),location:location.specific?location.key:'',coordinate,imageHash:createHash('sha256').update(fs.readFileSync(file)).digest('hex'),verified,source,text});}
for(const row of labelledSamples()){if(permitted(row))add(row.file,row.date,row.expected.road,row.expected.place,row.photo.ocrText,true,'manual');}
for(const row of corpus){if(!row.trainingEligible)continue;const photo=native.find(p=>p.file===row.file);if(!photo)continue;const label=points.find(([,pattern])=>pattern.test(row.attachmentName));if(!label)continue;
 const place=label[0],text=photo.ocrText||'';
 // A named attachment is accepted as supervision only if its place also occurs in the record narrative.
 const pointPattern=points.find(p=>p[0]===place)[1];const narrativeSupports=pointPattern.test(row.narrative)||place==='高速入口'&&/进入管辖路段/.test(row.narrative)||place==='朝阳立交'&&/朝阳/.test(row.narrative);
 if(!narrativeSupports)continue;add(row.file,row.date,row.road,place,text,false,'official-attachment-and-narrative');
}
const safe=output.map(({file,text,...p})=>p);
fs.writeFileSync('src/location-knowledge.js',`// Creator-filtered location and coordinate references. Dates are used only to exclude same-day evaluation samples.\nexport default ${JSON.stringify(safe)};\n`);
fs.writeFileSync('data/workbench/recognition/location-training.json',JSON.stringify(output,null,2));
console.log(JSON.stringify({samples:output.length,dates:new Set(output.map(p=>p.date)).size,locations:new Set(output.map(p=>p.location).filter(Boolean)).size,coordinates:output.filter(p=>p.coordinate).length,verified:output.filter(p=>p.verified).length},null,2));
