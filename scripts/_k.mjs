import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const p = await b.newPage();
await p.setViewport({ width: 412, height: 823, isMobile: true, hasTouch: true, deviceScaleFactor: 1.75 });
await p.evaluateOnNewDocument(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: "longtask", buffered: true }); });
await p.goto("http://localhost:3320/", { waitUntil: "networkidle0" });
await new Promise((r) => setTimeout(r, 3000));
console.log(await p.evaluate(() => ({ kw: document.getElementById("knit").width, bg: document.getElementById("bg").width, lt: window.__lt, thumbs: document.querySelector("#presets canvas").getContext("2d").getImageData(0, 0, 72, 100).data.some((v) => v) })));
await b.close();
