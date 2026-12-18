import fs from 'node:fs/promises';
import path from 'node:path';
import jpeg from 'jpeg-js';
import {PNG}from 'pngjs';
import * as ort from './inference-runtime.mjs';
const runtimes=new Map();
async function load(root){for(const directory of [path.join(root,'scene-vision'),path.join(root,'resources','scene-vision')])try{const prompts=JSON.parse(await fs.readFile(path.join(directory,'prompts.json'),'utf8'));ort.env.wasm.numThreads=1;const model=await ort.InferenceSession.create(path.join(directory,'model.onnx'),{executionProviders:['wasm']});return {prompts,model};}catch{}return null;}
function sample(image,x,y,c){x=Math.max(0,Math.min(image.width-1,x));y=Math.max(0,Math.min(image.height-1,y));const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,image.width-1),y1=Math.min(y0+1,image.height-1),a=x-x0,b=y-y0;const at=(xx,yy)=>image.data[(yy*image.width+xx)*4+c];return (at(x0,y0)*(1-a)+at(x1,y0)*a)*(1-b)+(at(x0,y1)*(1-a)+at(x1,y1)*a)*b;}
export async function sceneEvidence(buffer,mimeType,{root=path.resolve('.')}={}){
 const key=path.resolve(root);if(!runtimes.has(key))runtimes.set(key,load(key));const context=await runtimes.get(key);if(!context)return null;
 const image=mimeType==='image/png'||buffer[0]===137?PNG.sync.read(buffer):jpeg.decode(buffer,{useTArray:true});
 const width=image.width*.94,height=image.height*.59,left=image.width*.03,top=image.height*.08,scale=224/Math.min(width,height),ox=(width*scale-224)/2,oy=(height*scale-224)/2;
 const means=[.48145466,.4578275,.40821073],stds=[.26862954,.26130258,.27577711],data=new Float32Array(3*224*224);
 for(let y=0;y<224;y++)for(let x=0;x<224;x++)for(let c=0;c<3;c++){const sx=(x+ox+.5)/scale+left-.5,sy=(y+oy+.5)/scale+top-.5;const masked=sx<image.width*.28&&sy>image.height*.38;const value=masked?means[c]*255:sample(image,sx,sy,c);data[c*224*224+y*224+x]=(value/255-means[c])/stds[c];}
 const output=await context.model.run({pixel_values:new ort.Tensor('float32',data,[1,3,224,224])});const embedding=Array.from((output.image_embeds||output[context.model.outputNames[0]]).data);const norm=Math.hypot(...embedding);
 const groups=new Map();for(const p of context.prompts){let similarity=0;for(let i=0;i<embedding.length;i++)similarity+=embedding[i]/norm*p.features[i];groups.set(p.kind,Math.max(groups.get(p.kind)||-1,similarity));}
 const extraFeatures=[];
 for(const horizontal of [.05,.95]){
  const sideData=new Float32Array(3*224*224),side=Math.min(image.width*.58,image.height*.46),sideLeft=(image.width-side)*horizontal,sideTop=image.height*.28;
  for(let y=0;y<224;y++)for(let x=0;x<224;x++)for(let c=0;c<3;c++){
   const sx=sideLeft+(x+.5)/224*side-.5,sy=sideTop+(y+.5)/224*side-.5;
   const masked=sx<image.width*.3&&sy>image.height*.58;
   const value=masked?means[c]*255:sample(image,sx,sy,c);
   sideData[c*224*224+y*224+x]=(value/255-means[c])/stds[c];
  }
  const sideOutput=await context.model.run({pixel_values:new ort.Tensor('float32',sideData,[1,3,224,224])});
  const vector=Array.from((sideOutput.image_embeds||sideOutput[context.model.outputNames[0]]).data),length=Math.hypot(...vector);
  extraFeatures.push(...vector.map(v=>v/length));
 }
 const features=[...embedding.map(value=>value/norm),...extraFeatures].map(value=>Number((value/Math.sqrt(3)).toFixed(6)));
 const ranked=[...groups].map(([kind,score])=>({kind,score})).sort((a,b)=>b.score-a.score),best=ranked[0];return {...best,margin:best.score-ranked[1].score,alternatives:ranked.slice(0,4),model:'CLIP-ViT-B-32',featureVersion:2,features};
}
