import test from 'node:test';
import assert from 'node:assert/strict';
import {photoCoordinates, resolveLocation} from '../src/recognition-location.js';
import {refreshRecognition, canRefreshRecognition, reviewCandidates, applyReviewCandidate} from '../src/recognition-workflow.js';
import {createPatrol, createEvent} from '../src/workbench-model.js';
const timeEvidence={value:'10:00',reliable:true,confidence:.99,candidates:[]};
function event(p,extra={}){return {...createEvent(p),recognition:{issues:[],timeConfidence:.99,pointConfidence:.94},evidence:[{name:'photo.jpg',ocrText:'2026-12-11\n西宁西收费站',timeEvidence}],...extra};}

test('coordinate parsing recovers concatenated watermark digits with a recognized label',()=>{
 assert.deepEqual(photoCoordinates('经纬度：36665841N101744351E'),{lat:36.665841,lng:101.744351});
 assert.deepEqual(photoCoordinates('经纬度：86639646°N101782678E'),{lat:36.639646,lng:101.782678});
 assert.equal(photoCoordinates('2026-12-11\n编号36665841101744351'),null);
 assert.equal(photoCoordinates('经纬度：999999N999999E'),null);
});
test('location learning excludes the held out day and duplicate image hashes',()=>{
 const samples=[{date:'2026-01-01',location:'西宁西收费站',place:'西宁西收费站',road:'west',verified:true,imageHash:'same'}];
 assert.ok(resolveLocation('西宁市·西宁西收费站',samples).best);
 assert.equal(resolveLocation('西宁市·西宁西收费站',samples,{excludeHashes:['same']}).best,null);
 assert.equal(resolveLocation('西宁市·西宁西收费站',samples,{excludeDate:'2026-01-01'}).best,null);
});
test('refresh preserves confirmed, edited and manually entered events and every attachment',()=>{
 const p=createPatrol('2026-12-11');
 const confirmed=event(p,{confirmed:true,time:'09:00',road:'g6',place:'人工地点',text:'人工确认内容'});
 const edited=event(p,{manuallyEdited:true,text:'修改内容'});
 const legacy=event(p,{recognition:{issues:['已手动修改，请核对本项']}});
 const manual={...createEvent(p),text:'无识别证据的事项'};
 const missing=event(p,{evidence:[{name:'old.jpg',dataBase64:'photo-only'}]});
 const pending=event(p);
 p.events=[confirmed,edited,legacy,manual,missing,pending];const snapshots=[confirmed,edited,legacy,manual,missing].map(e=>JSON.stringify(e));
 assert.equal(refreshRecognition(p),1);
 assert.deepEqual([confirmed,edited,legacy,manual,missing].map(e=>JSON.stringify(e)),snapshots);
 assert.ok(p.events.find(e=>e.id===pending.id).place.includes('西宁西'));
 assert.equal(p.events.flatMap(e=>e.evidence).length,5);
 assert.equal(canRefreshRecognition(missing),false);
 p.status='submitted';assert.throws(()=>refreshRecognition(p),/已提交/);
});
test('candidate review uses learned alternatives and keeps uncertain time pending',()=>{
 const e={time:'10:00',text:'现场巡查',recognition:{pointConfidence:.5,timeConfidence:.99,issues:['地点证据不足'],locationAlternatives:[{road:'g6',place:'平安收费站',confidence:.94}]}};
 const candidate=reviewCandidates(e)[0];assert.equal(candidate.place,'平安收费站');
 assert.equal(applyReviewCandidate(e,candidate),true);assert.equal(e.manuallyEdited,true);
 const uncertain={...e,recognition:{timeConfidence:.7,issues:['时间识别需要确认']}};
 assert.equal(applyReviewCandidate(uncertain,candidate),false);assert.ok(uncertain.recognition.issues.some(issue=>issue.includes('时间')));
});
