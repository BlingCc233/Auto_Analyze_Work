import fs from 'node:fs';
import {recordAuthorship} from '../electron/history-authorship.cjs';
import {TRAJECTORY_NODES as nodes} from '../src/trajectory-network.js';
const history=JSON.parse(fs.readFileSync('data/workbench/history-all.json','utf8'));
const matchers=[
 ['柴达木路高速路口',/柴达木路高速路口/],['韵家口匝道出口',/(?:韵家口|互助)匝道出口|驶离S101/],
 ['韵家口匝道入口',/(?:韵家口|互助)匝道入口|进入S101/],['互助主线收费站',/互助主线收费站/],
 ['互助东收费站',/互助东收费站/],['互助南收费站',/互助南收费站/],['塘川匝道',/塘川(?:匝道|收费站)/],
 ['西宁东收费站',/西宁东收费站/],['海东主线收费站',/海东(?:主线)?收费站/],['平安收费站',/平安收费站/],
 ['西宁西收费站',/西宁西收费站/],['大酉山隧道（右幅）',/大酉山隧道[（(]右/],['大酉山隧道（左幅）',/大酉山隧道[（(]左/],
 ['西过境出口',/西过境出口/],['西钢匝道',/西钢/],['朝阳互通立交区',/朝阳立交|朝阳互通/],['高速入口',/同仁路口驶入|西过境匝道入口/],
];
const days=new Map();let eligible=0;
for(const record of history){
 if(!recordAuthorship(record).trainingEligible)continue;
 const date=record.checkStartTime?.slice(0,10);if(!date||date==='2026-12-18')continue;
 const crew=String(record.personIds||record.personNames||'').split(/[;,、]/).map(s=>s.trim()).filter(Boolean).sort().join('|');if(!crew)continue;
 const road=/西过境/.test(record.roadNum)?'west':/S101/.test(record.roadNum)?'s101':record.roadNum==='G6'?'g6':'';if(!road)continue;
 const text=String(record.describes||''),times=[...text.matchAll(/(\d{1,2})[时:：](\d{1,2})(?:分)?/g)];
 let returning=false;
 for(let i=0;i<times.length;i++){
  const t=times[i],clause=text.slice(t.index,times[i+1]?.index||text.length),place=matchers.find(([,pattern])=>pattern.test(clause))?.[0];
  const minute=Number(t[1])*60+Number(t[2]);if(!place||Number(t[1])>23||Number(t[2])>59)continue;
  const candidates=nodes.filter(n=>n.place===place&&n.road===road);if(!candidates.length)continue;
  const node=candidates.find(n=>returning?n.id.endsWith('back'):n.id.endsWith('out'))||candidates[0];
  const key=date+'|'+crew;if(!days.has(key))days.set(key,[]);days.get(key).push({minute,id:node.id,date});
  if(/调头|掉头/.test(clause)||['g-pingan','s-east','w-toll'].includes(node.id))returning=true;
 }
 eligible++;
}
const byDate={};
for(const items of days.values()){
 const ordered=items.sort((a,b)=>a.minute-b.minute).filter((p,i,a)=>!i||p.id!==a[i-1].id||p.minute!==a[i-1].minute);
 for(let i=1;i<ordered.length;i++){
  const a=ordered[i-1],b=ordered[i],gap=b.minute-a.minute;if(gap<1||gap>90)continue;
  const date=byDate[b.date]??=( {} ),key=a.id+'>'+b.id; (date[key]??=[]).push(gap);
 }
}
fs.writeFileSync('src/trajectory-prior.js',`// Aggregate transition intervals from creator-eligible official histories.\nexport default ${JSON.stringify(byDate)};\n`);
console.log(JSON.stringify({eligibleRecords:eligible,days:Object.keys(byDate).length,transitionSamples:Object.values(byDate).reduce((n,edges)=>n+Object.values(edges).reduce((a,v)=>a+v.length,0),0)}));
