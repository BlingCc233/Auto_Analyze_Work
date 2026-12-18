import fs from 'node:fs';
import path from 'node:path';
import authorship from '../electron/history-authorship.cjs';
import {CdpOfficialBridge} from '../server/official-cdp-bridge.mjs';
const history=JSON.parse(fs.readFileSync('data/workbench/history-all.json','utf8'));
const bridge=new CdpOfficialBridge({cdpEndpoint:process.env.CDP_ENDPOINT||'http://127.0.0.1:9333',logger:{log(){},error(){}}});
const output=[];
try{
 const {official}=await bridge._connectBest();
 for(const source of ['history','history-corpus']){
  const root=`data/${source}`;
  for(const directory of fs.readdirSync(root).filter(name=>/^\d+$/.test(name))){
   const record=history.find(r=>String(r.recordNum).padStart(5,'0')===directory);
   if(!record)continue;const author=authorship.recordAuthorship(record);
   const files=fs.readdirSync(`${root}/${directory}`).filter(file=>/\.(jpg|jpeg|png)$/i.test(file)).sort();
   let detail;try{detail=await official._recordDetail(record.recordId);}catch(e){console.log('detail failed',directory,e.message);continue;}
   for(const [index,file]of files.entries())output.push({file:`${root}/${directory}/${file}`,recordNum:directory,date:record.checkStartTime.slice(0,10),road:record.roadNum.includes('西过境')?'west':record.roadNum.includes('S101')?'s101':'g6',trainingEligible:author.trainingEligible,creatorStatus:author.creatorStatus,attachmentName:detail.listAtt?.[index]?.name||'',narrative:record.describes,start:record.checkStartTime,end:record.checkEndTime});
   console.log(directory,files.length,author.trainingEligible);
   fs.writeFileSync('data/workbench/recognition/corpus-manifest.json',JSON.stringify(output,null,2));
  }
 }
}finally{bridge.dispose();}
console.log('corpus',output.length,'eligible',output.filter(p=>p.trainingEligible).length);
