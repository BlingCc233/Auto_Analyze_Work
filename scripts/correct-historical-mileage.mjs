import fs from 'node:fs';
import authorshipModule from '../electron/history-authorship.cjs';
import {CdpOfficialBridge}from '../server/official-cdp-bridge.mjs';
const {recordAuthorship}=authorshipModule;
const routes=[{id:'g6',length:33.9,re:/\bG6\b|京藏高速/},{id:'west',length:35.5,re:/西过境/},{id:'s101',length:32.5,re:/S101/}];
const JOURNAL_KEYS=['checklogId','oid','title','patrolType','status','startCheckTime','endCheckTime','weather','scheduleId','recordsIds','isUseCar','plateNumbers','lawEnforcementOfficials','lawEnforcementOfficialsIds','schedulePersonnel','schedulePersonnelId','patrolRoute','includingPeople','successor','manager','inspectionLength','roadCondition','roadProductCondition','buildControlCondition','checkProblem','disposed','stayDisposed','other','saveStatus','storageId'];
const from='2026-07-01',to='2026-12-31';
const apply=process.argv.includes('--apply'),allAccounts=process.argv.includes('--all');
const bridge=new CdpOfficialBridge({cdpEndpoint:process.env.CDP_ENDPOINT||'http://127.0.0.1:9333',logger:{log(){},error(){}}});
function routeOf(row){const route=String(row.patrolRoute||'');if(/西过境/.test(route)&&!/S101/.test(route))return routes[1];if(/S101/.test(route)&&!/西过境/.test(route)&&!/\bG6\b/.test(route))return routes[2];if(/\bG6\b/.test(route)&&!/西过境|S101/.test(route))return routes[0];return null;}
function payloadFor(row,recordIds,newMileage){const payload={};for(const key of JOURNAL_KEYS)if(row[key]!==undefined)payload[key]=row[key];payload.recordsIds=recordIds.join(',');payload.inspectionLength=newMileage;return payload;}
try{
 const selected=await bridge._connectBest(),{official,connection}=selected;await official._assertAuthenticated();
 const status=await official.status();const user=await connection.evaluate(`(()=>{const u=JSON.parse(localStorage.getItem('userInfo')||'{}');return {id:String(u.id||''),username:String(u.username||'')}})()`);
 if(!user?.id||user.username!==status.username)throw new Error('无法将当前登录用户与记录作者核对');
 const history=JSON.parse(fs.readFileSync('data/workbench/history-all.json','utf8'));
 const authors=new Map(history.map(row=>[row.recordId,recordAuthorship(row)]));
 const journals=[];let total=Infinity;for(let current=1;journals.length<total;current++){const response=await official._request({url:'/check/checklog/cheChecklogPageList',method:'get',params:{current,size:200}});if(!Array.isArray(response?.data?.records))throw new Error('日志列表格式不正确');total=Number(response.data.total);journals.push(...response.data.records);if(current>100)throw new Error('日志分页异常');}
 const selectedRows=[];for(const row of journals){const date=String(row.startCheckTime||'').slice(0,10),route=routeOf(row),old=Number(row.inspectionLength);if(date<from||date>to||row.isDelete==='1'||row.patrolType!=='路巡'||!route||Math.abs(old-route.length)>.051)continue;
  const linked=await official._request({url:'/check/record/getCheRecordLog',method:'get',params:{checklogId:row.checklogId}});if(!Array.isArray(linked?.data)||!linked.data.length)continue;
  const recordIds=linked.data.map(entry=>String(entry.recordId||'')).filter(Boolean);const creators=[...new Set(recordIds.map(id=>authors.get(id)?.creatorId||''))].filter(Boolean);
  if(creators.length!==1||(!allAccounts&&creators[0]!==user.id))continue;
  selectedRows.push({row,route,recordIds,old,newValue:(old*2).toFixed(1),creatorStatus:recordIds.map(id=>authors.get(id)?.creatorStatus)});
 }
 const ordered=selectedRows.sort((a,b)=>a.row.startCheckTime.localeCompare(b.row.startCheckTime));
 const backupPath='data/workbench/recognition/historical-mileage-correction-backup.json';
 const backup=fs.existsSync(backupPath)?JSON.parse(fs.readFileSync(backupPath,'utf8')):{user:status.username,capturedAt:new Date().toISOString(),journals:[]};
 const backupIds=new Set(backup.journals.map(item=>item.row.checklogId));
 for(const item of ordered)if(!backupIds.has(item.row.checklogId))backup.journals.push({row:item.row,recordIds:item.recordIds,old:item.old,newValue:item.newValue,route:item.route.id});
 fs.writeFileSync(backupPath,JSON.stringify(backup,null,2));
 const results=[];
 for(const item of ordered){const preview={date:item.row.startCheckTime.slice(0,10),old:item.old,newValue:item.newValue,route:item.route.id,recordIds:item.recordIds.length};if(!apply){results.push({...preview,status:'preview'});continue;}
  const before=await official._journalReadback(item.row.checklogId);if(Number(before.journal.inspectionLength)!==item.old)throw new Error(`记录 ${preview.date} 的里程已变化，停止以避免覆盖并发修改`);
  const payload=payloadFor(item.row,item.recordIds,item.newValue);
  try{
   const response=await official._request({url:'/check/checklog/updateCheChecklog',method:'post',data:payload});
   if(Number(response?.code)!==0&&Number(response?.code)!==200&&response?.success!==true)throw new Error(`官方更新未确认成功（code ${response?.code}）`);
   const readback=await official._journalReadback(item.row.checklogId);if(Number(readback.journal.inspectionLength)!==Number(item.newValue))throw new Error('官方回读里程不一致');
   results.push({...preview,status:'updated'});fs.writeFileSync('data/workbench/recognition/historical-mileage-correction-results.json',JSON.stringify({user:status.username,updated:results,finishedAt:new Date().toISOString()},null,2));
  }catch(error){
   try{await official._request({url:'/check/checklog/updateCheChecklog',method:'post',data:payloadFor(item.row,item.recordIds,String(item.old))});const restored=await official._journalReadback(item.row.checklogId);if(Number(restored.journal.inspectionLength)!==item.old)throw new Error('恢复回读不一致');}catch(rollback){throw new Error(`记录 ${preview.date} 更新失败：${error.message}。自动恢复也失败：${rollback.message}`);}
   throw error;
  }
 }
 console.log(JSON.stringify({user:status.username,from,to,accountOwnedCandidates:ordered.length,updated:results.filter(p=>p.status==='updated').length,preview:!apply,items:results},null,2));
}finally{bridge.dispose();}
