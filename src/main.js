import "./styles.css";
import { createIcons, icons } from "lucide";
import {
  PERSONNEL,
  PATROL_VEHICLES,
  ROADS,
  POINTS,
  TYPES,
  today,
  uid,
  hasPatrolContent,
  createPatrol,
  createEvent,
  segmentLength,
  buildNarrative,
  validatePatrol,
  buildPlan,
  normalizePatrolRecord,
  normalizePatrolMileage,
  patrolMileageRoutes,
} from "./workbench-model.js";
import { classifyPhotoBatch, acceptedEvent, batchSummary, routeSegments } from "./photo-classifier.js";
import { recognizePatrolImage } from "./ocr.js";
import { refreshRecognition, reviewCandidates, applyReviewCandidate } from './recognition-workflow.js';
import { routeNarrative } from './patrol-narrative.js';
import { syncScheduler, submissionPlan, verifySubmission } from './submission-workflow.js';
import { HISTORICAL_MILEAGE_REFERENCE, suggestedMileage } from './mileage-reference.js';

const root = document.querySelector("#app");
const escape = (v = "") =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const roadName = (id) => ROADS.find((r) => r.id === id)?.code || "自定义路线";
const state = {
  page: "overview",
  tab: "patrol",
  records: [],
  selected: "",
  history: [],
  historyLoaded: false,
  historyMeta: null,
  search: "",
  routeFilter: "all",
  people: structuredClone(PERSONNEL),
  status: null,
  users: [],
  busy: "",
  message: "",
  dialog: null,
  issues: [],
  preflight: null,
  saveError: "",
  lastSaved: "",
  historyPage: 1,
  eventReviewOnly: false,
  photoViewer: null,
};
let database, saveTimer, messageTimer;
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("yunjiakou-workbench-v2", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("workspace");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function dbRead() {
  return new Promise((resolve, reject) => {
    const r = database
      .transaction("workspace")
      .objectStore("workspace")
      .get("records");
    r.onsuccess = () => resolve(r.result || []);
    r.onerror = () => reject(r.error);
  });
}
function persist() {
  return new Promise((resolve, reject) => {
    const tx = database.transaction("workspace", "readwrite");
    tx.objectStore("workspace").put(structuredClone(state.records.filter(hasPatrolContent)), "records");
    tx.oncomplete = () => {
      state.saveError = "";
      state.lastSaved = new Date().toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
      });
      document
        .querySelector("#save-status")
        ?.replaceChildren(
          document.createTextNode(`已保存于本机 ${state.lastSaved}`),
        );
      resolve();
    };
    tx.onerror = () => {
      state.saveError = "本机保存失败，请立即导出备份";
      reject(tx.error);
    };
  });
}
function dirty() {
  const p = current();
  if (p) {
    p.updatedAt = new Date().toISOString();
    if (p.status === "ready") p.status = "draft";
  }
  state.preflight = null;
  state.issues = [];
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persist().catch(e=>notify(`保存失败 ${e.message}`)),250);
}
const current = () => state.records.find((p) => p.id === state.selected);
function notify(text) {
  state.message = text;
  clearTimeout(messageTimer);
  render();
  messageTimer = setTimeout(() => {
    state.message = "";
    render();
  }, 4500);
}
const labels = {
  overview: "今日工作台",
  schedule: "勤务排班",
  patrol: "巡查与打卡",
  journal: "巡查日志",
  records: "记录档案",
  personnel: "大队人员",
};
async function official(name, payload) {
  const aliases = {
    status: "officialStatus",
    autoLogin: "officialAutoLogin",
    credentials: "officialCredentials",
    personnel: "officialPersonnel",
    queryDay: "officialQueryDay",
    submitPlan: "officialSubmitPlan",
    readback: "officialReadback",
    history: "officialHistory",
    openLogin: "officialOpenLogin",
  };
  let r;
  if (window.dutyDesktop?.[aliases[name]])
    r = await window.dutyDesktop[aliases[name]](payload);
  else {
    const get = ["status", "credentials"].includes(name);
    const response = await fetch(
      `/api/official/${{ autoLogin: "auto-login", queryDay: "query-day", submitPlan: "submit-plan", openLogin: "open-login" }[name] || name}`,
      {
        method: get ? "GET" : "POST",
        headers: get ? {} : { "content-type": "application/json" },
        ...(get ? {} : { body: JSON.stringify(payload || {}) }),
      },
    );
    if (!response.ok) throw new Error(`本地服务返回 ${response.status}`);
    r = await response.json();
  }
  if (!r?.ok) {
    const error = new Error(r?.error?.message || "官方系统未返回成功结果");
    error.result = r;
    throw error;
  }
  return r;
}
async function run(label, fn) {
  if (state.busy) return;
  state.busy = label;
  render();
  try {
    await fn();
  } catch (e) {
    notify(e.message || String(e));
  } finally {
    state.busy = "";
    render();
  }
}
function selectRecord(id, tab = "patrol") {
  state.selected = id;
  state.page = "patrol";
  state.tab = tab;
  state.preflight = null;
  state.issues = [];
}
function newPatrol() {
  state.records=state.records.filter(item=>hasPatrolContent(item));
  const p = createPatrol();
  p.hasUserInput=false;
  p.vehicle = preferredVehicle();
  syncScheduler(p,state.status,state.people);
  state.records.unshift(p);
  selectRecord(p.id);
  render();
}
function preferredVehicle() {
  try { const saved=localStorage.getItem('patrol-vehicle');if(PATROL_VEHICLES.includes(saved))return saved; } catch {}
  return state.records.find(p=>PATROL_VEHICLES.includes(p.vehicle))?.vehicle || PATROL_VEHICLES[0];
}
function field(label, key, value, type = "text", extra = "") {
  return `<label class="field"><span>${label}</span><input type="${type}" data-field="${key}" value="${escape(value)}" ${extra}></label>`;
}
function select(label, key, value, items) {
  return `<label class="field"><span>${label}</span><select data-field="${key}">${items
    .map((x) => {
      const [v, t] = Array.isArray(x) ? x : [x, x];
      return `<option value="${escape(v)}" ${v === value ? "selected" : ""}>${escape(t)}</option>`;
    })
    .join("")}</select></label>`;
}
function area(label, key, value, placeholder = "", cls = "") {
  return `<label class="field ${cls}"><span>${label}</span><textarea data-field="${key}" placeholder="${escape(placeholder)}">${escape(value)}</textarea></label>`;
}
function button(text, action, cls = "secondary", symbol = "") {
  return `<button class="${cls}" data-action="${action}" ${state.busy ? "disabled" : ""}>${symbol ? icon(symbol) : ""}${text}</button>`;
}
function badges(p) {
  return `<span class="tag ${p.status === "submitted" ? "green" : ["submitting","submission-failed"].includes(p.status) ? "amber" : "muted"}">${{ draft: "本机草稿", ready: "待提交", submitted: "官网已提交", submitting: "提交中断 · 待核对", "submission-failed": "提交未完成" }[p.status] || "草稿"}</span>`;
}
function routeSequence(p) {
  const routes=routeSegments(p.events||[]).map(segment=>segment.road).filter(Boolean);
  return (routes.length?routes:[p.road]).map(roadName).join(" → ");
}
function recordList(records, empty = "暂无巡查记录") {
  if (!records.length)
    return `<div class="empty">${icon("route")}<h3>${empty}</h3><p>从一次巡查开始，打卡与沿途工作可以一起记录。</p>${button("新建巡查", "new", "primary", "plus")}</div>`;
  return `<div class="record-list">${records.map((p) => `<button class="record-row" data-open="${p.id}"><span class="road-pill" style="--route:${ROADS.find((r) => r.id === p.road)?.color}">${escape(routeSequence(p))}</span><span class="record-main"><strong>${escape(p.title || ROADS.find((r) => r.id === p.road)?.name)}</strong><small>${escape(p.date)} · ${escape(p.start)}—${escape(p.end)} · ${escape(p.officers.join("、") || "人员待安排")}</small></span><span class="record-distance">${p.mileage !== "" ? escape(p.mileage) : "—"}<small> km</small></span>${badges(p)}${icon("arrow-up-right")}</button>`).join("")}</div>`;
}
function header() {
  return `<header class="topbar"><div class="breadcrumb">韵家口大队 <span>/</span> ${labels[state.page]}</div><div class="header-tools"><span class="save-state" id="save-status">${state.saveError || (state.lastSaved ? `已保存于本机 ${state.lastSaved}` : "本机工作空间")}</span><button class="connection" data-action="login"><b class="status-dot ${state.status?.authenticated ? "online" : ""}"></b>${state.status?.authenticated ? escape(state.status.username || "官方已连接") : "连接官方系统"}${icon("chevron-down")}</button></div></header>`;
}
function sidebar() {
  return `<aside class="sidebar"><a class="brand" href="#" data-action="home"><span class="brand-mark">${icon("route")}</span><span>巡查<span class="brand-light">工作台</span><small>YUNJIAKOU · HIGHWAY PATROL</small></span></a><div class="nav-label">工作空间</div><nav>${Object.entries(
    labels,
  )
    .map(
      ([id, text]) =>
        `<button class="nav-item ${state.page === id ? "active" : ""}" data-page="${id}" title="${text}" aria-label="${text}">${icon({ overview: "layout-dashboard", schedule: "calendar-days", patrol: "route", journal: "notebook-pen", records: "archive", personnel: "users-round" }[id])}<span>${text}</span>${id === "records" ? `<small>${state.records.length}</small>` : ""}</button>`,
    )
    .join(
      "",
    )}</nav><div class="sidebar-bottom"><div class="station"><div class="station-icon">${icon("shield-check")}</div><strong>韵家口大队</strong><p>青海 · 西宁高速支队</p></div><button class="sidebar-export" data-action="backup">${icon("download")}导出本机备份</button><div class="version">WORKBENCH 02 <span>本机优先存储</span></div></div></aside>`;
}
function overview() {
  const day = today(),
    rows = state.records.filter((p) => p.date === day),
    events = rows.flatMap((p) => p.events),
    m = rows.reduce((s, p) => s + (Number(p.mileage) || 0), 0);
  return `<section class="page-heading"><div><p class="eyebrow">DAILY OPERATIONS / ${day.replaceAll("-", ".")}</p><h1>今日巡查工作台</h1><p class="subtitle">巡查、现场工作与日志，在一个工作空间中完成。</p></div>${button("新建巡查", "new", "primary", "plus")}</section><section class="hero"><div class="hero-copy"><span class="hero-kicker"><b></b> HIGHWAY PATROL DESK</span><h2>今日任务与提交状态</h2><p>排班、照片与现场记录按实际巡查填写。<br>每天每条路线一条记录，提交后核对官网结果。</p><div class="hero-actions">${button("开始今日巡查", "new", "lime", "arrow-up-right")}<span>G6 京藏高速 / S101 西宁高速</span></div></div><div class="hero-art" aria-hidden="true"><svg viewBox="0 0 600 350" fill="none"><defs><pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" stroke="#ffffff" stroke-opacity=".035"/></pattern></defs><rect width="600" height="350" fill="url(#grid)"/><path d="M70 350Q200 200 270 200T580 10" stroke="#435746" stroke-width="62"/><path d="M70 350Q200 200 270 200T580 10" stroke="#142e26" stroke-width="58"/><path d="M70 350Q200 200 270 200T580 10" stroke="#afc66b" stroke-width="2" stroke-dasharray="9 12"/><path d="M-30 60Q180 20 255 210T520 340" stroke="#435746" stroke-width="42"/><path d="M-30 60Q180 20 255 210T520 340" stroke="#142e26" stroke-width="38"/><path d="M-30 60Q180 20 255 210T520 340" stroke="#afc66b" stroke-width="1.5" stroke-dasharray="8 10"/><circle cx="290" cy="200" r="35" fill="#c8dd95" fill-opacity=".08"/><circle cx="290" cy="200" r="22" fill="#c8dd95" fill-opacity=".12"/><circle cx="290" cy="200" r="8" fill="#d8eab3"/><circle cx="450" cy="112" r="5" fill="#d8eab3"/><circle cx="169" cy="97" r="5" fill="#d8eab3"/><text x="322" y="215" fill="#d8eab3" font-size="13">韵家口</text><text x="454" y="85" fill="#b4c7b8" font-size="11">G6</text><text x="110" y="70" fill="#b4c7b8" font-size="11">S101</text></svg><div class="map-caption">辖区路网 · 视觉示意 / 非实际地图</div></div></section><section class="metrics"><div><span>今日巡查</span><strong>${rows.length}<small>次</small></strong><p>${rows.filter(p=>p.status==='submitted').length} 次官网已提交 · ${rows.filter(p=>p.status!=='submitted').length} 次待完成</p></div><div><span>实际巡查里程</span><strong>${m.toLocaleString("zh-CN", { maximumFractionDigits: 2 })}<small>km</small></strong><p>按各路线已核对里程累计</p></div><div><span>沿途工作与打卡</span><strong>${events.length}<small>项</small></strong><p>${events.filter((e) => e.kind !== "日常巡查").length} 项专项工作</p></div><div><span>待核对事项</span><strong>${events.filter((e) => !acceptedEvent(e)).length}<small>项</small></strong><p>点位、内容与照片待处理项目</p></div></section><div class="dashboard-grid"><section class="panel"><div class="section-heading"><div><p class="eyebrow">PATROL ACTIVITY</p><h2>最近巡查</h2></div><button class="text-button" data-page="records">全部记录 ${icon("arrow-right")}</button></div>${recordList(state.records.slice(0, 4))}</section><section class="panel road-panel"><p class="eyebrow">JURISDICTION</p><h2>三条辖区路线</h2>${ROADS.map((r) => `<div class="road-card"><span style="background:${r.color}" class="route-line"></span><div><strong>${r.code}</strong><p>${r.name}</p><small>${r.from} — ${r.to}</small></div><button class="icon-button" title="新建${r.code}巡查" data-new-road="${r.id}">${icon("arrow-up-right")}</button></div>`).join("")}<p class="footnote">桩号与位置可按现场实际修正</p></section></div>`;
}
function patrolEditor() {
  const p = current();
  if (!p)
    return `<div class="page-heading"><div><p class="eyebrow">PATROL WORKSPACE</p><h1>巡查与打卡</h1><p class="subtitle">选择已有巡查，或开始一项新任务。</p></div>${button("新建巡查", "new", "primary", "plus")}</div>${recordList(state.records)}`;
  normalizePatrolRecord(p);
  return `<div class="editor-heading"><div><p class="eyebrow">PATROL WORKSPACE / ${escape(p.date)}</p><h1>${escape(p.title || ROADS.find((r) => r.id === p.road).name)} ${badges(p)}</h1><p class="subtitle">${escape(p.start)}—${escape(p.end)} · ${escape(p.officers.join("、") || "人员待安排")} · ${p.events.length} 项现场记录</p></div><div class="actions">${button("导出记录", "export", "secondary", "download")}${button(p.status==='submitted'?'查看提交结果':['submitting','submission-failed'].includes(p.status)?'核对并恢复提交':'校验并预览', "validate", "primary", "check-check")}</div></div>${submissionNotice(p)}<div class="editor-tabs">${[
    ["patrol", "巡查信息"],
    ["checkpoints", "打卡与工作"],
    ["journal", "日志与记录"],
  ]
    .map(
      ([id, t], i) =>
        `<button data-tab="${id}" class="${state.tab === id ? "selected" : ""}"><span>0${i + 1}</span>${t}${id === "checkpoints" ? `<b>${p.events.length}</b>` : ""}</button>`,
    )
    .join(
      "",
    )}</div><div class="editor-layout"><section>${state.tab === "patrol" ? patrolForm(p) : state.tab === "checkpoints" ? eventEditor(p) : journalEditor(p)}</section><aside class="editor-aside"><div class="panel compact"><p class="eyebrow">THIS PATROL</p><h3>本次巡查</h3><div class="distance-big">${p.mileage !== "" ? escape(p.mileage) : "—"}<span>km</span></div><p>${p.mileageSource==='historical-average'?'历史路巡均值预填 · 需核对':p.mileageSource==='historical-confirmed'?'历史路巡均值 · 已核对':'实际巡查里程 · 已核对'}</p><div class="summary-line"><span>辖区路线</span><b>${escape(routeSequence(p))}</b></div><div class="summary-line"><span>现场工作</span><b>${p.events.length} 项</b></div><div class="summary-line"><span>已采用事项</span><b>${p.events.filter((e) => acceptedEvent(e)).length} / ${p.events.length}</b></div><div class="summary-line"><span>照片附件</span><b>${p.events.reduce((s, e) => s + e.evidence.length, 0)} 张</b></div></div><div class="note-card">${icon("scan-line")}<h3>识别结果始终可修正</h3><p>路线、地点、桩号独立录入。证据冲突时保留待确认，避免将沿途工作强行归入固定打卡点。</p></div>${state.issues.length ? `<div class="issues"><h3>请完成 ${state.issues.length} 项核对</h3><ul>${state.issues.map((i) => `<li>${escape(i)}</li>`).join("")}</ul></div>` : ""}<button class="text-button danger" data-action="delete">${icon("trash-2")}删除本机草稿</button></aside></div>`;
}
function submissionNotice(p) {
  const rows=p.officialResult?.results?.records||[];
  if(p.status==='submitted')return `<section class="submission-notice success"><strong>官网已提交并回读核对</strong><p>${rows.map(r=>`${escape(r.readback?.roadNum||'')} · 记录 ${escape(r.readback?.recordNum||r.recordId)} · ${(r.attachments||[]).length} 张照片`).join('　/　')}</p><p>排班、现场记录及巡查日志已关联。本机保留原始照片与提交结果。</p></section>`;
  if(!['submitting','submission-failed'].includes(p.status))return '';
  return `<section class="submission-notice failure" role="alert"><strong>提交未完成，尚未归档为官网完成记录</strong><p>${escape(p.officialFailure?.error?.message||p.officialFailure?.message||'上次提交中断，需要核对官网已有内容。')}</p><p>原始照片和填写内容已保留。恢复前先预检，复用已有排班及记录，仅补传缺失项目。</p>${button('核对并恢复提交','validate','primary','refresh-cw')}</section>`;
}
function routeMileageFields(p) {
  const routes=normalizePatrolMileage(p);
  return `<div class="mileage-routes"><strong>实际巡查里程</strong><p>按各线路历史记录分别预填整数参考，逐条核对后填写本次实际里程。</p>${routes.map(id=>{const reference=HISTORICAL_MILEAGE_REFERENCE.routes[id],source=p.routeMileageSources[id]||"historical-average";return `<div class="route-mileage-row"><label class="field"><span>${escape(roadName(id))} · 本次公里数</span><input type="number" min="0" step="1" data-field="routeMileage.${id}" value="${escape(p.routeMileages[id])}"></label><small>历史均值 ${reference.meanKm} km · ${reference.sampleCount} 条独立记录</small><label class="mileage-review"><input type="checkbox" data-confirm-route-mileage="${id}" ${source==="historical-confirmed"?"checked":""} ${source==="manual"?"disabled":""}>${source==="manual"?"已手动填写":source==="historical-confirmed"?"已核对本次实际里程":"我已核对该线路的实际里程"}</label></div>`;}).join("")}<div class="route-mileage-total"><span>本次合计</span><strong>${escape(p.mileage)} km</strong></div></div>`;
}
function patrolForm(p) {
  return `<div class="panel form-panel"><div class="section-heading"><div><p class="eyebrow">01 / BASIC INFORMATION</p><h2>巡查基本信息</h2></div><span class="tag muted">自由录入</span></div><div class="form-grid">${field("任务名称（选填）", "title", p.title, "text", 'placeholder="例如 雪后加巡与隐患排查"')}${field("巡查日期", "date", p.date, "date")}${select(
    "辖区路线",
    "road",
    p.road,
    ROADS.map((r) => [r.id, r.name]),
  )}${field("行驶方向", "direction", p.direction)}${field("开始时间", "start", p.start, "time")}${field("结束时间", "end", p.end, "time")}${field("起点桩号", "from", p.from, "text", 'placeholder="K1766+600"')}${field("终点桩号", "to", p.to, "text", 'placeholder="K1800+500"')}</div>${routeMileageFields(p)}${select("巡查车辆（记住上次选择）", "vehicle", p.vehicle, [...(p.vehicle&&!PATROL_VEHICLES.includes(p.vehicle)?[[p.vehicle,`${p.vehicle}（原记录车辆）`]]:[]), ...PATROL_VEHICLES])}${field("排班人（当前登录人员）", "scheduler", p.scheduler, "text", "readonly")}${select("天气", "weather", p.weather, ["晴", "多云", "阴", "风", "雨", "雪"])}<fieldset class="officer-field"><legend>巡查人员</legend><div class="people-options">${state.people
    .filter((x) => x.available !== false)
    .map(
      (a) =>
        `<label class="person-chip ${p.officers.includes(a.name) ? "checked" : ""}"><input type="checkbox" data-officer="${a.name}" ${p.officers.includes(a.name) ? "checked" : ""}>${escape(a.name)}</label>`,
    )
    .join(
      "",
    )}</div></fieldset>${area("本次巡查重点", "focus", p.focus, "自由填写巡查计划和工作重点", "full")}</div><div class="form-footer"><span>${icon("hard-drive")}输入后自动保存于本机</span>${button("下一步 · 打卡与工作", "next-events", "primary", "arrow-right")}</div></div>`;
}
function eventEditor(p) {
  return `<div class="panel form-panel"><div class="section-heading"><div><p class="eyebrow">02 / FIELD ACTIVITY</p><h2>打卡与沿途工作</h2></div><div class="actions">${button("更新识别建议", "refresh-recognition", "secondary", "refresh-cw")}${button("导入照片", "photos", "secondary", "image-plus")}${button("添加事项", "add-event", "primary", "plus")}</div></div><div class="activity-types">${TYPES.map((t, i) => `<button data-add-kind="${t}">${icon(["map-pin", "hard-hat", "truck", "shield-alert", "triangle-alert", "traffic-cone", "megaphone", "ellipsis"][i])}${t}</button>`).join("")}</div><input type="file" id="photo-input" accept="image/jpeg,image/png" multiple hidden><input type="file" id="folder-input" accept="image/jpeg,image/png" webkitdirectory multiple hidden><div class="photo-drop-zone">${icon("images")}<div><strong>把全天照片或整个文件夹拖到这里</strong><p>自动按照片时间串联整趟行程，结合三条路线、去返程与常态打卡点补全位置。</p></div>${button("选择文件夹", "photo-folder", "secondary")}</div>${p.events.length ? `<div class="recognition-overview"><div><strong>${p.events.filter(acceptedEvent).length} 项已采用</strong><span>${p.events.filter(e=>!acceptedEvent(e)).length} 项待处理</span></div><button class="text-button" data-action="toggle-review">${state.eventReviewOnly?"查看全部事项":"只看待处理"}</button></div><div class="route-segments">${routeSegments(p.events).map(segment=>`<div class="route-segment"><span class="tag ${segment.road?'green':'amber'}">${escape(segment.road?roadName(segment.road):'路线待识别')}</span><strong>${segment.start}—${segment.end}</strong><small>${segment.events.length} 项 · ${escape(segment.events[0].place||'地点待识别')}</small></div>`).join('')}</div><div class="timeline">${p.events.map((e, i) => !state.eventReviewOnly||!acceptedEvent(e)?eventCard(e, i, p):'').join("")}</div>` : `<div class="empty">${icon("map-pin-plus")}<h3>沿途发生的工作，都可以记下来</h3><p>添加打卡、施工监管、治超或自定义事项。也可以先导入现场照片。</p></div>`}<div class="form-footer"><span>按实际时间生成记录，支持任意地点和桩号</span>${button("下一步 · 日志与记录", "next-journal", "primary", "arrow-right")}</div></div>`;
}
function eventCard(e, i, p) {
  return `<article class="event-card" data-event-id="${e.id}"><div class="event-top"><div class="event-index">${String(i + 1).padStart(2, "0")}</div><div><strong>${escape(e.kind)}</strong><span class="tag ${acceptedEvent(e) ? "green" : "amber"}">${e.confirmed ? "已人工确认" : e.recognition?.autoAccepted ? e.recognition?.trajectory?.inferred ? "轨迹推定 · 已采用" : "可靠识别 · 已采用" : "待处理"}</span></div><div class="spacer"></div><button class="icon-button" title="上移" data-move-event="${e.id}" ${i === 0 ? "disabled" : ""}>${icon("arrow-up")}</button><button class="icon-button danger" title="删除事项" data-remove-event="${e.id}">${icon("x")}</button></div><details class="event-details" ${acceptedEvent(e)?'':'open'}><summary><strong>${escape(e.time||'时间待识别')} · ${escape(e.place||'地点待识别')}</strong><span>${escape(roadName(e.road))} · ${escape(e.recognition?.issues?.length?e.recognition.issues.join('，'):e.recognition?.method||'手动录入')}</span><small>展开查看或修改</small></summary>${trajectoryDetails(e)}${candidateButtons(e)}<div class="form-grid event-fields">${select("工作类型", `event.${e.id}.kind`, e.kind, TYPES)}${field("发生时间", `event.${e.id}.time`, e.time, "time")}${select("实际所在路线", `event.${e.id}.road`, e.road, [["", "待确认"], ...ROADS.map((r) => [r.id, r.name])])}${select("标准打卡点（可选）", `event.${e.id}.point`, e.point, [["", "自定义地点"], ...POINTS.filter((a) => a.road === e.road).map((a) => [a.id, a.name])])}${field("实际地点", `event.${e.id}.place`, e.place, "text", 'placeholder="可输入任意地点"')}${field("实际桩号（选填）", `event.${e.id}.stake`, e.stake, "text", 'placeholder="K1772+300"')}${area("现场工作内容（选填）", `event.${e.id}.text`, e.text, "施工监管、隐患排查等填写实际工作内容；日常巡路可留空", "full")}${area("处置结果", `event.${e.id}.result`, e.result, "填写实际处置结果")}${area("后续跟进", `event.${e.id}.followUp`, e.followUp, "责任单位、整改期限、复查事项")}</div>${e.evidence.length ? `<div class="evidence-strip">${e.evidence.map((a,photoIndex) => `<div class="evidence"><button type="button" class="photo-thumb" data-open-photo="${photoViewerIndex(p,e.id,photoIndex)}" aria-label="放大查看 ${escape(a.name)}"><img src="data:${a.mimeType};base64,${a.dataBase64}" alt="${escape(a.name)}"></button><div><strong>${escape(a.name)}</strong><label class="evidence-name-field"><span>照片名称（选填）</span><input type="text" data-field="attachment.${e.id}.${photoIndex}.photoName" value="${escape(a.photoName||"")}" placeholder="默认使用实际地点"></label><small>${escape(a.reason || "人工导入照片")}</small><details><summary>识别原文</summary><pre>${escape(a.ocrText || "暂无识别文字")}</pre></details></div></div>`).join("")}</div>` : ""}<div class="event-bottom"><label><input type="checkbox" data-confirm-event="${e.id}" ${e.confirmed ? "checked" : ""}>我已核对时间、路线、地点与工作内容</label><button class="text-button" data-event-photos="${e.id}">${icon("paperclip")}附加照片</button></div></details></article>`;
}
function trajectoryDetails(event) {
  const trajectory=event.recognition?.trajectory;
  if(!trajectory)return '';
  const anchors=(trajectory.anchors||[]).map(a=>`${a.time} ${a.place}`).join(' → ');
  const inferred=Boolean(trajectory.inferred);
  return `<details class="trajectory-evidence"><summary>识别依据 · ${inferred?'整趟行程推定':'行程核对'}</summary><div><p class="trajectory-anchors">${escape(anchors)}</p><p>结合路线连接、去返程顺序与历史行驶时间核对。${trajectory.resolution==='连接路段范围'?'当前位置记录到连接路段范围。':inferred?'当前点位按整趟轨迹采用，可对照原图修改。':'可对照原图查看。'}</p>${!event.recognition.autoAccepted?`<p>可行点位 ${trajectory.alternatives.map(a=>escape(`${roadName(a.road)} · ${a.place}`)).join(' / ')}</p>`:''}</div></details>`;
}
function candidateButtons(event) {
  if(acceptedEvent(event))return '';
  const candidates=reviewCandidates(event);
  if(!candidates.length)return '';
  return `<div class="recognition-candidates"><p>对照照片选择正确地点，可同时确认本项</p><div class="actions">${candidates.map((candidate,index)=>`<button class="button secondary" data-review-candidate="${event.id}" data-candidate-index="${index}">${escape(candidate.place)} · ${escape(roadName(candidate.road))} ${icon('check')}</button>`).join('')}</div></div>`;
}
function journalEditor(p) {
  const n = p.narrative || buildNarrative(p);
  return `<div class="panel form-panel"><div class="section-heading"><div><p class="eyebrow">03 / JOURNAL & RECORD</p><h2>日志与巡查记录</h2></div>${button("重新生成正文", "generate", "secondary", "refresh-cw")}</div><p class="inline-note">根据已录入事项生成正文。你可以直接编辑全文，专项工作与处置结果会完整保留。</p>${[...new Set(p.events.map(e=>e.road).filter(Boolean))].map(road=>area(`${roadName(road)} · 官网现场记录正文`, `routeNarrative.${road}`, p.routeNarratives?.[road]??routeNarrative(p,road), "", "narrative-field")).join('')}<div class="journal-divider"><h3>巡查日志补充</h3><p>用于问题、处置与后续工作归档</p></div><div class="form-grid">${area("路面情况", "journal.roadCondition", p.journal.roadCondition??"无异常情况", "填写实际路面情况")}${area("路产情况", "journal.roadProductCondition", p.journal.roadProductCondition??"无异常情况", "填写实际路产及附属设施情况")}${area("建筑控制区情况", "journal.buildControlCondition", p.journal.buildControlCondition??"无异常情况", "填写实际检查情况")}${area("发现问题", "journal.problem", p.journal.problem, "按实际情况填写")}${area("已处置事项", "journal.disposed", p.journal.disposed, "按实际情况填写")}${area("待处置事项", "journal.pending", p.journal.pending, "需要后续跟进的问题")}${area("其他工作", "journal.other", p.journal.other, "其他需要记入日志的工作")}</div><div class="form-footer"><span>提交前会先校验并展示官方预检结果</span>${button("校验并预览", "validate", "primary", "check-check")}</div></div>`;
}
function schedule() {
  return `<div class="page-heading"><div><p class="eyebrow">DUTY SCHEDULE</p><h1>勤务排班</h1><p class="subtitle">巡查任务中的日期、车辆、人员和时段组成勤务排班。</p></div>${button("新建排班", "new", "primary", "plus")}</div><section class="panel"><div class="section-heading"><h2>本机勤务安排</h2><span class="tag muted">${state.records.length} 项任务</span></div>${state.records.length ? `<div class="table-scroll"><table><thead><tr><th>日期 / 时段</th><th>辖区路线</th><th>巡查人员</th><th>车辆</th><th>排班人</th><th>状态</th><th></th></tr></thead><tbody>${state.records.map((p) => `<tr><td><strong>${p.date}</strong><small>${p.start}—${p.end}</small></td><td>${escape(routeSequence(p))}</td><td>${escape(p.officers.join("、") || "待安排")}</td><td>${escape(p.vehicle || "待安排")}</td><td>${escape(p.scheduler || "待安排")}</td><td>${badges(p)}</td><td><button class="text-button" data-open="${p.id}">编辑 ${icon("arrow-up-right")}</button></td></tr>`).join("")}</tbody></table></div>` : recordList([], "尚未安排巡查任务")}</section>`;
}
function journals() {
  return `<div class="page-heading"><div><p class="eyebrow">PATROL JOURNALS</p><h1>巡查日志</h1><p class="subtitle">日志与现场记录始终关联同一次巡查。</p></div>${button("新建巡查", "new", "primary", "plus")}</div><div class="journal-grid">${state.records.map((p) => `<button class="journal-card" data-journal="${p.id}"><div class="journal-card-top">${icon("notebook-pen")}${badges(p)}</div><p class="eyebrow">${p.date}</p><h2>${escape(p.title || roadName(p.road) + " 巡查日志")}</h2><p class="journal-snippet">${escape((p.narrative || buildNarrative(p)).slice(0, 150))}</p><footer><span>${p.events.length} 项工作 · ${escape(p.officers.join("、") || "人员待安排")}</span>${icon("arrow-up-right")}</footer></button>`).join("") || `<div class="panel">${recordList([], "尚无巡查日志")}</div>`}</div>`;
}
function archives() {
  const text = state.search.toLowerCase();
  const local = state.records.filter(
    (p) =>
      JSON.stringify([p.title, p.date, p.officers, p.events.map((e) => e.text)])
        .toLowerCase()
        .includes(text) &&
      (state.routeFilter === "all" || p.road === state.routeFilter || p.events.some(event => event.road === state.routeFilter)),
  );
  const history = state.history.filter(
    (r) =>
      JSON.stringify([
        r.recordNum,
        r.personNames,
        r.checkStartTime,
        r.roadNum,
        r.describes,
      ])
        .toLowerCase()
        .includes(text) &&
      (state.routeFilter === "all" ||
        (state.routeFilter === "west"
          ? /西过境/.test(r.roadNum)
          : state.routeFilter === "s101"
            ? /S101/.test(r.roadNum)
            : /G6/.test(r.roadNum) && !/西过境/.test(r.roadNum))),
  );
  const page = history.slice(
    (state.historyPage - 1) * 25,
    state.historyPage * 25,
  );
  return `<div class="page-heading"><div><p class="eyebrow">RECORD ARCHIVE</p><h1>记录与提交结果</h1><p class="subtitle">本机草稿与官方历史分开查看，历史完整保留，学习分析按录入账号排除李彩燕账号录入的记录。</p></div><div class="actions">${button("导入备份", "import", "secondary", "upload")}${button("读取官方历史", "history", "primary", "cloud-download")}</div></div><input type="file" id="import-input" accept="application/json" hidden><div class="archive-tools"><label class="search-box">${icon("search")}<input id="record-search" placeholder="搜索日期、人员、路线或工作内容" value="${escape(state.search)}"></label><select id="route-filter"><option value="all">全部路线</option>${ROADS.map((r) => `<option value="${r.id}" ${state.routeFilter === r.id ? "selected" : ""}>${r.code}</option>`).join("")}</select></div><section class="panel"><div class="section-heading"><h2>待提交与需恢复的记录</h2><span class="tag amber">${local.filter(p=>p.status!=='submitted').length} 条</span></div>${recordList(local.filter(p=>p.status!=='submitted'))}</section><section class="panel"><div class="section-heading"><h2>官网已提交的本机存档</h2><span class="tag green">${local.filter(p=>p.status==='submitted').length} 条</span></div>${recordList(local.filter(p=>p.status==='submitted'))}</section><section class="panel history-panel"><div class="section-heading"><div><p class="eyebrow">OFFICIAL HISTORY</p><h2>官方历史记录</h2></div><span class="tag muted">${state.historyLoaded ? `${history.length} 条` : "尚未读取"}</span></div>${state.historyLoaded ? `<p class="inline-note">读取 ${state.historyMeta?.total || 0} 条完整历史。学习分析排除李彩燕账号录入的 ${state.historyMeta?.excluded || 0} 条，参巡人员不影响历史浏览。此处为只读浏览。</p><div class="history-list">${page.map((r) => `<details class="history-row"><summary><span class="history-num">#${escape(r.recordNum)}</span><strong>${escape(r.roadNum)}</strong><span>${escape(r.checkStartTime?.slice(0, 16))}</span><span>${escape(r.personNames)}</span>${icon("chevron-down")}</summary><div class="history-body"><p>${escape(r.checkStartTime)} — ${escape(r.checkEndTime)}</p><pre>${escape(r.describes)}</pre></div></details>`).join("") || '<div class="empty"><p>没有匹配记录</p></div>'}</div><div class="pagination">${button("上一页", "history-prev", "secondary")}<span>第 ${state.historyPage} / ${Math.max(1, Math.ceil(history.length / 25))} 页</span>${button("下一页", "history-next", "secondary")}</div>` : `<div class="empty">${icon("cloud-download")}<h3>从官方系统读取历史</h3><p>登录后可检索完整巡查记录正文，不会修改正式记录。</p></div>`}</section>`;
}
function personnel() {
  return `<div class="page-heading"><div><p class="eyebrow">BRIGADE PERSONNEL</p><h1>同行的人，一目了然。</h1><p class="subtitle">曹福泰已启用，杨富强已停用，历史记录保持原样。</p></div>${button("同步官方名单", "sync-people", "primary", "refresh-cw")}</div><div class="personnel-grid">${[...state.people, { name: "杨富强", available: false }].map((p, i) => `<article class="personnel-card"><div class="avatar ${p.available === false ? "inactive" : ""}">${escape(p.name.slice(-2))}</div><div><h3>${escape(p.name)}</h3><p>${p.available === false ? "已停用 · 无法参与新排班" : p.id ? "官方人员编号已核对" : "人员编号待同步"}</p></div><span class="tag ${p.available === false ? "muted" : "green"}">${p.available === false ? "不可用" : "可用"}</span></article>`).join("")}</div>`;
}
function photoViewerIndex(p,eventId,attachmentIndex){
  let index=0;
  for(const event of [...p.events].sort((a,b)=>a.time.localeCompare(b.time))){
    for(let item=0;item<event.evidence.length;item++,index++)if(event.id===eventId&&item===attachmentIndex)return index;
  }
  return 0;
}
function photoViewer(){
  const patrol=current();if(!patrol)return "";
  const photos=[...patrol.events].sort((a,b)=>a.time.localeCompare(b.time)).flatMap(event=>event.evidence.map((attachment)=>({event,attachment})));
  if(!photos.length)return "";
  const index=Math.max(0,Math.min(state.photoViewer.index,photos.length-1)),item=photos[index];
  state.photoViewer.index=index;
  return `<div class="photo-viewer-backdrop" data-photo-backdrop><section class="photo-viewer" role="dialog" aria-modal="true" aria-label="照片复核"><header><div><strong>${escape(item.event.time||"时间待确认")} · ${escape(item.event.place||"地点待确认")}</strong><span>${escape(roadName(item.event.road))} · ${index+1} / ${photos.length} · ${escape(item.attachment.name)}</span></div><button class="photo-viewer-close" data-close-photo aria-label="关闭照片">×</button></header><div class="photo-viewer-stage"><img src="data:${item.attachment.mimeType};base64,${item.attachment.dataBase64}" alt="${escape(item.attachment.name)}" style="transform:scale(${state.photoViewer.zoom||1})"></div><footer><button data-photo-step="-1" ${index===0?"disabled":""}>上一张</button><button data-photo-zoom="out">缩小</button><button data-photo-zoom="fit">适应窗口</button><button data-photo-zoom="in">放大</button><button data-photo-step="1" ${index===photos.length-1?"disabled":""}>下一张</button></footer></section></div>`;
}
function submissionPreview(p) {
  let plan;
  try { plan=state.preflight?.plan||submissionPlan(p,state.people); }
  catch(error) { return `<p class="inline-note">${escape(error.message)}</p>`; }
  return plan.records.map(record=>`<section class="submission-preview-record"><h3>${escape(record.payload.roadNum)} · 现场记录</h3><pre class="preview-text">${escape(record.payload.describes)}</pre><p>照片附件 ${record.attachments.map(a=>escape(a.name)).join('、')}</p></section>`).join('')+plan.journals.map(({payload})=>`<section class="submission-preview-record"><h3>巡查日志</h3><dl><dt>路面情况</dt><dd>${escape(payload.roadCondition)}</dd><dt>路产情况</dt><dd>${escape(payload.roadProductCondition)}</dd><dt>建筑控制区情况</dt><dd>${escape(payload.buildControlCondition)}</dd><dt>发现问题</dt><dd>${escape(payload.checkProblem||'未填写')}</dd><dt>已处置事项</dt><dd>${escape(payload.disposed||'未填写')}</dd><dt>待处置事项</dt><dd>${escape(payload.stayDisposed||'未填写')}</dd></dl><pre class="preview-text">${escape(payload.other)}</pre></section>`).join('');
}
function modal() {
  if(state.photoViewer)return photoViewer();
  if (!state.dialog) return "";
  if (state.dialog === "login")
    return `<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-label="官方系统登录"><div class="section-heading"><h2>连接官方系统</h2><button class="icon-button" data-action="close-dialog" aria-label="关闭">${icon("x")}</button></div><p class="subtitle">复用软件自身的自动登录与滑块处理方案。</p><form id="login-form"><label class="field"><span>账号</span><input name="username" autocomplete="username" list="saved-users" required value="${escape(state.users[0]?.username || "")}"><datalist id="saved-users">${state.users.map((u) => `<option value="${escape(u.username)}">`).join("")}</datalist></label><label class="field"><span>密码</span><input name="password" type="password" autocomplete="current-password" placeholder="已记住的账号可留空使用软件保存凭据"></label><div class="modal-actions">${button("打开官方窗口", "open-official", "secondary", "external-link")}<button class="primary" type="submit" ${state.busy ? "disabled" : ""}>${state.busy || "自动登录"}</button></div></form></section></div>`;
  if (state.dialog === "preview") {
    const p = current();
    return `<div class="modal-backdrop"><section class="modal wide" role="dialog" aria-modal="true" aria-label="提交预览"><div class="section-heading"><div><p class="eyebrow">REVIEW BEFORE SUBMISSION</p><h2>核对本次巡查</h2></div><button class="icon-button" data-action="close-dialog" aria-label="关闭">${icon("x")}</button></div><div class="preview-summary"><span>${escape(routeSequence(p))}</span><span>${p.date} ${p.start}—${p.end}</span><strong>${p.mileage} km</strong></div>${submissionPreview(p)}${state.preflight ? `<div class="preflight"><h3>官方预检已通过</h3><p>将按每天每条路线一条现场记录提交，并关联同一排班和巡查日志。已有内容按官网预检结果复用，仅新增缺失项目。</p></div>` : '<p class="inline-note">下一步仅执行官方预检。通过后再次点击确认才会写入正式系统。</p>'}<div class="modal-actions">${button("返回修改", "close-dialog", "secondary")}${state.preflight ? button("确认提交至官方系统", "submit-live", "primary", "cloud-upload") : button("执行官方预检", "preflight", "primary", "scan-line")}</div></section></div>`;
  }
  return "";
}
function isLocked() {
  return ["submitted", "submitting", "submission-failed"].includes(current()?.status);
}
function render() {
  if(state.page!=="patrol"){
    const p=current();
    if(p&&!hasPatrolContent(p)){state.records=state.records.filter(item=>item.id!==p.id);state.selected="";clearTimeout(saveTimer);persist().catch(()=>{});}
  }
  const scroll = document.querySelector(".content")?.scrollTop || 0;
  root.innerHTML = `${sidebar()}<div class="workspace">${header()}<main class="content">${state.page === "overview" ? overview() : state.page === "schedule" ? schedule() : state.page === "patrol" ? patrolEditor() : state.page === "journal" ? journals() : state.page === "records" ? archives() : personnel()}<footer class="page-footer"><span>韵家口巡查工作台</span><span>记录真实工作 · 守护公路通行</span></footer></main></div>${modal()}${state.message ? `<div class="toast" role="status">${icon("info")}${escape(state.message)}</div>` : ""}${state.busy ? `<div class="busy-indicator" role="status"><span class="spinner"></span>${escape(state.busy)}</div>` : ""}`;
  createIcons({ icons, attrs: { "stroke-width": 1.65 } });
  const main = document.querySelector(".content");
  if (main) main.scrollTop = scroll;
  if (isLocked())
    document
      .querySelectorAll(
        '.editor-layout section input, .editor-layout section select, .editor-layout section textarea, .editor-layout section [data-add-kind], .editor-layout section [data-remove-event], .editor-layout section [data-move-event], .editor-layout section [data-event-photos], .editor-layout section [data-review-candidate], .editor-layout section [data-action="generate"], .editor-layout section [data-action="add-event"], .editor-layout section [data-action="photos"], .editor-layout section [data-action="photo-folder"], .editor-layout section [data-action="refresh-recognition"]',
      )
      .forEach((el) => {
        el.disabled = true;
      });
}
function download(name, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
let photoTarget = "";
async function importPhotos(files) {
  const initial=current();
  if (!initial || isLocked()) return;
  const attachTo=photoTarget;photoTarget='';
  await run("正在识别全天照片", async () => {
    const results=[],errors=[];
    const hashes=new Set(state.records.flatMap(p=>p.events.flatMap(e=>e.evidence.map(a=>a.hash).filter(Boolean))));
    let duplicates=0;
    for (const [index,file] of files.entries()) {
      const mimeType=file.type||(/\.png$/i.test(file.name)?'image/png':/\.jpe?g$/i.test(file.name)?'image/jpeg':'');
      if(!/^image\/(jpeg|png)$/.test(mimeType)){errors.push(`${file.name} 格式不支持`);continue;}
      if(file.size>5*1024*1024){errors.push(`${file.name} 超过 5MB，未导入`);continue;}
      state.busy=`正在识别 ${index+1} / ${files.length} 张照片`;render();
      const bytes=await file.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
      if(hashes.has(hash)){duplicates++;continue;}hashes.add(hash);
      let result={},ocrError='';
      try{result=await recognizePatrolImage(file);}catch(e){ocrError=e.message;}
      results.push({...result,name:file.name,ocrError,attachment:{id:uid(),hash,name:file.name,mimeType,dataBase64:await readFileBase64(file),ocrText:result.ocrText||'',geometry:result.geometry,timeEvidence:result.timeEvidence,sceneEvidence:result.sceneEvidence}});
    }
    const classified=classifyPhotoBatch(results);
    const groups=new Map(),wasEmpty=initial.events.length===0;
    for(const item of classified){
      let patrol=initial;
      if(!attachTo&&item.date&&item.date!==initial.date){
        if(!groups.size&&wasEmpty){initial.date=item.date;initial.hasUserInput=true;}
        else{patrol=groups.get(item.date);if(!patrol){patrol=createPatrol(item.date);patrol.hasUserInput=true;patrol.vehicle=initial.vehicle;patrol.officers=[...initial.officers];patrol.scheduler=initial.scheduler;state.records.unshift(patrol);}}
      }
      groups.set(patrol.date,patrol);
      const {source,...guess}=item;
      const attachment={...source.attachment,date:item.date,reason:source.ocrError?`识别失败 ${source.ocrError}`:item.reason};
      if(source.ocrError){guess.recognition.autoAccepted=false;guess.recognition.issues.push('照片识别失败，请填写');}
      let event=patrol.events.find(e=>e.id===attachTo);
      if(!event&&!attachTo&&item.time&&item.place)event=patrol.events.find(e=>!e.confirmed&&e.kind===item.kind&&(e.recognition?.autoAccepted||item.kind==='其他工作'&&item.recognition.timeSource&&e.recognition?.timeSource)&&e.time===item.time&&e.place===item.place&&e.road===item.road);
      if(!event){event={...createEvent(patrol,item.kind),...guess,id:uid(),evidence:[]};patrol.events.push(event);patrol.hasUserInput=true;}
      event.evidence.push(attachment);
    }
    for(const patrol of new Set(groups.values())){
      const timed=patrol.events.filter(e=>e.time).sort((a,b)=>a.time.localeCompare(b.time));
      const summary=batchSummary(patrol.events);
      if(!attachTo&&(patrol!==initial||wasEmpty)){
        if(summary.start)patrol.start=summary.start;if(summary.end)patrol.end=summary.end;
        const first=timed.find(e=>e.road)?.road;if(first){patrol.road=first;const road=ROADS.find(r=>r.id===first);patrol.from=road.from;patrol.to=road.to;}
      }else if(!attachTo){if(summary.start&&summary.start<patrol.start)patrol.start=summary.start;if(summary.end&&summary.end>patrol.end)patrol.end=summary.end;}
      patrol.events.sort((a,b)=>(a.time||'99:99').localeCompare(b.time||'99:99'));
      normalizePatrolMileage(patrol);
      patrol.recognitionSummary=summary;
    }
    state.tab='checkpoints';dirty();await persist();
    const summary=batchSummary(classified);
    notify(`已导入 ${classified.length} 张，已采用 ${summary.accepted} 张，待处理 ${summary.needsReview} 张${groups.size>1?`，按照片日期分为 ${groups.size} 份草稿`:''}${duplicates?`，跳过重复 ${duplicates} 张`:''}${errors.length?`。${errors.join('，')}`:''}`);
  });
}
async function droppedFiles(transfer){
  const files=[];
  async function visit(entry){if(entry.isFile){files.push(await new Promise((resolve,reject)=>entry.file(resolve,reject)));}else if(entry.isDirectory){const reader=entry.createReader();for(;;){const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));if(!batch.length)break;for(const child of batch)await visit(child);}}}
  const entries=[...(transfer.items||[])].map(item=>item.webkitGetAsEntry?.()).filter(Boolean);
  if(entries.length){for(const entry of entries)await visit(entry);}else files.push(...transfer.files);
  return files;
}
root.addEventListener('dragover',event=>{if(event.dataTransfer?.types.includes('Files')){event.preventDefault();event.dataTransfer.dropEffect='copy';}});
root.addEventListener('drop',async event=>{
  event.preventDefault();if(state.busy||isLocked())return;
  const files=await droppedFiles(event.dataTransfer);if(!files.length)return;
  if(!current()||state.page!=='patrol')newPatrol();state.page='patrol';state.tab='checkpoints';photoTarget='';
  await importPhotos(files);
});
async function syncPeople() {
  const r = await official("personnel", {
    oid: "009ee4f252643b7ea9a50e4ed47f0d23",
  });
  for (const item of r.personnel) {
    const p = state.people.find((p) => p.name === item.name);
    if (p) p.id = item.personId;
  }
  for(const patrol of state.records)syncScheduler(patrol,state.status,state.people);
  await persist();
  return r;
}
function updateField(key, value) {
  const p = current();
  if (!p || key === "scheduler") return;
  if (["submitted", "submitting", "submission-failed"].includes(p.status)) {
    notify("此记录已提交或正在核对，已锁定编辑以保持与官方一致");
    return;
  }
  let target = p,
    prop = key;
  if (key.startsWith("event.")) {
    const [, id, field] = key.split(".");
    target = p.events.find((e) => e.id === id);
    prop = field;
  } else if(key.startsWith("attachment.")) {
    const [,eventId,index,fieldName]=key.split(".");
    const event=p.events.find(item=>item.id===eventId);
    target=event?.evidence?.[Number(index)];
    prop=fieldName;
  } else if (key.startsWith("routeNarrative.")) {
    p.routeNarratives??={};
    target=p.routeNarratives;
    prop=key.slice("routeNarrative.".length);
  } else if (key.startsWith("journal.")) {
    target = p.journal;
    prop = key.split(".")[1];
  }
  if (!target) return;
  if(key.startsWith("routeMileage.")){
    p.hasUserInput=true;
    const routeId=key.slice("routeMileage.".length);
    if(!p.routeMileages||typeof p.routeMileages!=="object")normalizePatrolMileage(p);
    p.routeMileages[routeId]=value;
    p.routeMileageSources[routeId]="manual";
    normalizePatrolMileage(p);
    dirty();
    return;
  }
  target[prop] = value;
  if(!["road","scheduler"].includes(key))p.hasUserInput=true;
  if(key==='mileage')p.mileageSource='manual';
  if(key==='vehicle'&&PATROL_VEHICLES.includes(value)){try{localStorage.setItem('patrol-vehicle',value);}catch{}}
  if (key === "road") {
    const r = ROADS.find((r) => r.id === value);
    p.from = r.from;
    p.to = r.to;
    if(p.routeMileageSources?.[value]!=="manual"){
      if(!p.routeMileages)p.routeMileages={};
      if(!p.routeMileageSources)p.routeMileageSources={};
      p.routeMileages[value]=suggestedMileage(value);
      p.routeMileageSources[value]="historical-average";
    }
    normalizePatrolMileage(p);
  }
  if (key.startsWith("event.")) {
    target.confirmed = false;
    target.manuallyEdited = true;
    if(target.recognition)target.recognition={...target.recognition,autoAccepted:false,issues:['已手动修改，请核对本项']};
    if (prop === "point") {
      const point = POINTS.find((x) => x.id === value);
      if (point) {
        target.place = point.name;
        target.road = point.road;
        target.stake = point.stake;
      }
    }
    if (
      prop === "road" &&
      POINTS.find((x) => x.id === target.point)?.road !== value
    )
      target.point = "";
  }
  dirty();
}
root.addEventListener("input", (e) => {
  if (e.target.dataset.field) {
    updateField(e.target.dataset.field, e.target.value);
  }
  if (e.target.id === "record-search") {
    const pos = e.target.selectionStart;
    state.search = e.target.value;
    state.historyPage = 1;
    render();
    const input = document.querySelector("#record-search");
    input.focus();
    input.setSelectionRange(pos, pos);
  }
});
root.addEventListener("change", (e) => {
  if (e.target.dataset.field) {
    updateField(e.target.dataset.field, e.target.value);
    render();
  }
  if (e.target.dataset.confirmRouteMileage !== undefined) {
    if(isLocked())return;
    const p=current(),routeId=e.target.dataset.confirmRouteMileage;
    p.routeMileageSources[routeId]=e.target.checked?'historical-confirmed':'historical-average';
    normalizePatrolMileage(p);dirty();render();
  }
  if (e.target.dataset.officer) {
    if (isLocked()) return;
    const p = current(),
      name = e.target.dataset.officer;
    p.officers = e.target.checked
      ? [...new Set([...p.officers, name])]
      : p.officers.filter((n) => n !== name);
    dirty();
    render();
  }
  if (e.target.dataset.confirmEvent) {
    if (isLocked()) return;
    current().events.find(
      (a) => a.id === e.target.dataset.confirmEvent,
    ).confirmed = e.target.checked;
    dirty();
    render();
  }
  if (e.target.id === "route-filter") {
    state.routeFilter = e.target.value;
    state.historyPage = 1;
    render();
  }
  if (e.target.id === "photo-input" || e.target.id === "folder-input") importPhotos([...e.target.files]);
  if (e.target.id === "import-input") importBackup(e.target.files[0]);
});
async function importBackup(file) {
  if (!file) return;
  await run("正在导入本机备份", async () => {
    const data = JSON.parse(await file.text());
    if (
      data.format !== "yunjiakou-workbench-v2" ||
      !Array.isArray(data.records)
    )
      throw new Error("不是新版工作台备份");
    for (const p of data.records) {
      if (
        !p.id ||
        !Array.isArray(p.events) ||
        !p.journal ||
        !ROADS.some((r) => r.id === p.road) ||
        !Array.isArray(p.officers)
      )
        throw new Error("备份数据结构不完整");
    }
    const merged = new Map(state.records.map((p) => [p.id, p]));
    for (const p of data.records) {
      if (!merged.has(p.id)) merged.set(p.id, p);
    }
    state.records = [...merged.values()];
    await persist();
    notify("已合并备份，现有同编号记录保持原样");
  });
}
document.addEventListener("keydown",event=>{
  if(!state.photoViewer)return;
  if(event.key==="Escape"){state.photoViewer=null;render();event.preventDefault();return;}
  if(event.key==="ArrowLeft"||event.key==="ArrowRight"){
    const p=current(),total=p?.events.reduce((sum,item)=>sum+item.evidence.length,0)||0;
    state.photoViewer.index=Math.max(0,Math.min(total-1,state.photoViewer.index+(event.key==="ArrowRight"?1:-1)));state.photoViewer.zoom=1;render();event.preventDefault();return;
  }
  if(event.key==="+"||event.key==="=")state.photoViewer.zoom=Math.min(4,(state.photoViewer.zoom||1)+.25);
  else if(event.key==="-")state.photoViewer.zoom=Math.max(.5,(state.photoViewer.zoom||1)-.25);
  else return;
  render();event.preventDefault();
});
root.addEventListener("submit", (e) => {
  if (e.target.id !== "login-form") return;
  e.preventDefault();
  const data = new FormData(e.target);
  run("软件正在自动登录", async () => {
    state.status = await official("autoLogin", {
      username: data.get("username"),
      password: data.get("password"),
    });
    if (!state.status.authenticated)
      throw new Error("登录尚未完成，请查看软件官方窗口");
    state.dialog = null;
    await syncPeople();
    notify("官方系统已连接");
  });
});
root.addEventListener("click", async (e) => {
  if (state.photoViewer && e.target.matches("[data-photo-backdrop]")) {
    state.photoViewer=null;render();return;
  }
  const b = e.target.closest("button,a");
  if (!b || b.disabled) return;
  const d=b.dataset;
  if (d.openPhoto !== undefined) {
    state.photoViewer={index:Number(d.openPhoto),zoom:1};render();return;
  }
  if (d.closePhoto !== undefined || e.target.matches("[data-photo-backdrop]")) {
    state.photoViewer=null;render();return;
  }
  if (d.photoStep) {
    state.photoViewer.index+=Number(d.photoStep);state.photoViewer.zoom=1;render();return;
  }
  if (d.photoZoom) {
    if(d.photoZoom==="fit")state.photoViewer.zoom=1;
    else state.photoViewer.zoom=Math.max(.5,Math.min(4,(state.photoViewer.zoom||1)+(d.photoZoom==="in"?.25:-.25)));
    render();return;
  }
  if (d.page) {
    state.page = d.page;
    if (d.page === "patrol" && !current() && state.records.length)
      state.selected = state.records[0].id;
    render();
    return;
  }
  if (d.open) {
    selectRecord(d.open);
    render();
    return;
  }
  if (d.journal) {
    selectRecord(d.journal, "journal");
    render();
    return;
  }
  if (d.tab) {
    state.tab = d.tab;
    render();
    return;
  }
  if (d.newRoad) {
    newPatrol();
    updateField("road", d.newRoad);
    render();
    return;
  }
  if (
    isLocked() &&
    (d.addKind ||
      d.removeEvent ||
      d.moveEvent ||
      d.eventPhotos || d.reviewCandidate ||
      ["add-event", "photos", "photo-folder", "refresh-recognition", "generate"].includes(d.action))
  )
    return;
  if(d.reviewCandidate){
    const event=current().events.find(item=>item.id===d.reviewCandidate);
    const candidate=event&&reviewCandidates(event)[Number(d.candidateIndex)];
    if(candidate){applyReviewCandidate(event,candidate);dirty();await persist();render();}
    return;
  }
  if (d.addKind) {
    current().events.push(createEvent(current(), d.addKind));
    dirty();
    render();
    return;
  }
  if (d.removeEvent) {
    if (!confirm("删除这项本机工作记录及其照片？")) return;
    current().events = current().events.filter((x) => x.id !== d.removeEvent);
    dirty();
    render();
    return;
  }
  if (d.moveEvent) {
    const a = current().events,
      i = a.findIndex((x) => x.id === d.moveEvent);
    if (i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]];
    dirty();
    render();
    return;
  }
  if (d.eventPhotos) {
    photoTarget = d.eventPhotos;
    document.querySelector("#photo-input").click();
    return;
  }
  const p = current();
  switch (d.action) {
    case "home":
      e.preventDefault();
      state.page = "overview";
      render();
      break;
    case "new":
      newPatrol();
      break;
    case "next-events":
      state.tab = "checkpoints";
      render();
      break;
    case "next-journal":
      state.tab = "journal";
      render();
      break;
    case "add-event":
      p.events.push(createEvent(p));
      dirty();
      render();
      break;
    case 'refresh-recognition': {
      const count=refreshRecognition(p);dirty();await persist();
      notify(`已更新 ${count} 项照片识别建议，已确认和手动修改的事项保持原样`);render();break;
    }
    case "toggle-review":
      state.eventReviewOnly=!state.eventReviewOnly;render();break;
    case "photo-folder":
      photoTarget='';document.querySelector('#folder-input').click();break;
    case "photos":
      photoTarget = "";
      document.querySelector("#photo-input").click();
      break;
    case "generate":
      if (
        p.narrative &&
        !confirm("将以当前事项重新生成正文，替换你手动编辑的正文？")
      )
        return;
      p.routeNarratives=Object.fromEntries([...new Set(p.events.map(e=>e.road).filter(Boolean))].map(road=>[road,routeNarrative(p,road)]));
      p.narrative = buildNarrative(p);
      dirty();
      render();
      break;
    case "login":
      state.dialog = "login";
      render();
      official("credentials")
        .then((r) => {
          state.users = r.users || [];
          render();
        })
        .catch(() => {});
      break;
    case "close-dialog":
      state.dialog = null;
      render();
      break;
    case "open-official":
      run("打开官方窗口", () => official("openLogin"));
      break;
    case "sync-people":
      run("同步官方人员", async () => {
        await syncPeople();
        notify("人员信息已同步");
      });
      break;
    case "history":
      run("读取官方历史并排除李彩燕记录", async () => {
        const r = await official("history");
        state.history = r.records;
        state.historyMeta = r;
        state.historyLoaded = true;
        state.historyPage = 1;
      });
      break;
    case "history-prev":
      state.historyPage = Math.max(1, state.historyPage - 1);
      render();
      break;
    case "history-next":
      state.historyPage = Math.min(
        Math.max(1, Math.ceil(state.history.length / 25)),
        state.historyPage + 1,
      );
      render();
      break;
    case "backup":
      await persist();
      download(`巡查工作台备份-${today()}.json`, {
        format: "yunjiakou-workbench-v2",
        exportedAt: new Date().toISOString(),
        records: state.records,
      });
      break;
    case "export":
      download(`巡查记录-${p.date}.json`, {
        format: "yunjiakou-workbench-v2",
        exportedAt: new Date().toISOString(),
        records: [p],
        narrative: p.narrative || buildNarrative(p),
      });
      break;
    case "import":
      document.querySelector("#import-input").click();
      break;
    case "delete":
      if (["submitted", "submitting", "submission-failed"].includes(p.status)) {
        notify("已提交或待恢复记录保留在本机用于核对");
        break;
      }
      if (!confirm("删除本机巡查草稿及其附件？此操作不会修改官方记录。"))
        return;
      state.records = state.records.filter((a) => a.id !== p.id);
      state.selected = "";
      await persist();
      render();
      break;
    case "validate":
      if (p.status === "submitted") {
        notify("本次巡查已提交官网，可查看下方回读结果");
        break;
      }
      state.issues = validatePatrol(p);
      if (state.issues.length) {
        notify(`有 ${state.issues.length} 项需要核对，请查看右侧提示`);
      } else {
        if(!['submitting','submission-failed'].includes(p.status))p.status = "ready";
        state.dialog = "preview";
        await persist();
        render();
      }
      break;
    case "preflight":
      run("正在执行官方预检，不写入正式记录", async () => {
        if (p.status === "submitted")
          throw new Error("本次巡查已提交，禁止重复提交");
        state.status=await official("status");
        if(!state.status.authenticated)throw new Error("请先登录官方系统");
        await syncPeople();
        if(!["submitting","submission-failed"].includes(p.status))syncScheduler(p,state.status,state.people);
        const plan=submissionPlan(p,state.people);
        const result = await official("submitPlan", plan);
        if (!result.ready || !result.confirmation?.confirmToken)
          throw new Error(
            "预检存在冲突，" + JSON.stringify(result.conflicts || []),
          );
        state.preflight = {
          ...result,
          plan,
          confirmToken: result.confirmation.confirmToken,
        };
      });
      break;
    case "submit-live":
      run("正式提交并回读核对", async () => {
        if (!state.preflight?.confirmToken)
          throw new Error("预检已失效，请重新预检");
        const plan = {
          ...state.preflight.plan,
          dryRun: false,
          confirmToken: state.preflight.confirmToken,
        };
        p.status = "submitting";
        await persist();
        try {
          const result = verifySubmission(plan, await official("submitPlan", plan));
          p.status = "submitted";
          p.officialResult = result;
          p.officialVerifiedAt=new Date().toISOString();
          delete p.officialFailure;
          await persist();
          state.dialog = null;
          state.preflight = null;
          notify("已提交官方系统，回读核对通过，提交结果已保存在本机记录中");
        } catch (error) {
          p.status="submission-failed";
          p.officialFailure = error.result || { message: error.message };
          p.submissionAttempts??=[];
          p.submissionAttempts.push({at:new Date().toISOString(),failure:p.officialFailure});
          await persist();
          state.dialog = null;
          state.preflight = null;
          throw new Error(
            "提交未完成，原记录和照片已保留。点击“核对并恢复提交”会先核对官网已有内容，再补传缺失项。" +
              error.message,
          );
        }
      });
      break;
  }
});
async function boot() {
  try {
    database = await openDb();
    state.records = (await dbRead()).filter(hasPatrolContent);
    await persist();
  } catch (e) {
    state.saveError = "本机数据库不可用，请检查磁盘与浏览器设置";
    state.message = e.message;
  }
  render();
  try {
    state.status = await official("status");
    if(state.status.authenticated)await syncPeople();
  } catch {}
  render();
}
window.addEventListener("beforeunload", (e) => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    persist().catch(() => {});
  }
});
boot();
