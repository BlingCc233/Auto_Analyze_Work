import {classifyPatrolScene} from './patrol-photo-model.js';
import model from './patrol-sequence-knowledge.js';
import {canonicalTrajectoryPlace as canonical} from './trajectory-network.js';
const INF=1e7;
const minute=value=>Number(value.slice(0,2))*60+Number(value.slice(3));
const median=values=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]||1;};
const prototypes=model.visual.map(p=>{
 const bytes=atob(p.vector),features=Float32Array.from(bytes,c=>{const n=c.charCodeAt(0);return (n>127?n-256:n)/127;});
 return {...p,features,norm:Math.hypot(...features)};
});
const stateFor=item=>model.vocabulary.findIndex(s=>s.road===item.road&&canonical(s.place)===canonical(item.place));
function sceneScores(item,date){
 const features=item.source?.sceneEvidence?.features;
 const scores=Array(model.vocabulary.length).fill(0);
 const field=classifyPatrolScene(item.source?.sceneEvidence?.features,date);
 if(field?.top?.[0]&&field.vocabulary[field.top[0].state]?.place==='沿途工作现场'&&field.top[0].score>.28)return {scores,available:false,top:[],field:true};
 if(!features?.length)return {scores,available:false,top:[]};
 const trained=classifyPatrolScene(features,date);
 if(trained?.available)return trained;
 const hashes=new Set([item.source.imageHash,item.source.sha256,item.source.hash].filter(Boolean));
 for(const example of prototypes){
  if(example.date===date||hashes.has(example.hash)||example.features.length!==features.length)continue;
  let score=0;for(let i=0;i<features.length;i++)score+=features[i]*example.features[i];
  score/=example.norm;scores[example.state]=Math.max(scores[example.state],score);
 }
 const top=scores.map((score,state)=>({score,state})).sort((a,b)=>b.score-a.score);
 return {scores,available:top[0]?.score>=.55,top};
}
function observation(item,state,visual){
 const target=model.vocabulary[state],r=item.recognition||{},same=stateFor(item)===state;
 const direct=r.pointConfidence>=.93&&r.directRoadConfidence>=.93;
 const sharedRamp=/^韵家口匝道(?:入口|出口)$/.test(item.place)&&target.road==='s101'&&/^韵家口匝道(?:入口|出口)$/.test(target.place);
 if(direct&&!same&&!sharedRamp)return INF;
 let cost=0;
 if(stateFor(item)>=0&&r.pointConfidence>=.8&&!same)cost+=3;
 if(item.source?.confirmedFields&&item.place&&!same)return INF;
 if(visual.available)cost+=Math.max(0,visual.top[0].score-visual.scores[state])*38;
 const raw=String(item.source?.ocrText||''),scene=item.source?.sceneEvidence;
 if((/ET[C0O]|自助|TollGate/i.test(raw)||scene?.kind==='toll'&&scene.margin>.005)&&target.scene!=='toll')cost+=4;
 if(scene?.kind==='tunnel'&&scene.margin>.015&&scene.score>.3&&target.scene!=='tunnel')cost+=6;
 if(/海湖路\s*通海路|塔尔寺\s*祁连路|柴达木路/.test(raw)&&!['road','entry','exit'].includes(target.scene))cost+=6;
 const geometry=item.source?.geometry;
 if(geometry?.lines?.some(line=>line.y<geometry.height*.65&&/^匝道$|^Ramp$/i.test(line.text))&&!['entry','exit','ramp'].includes(target.scene))cost+=4;
 const location=raw.split(/\r?\n/).find(line=>/^(?:西宁市|海东市)[·.：:]/.test(line))||'';
 if(/S10[1I]|西互高速/i.test(location)&&target.road!=='s101')cost+=2;
 if(/S11[1I]3?宁贵高速/.test(location)&&target.scene!=='entry'&&target.scene!=='exit')cost+=2;
 return cost;
}
function intervalCost(from,to,gap,intervals){
 if(from===to)return gap<=2?.1:3+Math.log1p(gap/4);
 const expected=intervals.slice(from,to).reduce((a,b)=>a+b,0);
 if(gap<Math.max(1,expected*.15))return INF;
 return Math.max(0,to-from-1)*.65+Math.min(5,Math.max(0,Math.log((expected+1)/(gap+1)))*1.3);
}
function decode(rows){
 const date=rows[0].date,visuals=rows.map(p=>sceneScores(p,date));
 const emission=rows.map((p,i)=>model.vocabulary.map((_,state)=>observation(p,state,visuals[i])));
 const costs=rows.map(()=>Array(model.vocabulary.length).fill(INF));let bestTotal=INF,eligibleTrips=0;
 for(const template of model.templates){
  const observations=template.observations.filter(p=>p.date!==date);if(!observations.length)continue;
  const observationCount=observations.reduce((sum,o)=>sum+(o.count||1),0);
  eligibleTrips+=observationCount;
  const states=template.states,L=states.length;
  if(rows.some((p,i)=>emission[i].every((c,state)=>c>=INF||!states.includes(state))))continue;
  const intervals=Array.from({length:L-1},(_,j)=>median(observations.map(o=>o.deltas[j])));
  const forward=rows.map(()=>Array(L).fill(INF)),back=rows.map(()=>Array(L).fill(INF));
  const prior=Math.log(model.training.trips/observationCount);
  forward[0]=states.map(state=>emission[0][state]+prior);back.at(-1).fill(0);
  for(let t=1;t<rows.length;t++){
   const gap=minute(rows[t].time)-minute(rows[t-1].time);
   for(let to=0;to<L;to++)for(let from=Math.max(0,to-10);from<=to;from++)forward[t][to]=Math.min(forward[t][to],forward[t-1][from]+intervalCost(from,to,gap,intervals)+emission[t][states[to]]);
  }
  const total=Math.min(...forward.at(-1));if(total>=INF)continue;bestTotal=Math.min(bestTotal,total);
  for(let t=rows.length-2;t>=0;t--){
   const gap=minute(rows[t+1].time)-minute(rows[t].time);
   for(let from=0;from<L;from++)for(let to=from;to<Math.min(L,from+11);to++)back[t][from]=Math.min(back[t][from],intervalCost(from,to,gap,intervals)+emission[t+1][states[to]]+back[t+1][to]);
  }
  for(let t=0;t<rows.length;t++)for(let j=0;j<L;j++)costs[t][states[j]]=Math.min(costs[t][states[j]],forward[t][j]+back[t][j]);
 }
 const anchors=rows.filter((p,i)=>p.recognition?.pointConfidence>=.93&&p.recognition?.directRoadConfidence>=.93&&stateFor(p)>=0||visuals[i].available&&visuals[i].top[0].score>=.78&&visuals[i].top[0].score-visuals[i].top[1].score>=.035).filter((p,i,a)=>a.findIndex(q=>q.time===p.time&&q.road===p.road&&q.place===p.place)===i);
 for(let t=0;t<rows.length;t++){
  const p=rows[t],r=p.recognition;if(!r)continue;
  if(visuals[t].field){r.sequenceModel={status:'照片特征符合沿途工作现场，保留实际地点'};r.nonCheckpoint=true;continue;}
  const visualTop=visuals[t].top.slice(0,3).map(a=>({...model.vocabulary[a.state],similarity:Number(a.score.toFixed(4))}));
  if(bestTotal>=INF){
   r.sequenceModel={status:'跨路线行程使用路网与视觉特征联合推断',eligibleTrips,visualOnly:true,evidence:model.vocabulary.map((s,i)=>({...s,visualScore:visuals[t].available?visuals[t].scores[i]:0,sequenceCost:0})),visual:visualTop,margin:0};
   continue;
  }
  const ranked=costs[t].map((cost,state)=>({state,cost})).sort((a,b)=>a.cost-b.cost),best=ranked[0];
  const margin=ranked[1].cost-best.cost,target=model.vocabulary[best.state];
  r.sequenceModel={version:model.version,eligibleTrips,candidate:{road:target.road,place:target.place},evidence:model.vocabulary.map((s,i)=>({...s,visualScore:visuals[t].available?visuals[t].scores[i]:0,sequenceCost:Math.min(12,Math.max(0,costs[t][i]-bestTotal))})),visual:visualTop,margin:Number(Math.min(50,margin).toFixed(3))};
  r.trajectory={method:'历史整趟行程序列与照片特征',anchors:anchors.map(a=>({time:a.time,road:a.road,place:a.place})),anchorTimes:anchors.map(a=>a.time),candidate:{road:target.road,place:target.place},margin:r.sequenceModel.margin,alternatives:ranked.slice(0,3).map(a=>({...model.vocabulary[a.state],extraCost:Number(Math.min(50,a.cost-bestTotal).toFixed(3))})),inferred:false};
  // The constrained road-network decoder combines these learned likelihoods
  // with interchange and carriageway-direction constraints.
 }
}
export function learnedCheckpointCost(item,node){
 const seq=item.recognition?.sequenceModel,evidence=seq?.evidence;
 if(!evidence)return 0;
 const match=evidence.find(p=>p.road===node.road&&canonical(p.place)===canonical(node.place));
 if(!match)return 0;
 const bestVisual=Math.max(...evidence.map(p=>p.visualScore));
 if(seq.visualOnly)return bestVisual<=0?0:Math.min(4.5,Math.max(0,bestVisual-match.visualScore)*5.5);
 const visualPenalty=match.visualScore<=0?0:Math.min(2,Math.max(0,bestVisual-match.visualScore)*4);
 if(bestVisual>=.68&&match.visualScore>=bestVisual-.02)return visualPenalty;
 return (match.sequenceCost>=12?7:Math.min(7,match.sequenceCost*.65))+visualPenalty;
}
export function applyLearnedPatrolSequence(items){
 const ordered=[...items].filter(p=>p.date&&/^\d\d:\d\d$/.test(p.time)&&p.kind==='日常巡查').sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
 const groups=[];
 for(const p of ordered){const last=groups.at(-1);if(!last||last.at(-1).date!==p.date||minute(p.time)-minute(last.at(-1).time)>150)groups.push([p]);else last.push(p);}
 for(const group of groups)if(group.length>=2)decode(group);
 return items;
}
