import puppeteer from "puppeteer-core";
import fs from "node:fs";
const out = process.argv[2];
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const p = await b.newPage();
await p.setViewport({ width: 412, height: 823, isMobile: true, hasTouch: true, deviceScaleFactor: 1.75 });
await p.emulateCPUThrottling(Number(process.argv[3] || 4));
await p.tracing.start({ path: out, categories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "v8.execute"] });
await p.goto("http://localhost:3320/", { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 4000));
await p.tracing.stop();
await b.close();
const ev = JSON.parse(fs.readFileSync(out, "utf8")).traceEvents;
const main = ev.filter((e) => e.name === "RunTask" && e.dur > 50000);
const pid = main.length ? main.sort((a, b) => b.dur - a.dur)[0] : null;
const t0 = Math.min(...ev.filter((e) => e.ts > 0 && e.name === "navigationStart").map((e) => e.ts));
for (const t of main.sort((a, b) => a.ts - b.ts)) {
  if (t.tid !== pid.tid) continue;
  const kids = ev.filter((e) => e.tid === t.tid && e.pid === t.pid && e.ph === "X" && e.ts >= t.ts && e.ts + (e.dur || 0) <= t.ts + t.dur && e.dur > 15000 && e.name !== "RunTask");
  console.log(`task @${Math.round((t.ts - t0) / 1000)}ms dur ${Math.round(t.dur / 1000)}ms:`, kids.map((k) => `${k.name}${k.args?.data?.functionName ? ":" + k.args.data.functionName : ""}${k.args?.data?.url ? ":" + String(k.args.data.url).split("/").pop().slice(0, 14) : ""} ${Math.round(k.dur / 1000)}`).join(", "));
}
