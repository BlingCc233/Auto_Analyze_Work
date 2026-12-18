import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { recognizeNativeImage } from '../server/native-ocr.mjs';
const folders=process.argv.slice(2).length?process.argv.slice(2):['261201','261208','261211','261212'];
await mkdir('data/workbench/recognition',{recursive:true});
const output=[];
for(const folder of folders){
  const files=(await readdir(`daily/${folder}`)).filter(f=>/\.(jpg|jpeg|png)$/i.test(f)).sort();
  for(const name of files){const file=`daily/${folder}/${name}`;
    const result=await recognizeNativeImage({mimeType:/png$/i.test(file)?'image/png':'image/jpeg',dataBase64:(await readFile(file)).toString('base64')});
    output.push({file,...result});
    await writeFile(process.env.OCR_CAPTURE_OUTPUT || 'data/workbench/recognition/live-baseline.json',JSON.stringify(output,null,2));
    console.log(`${output.length} ${file} clock=${result.timeOcrText}`);
  }
}
