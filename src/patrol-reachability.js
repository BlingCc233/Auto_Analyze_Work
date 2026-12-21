import {TRAJECTORY_NODES,TRAJECTORY_CHAINS,TRAJECTORY_CONNECTIONS} from './trajectory-network.js';
// Conservative travel-distance lower bounds from the jurisdiction mileposts.
// Intermediate facilities with disputed mileposts remain intervals.
const ids=['chaoyang','junction','east_station','haidong','pingan','main','tangchuan','south','east','dayoushan','xiningxi'];
const index=new Map(ids.map((id,i)=>[id,i]));
const distances=ids.map((_,i)=>ids.map((__,j)=>i===j?0:Infinity));
for(const [a,b,km]of [['chaoyang','junction',9.5],['junction','east_station',9],['east_station','haidong',2.2],['haidong','pingan',13.2],['junction','main',4.5],['main','tangchuan',10.5],['tangchuan','south',12],['south','east',5.5],['chaoyang','dayoushan',3.5],['dayoushan','xiningxi',31]])distances[index.get(a)][index.get(b)]=distances[index.get(b)][index.get(a)]=km;
for(let k=0;k<ids.length;k++)for(let i=0;i<ids.length;i++)for(let j=0;j<ids.length;j++)distances[i][j]=Math.min(distances[i][j],distances[i][k]+distances[k][j]);
function positions(id){
 if(/^g-(?:entry|chaoyang|home)/.test(id))return ['chaoyang'];
 if(id.startsWith('g-east'))return ['east_station'];
 if(id.startsWith('g-haidong'))return ['haidong'];
 if(id==='g-pingan')return ['pingan'];
 if(/^s-(?:entry|exit)$/.test(id))return ['junction'];
 if(id.startsWith('s-main'))return ['main'];
 if(id.startsWith('s-tang'))return ['tangchuan'];
 if(id.startsWith('s-south'))return ['south'];
 if(id==='s-east')return ['east'];
 if(/^w-(?:entry|exit)$/.test(id))return ['chaoyang'];
 if(id.startsWith('w-tunnel'))return ['dayoushan'];
 if(id==='w-toll')return ['xiningxi'];
 if(id.startsWith('w-'))return ['chaoyang','xiningxi'];
 return [];
}
const adjacency=new Map(TRAJECTORY_NODES.map(node=>[node.id,[]]));
for(const chain of TRAJECTORY_CHAINS)for(let i=1;i<chain.length;i++)adjacency.get(chain[i-1]).push(chain[i]);
for(const [a,b]of TRAJECTORY_CONNECTIONS)adjacency.get(a).push(b);
const cache=new Map();
const between=(from,to)=>{let km=Infinity;for(const x of from)for(const y of to)km=Math.min(km,distances[index.get(x)][index.get(y)]);return km===Infinity?0:km;};
export function minimumPatrolTravelMinutes(a,b){
 if(a===b)return 0;
 const key=a+'>'+b;if(cache.has(key))return cache.get(key);
 let best=Infinity;const visited=new Set([a]);
 function visit(current,last,km){
  if(km>=best)return;
  if(current===b){best=Math.min(best,km+between(last,positions(b)));return;}
  for(const next of adjacency.get(current)||[]){
   if(visited.has(next))continue;
   const point=positions(next),known=point.length===1;
   const nextKm=km+(known?between(last,point):0);
   visited.add(next);visit(next,known?point:last,nextKm);visited.delete(next);
  }
 }
 visit(a,positions(a),0);
 const result=best===Infinity?Infinity:best/2;cache.set(key,result);return result;
}
