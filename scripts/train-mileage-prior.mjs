import fs from 'node:fs';
const source=JSON.parse(fs.readFileSync('data/workbench/recognition/historical-mileage-source.json','utf8'));
const authorshipFile='data/workbench/recognition/historical-mileage-authorship.json';
if(!fs.existsSync(authorshipFile))throw new Error('尚无通过官方日志关联核实的里程样本作者，先运行 scripts/enrich-mileage-authorship.mjs');
const authorshipData=JSON.parse(fs.readFileSync(authorshipFile,'utf8'));
if(authorshipData.total!==source.length||authorshipData.links?.length!==source.length)throw new Error('里程日志作者关联未完整读取，停止训练');
const links=new Map(authorshipData.links.map(item=>[item.checklogId,item]));
const corrections=JSON.parse(fs.readFileSync('data/workbench/recognition/historical-mileage-correction-rollback.json','utf8'));
const changed=new Set(corrections.snapshots.map(row=>row.checklogId));
const routeOf=value=>{
 const tokens=String(value||'').split(',').map(token=>token.trim()).filter(Boolean);
 if(tokens.length!==1)return '';
 if(tokens[0]==='G6')return 'g6';
 if(tokens[0]==='G6京藏高速公路西过境段')return 'west';
 if(tokens[0]==='S101'||tokens[0]==='S101西宁高速公路（韵家口至互助）')return 's101';
 return '';
};
const values={g6:[],west:[],s101:[]},excluded={corrected:0,unknownOrConflictingLink:0,excludedCreator:0,invalid:0};
for(const row of source){
 const route=routeOf(row.patrolRoute),value=Number(row.inspectionLength);
 if(!route||row.isDelete==='1'||row.patrolType!=='路巡'||!Number.isFinite(value)||value<50||value>250){excluded.invalid++;continue;}
 if(changed.has(row.checklogId)){excluded.corrected++;continue;}
 const author=links.get(row.checklogId);
 if(!author||author.authorshipStatus!=='identified'||!author.recordIds?.length||author.linkedLocalCount!==author.recordIds.length){excluded.unknownOrConflictingLink++;continue;}
 if(!author.trainingEligible){excluded.excludedCreator++;continue;}
 values[route].push(Math.round(value));
}
const generated={};
for(const [route,samples] of Object.entries(values)){
 if(samples.length<10)throw new Error(`${route} 独立历史样本不足10条，停止生成`);
 const sorted=[...samples].sort((a,b)=>a-b),trim= Math.floor(sorted.length*.1),trimmed=sorted.slice(trim,sorted.length-trim);
 const meanKm=Math.round(trimmed.reduce((sum,value)=>sum+value,0)/trimmed.length);
 const residuals={};for(const value of trimmed){const residual=value-meanKm;residuals[residual]=(residuals[residual]||0)+1;}
 generated[route]={meanKm,sampleCount:samples.length,trimmedCount:trimmed.length,residuals};
}
const latest=source.map(row=>String(row.startCheckTime||'').slice(0,10)).sort().at(-1);
const sourceText=`const ROUTE_MILEAGE = Object.freeze(${JSON.stringify(generated,null,2).replace(/"(meanKm|sampleCount|trimmedCount|residuals)":/g,'$1:')});\nexport const HISTORICAL_MILEAGE_REFERENCE = Object.freeze({ routes: ROUTE_MILEAGE, computedThrough: '${latest}', method: '按巡查日志和官方关联现场记录核对录入账号，按单一路线筛选有效日志。排除已改写里程、路线或作者不明及创建账号冲突的记录。路线均值采用两端各10%截尾均值取整，参考扰动按历史残差经验频率抽样。', integer: true });\nfunction drawResidual(residuals,random){const entries=Object.entries(residuals),total=entries.reduce((sum,[,count])=>sum+count,0);let target=Math.floor(Math.max(0,Math.min(.999999999,random()))*total);for(const [value,count] of entries){if(target<count)return Number(value);target-=count;}return Number(entries.at(-1)[0]);}\nexport function suggestedMileage(route='g6',random=Math.random){const reference=ROUTE_MILEAGE[route]||ROUTE_MILEAGE.g6;return String(Math.max(0,Math.round(reference.meanKm+drawResidual(reference.residuals,random))));}\n`;
fs.writeFileSync('src/mileage-reference.js',sourceText);
console.log(JSON.stringify({computedThrough:latest,routes:Object.fromEntries(Object.entries(generated).map(([route,value])=>[route,{meanKm:value.meanKm,sampleCount:value.sampleCount,trimmedCount:value.trimmedCount,residualValues:Object.keys(value.residuals).length}])),excluded},null,2));
