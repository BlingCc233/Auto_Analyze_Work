import { patrolNarrative, routeNarrative, journalNarrative } from './patrol-narrative.js';
import { suggestedMileage } from './mileage-reference.js';
export const PATROL_VEHICLES = ["青A99R18", "青A8A971"];
export const PERSONNEL = [
  ["史正健", "1ad075a9c9f667558f7cfcb0e3c170fa"],
  ["李得祥", "4d37c8dbb7754d1kbgab9d73dxxa1859"],
  ["黄昇鹏", "4d37c8dbb7754d1ba342b9d73d03a588"],
  ["张彩琪", "4d37c8dbb7754d1ba342b9d73d03a1408"],
  ["李芬红", "4d37c8dbb7754d1kbgab9d73dxxa3203"],
  ["马玲瑞", "4d37c8dbb7754d1kbgab9d73dxxa2253"],
  ["唐宁", "4d3329417f701e0620a329783bd67713"],
  ["段小燕", "4d37c8dbb7754d1kbgab9d73dxxa3151"],
  ["张景雲", "a637dae125a745b91f3003ab89ee670c"],
  ["李文香", "297d70f890d5399007844c3a6f4ee296"],
  ["宁戎", "4d37c8dbb7754d1ba342b9d73d03a602"],
  ["兰萍萍", "4d37c8dbb7754d1ba342b9d73d03a1117"],
  ["袁燕", ""],
  ["李彩燕", "2f3f4c6093f1b71c1ed1110b0b3db224"],
  ["曹福泰", "8090d27b2ac6be5688097d91e90795e5"],
].map(([name, id]) => ({ name, id, available: true }));
export const ROADS = [
  {
    id: "g6",
    code: "G6",
    name: "京藏高速 · 平西段",
    officialName: "京藏高速公路",
    from: "K1766+600",
    to: "K1800+500",
    color: "#a9c65d",
    direction: "平安 / 西宁",
  },
  {
    id: "west",
    code: "G6 西过境",
    name: "京藏高速 · 西过境段",
    officialName: "G6京藏高速公路西过境段",
    from: "K1800+500",
    to: "K1836+000",
    color: "#e8b36a",
    direction: "西宁 / 湟源",
  },
  {
    id: "s101",
    code: "S101",
    name: "西宁高速 · 互助段",
    officialName: "西宁高速公路",
    from: "K0+000",
    to: "K32+500",
    color: "#88b9cb",
    direction: "韵家口 / 互助",
  },
];
export const TYPES = [
  "日常巡查",
  "施工监管",
  "治超检查",
  "隐患排查",
  "事故处置",
  "应急保通",
  "宣传服务",
  "其他工作",
];
// 桩号以实际记录为依据。存在冲突的点位保持空值，交由现场确认。
export const POINTS = [
  ["chaoyang", "朝阳互通立交区", "g6", "K1800+500", ["朝阳互通", "朝阳立交"]],
  [
    "haidong",
    "海东主线收费站",
    "g6",
    "K1779+800",
    ["海东主线收费站", "海东收费站"],
  ],
  ["pingan", "平安收费站", "g6", "K1766+600", ["平安收费站"]],
  ["caijiabao", "曹家堡西收费站", "g6", "", ["曹家堡西收费站"]],
  ["yunjiakou", "韵家口匝道", "g6", "K1791+000", ["韵家口匝道"]],
  [
    "tunnel-r",
    "大酉山隧道（右幅）",
    "west",
    "",
    ["大酉山隧道右幅", "大酉山隧道（右幅）"],
  ],
  [
    "tunnel-l",
    "大酉山隧道（左幅）",
    "west",
    "",
    ["大酉山隧道左幅", "大酉山隧道（左幅）"],
  ],
  ["xiningxi", "西宁西收费站", "west", "", ["西宁西收费站"]],
  ["xigang", "西钢匝道", "west", "", ["西钢匝道"]],
  ["huzhu-main", "互助主线收费站", "s101", "K4+500", ["互助主线收费站"]],
  ["tangchuan", "塘川收费站", "s101", "", ["塘川收费站", "塘川匝道"]],
  ["huzhu-s", "互助南收费站", "s101", "", ["互助南收费站"]],
  ["huzhu-e", "互助东收费站", "s101", "", ["互助东收费站"]],
].map(([id, name, road, stake, aliases]) => ({
  id,
  name,
  road,
  stake,
  aliases,
}));
export const uid = () => globalThis.crypto.randomUUID();
export function today() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
export function createPatrol(date = today()) {
  const initialMileage = suggestedMileage("g6");
  return {
    id: uid(),
    date,
    title: "",
    road: "g6",
    from: "K1766+600",
    to: "K1800+500",
    direction: "全程",
    start: "08:30",
    end: "12:00",
    mileage: initialMileage,
    mileageSource: "historical-average",
    routeMileages: { g6: initialMileage },
    routeMileageSources: { g6: "historical-average" },
    vehicle: PATROL_VEHICLES[0],
    officers: [],
    scheduler: "",
    weather: "晴",
    condition: "畅通",
    focus: "公路路面、公路附属设施、公路用地及建筑控制区监管",
    events: [],
    narrative: "",
    journal: { roadCondition: "无异常情况", roadProductCondition: "无异常情况", buildControlCondition: "无异常情况", problem: "", disposed: "", pending: "", other: "" },
    status: "draft",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
export function hasPatrolContent(p) {
  if(p.status&&p.status!=="draft")return true;
  if(p.officialResult||p.officialFailure||p.hasUserInput)return true;
  if(p.title?.trim()||p.narrative?.trim()||p.events?.length||p.officers?.length)return true;
  if(Object.values(p.routeNarratives||{}).some(value=>String(value||'').trim()))return true;
  return Object.entries(p.journal||{}).some(([key,value])=>String(value||'').trim()&&!(['roadCondition','roadProductCondition','buildControlCondition'].includes(key)&&value==='无异常情况'));
}
export function createEvent(p, kind = "日常巡查") {
  return {
    id: uid(),
    kind,
    time: "",
    road: p.road,
    point: "",
    place: "",
    stake: "",
    direction: "",
    text: "",
    result: "",
    followUp: "",
    lat: "",
    lng: "",
    evidence: [],
    confirmed: false,
  };
}
export function parseStake(value) {
  const m = String(value)
    .trim()
    .match(/^K?(\d+)\s*\+\s*(\d{1,3})(?:m)?$/i);
  return m
    ? {
        km: Number(m[1]),
        m: Number(m[2]),
        value: Number(m[1]) + Number(m[2]) / 1000,
      }
    : null;
}
export function patrolMileageRoutes(p) {
  const eventRoutes = [...new Set((p.events || []).map(event => event.road).filter(id => ROADS.some(road => road.id === id)))];
  return eventRoutes.length ? eventRoutes : [p.road];
}
export function normalizePatrolMileage(p) {
  if (!p.routeMileages || typeof p.routeMileages !== "object") {
    p.routeMileages = { [p.road]: p.mileage ?? suggestedMileage(p.road) };
    p.routeMileageSources = { [p.road]: p.mileageSource || "historical-average" };
  }
  if (!p.routeMileageSources || typeof p.routeMileageSources !== "object") p.routeMileageSources = {};
  for (const id of patrolMileageRoutes(p)) {
    if (!(id in p.routeMileages)) p.routeMileages[id] = suggestedMileage(id);
    if (!p.routeMileageSources[id]) p.routeMileageSources[id] = "historical-average";
  }
  const routes = patrolMileageRoutes(p);
  const total = routes.reduce((sum,id) => sum + (Number(p.routeMileages[id]) || 0),0);
  p.mileage = String(total);
  p.mileageSource = routes.some(id => p.routeMileageSources[id] === "historical-average") ? "historical-average" : routes.some(id => p.routeMileageSources[id] === "historical-confirmed") ? "historical-confirmed" : "manual";
  return routes;
}
export function normalizePatrolRecord(p) {
  if (!p.condition || p.condition === "待确认") p.condition = "畅通";
  if(typeof p.narrative==="string")p.narrative=p.narrative.replace(/巡查路况经人工确认为待确认。?\s*/g,"");
  normalizePatrolMileage(p);
  return p;
}
export function mileage(p) {
  normalizePatrolRecord(p);
  if (p.mileage !== "" && p.mileage != null) return Number(p.mileage);
  return null;
}
export function segmentLength(p) {
  const a = parseStake(p.from),
    b = parseStake(p.to);
  return a && b ? Number(Math.abs(a.value - b.value).toFixed(3)) : null;
}
export function inferEvidence(text = "", fileName = "") {
  const source = String(text).normalize("NFKC");
  // 通用水印备注常同时列出 G6 和 S101，不能作为实际所在路线的证据。
  const lines = source.split(/\r?\n/);
  const locationSource = lines
    .filter((line, index) => {
      if (/备注|工作单位|工作弹位/.test(line)) return false;
      const followsRemark = lines
        .slice(Math.max(0, index - 2), index)
        .some((previous) => /备注/.test(previous));
      return !(followsRemark && /^[SG]\d{1,4}/.test(line.trim()));
    })
    .join("\n");
  const compact = locationSource.replace(/\s/g, "");
  const names = POINTS.filter((p) =>
    p.aliases.some((a) =>
      compact.includes(a.normalize("NFKC").replace(/\s/g, "")),
    ),
  );
  const roadHints = [];
  if (/西过境|大酉山|西宁西收费站|西钢匝道/.test(locationSource))
    roadHints.push("west");
  if (/S101|互助主线|互助[南东]收费站|塘川/.test(locationSource))
    roadHints.push("s101");
  if (
    /(?:^|[^0-9])G6(?!\d)/i.test(locationSource) &&
    !roadHints.includes("west")
  )
    roadHints.push("g6");
  const stake = source.match(/K\s*(\d{1,4})\s*\+\s*(\d{1,3})/i);
  const time = source.match(/(?:^|\n|\s)([01]?\d|2[0-3])[:时]([0-5]\d)(?:分)?/);
  const lat =
    source.match(/(?:纬度|北纬|latitude)\s*[:：]?\s*(\d{2}\.\d+)/i) ||
    source.match(/(\d{2}\.\d+)\s*°?N/i);
  const lng =
    source.match(/(?:经度|东经|longitude)\s*[:：]?\s*(\d{3}\.\d+)/i) ||
    source.match(/(\d{3}\.\d+)\s*°?E/i);
  const date = source.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  const kind = /施工|养护作业/.test(source)
    ? "施工监管"
    : /治超|超限|超载/.test(source)
      ? "治超检查"
      : /隐患|高边坡|风险排查/.test(source)
        ? "隐患排查"
        : /事故|追尾/.test(source)
          ? "事故处置"
          : /保通|除雪/.test(source)
            ? "应急保通"
            : "日常巡查";
  const poi = source.match(/(?:西宁市|海东市)[·・.\s]+([^\n]+)/)?.[0] || "";
  const point = names.length === 1 ? names[0] : null;
  const roads = [...new Set([...roadHints, ...names.map((p) => p.road)])];
  const conflict = roads.length > 1;
  return {
    point: point?.id || "",
    place: point?.name || poi,
    road: roads.length === 1 ? roads[0] : "",
    stake: stake ? `K${Number(stake[1])}+${stake[2].padStart(3, "0")}` : "",
    time: time ? `${time[1].padStart(2, "0")}:${time[2]}` : "",
    lat: lat?.[1] || "",
    lng: lng?.[1] || "",
    date: date
      ? `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}`
      : "",
    kind,
    confirmed: false,
    reason: conflict
      ? "路线与点位证据冲突，请人工确认"
      : names.length > 1
        ? "识别到多个点位，请人工选择"
        : point
          ? "匹配点位名称，位置与路线仍需确认"
          : "证据不足，请填写地点与路线",
    fileHint: fileName,
  };
}
export function buildNarrative(p) {
  normalizePatrolRecord(p);
  return patrolNarrative(p);
}
export function validatePatrol(p) {
  normalizePatrolRecord(p);
  const issues = [];
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(p.date) ||
    Number.isNaN(Date.parse(`${p.date}T00:00:00Z`)) ||
    new Date(`${p.date}T00:00:00Z`).toISOString().slice(0, 10) !== p.date
  )
    issues.push("请填写有效的巡查日期");
  if (!p.officers.length) issues.push("请选择巡查人员");
  if (p.officers.includes("杨富强")) issues.push("杨富强已不可用，请调整人员");
  if (!p.scheduler) issues.push("请选择排班人");
  if (!p.vehicle.trim()) issues.push("请填写巡查车辆");
  if (!p.start || !p.end || p.end <= p.start)
    issues.push("结束时间须晚于开始时间，跨日请分开记录");
  if (!parseStake(p.from) || !parseStake(p.to))
    issues.push("起止桩号格式应为 K1800+500");
  const mileageRoutes = normalizePatrolMileage(p);
  for (const id of mileageRoutes) {
    const value = p.routeMileages[id];
    if (value === "" || !Number.isFinite(Number(value)) || Number(value) < 0)
      issues.push(`${ROADS.find(road => road.id === id)?.code || id}实际巡查里程无效`);
    if (p.routeMileageSources[id] === "historical-average")
      issues.push(`请核对${ROADS.find(road => road.id === id)?.code || id}按历史均值预填的里程`);
  }

  if (!p.events.length) issues.push("请添加巡查打卡或工作事项");
  p.events.forEach((e, i) => {
    const label = `第 ${i + 1} 项`;
    if (!e.time || e.time < p.start || e.time > p.end)
      issues.push(`${label}时间须在巡查时段内`);
    if (!ROADS.some((r) => r.id === e.road))
      issues.push(`${label}路线尚未确认`);
    if (!e.place.trim()) issues.push(`${label}缺少地点`);
    if (e.stake && !parseStake(e.stake)) issues.push(`${label}桩号格式无效`);
    if (!e.confirmed && !e.recognition?.autoAccepted) issues.push(`${label}识别证据不足，请核对`);
    if (
      (e.lat && !Number.isFinite(Number(e.lat))) ||
      (e.lng && !Number.isFinite(Number(e.lng))) ||
      Number(e.lat) < -90 ||
      Number(e.lat) > 90 ||
      Number(e.lng) < -180 ||
      Number(e.lng) > 180
    )
      issues.push(`${label}经纬度无效`);
    e.evidence.forEach((a) => {
      if (a.date && a.date !== p.date)
        issues.push(`${label}照片日期与巡查日期不一致`);
    });
  });
  return issues;
}
const OID = "009ee4f252643b7ea9a50e4ed47f0d23";
export function defaultPhotoBaseName(event = {}, attachment = {}) {
  const requested = String(attachment.photoName || event.photoName || "").trim().replace(/\.(?:jpe?g|png)$/i, "");
  const fallback = event.kind === "日常巡查" ? (event.place || "巡查照片") : (event.kind || event.place || "现场照片");
  return String(requested || fallback || "现场照片").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/g, "").slice(0, 100) || "现场照片";
}
// Routine patrol photos default to checkpoint names; other categories default to category names unless overridden.
export function patrolAttachmentNames(files) {
  const prepared=files.map(({attachment,event})=>{
    const base=defaultPhotoBaseName(event,attachment);
    const extension=attachment.mimeType==="image/png"?"png":"jpg";
    return {attachment,event,base,extension};
  });
  const totals=new Map(),seen=new Map(),used=new Set();
  for(const item of prepared)totals.set(item.base,(totals.get(item.base)||0)+1);
  return prepared.map(item=>{
    let count=(seen.get(item.base)||0)+1;seen.set(item.base,count);
    let name=`${item.base}${totals.get(item.base)>1?count:""}.${item.extension}`;
    while(used.has(name))name=`${item.base}${++count}.${item.extension}`;
    used.add(name);
    return {...item,name};
  });
}
export function routeUploadPhotoMap(p) {
  const map = new Map();
  if (!p?.events?.length) return map;
  const events = [...p.events].sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
  const groups = new Map();
  for (const event of events) {
    const key = event.road || "__pending__";
    if (!groups.has(key)) groups.set(key, []);
    for (const attachment of event.evidence || []) groups.get(key).push({ attachment, event });
  }
  for (const files of groups.values()) {
    for (const { attachment, name } of patrolAttachmentNames(files)) {
      map.set(attachment.id || attachment, name);
    }
  }
  return map;
}

export function buildPlan(
  p,
  people = PERSONNEL,
  { dryRun = true, confirmToken = "", allowPlaceholderPeople = false } = {},
) {
  const issues = validatePatrol(p);
  if (issues.length) throw new Error(issues.join("\n"));
  const person = (name) => {
    const found = people.find((candidate) => candidate.name === name);
    if (found?.id) return found;
    if (allowPlaceholderPeople && name) return { name, id: "pending-sync" };
    throw new Error(`请先连接官方系统同步人员编号（${name || "排班人"}）`);
  };
  const officers = p.officers.map(person);
  const schedulerName = p.scheduler || (allowPlaceholderPeople ? p.officers[0] || "待登录同步" : "");
  const scheduler = person(schedulerName);
  const events = [...p.events].sort((a,b)=>a.time.localeCompare(b.time));
  const roadIds = [...new Set(events.map(event=>event.road))];
  // One official record per route and patrol day, including return visits.
  const routeSegments=roadIds.map(road=>({road,events:events.filter(event=>event.road===road)}));
  const roadLabel = id => id === "west" ? ROADS.find(road=>road.id===id).officialName : id === "g6" ? "G6" : "S101";
  const roadNum = roadIds.map(roadLabel).join(",");
  const common = {
    oid: OID,
    patrolType: "路巡",
    isUseCar: "1",
    plateNumbers: p.vehicle,
    lawEnforcementOfficials: p.officers.join(";"),
    lawEnforcementOfficialsIds: officers.map(person => person.id).join(";"),
    schedulePersonnel: schedulerName,
    schedulePersonnelId: scheduler.id,
    patrolRoute: roadNum,
  };
  const assignedEvidence=new Set();
  const recordPlans = routeSegments.map((segment,index) => {
    const roadId=segment.road;
    const road=ROADS.find(item=>item.id===roadId);
    const routeEvents=segment.events;
    const start=routeEvents[0].time,end=routeEvents.at(-1).time;
    const firstLocated=routeEvents.find(event=>parseStake(event.stake));
    const lastLocated=[...routeEvents].reverse().find(event=>parseStake(event.stake));
    const uniqueRoadRun=routeSegments.filter(item=>item.road===roadId).length===1;
    // Official required fields describe the inspected route range. When a
    // continuous run has no photographed stake, use the configured route
    // limits and retain the exact event locations in the narrative.
    const startStake=parseStake((uniqueRoadRun&&roadId===p.road?p.from:firstLocated?.stake)||road.from);
    const endStake=parseStake((uniqueRoadRun&&roadId===p.road?p.to:lastLocated?.stake)||road.to);
    const describes=p.routeNarratives?.[roadId]?.trim()||(roadIds.length===1&&p.narrative?.trim()?p.narrative.trim():routeNarrative(p,roadId));
    const evidenceFiles=routeEvents.flatMap(event=>event.evidence.map(attachment=>({attachment,event})))
      .filter(({attachment})=>{
        if(!attachment.dataBase64)return false;
        const identity=attachment.hash||attachment.dataBase64;
        if(assignedEvidence.has(identity))return false;
        assignedEvidence.add(identity);
        return true;
      });
    const attachments=patrolAttachmentNames(evidenceFiles).map(({attachment,name})=>({
      name,mimeType:attachment.mimeType,dataBase64:attachment.dataBase64,
    }));
    return {
      clientRef:`r-${p.id}-${index}-${roadId}`,
      scheduleRef:`s-${p.id}`,
      mode:"create",
      payload:{
        oid:OID,
        checkStartTime:`${p.date} ${start}:00`,
        checkEndTime:`${p.date} ${end}:00`,
        checkCategory:"ccbc9991ac759a654259abafb36e38b7",
        checkType:p.focus,
        address:"韵家口大队",
        cateId:"1002000100000000",
        cateName:"公路路政",
        roadCondition:p.condition === "畅通" ? "1" : "2",
        drivingDirection:p.direction,
        roadNum:roadLabel(roadId),
        roadName:road.officialName,
        ...(startStake?{startKilometer:String(startStake.km),startMeter:String(startStake.m)}:{}),
        ...(endStake?{endKilometer:String(endStake.km),endMeter:String(endStake.m)}:{}),
        describes,
        personIds:officers.map(person=>person.id).join(","),
        personName:p.officers.join(","),
        listPer:officers.map(item=>({personId:item.id,personName:item.name,createId:scheduler.id,mobile:""})),
        listAtt:[],listAbn:[],listCaseDocs:[],carCondition:"完好",equipmentCondition:"齐全",
      },
      attachments,
    };
  });
  const journal=p.journal;
  return {
    date:p.date,
    dryRun,
    ...(confirmToken?{confirmToken}:{}),
    schedules:[{
      clientRef:`s-${p.id}`,mode:"create",
      payload:{...common,cateId:"1002000100000000",cateName:"公路路政",startTime:`${p.date} ${p.start}:00`,endTime:`${p.date} ${p.end}:00`,times:1,content:p.focus,approve:""},
    }],
    records:recordPlans,
    journals:[{
      clientRef:`j-${p.id}`,
      scheduleRef:`s-${p.id}`,
      recordRefs:recordPlans.map(record=>record.clientRef),
      mode:"create",
      payload:{
        ...common,
        title:`${p.date} 巡查日志`,status:"",
        startCheckTime:`${p.date} ${p.start}:00`,endCheckTime:`${p.date} ${p.end}:00`,
        weather:{晴:"1",多云:"1",阴:"2",风:"3",雨:"4",雪:"5"}[p.weather]||"1",
        inspectionLength:String(p.mileage),roadCondition:journal.roadCondition||"无异常情况",
        roadProductCondition:journal.roadProductCondition||"无异常情况",buildControlCondition:journal.buildControlCondition||"无异常情况",
        checkProblem:journal.problem||"",
        disposed:journal.disposed||"",
        stayDisposed:journal.pending||"",
        other:journal.other?.trim()||journalNarrative(recordPlans),
        saveStatus:"2",storageId:"",
      },
    }],
  };
}
