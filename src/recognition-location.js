const cityPattern=/^(?:西[宁学号疗]市(?:城[东中西北]区)?|海东市(?:平安区)?)[·•・.：:\s]*/;
export function locationEvidence(text=''){
 const lines=String(text).normalize('NFKC').split(/\r?\n/).map(p=>p.trim());
 const line=lines.find(p=>cityPattern.test(p)&&!(/工作|支队|执法/.test(p)));
 if(!line)return {raw:'',key:'',specific:false};
 const key=line.replace(cityPattern,'').replace(/[\s·•・.，,。:：()（）\[\]【】\-]/g,'').replace(/[Oo](?=\d)/g,'0').replace(/张[汉汝]高速/g,'张汶高速').toLowerCase();
 const generic=/^(?:[gs]\d{1,4}|[gs0-9京藏张汶西互宁贵高速公路]+|未授权位置)?$/i.test(key);
 return {raw:line,key,specific:key.length>=4&&!generic};
}
export function photoCoordinates(text=''){
 const source=String(text).normalize('NFKC').replace(/(?<=\d)[，,。](?=\d{4,})/g,'.').replace(/(?<=\d)\s*(?:°|度)?\s*[NE]/gi,'');
 const lat=source.match(/(?:^|[^\d])(3[5-7]\.\d{4,8})/),lng=source.match(/(?:^|[^\d])(10[0-3]\.\d{4,8})/);
 if(lat&&lng)return {lat:Number(lat[1]),lng:Number(lng[1])};
 const line=String(text).normalize('NFKC').split(/\r?\n/).find(line=>/经.{0,2}[度线]|纬度|北纬/.test(line));
 if(!line)return null;
 const digits=line.replace(/[^\d]/g,'');
 for(let split=6;split<=10&&split<=digits.length-7;split++){
  const left=digits.slice(0,split),right=digits.slice(split);if(!/^(?:3[5-7]|86)\d{4,8}$/.test(left)||!/^10[0-3]\d{4,8}$/.test(right))continue;
  const latitude=Number((left.startsWith('86')?'36':left.slice(0,2))+'.'+left.slice(2)),longitude=Number(right.slice(0,3)+'.'+right.slice(3));
  if(latitude>=35&&latitude<=38&&longitude>=100&&longitude<=104)return {lat:latitude,lng:longitude};
 }
 return null;
}
export function locationDistance(a,b){return Math.hypot((a.lat-b.lat)*111,(a.lng-b.lng)*89.5);}
export function resolveLocation(text,samples,{excludeDate='',excludeHashes=[]}={}){
 const location=locationEvidence(text),coordinate=photoCoordinates(text),eligible=samples.filter(p=>p.date!==excludeDate&&!excludeHashes.includes(p.imageHash)),candidates=[];
 if(location.specific){
  const exact=eligible.filter(p=>p.location===location.key);
  const allAtLocation=eligible.filter(p=>p.location===location.key);
  const ambiguousGlobally=new Set(allAtLocation.map(p=>p.place+'|'+p.road)).size>1;
  const groups=new Map();for(const row of exact){const key=row.place+'|'+row.road;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  for(const group of groups.values()){
   const dates=new Set(group.map(p=>p.date)).size,purity=group.length/exact.length;
   candidates.push({...group[0],dates,count:group.length,purity,confidence:!ambiguousGlobally&&purity>=.98&&dates>=2?.97:!ambiguousGlobally&&purity===1&&group.some(p=>p.verified)&&location.key.length>=5?.94:.80,method:'跨日期地点样本',locationKey:location.key});
  }
 }
 if(coordinate){
  const nearby=eligible.filter(p=>p.coordinate&&locationDistance(coordinate,p.coordinate)<.18);
  const groups=new Map();for(const row of nearby){const key=row.place+'|'+row.road;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
  for(const group of groups.values()){
   const dates=new Set(group.map(p=>p.date)).size,purity=group.length/nearby.length;
   candidates.push({...group[0],dates,count:group.length,purity,confidence:purity===1&&(dates>=2||group.some(p=>p.verified))?.98:.82,method:'历史点位坐标',distance:Math.min(...group.map(p=>locationDistance(coordinate,p.coordinate)))});
  }
 }
 const sorted=candidates.sort((a,b)=>b.confidence-a.confidence||b.dates-a.dates||b.count-a.count);
 return {best:sorted[0]||null,alternatives:sorted.slice(0,4).map(p=>({place:p.place,road:p.road,confidence:p.confidence,count:p.count,dates:p.dates,purity:p.purity})),location};
}
