import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const files=['src/patrol-sequence-knowledge.js','src/patrol-photo-head.js','src/trajectory-prior.js'];
const models=[];
for(const file of files){
 const source=fs.readFileSync(file,'utf8');
 const backup=`data/private-release-backup/${file}`;
 fs.mkdirSync(backup.slice(0,backup.lastIndexOf('/')),{recursive:true});
 if(!fs.existsSync(backup))fs.writeFileSync(backup,source);
 models.push((await import(pathToFileURL(`${process.cwd()}/${file}`).href)).default);
}
const median=values=>{const sorted=[...values].sort((a,b)=>a-b);return sorted[Math.floor(sorted.length/2)]||0;};
const [sequences,photo,intervals]=models;
if(sequences.visual.length){
 sequences.templates=sequences.templates.map(template=>{
  const deltas=Array.from({length:template.states.length-1},(_,i)=>median(template.observations.map(o=>o.deltas[i])));
  return {states:template.states,observations:[{date:'',deltas,count:template.observations.length}]};
 });
 sequences.visual=[];
 sequences.training={trips:sequences.training.trips,templates:sequences.templates.length,method:'Aggregated sequence counts and median intervals'};
}
photo.folds={};
photo.training={method:'L2-regularized linear classifier on masked CLIP image features'};
let aggregate;
if(intervals.aggregate)aggregate=intervals.aggregate;
else{
 const combined={};
 for(const rows of Object.values(intervals))for(const [key,values]of Object.entries(rows))(combined[key]??=[]).push(...values);
 aggregate=Object.fromEntries(Object.entries(combined).map(([key,values])=>[key,Array(values.length).fill(median(values))]));
}
for(const [index,model]of [sequences,photo,{aggregate}].entries()){
 const text='// Public aggregate inference parameters. Daily source records remain local.\nexport default '+JSON.stringify(model)+';\n';
 fs.writeFileSync(files[index],text);
 console.log(files[index],Buffer.byteLength(text));
}
