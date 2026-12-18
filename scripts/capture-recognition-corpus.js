import fs from 'node:fs';
import {recognizePpOcrWasm} from '../server/ppocrv6-wasm.mjs';
import {formatPpOcrResult} from '../server/ppocrv6-runtime.mjs';
const manifest=JSON.parse(fs.readFileSync('data/workbench/recognition/corpus-manifest.json','utf8')).filter(p=>p.trainingEligible);
const outputFile='data/workbench/recognition/corpus-ocr.json';let existing=[];try{existing=JSON.parse(fs.readFileSync(outputFile,'utf8'));}catch{}
const output=[...existing];
for(const [index,row]of manifest.entries()){
 if(output.some(p=>p.file===row.file))continue;
 const start=performance.now();const result=formatPpOcrResult(await recognizePpOcrWasm(fs.readFileSync(row.file),/\.png$/i.test(row.file)?'image/png':'image/jpeg',{reviewScene:process.env.OCR_SCENE_REVIEW==='true'}));
 output.push({file:row.file,...result,durationMs:Math.round(performance.now()-start)});
 fs.writeFileSync(outputFile,JSON.stringify(output,null,2));console.log(index+1,manifest.length,row.file,Math.round(performance.now()-start),result.timeOcrText);
}
