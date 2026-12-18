// Image-only grouping of widely spaced facility lettering.
export function facilityLetterStrips(image) {
  const {width,height,data}=image,mask=new Uint8Array(width*height),components=[];
  const top=Math.floor(height*.14),bottom=Math.floor(height*.64),left=Math.floor(width*.12),right=Math.floor(width*.94);
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const i=(y*width+x)*4,r=data[i],g=data[i+1],b=data[i+2];
    if(r>60&&r-g>14&&r>g*1.16&&r>b*1.06)mask[y*width+x]=1;
  }
  const queue=[];
  for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
    const origin=y*width+x;if(!mask[origin])continue;
    let x1=x,x2=x,y1=y,y2=y;queue.length=0;queue.push(origin);mask[origin]=0;
    for(let n=0;n<queue.length;n++){
      const p=queue[n],px=p%width,py=Math.floor(p/width);x1=Math.min(x1,px);x2=Math.max(x2,px);y1=Math.min(y1,py);y2=Math.max(y2,py);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const nx=px+dx,ny=py+dy;if(nx<left||nx>=right||ny<top||ny>=bottom)continue;
        const q=ny*width+nx;if(mask[q]){mask[q]=0;queue.push(q);}
      }
    }
    const w=x2-x1+1,h=y2-y1+1;
    if(h>=Math.max(10,height*.012)&&h<height*.085&&w>=6&&w<h*2.4&&queue.length>=12)components.push({x1,x2,y1,y2,w,h});
  }
  const rows=[];
  for(const c of components.sort((a,b)=>b.h-a.h)){
    const cy=(c.y1+c.y2)/2;
    const row=rows.find(r=>Math.abs(r.cy-cy)<Math.max(r.h,c.h)*.5);
    if(row){row.items.push(c);}else rows.push({cy,h:c.h,items:[c]});
  }
  const strips=[];
  for(const row of rows){
    const sorted=row.items.sort((a,b)=>a.x1-b.x1),groups=[];
    for(const c of sorted){const prior=groups.at(-1);if(prior&&c.x1-prior.at(-1).x2<row.h*20)prior.push(c);else groups.push([c]);}
    for(const group of groups){
      if(group.length<2||group.length>8)continue;
      const pad=Math.max(2,Math.ceil(row.h*.1)),space=Math.max(2,Math.ceil(row.h*.15));
      const y1=Math.max(0,Math.min(...group.map(c=>c.y1))-pad),y2=Math.min(height,Math.max(...group.map(c=>c.y2))+pad+1),outHeight=y2-y1;
      const patches=group.map(c=>({x1:Math.max(0,c.x1-pad),x2:Math.min(width,c.x2+pad+1)}));
      const outWidth=patches.reduce((n,p)=>n+p.x2-p.x1+space,space),pixels=new Uint8Array(outWidth*outHeight*4);pixels.fill(255);
      let dx=space;
      for(const patch of patches){for(let y=0;y<outHeight;y++)for(let x=patch.x1;x<patch.x2;x++){const s=((y1+y)*width+x)*4,d=(y*outWidth+dx+x-patch.x1)*4;pixels.set(data.subarray(s,s+4),d);}dx+=patch.x2-patch.x1+space;}
      strips.push({image:{width:outWidth,height:outHeight,data:pixels},x:group[0].x1,y:y1,width:group.at(-1).x2-group[0].x1,height:outHeight,count:group.length});
    }
  }
  return strips.sort((a,b)=>b.height-a.height).slice(0,6);
}
