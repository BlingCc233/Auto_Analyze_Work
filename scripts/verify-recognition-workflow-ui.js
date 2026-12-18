import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createPatrol,createEvent} from '../src/workbench-model.js';
const origin='http://127.0.0.1:5174';
const page=await(await fetch(`http://127.0.0.1:9444/json/new?${encodeURIComponent(origin)}`,{method:'PUT'})).json();
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));
let sequence=0;const pending=new Map();
socket.addEventListener('message',event=>{const message=JSON.parse(event.data),request=pending.get(message.id);if(!request)return;pending.delete(message.id);message.error?request.reject(new Error(message.error.message)):request.resolve(message.result);});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const result=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;};
const p=createPatrol('2026-12-11');p.title='识别界面自动化测试更新建议';
const evidence={name:'sample.jpg',ocrText:'2026-12-11\n西宁西收费站',timeEvidence:{value:'10:00',reliable:true,confidence:.99,candidates:[]},mimeType:'image/png',dataBase64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZ1kAAAAASUVORK5CYII='};
const first={...createEvent(p),time:'09:00',text:'候选地点核对',recognition:{issues:['地点证据不足'],timeConfidence:.99,pointConfidence:.5,locationAlternatives:[{road:'g6',place:'平安收费站',confidence:.94}]},evidence:[]};
const second={...createEvent(p),recognition:{issues:['地点证据不足']},evidence:[evidence]};p.events=[first,second];
const database=expression=>`new Promise((resolve,reject)=>{const request=indexedDB.open('yunjiakou-workbench-v2',1);request.onupgradeneeded=()=>request.result.createObjectStore('workspace');request.onsuccess=()=>{const tx=request.result.transaction('workspace','readwrite'),store=tx.objectStore('workspace');${expression};tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error);};request.onerror=()=>reject(request.error);})`;
try{
 await new Promise(resolve=>setTimeout(resolve,1500));
 assert.equal(await evaluate('location.origin'),origin);
 await evaluate(database(`store.put(${JSON.stringify(p)},'workflow-test-record')`));
 // Merge this fixture into the existing isolated test-origin collection.
 await evaluate(database(`const read=store.get('records');read.onsuccess=()=>store.put([...(read.result||[]).filter(row=>row.id!==${JSON.stringify(p.id)}),${JSON.stringify(p)}],'records')`));
 await call('Page.reload',{ignoreCache:true});await new Promise(resolve=>setTimeout(resolve,1500));
 await evaluate(`document.querySelector('[data-open="${p.id}"]').click();document.querySelector('[data-tab="patrol"]').click();`);
 const mileage=await evaluate(`({value:Number(document.querySelector('[data-field="routeMileage.g6"]').value),needsReview:!!document.querySelector('[data-confirm-route-mileage="g6"]'),step:document.querySelector('[data-field="routeMileage.g6"]').step})`);
 assert.ok(Number.isInteger(mileage.value));assert.equal(mileage.needsReview,true);assert.equal(mileage.step,"1");
 await evaluate('document.querySelector("[data-confirm-route-mileage=\\"g6\\"]").click()');
 assert.equal(await evaluate('document.querySelector("[data-confirm-route-mileage=\\"g6\\"]")?.checked'),true);
 await evaluate(`document.querySelector('[data-tab="checkpoints"]').click()`);
 assert.equal(await evaluate('!!document.querySelector("[data-review-candidate]")'),true);
 await evaluate('document.querySelector("[data-review-candidate]").click()');
 await new Promise(resolve=>setTimeout(resolve,300));
 await evaluate('document.querySelector("[data-action=refresh-recognition]").click()');
 await new Promise(resolve=>setTimeout(resolve,500));
 const text=await evaluate('document.body.innerText');assert.ok(text.includes('平安收费站'));assert.ok(text.includes('西宁西收费站'));assert.ok(text.includes('已人工确认'));
 await evaluate(`document.querySelector('[data-event-id="${second.id}"] .event-details').open=true;document.querySelector('[data-event-id="${second.id}"] [data-open-photo]').click()`);
 assert.equal(await evaluate('!!document.querySelector("[role=dialog][aria-label=\\"照片复核\\"]")'),true);
 await evaluate('document.querySelector("[data-photo-zoom=\\"in\\"]").click()');
 assert.equal(await evaluate('document.querySelector(".photo-viewer-stage img").style.transform'),"scale(1.25)");
 await evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
 assert.equal(await evaluate('!!document.querySelector(".photo-viewer-backdrop")'),false);
 const read=await evaluate(`new Promise(resolve=>{const r=indexedDB.open('yunjiakou-workbench-v2',1);r.onsuccess=()=>{const q=r.result.transaction('workspace').objectStore('workspace').get('records');q.onsuccess=()=>resolve(q.result.find(p=>p.id===${JSON.stringify(p.id)}));};})`);
 assert.equal(read.events.length,2);assert.equal(read.events.find(e=>e.id===first.id).confirmed,true);assert.equal(read.events.find(e=>e.id===second.id).recognition.autoAccepted,true);
 for(const [name,width,height]of [['desktop',1440,1000],['mobile',390,844]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
  await new Promise(resolve=>setTimeout(resolve,250));
  const dimensions=await evaluate('({width:innerWidth,scroll:document.documentElement.scrollWidth})');assert.ok(dimensions.scroll<=dimensions.width,JSON.stringify(dimensions));
  const screenshot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});fs.writeFileSync(`data/workbench/recognition/ui-workflow-${name}.png`,Buffer.from(screenshot.data,'base64'));
 }
 console.log(JSON.stringify({candidateConfirmed:true,refreshPreservedConfirmation:true,photosPreserved:true,photoViewerZoomKeyboardClose:true,mobileOverflow:false,referenceMileage:read.mileage,mileageReviewConfirmed:true}));
}finally{
 try{await evaluate(database(`const read=store.get('records');read.onsuccess=()=>store.put((read.result||[]).filter(row=>row.id!==${JSON.stringify(p.id)}),'records');store.delete('workflow-test-record')`));}finally{await call('Page.close');socket.close();}
}
