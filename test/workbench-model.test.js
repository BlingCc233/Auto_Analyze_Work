import test from "node:test";
import assert from "node:assert/strict";
import {
  createPatrol,
  createEvent,
  PERSONNEL,
  inferEvidence,
  buildNarrative,
  validatePatrol,
  buildPlan,
  parseStake,
} from "../src/workbench-model.js";
import { createRequire } from "node:module";
import { HISTORICAL_MILEAGE_REFERENCE, suggestedMileage } from '../src/mileage-reference.js';
const require = createRequire(import.meta.url);
const { normalizeSubmitPlan } = require("../electron/official-session.cjs");
function fixture() {
  const p = createPatrol("2026-12-17");
  Object.assign(p, {
    vehicle: "青A12345",
    officers: ["曹福泰", "兰萍萍"],
    scheduler: "兰萍萍",
    mileage: "86.7",
    mileageSource: "manual",
    condition: "畅通",
  });
  p.routeMileages.g6="86.7";
  p.routeMileageSources.g6="manual";
  p.events = [
    Object.assign(createEvent(p, "施工监管"), {
      time: "09:15",
      place: "K1772养护现场",
      stake: "K1772+300",
      text: "检查作业区标志和安全防护。",
      result: "要求补充锥桶并完成整改。",
      confirmed: true,
    }),
  ];
  return p;
}
test("manual mileage survives into official journal independently of stake distance", () => {
  const p = fixture();
  assert.deepEqual(validatePatrol(p), []);
  const plan = buildPlan(p);
  assert.equal(plan.journals[0].payload.inspectionLength, "86.7");
  assert.doesNotMatch(plan.records[0].payload.describes, /施工监管。/);
  assert.match(plan.records[0].payload.describes, /检查作业区标志和安全防护/);
  assert.match(plan.records[0].payload.describes, /补充锥桶/);
  assert.equal(plan.schedules[0].payload.schedulePersonnel, "兰萍萍");
});
test("route mileage prefill uses independent integer means and empirical residuals",()=>{
  const references=HISTORICAL_MILEAGE_REFERENCE.routes;
  assert.deepEqual(Object.keys(references).sort(),["g6","s101","west"]);
  assert.ok(references.g6.sampleCount>100);
  assert.ok(references.west.sampleCount>30);
  assert.ok(references.s101.sampleCount>=10);
  assert.notEqual(references.g6.meanKm,references.west.meanKm);
  assert.notEqual(suggestedMileage("g6",()=>0),suggestedMileage("s101",()=>0));
  for(const route of Object.keys(references)){
    for(let i=0;i<25;i++){
      const value=suggestedMileage(route,()=>i/25);
      assert.match(value,/^\d+$/);
      assert.ok(Number(value)>=0);
    }
    const p=createPatrol("2026-12-17");
    p.events=[createEvent(p)];p.events[0].road=route;
    assert.ok(validatePatrol(p).some(issue=>issue.includes("按历史均值预填")));
    p.routeMileageSources[route]="historical-confirmed";
    assert.ok(!validatePatrol(p).some(issue=>issue.includes("按历史均值预填")));
  }
});

test("official bridge accepts rebuilt payload", () => {
  assert.doesNotThrow(() => normalizeSubmitPlan(buildPlan(fixture())));
});
test("current roster includes available Cao and excludes Yang", () => {
  assert.ok(PERSONNEL.find((p) => p.name === "曹福泰").id);
  assert.ok(!PERSONNEL.find((p) => p.name === "杨富强"));
});
test("zero mileage is valid and blank mileage needs manual input", () => {
  const p = fixture();
  p.routeMileages.g6="0";
  assert.deepEqual(validatePatrol(p), []);
  p.routeMileages.g6="";
  assert.ok(validatePatrol(p).some((i) => i.includes("实际巡查里程无效")));
});
test("cross route evidence stays unresolved and file name does not establish a location", () => {
  const r = inferEvidence("G6 海东主线收费站 S101 互助东收费站");
  assert.equal(r.road, "");
  assert.equal(r.point, "");
  assert.equal(r.confirmed, false);
  assert.equal(inferEvidence("", "平安收费站.jpg").point, "");
});
test("explicit stake is retained without borrowing fixed historical positions", () => {
  const r = inferEvidence("09:15\n2026-12-17\n海东主线收费站 K1778+125");
  assert.equal(r.stake, "K1778+125");
  assert.equal(r.point, "haidong");
  assert.equal(r.date, "2026-12-17");
  assert.equal(r.confirmed, false);
});
test("free activities generate factual narrative without unsupported all-clear claims", () => {
  const p = fixture();
  p.events[0].kind = "隐患排查";
  p.condition = "待确认";
  const text = buildNarrative(p);
  assert.doesNotMatch(text, /隐患排查。/);
  assert.match(text, /检查作业区标志和安全防护/);
  assert.ok(!text.includes("无异常"));
  assert.ok(!text.includes("经人工确认为畅通"));
});
test("unconfirmed events, invalid stakes and inactive personnel block submission", () => {
  const p = fixture();
  p.events[0].confirmed = false;
  p.from = "K1800+1000";
  p.officers = ["杨富强"];
  const issues = validatePatrol(p);
  assert.ok(issues.some((x) => x.includes("识别证据不足")));
  assert.ok(issues.some((x) => x.includes("起止桩号")));
  assert.ok(issues.some((x) => x.includes("杨富强")));
  assert.equal(parseStake("K1800+999").m, 999);
});
test("evidence date mismatch blocks submission", () => {
  const p = fixture();
  p.events[0].evidence = [{ date: "2026-12-16" }];
  assert.ok(validatePatrol(p).some((x) => x.includes("照片日期")));
});

test("watermark generic remarks cannot classify the actual road", () => {
  const r = inferEvidence(`09:39
2026-12-13
海东市·永庆路
备注：G6京藏高速
S101西互高速`);
  assert.equal(r.road, "");
  assert.equal(r.place, "海东市·永庆路");
  assert.equal(r.reason, "证据不足，请填写地点与路线");
});
test("mixed route patrol keeps one daily record per route including return visits", () => {
  const p=fixture();
  const evidence=(name)=>({name,mimeType:"image/jpeg",dataBase64:Buffer.from(name).toString("base64")});
  p.events[0].evidence=[evidence("g6-start.jpg")];
  p.events[0].stake="K1772+300";
  p.events.push(
    Object.assign(createEvent(p,"隐患排查"),{road:"s101",time:"10:15",place:"互助主线收费站",stake:"K4+500",text:"检查路面情况。",confirmed:true,evidence:[evidence("s101.jpg"),evidence("g6-start.jpg")]}),
    Object.assign(createEvent(p,"日常巡查"),{road:"g6",time:"11:15",place:"朝阳互通立交区",stake:"K1800+500",text:"返回G6巡查。",confirmed:true,evidence:[evidence("g6-return.jpg")]})
  );
  p.routeMileages.s101="91";p.routeMileageSources.s101="historical-confirmed";
  const plan=buildPlan(p);
  assert.equal(plan.schedules.length,1);
  assert.equal(plan.records.length,2);
  assert.deepEqual(plan.records.map(record=>record.payload.roadNum),["G6","S101"]);
  assert.deepEqual(plan.records.map(record=>[record.payload.checkStartTime.slice(11,16),record.payload.checkEndTime.slice(11,16)]),[["09:15","11:15"],["10:15","10:15"]]);
  assert.deepEqual(plan.records.map(record=>record.attachments.map(file=>file.name)),[["施工监管.jpg","朝阳互通立交区.jpg"],["隐患排查.jpg"]]);
  assert.match(plan.records[0].payload.describes,/由S101西宁高速转入G6京藏高速平西段继续巡查/);
  for(const record of plan.records)for(const key of ['startKilometer','startMeter','endKilometer','endMeter'])assert.notEqual(record.payload[key],undefined);
  const attachmentOwners=new Map();for(const record of plan.records)for(const file of record.attachments){const identity=file.dataBase64;attachmentOwners.set(identity,(attachmentOwners.get(identity)||0)+1);}
  assert.ok([...attachmentOwners.values()].every(count=>count===1));
  assert.equal(plan.journals.length,1);
  assert.deepEqual(plan.journals[0].recordRefs,plan.records.map(record=>record.clientRef));
  assert.equal(plan.journals[0].payload.inspectionLength,"177.7");
  assert.doesNotThrow(()=>normalizeSubmitPlan(plan));
});
test("renderer sanitization keeps full permitted history lists", () => {
  const { sanitizeForRenderer } = require("../electron/official-session.cjs");
  const records = Array.from({ length: 1752 }, (_, i) => ({
    recordNum: String(i),
    password: "secret",
  }));
  const result = sanitizeForRenderer({ records });
  assert.equal(result.records.length, 1752);
  assert.equal(result.records[0].password, undefined);
});
