import fs from 'node:fs';
import model from '../src/patrol-sequence-knowledge.js';
const source=JSON.parse(fs.readFileSync('data/workbench/recognition/patrol-image-features.json','utf8'));
const cache=new Map(source.map(p=>[p.hash,p.features]));
const rows=model.visual.map(p=>({...p,features:cache.get(p.hash)})).filter(p=>p.features?.length);
const C=model.vocabulary.length,D=rows[0].features.length,N=rows.length;
const gram=Array.from({length:N},()=>new Float64Array(N));
for(let i=0;i<N;i++)for(let j=0;j<=i;j++){let sum=0;for(let k=0;k<D;k++)sum+=rows[i].features[k]*rows[j].features[k];gram[i][j]=gram[j][i]=sum;}
function fit(excludeDate){
 const indices=rows.map((_,i)=>i).filter(i=>rows[i].date!==excludeDate),n=indices.length;
 const mean=new Float64Array(D),counts=new Float64Array(C);
 for(const i of indices){counts[rows[i].state]++;for(let k=0;k<D;k++)mean[k]+=rows[i].features[k]/n;}
 const mm=mean.reduce((s,v)=>s+v*v,0),dots=indices.map(i=>rows[i].features.reduce((s,v,k)=>s+v*mean[k],0));
 const L=Array.from({length:n},()=>new Float64Array(n));
 for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
  let value=gram[indices[i]][indices[j]]-dots[i]-dots[j]+mm+(i===j?.035:0);
  for(let k=0;k<j;k++)value-=L[i][k]*L[j][k];
  L[i][j]=i===j?Math.sqrt(Math.max(value,1e-12)):value/L[j][j];
 }
 const weights=Array.from({length:C},()=>new Float64Array(D)),bias=new Float64Array(C);
 for(let c=0;c<C;c++){
  if(!counts[c])continue;
  const alpha=new Float64Array(n),prior=counts[c]/n;
  for(let i=0;i<n;i++){let v=(rows[indices[i]].state===c?1:0)-prior;for(let k=0;k<i;k++)v-=L[i][k]*alpha[k];alpha[i]=v/L[i][i];}
  for(let i=n-1;i>=0;i--){let v=alpha[i];for(let k=i+1;k<n;k++)v-=L[k][i]*alpha[k];alpha[i]=v/L[i][i];}
  for(let i=0;i<n;i++)for(let k=0;k<D;k++)weights[c][k]+=(rows[indices[i]].features[k]-mean[k])*alpha[i];
  bias[c]=prior-weights[c].reduce((s,v,k)=>s+v*mean[k],0);
 }
 return {weights,bias,counts};
}
function encode(head){
 let max=0;for(const w of head.weights)for(const v of w)max=Math.max(max,Math.abs(v));const scale=max/32760||1,buffer=Buffer.alloc(C*D*2);
 for(let c=0;c<C;c++)for(let k=0;k<D;k++)buffer.writeInt16LE(Math.round(head.weights[c][k]/scale),(c*D+k)*2);
 return {scale,weights:buffer.toString('base64'),bias:Array.from(head.bias),counts:Array.from(head.counts)};
}
const folds={},predictions=[];
for(const date of [...new Set(rows.map(p=>p.date))]){
 const head=fit(date);folds[date]=encode(head);
 for(const row of rows.filter(p=>p.date===date)){
  const ranked=head.weights.map((w,c)=>({state:c,score:head.counts[c]?head.bias[c]+w.reduce((s,v,k)=>s+v*row.features[k],0):-1})).sort((a,b)=>b.score-a.score);
  predictions.push({date,expected:row.state,predicted:ranked[0].state,score:ranked[0].score,margin:ranked[0].score-ranked[1].score});
 }
 console.log(JSON.stringify({stage:'photo-classifier',date,heldOut:rows.filter(p=>p.date===date).length}));
}
const thresholds=Array.from({length:C},(_,state)=>{
 const values=predictions.filter(p=>p.predicted===state).sort((a,b)=>b.score-a.score);let correct=0,total=0,threshold=1.1;
 for(const p of values){total++;if(p.expected===state)correct++;if(correct===total&&total>=3)threshold=p.score;else if(correct<total)break;}
 return {score:threshold,margin:.1};
});
const output={version:1,dimensions:D,classes:C,vocabulary:model.vocabulary,full:encode(fit('')),folds,thresholds,training:{photos:N,dates:Object.keys(folds).length,method:'L2-regularized linear classifier on masked CLIP image features'}};
fs.writeFileSync('src/patrol-photo-head.js','// Trained image classifier, including models excluding each labelled date.\nexport default '+JSON.stringify(output)+';\n');
const report={photos:N,dates:Object.keys(folds).length,heldOutCorrect:predictions.filter(p=>p.expected===p.predicted).length,confusion:predictions.filter(p=>p.expected!==p.predicted).map(p=>({...p,expected:model.vocabulary[p.expected],predicted:model.vocabulary[p.predicted]})),thresholds};
fs.writeFileSync('data/workbench/recognition/patrol-photo-head-training.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({stage:'trained-image-classifier',photos:N,dates:report.dates,heldOutCorrect:report.heldOutCorrect,errors:report.confusion.length}));
