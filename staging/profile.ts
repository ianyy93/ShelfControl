import { sample } from "../src/v2/sample";
import { chunks } from "./core";
import { execute } from "./commands";
for (const rows of [100, 1200]) {
  const data = Buffer.concat(
    chunks({
      ...sample,
      history: Array.from({ length: rows }, (_, i) => ({
        id: String(i),
        date: "2026-01-01",
        description: "Used a prepared portion from the freezer",
      })),
    }),
  );
  const times = [];
  for (let i = 0; i < 220; i++) {
    const t = process.cpuUsage();
    const s = JSON.parse(data.toString());
    chunks(
      execute(s, {
        kind: "plan",
        plannedMeals: 5,
        plannedSoups: 1,
        nextShop: "2027-01-01",
      }),
    );
    const cpu = process.cpuUsage(t);
    if (i >= 20) times.push((cpu.user + cpu.system) / 1000);
  }
  times.sort((a, b) => a - b);
  console.log({
    rows,
    bytes: data.length,
    p50ms: times[99],
    p95ms: times[189],
  });
}
