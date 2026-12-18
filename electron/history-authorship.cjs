const EXCLUDED_CREATOR_ID = "2f3f4c6093f1b71c1ed1110b0b3db224";

function recordAuthorship(record) {
  const direct = [record.createId, record.createBy, record.creatorId, record.createdBy]
    .filter(value => typeof value === "string" && value.trim());
  const childCreators = (Array.isArray(record.listPer) ? record.listPer : [])
    .map(person => person.createId).filter(Boolean);
  const authors = [...new Set(direct.length ? direct : childCreators)];
  const creatorId = authors.length === 1 ? authors[0] : "";
  return {
    creatorId,
    creatorSource: direct.length ? "record" : childCreators.length ? "listPer.createId" : "unknown",
    creatorStatus: authors.length > 1 ? "conflict" : creatorId ? "identified" : "unknown",
    // 参巡人员不参与录入账号判断。作者不明确的记录保留浏览，暂不用于学习。
    trainingEligible: Boolean(creatorId) && creatorId !== EXCLUDED_CREATOR_ID,
    excludedCreator: creatorId === EXCLUDED_CREATOR_ID
  };
}
module.exports = { EXCLUDED_CREATOR_ID, recordAuthorship };
