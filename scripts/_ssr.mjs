import puppeteer from "puppeteer-core";
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const rects = (p) => p.evaluate(() => Object.fromEntries(["rail", "zoom", "hint", "hintClose", "stHoles", "title", "shareBtn", "focusBtn"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [id, [r.x, r.y, r.width, r.height].map(Math.round).join(",")]; })));
for (const vp of [{ width: 412, height: 823, isMobile: true, hasTouch: true, deviceScaleFactor: 1.75 }, { width: 1350, height: 940 }]) {
  for (const js of [false, true]) {
    const p = await b.newPage(); await p.setViewport(vp); await p.setJavaScriptEnabled(js);
    await p.goto("http://localhost:3320/", { waitUntil: "load" }); await new Promise((r) => setTimeout(r, 1500));
    console.log(vp.width, js ? "js " : "ssr", JSON.stringify(await rects(p)));
    await p.close();
  }
}
await b.close();
