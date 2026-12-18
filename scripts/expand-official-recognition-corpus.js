import fs from 'node:fs';
import {CdpOfficialBridge}from '../server/official-cdp-bridge.mjs';
import authorship from '../electron/history-authorship.cjs';
const history=JSON.parse(fs.readFileSync('data/workbench/history-all.json'));
const candidates=history.filter(p=>authorship.recordAuthorship(p).trainingEligible&&p.checkStartTime>='2026-09-01'&&p.checkStartTime<='2026-12-17').sort((a,b)=>a.checkStartTime.localeCompare(b.checkStartTime));
const selected=[];
for(const month of ['2026-09','2026-10','2026-11','2026-12'])for(const road of ['west','s101','g6']){
 const rows=candidates.filter(p=>p.checkStartTime.startsWith(month)&&(road==='west'?p.roadNum.includes('西过境'):road==='s101'?p.roadNum.includes('S101'):p.roadNum.includes('G6')&&!p.roadNum.includes('西过境')));
 const row=rows.at(-1);if(row&&!selected.some(p=>p.recordId===row.recordId))selected.push(row);
}
const bridge=new CdpOfficialBridge({cdpEndpoint:'http://127.0.0.1:9333',logger:{log(){},error(){}}});
const manifestFile='data/workbench/recognition/official-expanded-manifest.json';let output=[];try{output=JSON.parse(fs.readFileSync(manifestFile));}catch{}
let socket;let sequence=0;const waiting=new Map();
function call(method,params){return new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{waiting.delete(id);reject(new Error('Read timed out'));},60000);waiting.set(id,{resolve:v=>{clearTimeout(timer);resolve(v)},reject});socket.send(JSON.stringify({id,method,params}));});}
try{
 const {official,page}=await bridge._connectBest();socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(r=>socket.addEventListener('open',r));socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&waiting.has(m.id)){const p=waiting.get(m.id);waiting.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);}});
 for(const row of selected){
  const detail=await official._recordDetail(row.recordId);const root=`data/workbench/recognition/official-images/${row.recordNum}`;fs.mkdirSync(root,{recursive:true});
  for(const [index,attachment]of (detail.listAtt||[]).entries()){
   const file=`${root}/${String(index+1).padStart(2,'0')}.jpg`;if(output.some(p=>p.file===file)&&fs.existsSync(file))continue;
   const result=await call('Runtime.evaluate',{expression:`(async()=>{const v=[...document.querySelectorAll('*')].map(e=>e.__vue__).find(v=>v&&v.$util?.com_getFileStream);if(!v)throw new Error('附件读取组件不可用');const url=await v.$util.com_getFileStream(${JSON.stringify(attachment.storageId)});const blob=await(await fetch(url)).blob();const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(blob);});return data;})()`,awaitPromise:true,returnByValue:true});
   if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);const encoded=result.result.value;const buffer=Buffer.from(encoded.split(',')[1]||'','base64');if(buffer.length<100)throw new Error('Empty image');fs.writeFileSync(file,buffer);
   output.push({file,recordNum:row.recordNum,date:row.checkStartTime.slice(0,10),road:row.roadNum.includes('西过境')?'west':row.roadNum.includes('S101')?'s101':'g6',trainingEligible:true,creatorStatus:'identified',attachmentName:attachment.name,narrative:row.describes,start:row.checkStartTime,end:row.checkEndTime});
   fs.writeFileSync(manifestFile,JSON.stringify(output,null,2));console.log(row.recordNum,index+1,attachment.name,buffer.length);
  }
 }
}finally{socket?.close();bridge.dispose();}
console.log('downloaded',output.length,'records',selected.length);
