import fs from 'node:fs';
const origin=process.env.PATROL_UI_ORIGIN||'http://127.0.0.1:5174';
if(!['http://127.0.0.1:5174','http://127.0.0.1:5173'].includes(origin))throw new Error('Unexpected local test origin');
const folder=process.argv[2]||'261211';
if(!/^\d{6}$/.test(folder))throw new Error('Expected a six-digit daily folder');
const expectedDate=`20${folder.slice(0,2)}-${folder.slice(2,4)}-${folder.slice(4)}`;
const page=await(await fetch(`http://127.0.0.1:9444/json/new?${encodeURIComponent(origin)}`,{method:'PUT'})).json();
const socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));const waiting=new Map();socket.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id){const p=waiting.get(message.id);waiting.delete(message.id);message.error?p.reject(new Error(message.error.message)):p.resolve(message.result);}});
let sequence=0;const command=(method,params={})=>new Promise((resolve,reject)=>{const key=++sequence;waiting.set(key,{resolve,reject});socket.send(JSON.stringify({id:key,method,params}));});
const evaluate=async expression=>{const r=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text+' '+r.exceptionDetails.exception?.description);return r.result.value;};
await new Promise(resolve=>setTimeout(resolve,2000));
await evaluate(`new Promise((resolve,reject)=>{const r=indexedDB.open('yunjiakou-workbench-v2',1);r.onupgradeneeded=()=>r.result.createObjectStore('workspace');r.onsuccess=()=>{const q=r.result.transaction('workspace').objectStore('workspace').get('records');q.onsuccess=()=>{if((q.result||[]).some(p=>!p.title?.startsWith('识别界面自动化测试'))){reject(new Error('测试端口存在其他草稿，停止清理'));return;}const tx=r.result.transaction('workspace','readwrite');tx.objectStore('workspace').delete('records');tx.oncomplete=resolve;};};})`);
await command('Page.reload',{ignoreCache:true});await new Promise(resolve=>setTimeout(resolve,1500));
await evaluate(`document.querySelector('[data-action="new"]').click();document.querySelector('[data-field="title"]').value='识别界面自动化测试车辆';document.querySelector('[data-field="title"]').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-field="vehicle"]').value='青A8A971';document.querySelector('[data-field="vehicle"]').dispatchEvent(new Event('change',{bubbles:true}));document.querySelector('[data-page="overview"]').click();document.querySelector('[data-action="new"]').click();document.querySelector('[data-field="title"]').value='识别界面自动化测试全天照片';document.querySelector('[data-field="title"]').dispatchEvent(new Event('input',{bubbles:true}));`);
const vehicle=await evaluate(`document.querySelector('[data-field="vehicle"]')?.value`);console.log('remembered vehicle',vehicle);
await evaluate(`document.querySelector('[data-tab="checkpoints"]').click()`);
await command('DOM.enable');const doc=await command('DOM.getDocument');const {nodeId}=await command('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#photo-input'});
// Test-only origin uses port 5174. A fresh database is required for duplicate checks.
const files=fs.readdirSync(`daily/${folder}`).filter(f=>/\.(jpe?g|png)$/i.test(f));
await command('DOM.setFileInputFiles',{nodeId,files:files.map(f=>`${process.cwd()}/daily/${folder}/${f}`)});
for(let i=0;i<600;i++){await new Promise(resolve=>setTimeout(resolve,1000));const status=await evaluate(`({busy:!!document.querySelector('.busy-indicator'),events:document.querySelectorAll('.event-card').length,text:document.body.innerText.slice(-400)})`);if(!status.busy&&status.events){console.log('import',JSON.stringify(status));break;}if(i%30===0)console.log('progress',JSON.stringify(status));if(i===599)throw new Error('UI recognition timed out');}
const result=await evaluate(`new Promise((resolve,reject)=>{const r=indexedDB.open('yunjiakou-workbench-v2',1);r.onsuccess=()=>{const q=r.result.transaction('workspace').objectStore('workspace').get('records');q.onsuccess=()=>resolve(q.result.map(p=>({date:p.date,vehicle:p.vehicle,events:p.events.length,photos:p.events.reduce((s,e)=>s+e.evidence.length,0),adopted:p.events.filter(e=>e.recognition?.autoAccepted).length,trajectories:p.events.filter(e=>e.recognition?.trajectory).length,timeline:p.events.map(e=>({time:e.time,road:e.road,place:e.place}))})));q.onerror=()=>reject(q.error);};})`);
console.log('stored',JSON.stringify(result));if(!result.some(p=>p.photos===files.length&&p.date===expectedDate))throw new Error('Full batch did not stay in one dated patrol');
const trajectoryUi=await evaluate(`({panels:[...document.querySelectorAll('.notice')].filter(e=>e.textContent.includes('整批行车轨迹')).length})`);
console.log('trajectory UI',trajectoryUi);
if(result.some(p=>p.trajectories>0)&&trajectoryUi.panels===0)throw new Error('Trajectory explanations were not rendered');
const desktop=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});fs.writeFileSync('data/workbench/recognition/ui-import-desktop.png',Buffer.from(desktop.data,'base64'));
await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await new Promise(resolve=>setTimeout(resolve,300));console.log('mobile',await evaluate(`({width:innerWidth,scroll:document.documentElement.scrollWidth,adopted:document.body.innerText.includes('可靠识别 · 已采用')})`));const mobile=await command('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});fs.writeFileSync('data/workbench/recognition/ui-import-mobile.png',Buffer.from(mobile.data,'base64'));
// Remove only isolated-port test records.
await evaluate(`new Promise((resolve,reject)=>{const r=indexedDB.open('yunjiakou-workbench-v2',1);r.onsuccess=()=>{const tx=r.result.transaction('workspace','readwrite'),store=tx.objectStore('workspace'),q=store.get('records');q.onsuccess=()=>store.put((q.result||[]).filter(p=>!p.title?.startsWith('识别界面自动化测试')),'records');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);};})`);
await command('Page.close');socket.close();
