import { classifyPhotoBatch } from './photo-classifier.js';
import { createEvent } from './workbench-model.js';

export function canRefreshRecognition(event) {
  return Boolean(event.recognition && event.evidence?.length && event.evidence.every(attachment => attachment.ocrText?.trim() || attachment.sceneEvidence || attachment.geometry) && !event.confirmed && !event.manuallyEdited && !event.recognition.issues?.some(issue => issue.includes('手动修改')));
}

export function refreshRecognition(patrol) {
  if (['submitted', 'submitting'].includes(patrol.status)) throw new Error('已提交的记录不能重新分类');
  const eligible = patrol.events.filter(canRefreshRecognition);
  const eligibleIds = new Set(eligible.map(event => event.id));
  const photos = patrol.events.flatMap(event => event.evidence.map(attachment => ({
    name: attachment.name, ocrText: attachment.ocrText || '', geometry: attachment.geometry,
    timeEvidence: attachment.timeEvidence, sceneEvidence: attachment.sceneEvidence,
    attachment, eventId: event.id,
    confirmedFields: eligibleIds.has(event.id) ? undefined : {
      date: patrol.date, time: event.time, road: event.road, place: event.place,
      point: event.point, stake: event.stake, lat: event.lat, lng: event.lng, kind: event.kind,
    },
  })));
  const classified = classifyPhotoBatch(photos);
  const kept = patrol.events.filter(event => !eligibleIds.has(event.id));
  const usedIds = new Set(kept.map(event => event.id));
  for (const { source, ...guess } of classified) {
    if (!eligibleIds.has(source.eventId)) continue;
    if (guess.date && guess.date !== patrol.date) {
      guess.recognition.autoAccepted = false;
      guess.recognition.issues.push('照片日期与当前巡查日期不同');
    }
    let event = guess.time && guess.place ? kept.find(event => eligibleIds.has(event.id) && event.time === guess.time && event.place === guess.place && event.road === guess.road && event.kind === guess.kind) : undefined;
    if (!event) {
      event = { ...createEvent(patrol, guess.kind), ...guess, evidence: [] };
      if (!usedIds.has(source.eventId)) event.id = source.eventId;
      usedIds.add(event.id);
      kept.push(event);
    }
    event.evidence.push({ ...source.attachment, reason: guess.reason });
  }
  patrol.events = kept.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
  return eligible.length;
}

export function reviewCandidates(event) {
  const output = [];
  const add = candidate => {
    if (!candidate?.road || !candidate?.place || candidate.place === '沿途工作现场' || output.some(item => item.road === candidate.road && item.place === candidate.place)) return;
    output.push({ road: candidate.road, place: candidate.place, point: candidate.point || '', stake: candidate.stake || '' });
  };
  if (event.road && event.recognition?.pointConfidence >= .85) add(event);
  if (event.recognition?.trajectory?.candidate) add(event.recognition.trajectory.candidate);
  for (const candidate of event.recognition?.trajectory?.alternatives || []) {
    if ((candidate.extraCost ?? 99) <= 6) add(candidate);
  }
  for (const candidate of event.recognition?.locationAlternatives || []) {
    if ((candidate.score ?? candidate.confidence) >= .78) add(candidate);
  }
  for (const candidate of event.recognition?.sequenceModel?.visual || []) {
    if ((candidate.similarity ?? 0) >= .42) add(candidate);
  }
  for (const candidate of event.recognition?.candidates || []) {
    if (candidate.confidence >= .78) add(candidate);
  }
  return output.slice(0, 4);
}

export function applyReviewCandidate(event, candidate) {
  if (!candidate?.road || !candidate?.place) throw new Error('候选地点不完整');
  Object.assign(event, candidate, { manuallyEdited: true });
  const unresolved = (event.recognition?.issues || []).filter(issue => /时间|时钟|裁剪|日期|失败/.test(issue));
  event.confirmed = /^([01]\d|2[0-3]):[0-5]\d$/.test(event.time || '') && (event.recognition?.timeConfidence >= .9 || !unresolved.length) && unresolved.length === 0;
  event.recognition = { ...event.recognition, autoAccepted: false, issues: event.confirmed ? [] : [...new Set([...unresolved, '请补充发生时间后勾选核对'])] };
  return event.confirmed;
}
