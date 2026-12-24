// Do picture and sound still belong together after both are held back?
import { open, serve, sleep } from "./chrome.mjs";
const options = JSON.parse(process.argv[2] ?? "{}");
const seconds = +(process.argv[3] ?? 24);
const web = await serve({ "/pages/": "pages", "/media/": "results/media" });
const chrome = await open({ extension: "ext" });
try {
  console.log("extension", chrome.extensionId);
  const { targetId } = await chrome.send("Target.createTarget", { url: `${web.url}/pages/sync.html` });
  const page = await chrome.attach((t) => t.targetId === targetId);
  const worker = await chrome.attach((t) => t.type === "service_worker" && t.url.includes(chrome.extensionId));
  await page.run("v.play()");
  const reply = await worker.run(`chrome.tabs.query({ url: "${web.url}/*" }).then(([tab]) => start(tab, ${JSON.stringify(options)}))`);
  console.log("started", JSON.stringify(reply));
  await sleep(seconds * 1000);
  const offscreen = await chrome.attach((t) => t.url.endsWith("offscreen.html"));
  const { stats, latency } = await offscreen.run("({ stats: { ...session.stats, resolve: undefined }, latency: [session.context.baseLatency, session.context.outputLatency] })");
  const flashes = await page.run("flashes");
  const offsets = flashes.map((f) => stats.beeps.map((b) => b - f).sort((a, b) => Math.abs(a) - Math.abs(b))[0]).filter((x) => x !== undefined && Math.abs(x) < 900);
  const sorted = [...offsets].sort((a, b) => a - b);
  console.log("flashes", flashes.length, "beeps", stats.beeps.length, "late samples", stats.late, "of", stats.played, "latency", latency);
  console.log("sound minus picture, ms:", offsets.map((x) => Math.round(x)).join(" "), "| median", Math.round(sorted[sorted.length >> 1]));
} finally { await chrome.close(); web.close(); }
