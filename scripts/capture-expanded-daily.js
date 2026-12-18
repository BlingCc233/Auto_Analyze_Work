import fs from 'node:fs';
import {recognizePpOcrWasm} from '../server/ppocrv6-wasm.mjs';
import {formatPpOcrResult} from '../server/ppocrv6-runtime.mjs';
const part=Number(process.env.OCR_PART||0),parts=Number(process.env.OCR_PARTS||1),outputFile=`data/workbench/recognition/daily-expanded-${part}.json`;
let cache=[];for(const file of ['data/workbench/recognition/live-multiroute.json','data/workbench/recognition/261211-final.json','data/workbench/recognition/live-scene.json',outputFile])if(fs.existsSync(file))cache.push(...JSON.parse(fs.readFileSync(file)));
const output=[];let index=0;
for(const folder of fs.readdirSync('daily').sort()){
 if(!fs.statSync('daily/'+folder).isDirectory())continue;
 for(const name of fs.readdirSync('daily/'+folder).filter(p=>/\.(jpe?g|png)$/i.test(p)).sort()){
  if(index++%parts!==part)continue;const file=`daily/${folder}/${name}`;let row=cache.find(p=>p.file===file);
  if(!row){const start=performance.now(),result=formatPpOcrResult(await recognizePpOcrWasm(fs.readFileSync(file),/png$/i.test(file)?'image/png':'image/jpeg',{reviewScene:false}));row={file,...result,durationMs:Math.round(performance.now()-start)};}
  output.push(row);fs.writeFileSync(outputFile,JSON.stringify(output,null,2));console.log(output.length,file,row.timeOcrText);
 }
}
