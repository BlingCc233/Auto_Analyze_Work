import {buildPlan} from './workbench-model.js';

export function syncScheduler(patrol, status, people) {
  if (!patrol || ['submitted','submitting','submission-failed'].includes(patrol.status)) return false;
  const name=status?.authenticated?String(status.username||'').trim():'';
  if (!name || !people.some(p=>p.name===name && p.available!==false && p.id)) return false;
  const changed=patrol.scheduler!==name;
  patrol.scheduler=name;
  return changed;
}

export function submissionPlan(patrol, people, options={}) {
  const plan=buildPlan(patrol,people,options);
  // Upsert reuses exact matches and refuses ambiguous or conflicting records.
  // This also handles an interrupted request whose response was lost locally.
  for (const kind of ['schedules','records','journals']) {
    for (const item of plan[kind]) item.mode='upsert';
  }
  return plan;
}

export function verifySubmission(plan,result) {
  if (result?.ok!==true || result.dryRun!==false) throw new Error('官网未确认正式提交成功');
  for (const [kind,idKey] of [['schedules','scheduleId'],['records','recordId'],['journals','checklogId']]) {
    const rows=result.results?.[kind];
    if (!Array.isArray(rows) || rows.length!==plan[kind].length) throw new Error('官网返回的提交数量不完整，需核对后恢复');
    for (const item of plan[kind]) {
      const row=rows.find(r=>r.clientRef===item.clientRef);
      if (!row?.[idKey] || !row.readback) throw new Error('官网提交缺少记录编号或回读结果');
      if (kind==='records') {
        const attachments=row.attachments||[];
        if (item.attachments.some(a=>!attachments.some(b=>b.name===a.name && b.storageId))) throw new Error('官网照片附件回读不完整');
      }
      if (kind==='journals') {
        const ids=item.recordRefs.map(ref=>result.results.records.find(r=>r.clientRef===ref)?.recordId);
        if (!Array.isArray(row.recordIds)||row.recordIds.length!==ids.length||ids.some(id=>!row.recordIds.includes(id))) throw new Error('官网日志关联的现场记录不完整');
      }
    }
  }
  return result;
}
