// Do picture and sound still belong together after both are held back?
import { open, serve, sleep } from "./chrome.mjs";
const options = JSON.parse(process.argv[2] ?? "{}");
const seconds = +(process.argv[3] ?? 24);
const web = await serve({ "/pages/": "pages", "/media/": "results/media" });
const chrome = await open({ extension: "ext", headless: !process.env.SHOW, args: (process.env.CHROME_ARGS ?? "").split(" ").filter(Boolean) });
try {
  console.log("extension", chrome.extensionId);
  const { targetId } = await chrome.send("Target.createTarget", { url: `${web.url}/pages/sync.html` });
  const page = await chrome.attach((t) => t.targetId === targetId);
  while (!(await page.run("document.readyState === \"complete\" && document.querySelector(\"video\")?.readyState >= 3"))) await sleep(200);
  const reply = await chrome.press(targetId, { ...options, silent: true });
  console.log("started", JSON.stringify(reply));
  if (reply.error) process.exit(1);
  await page.run("document.querySelector(\"video\").play()");
  await sleep(seconds * 1000);
  const offscreen = await chrome.attach((t) => t.url.endsWith("offscreen.html"));
  const { stats, latency } = await offscreen.run("({ stats: { ...session.stats, resolve: undefined }, latency: [session.context.baseLatency, session.context.outputLatency] })");
  const flashes = await page.run("flashes");
  console.log("picture", (await page.run("document.querySelector('#held-picture') && 1")));
  const offsets = flashes.map((f) => stats.beeps.map((b) => b - f).sort((a, b) => Math.abs(a) - Math.abs(b))[0]).filter((x) => x !== undefined && Math.abs(x) < 900);
  const near = (list, to) => list.map((x) => Math.round(to.map((y) => x - y).sort((a, b) => Math.abs(a) - Math.abs(b))[0]));
  const live = await page.run("live");
  console.log("capture: sound reaches us after the live picture, ms:", near(stats.heard, live).join(" "), "| held picture after live:", near(flashes.map((f) => f - reply.delay * 1000), live).join(" "), "| clock gap", stats.gap.map(Math.round).join(" "));
  const sorted = [...offsets].sort((a, b) => a - b);
  console.log("flashes", flashes.length, "beeps", stats.beeps.length, "late samples", stats.late, "of", stats.played, "latency", latency);
  console.log("sound minus picture, ms:", offsets.map((x) => Math.round(x)).join(" "), "| median", Math.round(sorted[sorted.length >> 1]));
} finally { await chrome.close(); web.close(); }
