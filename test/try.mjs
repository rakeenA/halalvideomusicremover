// Press the button on any page with a video and print what happens. Silent.
// node test/try.mjs <url or page> [seconds]     PRETEND=1: stand-in for the big model   TAP=1: as if "no wait" was allowed   SHOT=file.jpg
import { readFileSync } from "node:fs";
import { open, serve, sleep } from "./helpers/browser.mjs";
const web = await serve({ "/pages/": "test/pages", "/media/": "test/browser/media" });
const chrome = await open({ extension: "extension", headless: true, args: [] });
const said = [];
chrome.on((m) => { if (m.method === "Runtime.exceptionThrown") said.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); if (m.method === "Runtime.consoleAPICalled" && /error|warn/.test(m.params.type)) said.push(m.params.args.map((a) => a.value ?? a.description).join(" ")); });
try {
  const url = process.argv[2].startsWith("http") ? process.argv[2] : `${web.url}/pages/${process.argv[2]}`;
  const { targetId } = await chrome.send("Target.createTarget", { url: "about:blank" });
  const page = await chrome.attach((t) => t.targetId === targetId);
  await page.send("Page.enable");
  if (process.env.TAP) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync("extension/page/tap.js", "utf8") });
  await page.run(`location.href = ${JSON.stringify(url)}; 1`);
  while (!(await page.run('location.href !== "about:blank" && document.readyState === "complete"'))) await sleep(200);
  await page.run(`(() => { const v = document.querySelector("video"); if (v) { v.muted = true; v.play(); } })()`);
  await sleep(url.startsWith("http://127") ? 1000 : 6000);
  const worker = await chrome.attach((t) => t.type === "service_worker" && t.url.includes(chrome.extensionId)); // the page may have one too
  await worker.run(`globalThis.quiet = true; globalThis.pretend = ${!!process.env.PRETEND}`);
  console.log("pressed", await chrome.press(targetId));
  await page.run(`(() => { const v = document.querySelector("video"); if (v) v.muted = false; })()`);
  await chrome.fullSpeed();
  let off;
  for (let i = 0; i < +(process.argv[3] ?? 12); i++) {
    await sleep(1000);
    off ??= await chrome.attach((t) => t.url.endsWith("offscreen.html"), 4).catch(() => null);
    const s = off && (await off.run("tests.session?.status()"));
    const v = await page.run('(() => { const v = document.querySelector("video"), c = document.querySelector("[data-music-remover=picture]"); return v && [v.paused, +v.currentTime.toFixed(2), c && c.width, !!document.querySelector("[data-music-remover=sign]")]; })()');
    console.log(i + 1, JSON.stringify(s && { state: s.state, mode: s.mode, reason: s.reason, delay: +s.delay.toFixed(2), late: +s.late.toFixed(2), played: +s.played.toFixed(1), early: s.early, lag: s.lag, work: s.work }), JSON.stringify(v));
  }
  if (process.env.SHOT) { const { data } = await page.send("Page.captureScreenshot", { format: "jpeg", quality: 60 }); (await import("node:fs")).writeFileSync(process.env.SHOT, Buffer.from(data, "base64")); }
} finally { console.log(said.join("\n")); await chrome.close(); web.close(); }
