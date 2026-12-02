import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
for (const vp of [{ width: 412, height: 823, isMobile: true, hasTouch: true, deviceScaleFactor: 1.75 }, { width: 1350, height: 940 }]) {
  const p = await b.newPage();
  await p.setViewport(vp);
  await p.emulateCPUThrottling(4);
  await p.evaluateOnNewDocument(() => { window.__ls = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__ls.push({ v: e.value, t: Math.round(e.startTime), s: e.sources.map((s) => ({ n: s.node?.id || s.node?.className?.toString().slice(0, 30) || s.node?.nodeName, p: JSON.stringify(s.previousRect), c: JSON.stringify(s.currentRect) })) }); }).observe({ type: "layout-shift", buffered: true }); });
  await p.goto("http://localhost:3320/", { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 3000));
  console.log(vp.width, JSON.stringify(await p.evaluate(() => window.__ls), null, 1).slice(0, 3000));
  await p.close();
}
await b.close();
