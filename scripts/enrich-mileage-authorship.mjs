import fs from 'node:fs';
import { CdpOfficialBridge } from '../server/official-cdp-bridge.mjs';
import { recordAuthorship } from '../electron/history-authorship.cjs';
const output='data/workbench/recognition/historical-mileage-authorship.json';
const source=JSON.parse(fs.readFileSync('data/workbench/recognition/historical-mileage-source.json','utf8'));
const local=JSON.parse(fs.readFileSync('data/workbench/history-all.json','utf8'));
const localById=new Map(local.map(record=>[record.recordId,record]));
const bridge=new CdpOfficialBridge({cdpEndpoint:process.env.CDP_ENDPOINT||'http://127.0.0.1:9333',logger:{log(){},error(){}}});
try{
 const {official}=await bridge._connectBest();await official._assertAuthenticated();
 const links=new Array(source.length);let next=0,completed=0;
 async function worker(){for(;;){const index=next++;if(index>=source.length)return;const row=source[index];try{const response=await official._request({url:'/check/record/getCheRecordLog',method:'get',params:{checklogId:row.checklogId}});const associations=Array.isArray(response?.data)?response.data:[];const records=associations.map(item=>localById.get(item?.recordId)).filter(Boolean);const authors=records.map(record=>recordAuthorship(record)).filter(result=>result.creatorStatus==='identified');const creatorIds=[...new Set(authors.map(result=>result.creatorId))];const complete=associations.length>0&&records.length===associations.length;links[index]={checklogId:row.checklogId,recordIds:associations.map(item=>item?.recordId).filter(Boolean),linkedLocalCount:records.length,authorshipStatus:complete&&creatorIds.length===1&&authors.length===records.length?'identified':creatorIds.length>1?'conflict':'unknown',creatorId:complete&&creatorIds.length===1&&authors.length===records.length?creatorIds[0]:'',trainingEligible:complete&&creatorIds.length===1&&authors.length===records.length&&authors.every(result=>result.trainingEligible)};}catch(error){links[index]={checklogId:row.checklogId,recordIds:[],linkedLocalCount:0,authorshipStatus:'unavailable',trainingEligible:false,error:String(error.message||error).slice(0,160)};}completed++;if(completed%100===0){console.log(`关联核查 ${completed}/${source.length}`);fs.writeFileSync(output,JSON.stringify({generatedAt:new Date().toISOString(),count:completed,total:source.length,links:links.filter(Boolean)},null,2));}}}
 const count=Math.max(1,Math.min(6,Number(process.env.MILEAGE_LINK_WORKERS)||4));await Promise.all(Array.from({length:count},worker));
 const summary={total:source.length,linked:links.filter(item=>item.linkedLocalCount>0).length,eligible:links.filter(item=>item.trainingEligible).length,unknown:links.filter(item=>item.authorshipStatus==='unknown').length,conflict:links.filter(item=>item.authorshipStatus==='conflict').length,unavailable:links.filter(item=>item.authorshipStatus==='unavailable').length};
 fs.writeFileSync(output,JSON.stringify({generatedAt:new Date().toISOString(),...summary,links},null,2));console.log(JSON.stringify(summary,null,2));
}finally{bridge.dispose();}
