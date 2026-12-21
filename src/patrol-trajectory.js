import {minimumPatrolTravelMinutes} from './patrol-reachability.js';
import {learnedCheckpointCost} from './patrol-sequence.js';
import priorByDate from './trajectory-prior.js';
import {TRAJECTORY_NODES as nodes,TRAJECTORY_CHAINS,TRAJECTORY_CONNECTIONS,canonicalTrajectoryPlace as canonical} from './trajectory-network.js';
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const N=nodes.length,INF=1e6;
const distance=Array.from({length:N},(_,i)=>Array.from({length:N},(_,j)=>i===j?0:INF));
const idx=new Map(nodes.map((n,i)=>[n.id,i]));
for(const chain of TRAJECTORY_CHAINS)for(let i=1;i<chain.length;i++)distance[idx.get(chain[i-1])][idx.get(chain[i])]=1;
for(const [a,b]of TRAJECTORY_CONNECTIONS)distance[idx.get(a)][idx.get(b)]=1.5;
for(let k=0;k<N;k++)for(let i=0;i<N;i++)for(let j=0;j<N;j++)distance[i][j]=Math.min(distance[i][j],distance[i][k]+distance[k][j]);
function observation(item,node){
 const source=item.source||{},r=item.recognition||{},raw=String(source.ocrText||''),place=canonical(item.place),target=canonical(node.place);
 let cost=learnedCheckpointCost(item,node);
 const direct=r.pointConfidence>=.93&&r.directRoadConfidence>=.93&&item.place;
 const manual=Boolean(source.confirmedFields);
 const samePlace=place===target||place==='大酉山隧道'&&target.startsWith(place);
 if(manual&&item.road&&item.road!==node.road)return INF;
 if(manual&&place&&!samePlace)return INF;
 const sharedRamp=/^韵家口匝道(?:入口|出口)$/.test(item.place)&&node.road==='s101'&&/^韵家口匝道(?:入口|出口)$/.test(node.place);
 const wanfangExit=/万方城/.test(raw)&&/各行其道/.test(raw)&&['entry','exit'].includes(node.scene)&&['g6','west'].includes(node.road);
 if(direct&&!sharedRamp){if(item.road!==node.road||!samePlace)return INF;}
 if(direct&&sharedRamp&&item.road!==node.road)return INF;
 const facilityPrefix=source.geometry?.lines?.some(line=>line.source==='facility-lettering'&&line.score>=.75&&/^西宁./.test(line.text));
 const partialXining=(source.geometry?.lines||[]).some(line=>line.source==='facility-lettering'&&line.score>=.9&&/^西宁$/.test(line.text));
 if(partialXining&&/海东市/.test(raw)&&!['g-east-out','g-east-back'].includes(node.id))return INF;
 if(facilityPrefix&&(!node.place.startsWith('西宁')||node.scene!=='toll'))return INF;
 else if(place&&nodes.some(n=>canonical(n.place)===place)&&!wanfangExit){
  const facilityCandidate=(source.geometry?.lines||[]).some(line=>line.source==='facility-lettering'&&line.score>=.75);
  cost+=samePlace?0:facilityCandidate&&r.directRoadConfidence>=.8?7:3;
 }
 const location=raw.split(/\r?\n/).find(line=>/^(?:西宁市|海东市)[·.：:]/.test(line))||'';
 if(/西互高速|S10[1I]/i.test(location)&&node.road!=='s101')cost+=12;
 if(/互助东/.test(location)&&node.place!=='互助东收费站')cost+=12;
 const scene=source.sceneEvidence;
 const streetSigns=/海湖路\s*通海路|塔尔寺\s*祁连路|柴达木路/.test(raw);
 if(streetSigns&&!['road','entry','exit'].includes(node.scene))return INF;
 const toll=/ET[C0O]|自助|TollGate|收费站/i.test(raw)||scene?.kind==='toll'&&scene.margin>.005;
 if(toll&&node.scene!=='toll')cost+=5;
 if(scene?.kind==='tunnel'&&scene.score>=.265&&scene.margin>=.015&&node.scene!=='tunnel')cost+=8;
 const sceneLines=(source.geometry?.lines||[]).filter(l=>l.y>source.geometry.height*.14&&l.y<source.geometry.height*.65);
 if(sceneLines.some(l=>/^匝道$|^Ramp$/i.test(l.text))){if(!['entry','exit','ramp'].includes(node.scene))cost+=5;if(node.road!=='s101'&&/S10/i.test(raw))cost+=4;}
 if(/(?:G6|G６|G06)\s*(?:京藏|京减|京演)/i.test(location)&&node.road==='s101')cost+=3;
 if(/G0?611.*(?:张汶|张汉)/i.test(location)&&node.road==='west')cost+=1.5;
 if(/S1113宁贵高速/.test(location)&&node.scene!=='entry')cost+=5;
 if(item.routeOptions?.length&&!item.routeOptions.includes(node.road))cost+=6;
 return cost;
}
function transition(a,b,gap,prior){
 const d=distance[a][b];if(d>=INF||gap+2<minimumPatrolTravelMinutes(nodes[a].id,nodes[b].id))return INF;
 const key=nodes[a].id+'>'+nodes[b].id,stats=prior.edges.get(key),total=prior.totals.get(nodes[a].id)||0;
 const frequency=total>0?-Math.log(((stats?.length||0)+1)/(total+N)):0;
 const interval=stats?.length>=3?Math.min(4,Math.max(0,Math.log((stats[Math.floor(stats.length/2)]+1)/(gap+1)))):0;
 if(a===b)return gap<=1?.05:gap<=3&&['entry','exit'].includes(nodes[a].scene)?.25:5+frequency+interval;
 if(d>gap/1.5+1.5)return INF;
 return d*1.25+frequency+interval;
}
function historicalPrior(excludeDate){
 const edges=new Map(),totals=new Map();
 for(const [date,rows]of Object.entries(priorByDate)){
  if(date===excludeDate)continue;
  for(const [key,values]of Object.entries(rows)){if(!edges.has(key))edges.set(key,[]);edges.get(key).push(...values);const from=key.split('>')[0];totals.set(from,(totals.get(from)||0)+values.length);}
 }
 for(const values of edges.values())values.sort((a,b)=>a-b);
 return {edges,totals};
}
export function applyPatrolTrajectory(items){
 const ordered=[...items].filter(p=>p.date&&/^\d\d:\d\d$/.test(p.time)&&p.kind==='日常巡查').sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
 const groups=[];
 for(const item of ordered){const last=groups.at(-1);if(!last||last.at(-1).date!==item.date||minutes(item.time)-minutes(last.at(-1).time)>150)groups.push([item]);else last.push(item);}
 for(const rows of groups){
  const anchors=rows.filter(p=>p.recognition?.pointConfidence>=.93&&p.recognition?.directRoadConfidence>=.93||p.source?.confirmedFields).filter((p,i,a)=>a.findIndex(q=>q.time===p.time&&q.road===p.road&&canonical(q.place)===canonical(p.place))===i);
  if(!anchors.length&&rows.length<3)continue;
  if(anchors.some(p=>!nodes.some(n=>n.road===p.road&&(canonical(n.place)===canonical(p.place)||p.place==='大酉山隧道'&&n.scene==='tunnel'))))continue;
  const prior=historicalPrior(rows[0].date);
  const emission=rows.map((p,index)=>nodes.map(n=>index===rows.length-1&&n.scene==='entry'&&/海湖路|通海路|高速路口/.test(p.source?.ocrText||'')&&!/入口|驶入/.test(p.source?.ocrText||'')?INF:observation(p,n)));
  const forward=rows.map(()=>Array(N).fill(INF)),back=rows.map(()=>Array(N).fill(INF));
  const startPenalty=node=>node.id.includes('-back')||['s-exit','w-exit','g-home'].includes(node.id)?3.5:0;
  forward[0]=emission[0].map((c,i)=>c+(rows[0].recognition?.pointConfidence>=.8?0:startPenalty(nodes[i])));back.at(-1).fill(0);
  for(let t=1;t<rows.length;t++)for(let b=0;b<N;b++){
   const gap=minutes(rows[t].time)-minutes(rows[t-1].time);
   forward[t][b]=emission[t][b]+Math.min(...nodes.map((_,a)=>forward[t-1][a]+transition(a,b,gap,prior)));
  }
  for(let t=rows.length-2;t>=0;t--)for(let a=0;a<N;a++){
   const gap=minutes(rows[t+1].time)-minutes(rows[t].time);
   back[t][a]=Math.min(...nodes.map((_,b)=>transition(a,b,gap,prior)+emission[t+1][b]+back[t+1][b]));
  }
  const total=Math.min(...forward.at(-1));
  if(total>=INF)continue;
  for(let t=0;t<rows.length;t++){
   const item=rows[t],r=item.recognition;if(item.source?.confirmedFields)continue;
   const ranked=nodes.map((node,i)=>({node,cost:forward[t][i]+back[t][i]})).sort((a,b)=>a.cost-b.cost);
   const best=ranked[0],different=ranked.find(p=>p.node.road!==best.node.road||p.node.place!==best.node.place);
   const margin=different?different.cost-best.cost:0;
   const sequence=r.sequenceModel;
   const agrees=sequence?.candidate?.road===best.node.road&&canonical(sequence.candidate.place)===canonical(best.node.place);
   let decisionMargin=agrees?Math.max(margin,sequence.margin):margin;
   let place=best.node.place,area=false;
   const cityNodes=new Set(['g-entry','g-chaoyang-out','g-chaoyang-back','g-home']);
   const streetNames=new Set(String(item.source.ocrText||'').match(/海湖路|通海路|祁连路|胜利路|塔尔寺/g)||[]);
   if(decisionMargin<2.5&&cityNodes.has(best.node.id)&&streetNames.size>=2){
    const outside=ranked.find(p=>!cityNodes.has(p.node.id));
    const areaMargin=outside?outside.cost-best.cost:0;
    if(areaMargin>=2.5){place='朝阳互通立交区及连接路段';decisionMargin=areaMargin;area=true;}
   }
   r.trajectory={method:'有向路网整批轨迹推断',anchorTimes:anchors.map(a=>a.time),anchors:anchors.map(a=>({time:a.time,road:a.road,place:a.place})),candidate:{road:best.node.road,place},resolution:area?'连接路段范围':'点位',networkMargin:Number(Math.min(50,margin).toFixed(3)),margin:Number(Math.min(50,decisionMargin).toFixed(3)),alternatives:ranked.filter((p,i,a)=>a.findIndex(q=>q.node.road===p.node.road&&q.node.place===p.node.place)===i).slice(0,3).map(p=>({road:p.node.road,place:p.node.place,extraCost:Number(Math.min(50,p.cost-total).toFixed(3))}))};
   if(decisionMargin<2.5||best.cost-total>.001)continue;
   if(item.source?.confirmedFields||r.nonCheckpoint||r.issues.some(issue=>issue.includes('沿途地点不属于')))continue;
   const scene=item.source.sceneEvidence,rawScene=String(item.source.ocrText||'');
   const photoMatch=sequence?.visual?.find(candidate=>candidate.road===best.node.road&&canonical(candidate.place)===canonical(best.node.place));
   const visualToll=photoMatch?.similarity>=.3;
   const tollEvidence=/ET[C0O]|自助|Toll|收费|车道|取卡|缴费/i.test(rawScene)||scene?.kind==='toll'||visualToll;
   if(best.node.scene==='toll'&&scene?.kind==='field'&&!tollEvidence)continue;
   if(best.node.scene==='toll'&&scene?.kind==='road'&&!tollEvidence&&r.pointConfidence<.8)continue;
   if(r.directRoadConfidence>=.93&&r.pointConfidence>=.93&&!/^韵家口匝道(?:入口|出口)$/.test(item.place))continue;
   if(r.directRoadConfidence>=.8&&r.pointConfidence>=.8&&!nodes.some(n=>canonical(n.place)===canonical(item.place)))continue;
   const raw=String(item.source.ocrText||'');
   const boundary=t===0||t===rows.length-1;
   if(boundary&&!area&&!['entry','exit'].includes(best.node.scene)&&r.pointConfidence<.8)continue;
   if(boundary&&best.node.scene==='entry'&&!/入口|进入|宁贵高速|G0613/i.test(raw)&&r.pointConfidence<.8&&(t!==0||decisionMargin<3||['field','tunnel'].includes(scene?.kind)))continue;
   r.originalPlace??=item.place;
   item.road=best.node.road;item.place=place;item.point='';item.stake='';item.stakeSource='';
   item.direction=best.node.id.includes('back')?'返程':best.node.id.includes('out')?'去程':item.direction||'';
   r.pointConfidence=.95;r.method='历史行程、照片特征与路网约束';r.trajectory.inferred=true;
   r.issues=r.issues.filter(issue=>!['路线需要确认','路线证据冲突','地点证据不足'].includes(issue));
   r.autoAccepted=r.issues.length===0;item.reason=r.issues.length?r.issues.join('，'):r.method;
   item.text=`巡查至${item.place}，留存现场巡查照片。`;
  }
 }
 for(const item of ordered){
  const r=item.recognition;
  const sharedPlace=r.sharedPlace||item.place;
  if(!/^(?:朝阳立交|朝阳互通立交区|柴达木路高速路口|高速入口)$/.test(sharedPlace)||r.pointConfidence<.93||item.confirmed||item.source?.confirmedFields)continue;
  const sameGroup=groups.find(group=>group.includes(item))||[];
  const neighbors=sameGroup.filter(p=>p!==item&&p.date===item.date&&Math.abs(minutes(p.time)-minutes(item.time))<=45&&['g6','west','s101'].includes(p.road)&&p.recognition?.autoAccepted&&p.recognition.pointConfidence>=.93&&!/朝阳|柴达木路高速路口|^高速入口$/.test(p.place)).sort((a,b)=>{
   const entry=sharedPlace==='高速入口';
   const sideA=entry?minutes(a.time)>minutes(item.time):minutes(a.time)<minutes(item.time);
   const sideB=entry?minutes(b.time)>minutes(item.time):minutes(b.time)<minutes(item.time);
   return Number(sideB)-Number(sideA)||Math.abs(minutes(a.time)-minutes(item.time))-Math.abs(minutes(b.time)-minutes(item.time));
  });
  if(!neighbors.length)continue;
  item.place=sharedPlace;item.road=neighbors[0].road==='s101'?'g6':neighbors[0].road;item.point=item.road==='g6'&&/朝阳/.test(sharedPlace)?'chaoyang':'';
  r.directRoadConfidence=.9;r.method='共用点位按相邻连续巡查路段归属';
  r.issues=r.issues.filter(issue=>!['路线需要确认','路线证据冲突','地点证据不足'].includes(issue)&&!issue.includes('共用入口与朝阳立交'));
  r.autoAccepted=r.issues.length===0;item.reason=r.issues.length?r.issues.join('，'):r.method;
  r.trajectory??={method:r.method,anchors:[],alternatives:[]};
  r.trajectory.inferred=true;r.trajectory.ownership=r.method;r.trajectory.candidate={road:item.road,place:item.place};
 }
 return items;
}
