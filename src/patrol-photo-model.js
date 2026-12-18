import data from './patrol-photo-head.js';
const decoded=new Map();
export function classifyPatrolScene(features,date){
 if(!features?.length||features.length!==data.dimensions)return null;
 const key=data.folds[date]?date:'full';
 if(!decoded.has(key)){
  const head=key==='full'?data.full:data.folds[key],binary=atob(head.weights),weights=new Float32Array(data.classes*data.dimensions);
  for(let i=0;i<weights.length;i++){let value=binary.charCodeAt(i*2)|(binary.charCodeAt(i*2+1)<<8);if(value>32767)value-=65536;weights[i]=value*head.scale;}
  decoded.set(key,{...head,weights});
 }
 const head=decoded.get(key),scores=[];
 for(let c=0;c<data.classes;c++){
  let score=head.counts[c]?head.bias[c]:-1;
  if(head.counts[c])for(let k=0;k<data.dimensions;k++)score+=head.weights[c*data.dimensions+k]*features[k];
  scores.push(score);
 }
 const top=scores.map((score,state)=>({score,state})).sort((a,b)=>b.score-a.score),threshold=data.thresholds[top[0].state];
 return {scores,top,available:top[0].score>=.15,reliable:top[0].score>=Math.max(.6,threshold.score)&&top[0].score-top[1].score>=Math.max(.15,threshold.margin),vocabulary:data.vocabulary,model:'CLIP image features with supervised ridge classifier'};
}
