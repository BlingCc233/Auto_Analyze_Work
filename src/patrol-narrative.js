const clock=time=>{const [h,m]=String(time||'').split(':');return `${h}时${m}分`;};
const names={g6:'G6京藏高速平西段',west:'G6京藏高速公路西过境段',s101:'S101西宁高速'};
const stakes={'朝阳互通立交区':'K1800+500m','海东主线收费站':'K1779+800m','平安收费站':'K1766+600m','互助主线收费站':'K4+500m','互助东收费站':'K32+500m'};
function customText(event){
 const text=String(event.text||'').trim();
 if(/^巡查至.+，留存现场巡查照片。[。]?$/.test(text))return '';
 return text;
}
const ranges={g6:['K1800+500m','K1766+600m'],west:['K1800+500m','K1836+000m'],s101:['K0+000m','K32+500m']};
const directions={g6:['平安方向','西宁方向'],west:['西宁往湟源方向','湟源往西宁方向'],s101:['韵家口往互助方向','互助往韵家口方向']};
const sentence=text=>String(text).replace(/[。；;]+$/,'')+'。';
export function routeNarrative(p,roadId){
 const all=[...p.events].sort((a,b)=>a.time.localeCompare(b.time));
 const events=all.filter(e=>e.road===roadId);
 const lines=[];
 for(let index=0;index<events.length;index++){
  const event=events[index],previous=events[index-1],time=clock(event.time);
  if(index===0){
   const range=ranges[roadId],direction=directions[roadId];
   const entry=roadId==='s101'&&/入口/.test(event.place)?`经${event.place}`:'';
   lines.push(`${time}${entry}进入管辖路段${names[roadId]}${range[0]}—${range[1]}（${direction[0]}）开展公路巡查。`);
  }
  if(previous){
   const between=all.filter(e=>e.road!==roadId&&e.time>previous.time&&e.time<event.time);
   if(between.length)lines.push(`${time}由${names[between.at(-1).road]}转入${names[roadId]}继续巡查。`);
  }
  const place=event.place;
  const stake=event.stake?`${event.stake}m`:stakes[place]||'';
  let line=/隧道/.test(place)?`${time}通过${place}。`:
   place==='西宁西方向'?`${time}沿西宁西方向继续巡查。`:
   /入口/.test(place)?`${time}经${place}进入管辖路段。`:
   /出口/.test(place)?`${time}经${place}驶离管辖路段。`:
   `${time}巡查至${place}${stake?' '+stake:''}。`;
  // Traffic condition is a patrol input. It does not establish that tunnel
  // lighting, ventilation or every roadside facility was inspected.
  if(p.condition==='畅通'&&event.kind==='日常巡查'&&!/入口|出口|西宁西方向/.test(place))line+='现场通行情况良好。';
  const text=customText(event);
  const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const duplicateRoutine=previous&&event.kind==='日常巡查'&&previous.kind==='日常巡查'&&previous.place===place&&!text&&!event.result&&!event.followUp&&minutes(event.time)-minutes(previous.time)<=5;
  if(text)line+=sentence(text);
  if(event.result)line+=sentence(`处置结果为${event.result}`);
  if(event.followUp)line+=sentence(`后续跟进事项为${event.followUp}`);
  if(!duplicateRoutine&&!(index===0&&/入口/.test(place)&&!text&&!event.result&&!event.followUp))lines.push(line);
  if((roadId==='g6'&&place==='平安收费站')||(roadId==='s101'&&place==='互助东收费站')||(roadId==='west'&&place==='西宁西收费站')){
   if(events.slice(index+1).length){
    const range=ranges[roadId];
    lines.push(`随后从${place}调头，对${names[roadId]}${range[1]}—${range[0]}（${directions[roadId][1]}）继续开展公路巡查。`);
   }
  }
  const next=all.find(e=>e.time>event.time);
  if(next&&next.road!==roadId)lines.push(`随后转往${names[next.road]}开展巡查。`);
 }
 return lines.join('\n');
}
export function patrolNarrative(p){
 return [...new Set([...p.events].sort((a,b)=>a.time.localeCompare(b.time)).map(e=>e.road))].map(road=>routeNarrative(p,road)).join('\n\n');
}
export function journalNarrative(records){
 return records.map((record,index)=>`${index+1}. ${record.payload?.describes??record.describes}`).join('\n');
}
