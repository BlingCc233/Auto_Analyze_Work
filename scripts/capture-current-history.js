import fs from 'node:fs';
import {recognizeNativeImage} from '../server/native-ocr.mjs';
const output='data/workbench/recognition/corpus-current.json';
const previous=fs.existsSync(output)?JSON.parse(fs.readFileSync(output,'utf8')):[];
const rows=previous.filter(p=>p.ok&&p.ocrText),seen=new Set(rows.map(p=>p.file));
const files=JSON.parse(fs.readFileSync('data/workbench/recognition/corpus-manifest.json','utf8')).filter(p=>p.trainingEligible);
for(const item of files){
 if(seen.has(item.file))continue;
 const started=Date.now();
 try{
  const result=await recognizeNativeImage({dataBase64:fs.readFileSync(item.file).toString('base64'),mimeType:/\.png$/i.test(item.file)?'image/png':'image/jpeg'});
  rows.push({file:item.file,...result,ok:true});seen.add(item.file);
 }catch(error){console.error('FAILED',item.file,error.message);continue;}
 fs.writeFileSync(output,JSON.stringify(rows));
 console.log(JSON.stringify({processed:rows.length,total:files.length,file:item.file,ms:Date.now()-started}));
}
console.log('COMPLETE',rows.length,files.length);
