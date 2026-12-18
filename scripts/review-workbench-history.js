import { mkdir, writeFile } from "node:fs/promises";
import { CdpOfficialBridge } from "../server/official-cdp-bridge.mjs";
const bridge = new CdpOfficialBridge({
  cdpEndpoint: process.env.CDP_ENDPOINT || "http://127.0.0.1:9333",
  logger: { log() {}, error() {} },
});
import authorshipModule from "../electron/history-authorship.cjs";
const { recordAuthorship } = authorshipModule;
try {
  const { official } = await bridge._connectBest();
  const status = await official.status();
  if (!status.authenticated) throw new Error("请先通过软件登录");
  const rows = [];
  let total = Infinity;
  for (let current = 1; rows.length < total; current++) {
    const res = await official._request({
      url: "/check/record/cheRecordPageList",
      method: "get",
      params: { current, size: 200 },
    });
    if (String(res.code) !== "200" || !Array.isArray(res.data?.records))
      throw new Error("历史列表读取失败");
    total = res.data.total;
    rows.push(...res.data.records);
    if (!res.data.records.length) break;
  }
  const records = rows
    .filter((r) => recordAuthorship(r).trainingEligible)
    .map((r) => ({
      ...recordAuthorship(r),
      id: r.recordId,
      number: r.recordNum,
      date: r.checkStartTime?.slice(0, 10),
      start: r.checkStartTime,
      end: r.checkEndTime,
      route: r.roadNum,
      roadName: r.roadName,
      startStake: `K${r.startKilometer || 0}+${String(r.startMeter || 0).padStart(3, "0")}`,
      endStake: `K${r.endKilometer || 0}+${String(r.endMeter || 0).padStart(3, "0")}`,
      people:
        r.personNames || (r.listPer || []).map((p) => p.personName).join(";"),
      type: r.checkType,
      text: r.describes || "",
    }));
  const personnel = await official.listPersonnel({
    oid: "009ee4f252643b7ea9a50e4ed47f0d23",
  });
  const report = {
    fetchedAt: new Date().toISOString(),
    account: status.username,
    total: rows.length,
    excluded: rows.filter(row => recordAuthorship(row).excludedCreator).length,
    unknownCreator: rows.filter(row => !recordAuthorship(row).creatorId).length,
    count: records.length,
    records,
    personnel: personnel.personnel.filter((p) => p.name !== "杨富强"),
  };
  await mkdir("data/workbench", { recursive: true });
  await writeFile("data/workbench/history-all.json", JSON.stringify(rows, null, 2) + "\n");
  await writeFile(
    "data/workbench/history.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      total: report.total,
      excluded: report.excluded,
      reviewed: report.count,
      first: records.at(-1)?.date,
      last: records[0]?.date,
      activities: Object.fromEntries(
        ["施工", "治超", "隐患", "事故", "保通", "宣传", "整改"].map((w) => [
          w,
          records.filter((r) => r.text.includes(w)).length,
        ]),
      ),
    }),
  );
} finally {
  bridge.dispose();
}
