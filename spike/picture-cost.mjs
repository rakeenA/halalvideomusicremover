// Memory and dropped frames while holding back a full-HD picture.
import { execFileSync } from "node:child_process";
import { open, serve, sleep } from "./chrome.mjs";
const [file, delay] = [process.argv[2], +process.argv[3]];
const web = await serve({ "/pages/": "pages", "/media/": "results/media" });
const chrome = await open({ extension: "ext", headless: !process.env.SHOW });
const memory = async () => {
  const { processInfo } = await chrome.send("SystemInfo.getProcessInfo");
  const ids = processInfo.map((p) => p.id).join(",");
  return +execFileSync("powershell", ["-NoProfile", "-Command", `[int]((Get-Process -Id ${ids} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum/1MB)`], { timeout: 20000 });
};
try {
  const { targetId } = await chrome.send("Target.createTarget", { url: `${web.url}/pages/play.html?file=${file}` });
  const page = await chrome.attach((t) => t.targetId === targetId);
  while (!(await page.run("document.querySelector('video')?.readyState >= 3"))) await sleep(200);
  await page.run("v.loop = true; v.muted = true; v.play()"); await sleep(4000);
  const before = await memory();
  const reply = await chrome.press(targetId, { delay, silent: true });
  await sleep((delay + 9) * 1000);
  const after = await memory();
  // The extension keeps its notes in its own world; read what it drew through the canvas instead.
  const held = await page.run(`new Promise((r) => { let n = 0, t0; const c = document.querySelector("#held-picture"); const f = (e) => { n++; t0 ??= performance.now(); if (performance.now() - t0 > 3000) { c.removeEventListener("held-frame", f); r({ shownPerSecond: Math.round(n / 3), width: c.width, height: c.height }); } }; c.addEventListener("held-frame", f); })`);
  console.log(file, "delay", delay, JSON.stringify(held), "| browser memory MB", before, "->", after, reply.error ?? "");
} finally { await chrome.close(); web.close(); }
