import fs from 'node:fs';
import {labelledSamples} from './evaluate-recognition-corpus.js';
import {sceneEvidence}from '../server/scene-vision.mjs';
const files=[...JSON.parse(fs.readFileSync('data/workbench/recognition/261211-final.json')),...labelledSamples().map(p=>({file:p.file}))];
let output=[];const target='data/workbench/recognition/scene-types.json';try{output=JSON.parse(fs.readFileSync(target));}catch{}
for(const row of files){if(output.some(p=>p.file===row.file))continue;const start=performance.now(),evidence=await sceneEvidence(fs.readFileSync(row.file),/png$/i.test(row.file)?'image/png':'image/jpeg');output.push({file:row.file,...evidence});fs.writeFileSync(target,JSON.stringify(output,null,2));console.log(row.file,JSON.stringify(evidence),Math.round(performance.now()-start));}
