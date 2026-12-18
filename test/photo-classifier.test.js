import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {classifyPhoto,classifyPhotoBatch,routeSegments} from '../src/photo-classifier.js';
import {clockCandidates,readDate,selectClockEvidence} from '../src/time-evidence.js';
import {PATROL_VEHICLES,createPatrol} from '../src/workbench-model.js';
import {recognizePatrolImage} from '../src/ocr.js';
import authorship from '../electron/history-authorship.cjs';
const reliable={value:'10:00',reliable:true,confidence:.99,candidates:[]};
test('current vehicles have fixed defaults',()=>{assert.deepEqual(PATROL_VEHICLES,['青A99R18','青A8A971']);assert.equal(createPatrol().vehicle,'青A99R18');});
test('training exclusion follows creator account and preserves participation',()=>{
 assert.equal(authorship.recordAuthorship({personNames:'李彩燕',createId:'other'}).trainingEligible,true);
 assert.equal(authorship.recordAuthorship({personNames:'张景雲',createId:'2f3f4c6093f1b71c1ed1110b0b3db224'}).trainingEligible,false);
 assert.equal(authorship.recordAuthorship({}).trainingEligible,false);
});
test('clock normalization rejects altitude, date and invalid values',()=>{assert.equal(clockCandidates('海拔：2075.0米').length,0);assert.equal(clockCandidates('2026-12-11').length,0);assert.equal(clockCandidates('25:67').length,0);assert.equal(clockCandidates('11:O1')[0].value,'11:01');assert.equal(readDate('2026-1211'),'2026-12-11');});
test('independent conflicting clocks remain pending',()=>{
 const r=selectClockEvidence({lines:[{text:'2026-12-11',score:1,x:120,y:600},{text:'10:30',score:.98,x:0,y:600}],timeLines:[{text:'11:03',score:.98,source:'adaptive',anchored:true}],width:1000,height:1000});assert.equal(r.reliable,false);assert.equal(r.conflict,true);
});
test('garbled agency watermark never establishes an S101 ramp',()=>{
 const r=classifyPhoto({ocrText:'2026-08-05\n10:02\n任作军位：省交通综合热法地宁局速支队韵家\n口大队\n备話：G6京藏高速公路\nS101西互高速\nETC车辆靠中',timeEvidence:reliable});assert.notEqual(r.road,'s101');assert.equal(r.recognition.autoAccepted,false);
});
test('multi road batch sorts context across transitions without filename hints',()=>{
 const rows=[{ocrText:'2026-12-11\n互助东收费站',timeEvidence:{...reliable,value:'16:12'}},{ocrText:'2026-12-11\n西宁西收费站',timeEvidence:{...reliable,value:'09:49'}},{ocrText:'2026-12-11\n平安收费站',timeEvidence:{...reliable,value:'10:39'}}];
 const r=classifyPhotoBatch(rows);assert.deepEqual(r.map(p=>p.road),['s101','west','g6']);assert.deepEqual(routeSegments(r).map(p=>p.road),['west','g6','s101']);
});
test('ambiguous shared entry is not linked across an afternoon gap',()=>{
 const r=classifyPhotoBatch([{ocrText:'2026-12-11\n西宁市·柴达木路 海湖路 通海路',timeEvidence:{...reliable,value:'11:21'}},{ocrText:'2026-12-11\n互助南收费站',timeEvidence:{...reliable,value:'14:22'}}]);assert.equal(r[0].road,'');assert.equal(r[0].recognition.autoAccepted,false);
});
test('shared G6 and westbound street-sign location stays for route review',()=>{
 const result=classifyPhoto({ocrText:['16:49','2026-12-11','工作位：韵家口大队','备注：G6京藏高速','大','柴达木路','海湖路通海路','胜利路'].join('\n'),timeEvidence:{...reliable,value:'16:49'}});
 assert.equal(result.place,'柴达木路高速路口');assert.deepEqual(result.routeOptions,['g6','west']);assert.equal(result.road,'');assert.equal(result.recognition.autoAccepted,false);assert.ok(result.recognition.issues.includes('路线需要确认'));
});
test('whole-trip context fills routine checkpoints while ambiguous alternatives stay for review',()=>{
 const clock=(value)=>({...reliable,value});
 const rows=[
  {ocrText:['2026-10-27','09:01','朝阳互通'].join('\n'),timeEvidence:clock('09:01')},
  {ocrText:['2026-10-27','09:17','海东市·青海闽龙国际汽车城'].join('\n'),timeEvidence:clock('09:17')},
  {ocrText:['2026-10-27','09:43','G6 平安收费站'].join('\n'),timeEvidence:clock('09:43')},
  {ocrText:['2026-10-27','09:53','海东市·曹家堡服务区','ETC收费站'].join('\n'),timeEvidence:clock('09:53')},
  {ocrText:['2026-10-27','10:00','互助主线收费站'].join('\n'),timeEvidence:clock('10:00')},
  {ocrText:['2026-10-27','10:18','西宁市','超限超载称重检测'].join('\n'),timeEvidence:clock('10:18')},
  {ocrText:['2026-10-27','10:34','海东市·姚家大院','收费站 ETC Toll Gate'].join('\n'),timeEvidence:clock('10:34')},
  {ocrText:['2026-10-27','10:48','海东市·242县道','ETC收费站'].join('\n'),timeEvidence:clock('10:48')},
  {ocrText:['2026-10-27','10:51','互助东收费站'].join('\n'),timeEvidence:clock('10:51')},
 ];
 const results=classifyPhotoBatch(rows,{excludeDate:'2026-10-27'}),byTime=new Map(results.map(item=>[item.time,item]));
 assert.deepEqual(['09:17','09:43'].map(time=>byTime.get(time).road),['g6','g6']);
 assert.deepEqual(['10:18','10:34','10:48'].map(time=>byTime.get(time).road),['s101','s101','s101']);
 for(const time of ['09:17','10:18','10:34','10:48']){assert.ok(byTime.get(time).recognition.trajectory);if(byTime.get(time).recognition.autoAccepted)assert.ok(byTime.get(time).recognition.pointConfidence>=.95);}
 assert.equal(byTime.get('09:17').recognition.trajectory.candidate.place,'海东主线收费站');
 assert.equal(byTime.get('09:53').recognition.trajectory.candidate.road,'g6');
 if(byTime.get('09:53').recognition.autoAccepted)assert.equal(byTime.get('09:53').place,'海东主线收费站');
 assert.equal(byTime.get('09:53').time,'09:53');
 const shuffled=classifyPhotoBatch([...rows].reverse(),{excludeDate:'2026-10-27'});
 assert.deepEqual([...shuffled].sort((a,b)=>a.time.localeCompare(b.time)).map(item=>[item.time,item.road]),[...results].sort((a,b)=>a.time.localeCompare(b.time)).map(item=>[item.time,item.road]));
});
test('ambiguous 242 county-road reference cannot force either route',()=>{
 const result=classifyPhoto({ocrText:['2026-10-27','10:48','海东市·242县道','ETC收费站'].join('\n'),timeEvidence:reliable},'',{excludeDate:'2026-10-27'});
 assert.equal(result.road,'');assert.equal(result.recognition.autoAccepted,false);
});
test('frontend preserves spatial and clock evidence from the local OCR service',async()=>{
 const previous={location:globalThis.location,fetch:globalThis.fetch,FileReader:globalThis.FileReader};
 try{
  globalThis.location={protocol:'http:',hostname:'127.0.0.1'};
  globalThis.FileReader=class{readAsDataURL(){this.result='data:image/jpeg;base64,YQ==';queueMicrotask(()=>this.onload());}};
  const geometry={width:1000,height:1000,lines:[{text:'互助南',x:100,y:200,score:.99}]};
  globalThis.fetch=async()=>({ok:true,json:async()=>({ok:true,engine:'ppocrv6-tiny-wasm',ocrText:'2026-12-11',geometry,timeEvidence:reliable})});
  const result=await recognizePatrolImage(new Blob(['a'],{type:'image/jpeg'}));
  assert.deepEqual(result.geometry,geometry);assert.deepEqual(result.timeEvidence,reliable);
 }finally{for(const [key,value]of Object.entries(previous)){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
});
const livePath='data/workbench/recognition/261211-final.json';
test('real December 11 photos resolve three roads and corrected 14:22 clock',{skip:!fs.existsSync(livePath)},()=>{
 const rows=JSON.parse(fs.readFileSync(livePath,'utf8'));const results=classifyPhotoBatch(rows,{excludeDate:'2026-12-11'});
 const at=time=>results.find(p=>p.time===time);
 assert.equal(at('09:49').road,'west');assert.equal(at('10:39').road,'g6');assert.equal(at('14:22').road,'s101');assert.equal(at('14:22').place,'互助南收费站');assert.equal(at('14:22').recognition.autoAccepted,true);assert.equal(at('16:41').place,'韵家口匝道出口');assert.equal(at('16:49').road,'g6');assert.equal(at('16:49').recognition.autoAccepted,true);assert.ok(at('16:49').recognition.trajectory);
 const meetings=results.filter(p=>p.kind==='其他工作');assert.equal(meetings.length,2);assert.ok(meetings.every(p=>!p.recognition.autoAccepted&&p.place==='互助南收费站'&&p.recognition.timeSource));
});
