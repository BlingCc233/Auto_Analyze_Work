import fs from 'node:fs';
import {labelledSamples,evaluate} from './evaluate-recognition-corpus.js';
import {recognizePpOcrWasm} from '../server/ppocrv6-wasm.mjs';
import {formatPpOcrResult} from '../server/ppocrv6-runtime.mjs';
const part=Number(process.env.OCR_PART||0),parts=Number(process.env.OCR_PARTS||1),file=`data/workbench/recognition/reviewed-${part}.json`;
let output=[];try{output=JSON.parse(fs.readFileSync(file));}catch{}
const samples=labelledSamples(),report=evaluate(samples),failures=report.cases.filter(p=>!p.accepted||!p.timeCorrect||!p.roadCorrect||!p.placeCorrect);
for(const [index,row]of failures.entries()){
 if(index%parts!==part||output.some(p=>p.file===row.file))continue;
 const start=performance.now(),result=formatPpOcrResult(await recognizePpOcrWasm(fs.readFileSync(row.file),/png$/i.test(row.file)?'image/png':'image/jpeg'));
 output.push({file:row.file,...result,durationMs:Math.round(performance.now()-start)});fs.writeFileSync(file,JSON.stringify(output,null,2));console.log(output.length,row.file,Math.round(performance.now()-start),result.timeOcrText);
}
