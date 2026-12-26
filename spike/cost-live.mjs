// What does it cost the laptop? Processor time and memory of a whole Chrome with one test video: extension off, quick mode, cleanest mode.
// node spike/cost-live.mjs [seconds]
import { execFileSync } from "node:child_process";
import { cpus } from "node:os";
import { sleep, stage } from "../test/helpers/stage.mjs";
const seconds = +process.argv[2] || 40, s = await stage();
const info = async () => (await s.chrome.send("SystemInfo.getProcessInfo")).processInfo;
const memory = (ids) => { try { return JSON.parse(execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${ids.join(",")} -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum`], { encoding: "utf8" })) / 1e6; } catch { return NaN; } };
async function measure(name) {
  const before = new Map((await info()).map((p) => [p.id, p.cpuTime])), began = performance.now(), was = await s.status().catch(() => null);
  await sleep(seconds * 1000);
  const after = await info(), took = (performance.now() - began) / 1000, used = after.reduce((sum, p) => sum + p.cpuTime - (before.get(p.id) ?? p.cpuTime), 0), now = await s.status().catch(() => null);
  console.log(`${name.padEnd(9)} | processor: ${(used / took).toFixed(2)} cores of ${cpus().length} (${((100 * used) / took / cpus().length).toFixed(0)}%) | memory: ${memory(after.map((p) => p.id)).toFixed(0)} MB | mode ${now?.mode ?? "off"}, ${now ? `${(now.late - was.late).toFixed(1)} of ${(now.played - was.played).toFixed(0)} s late, ${now.delay.toFixed(2)} s behind` : ""}`);
}
try {
  const page = await s.show("/pages/video.html");
  await s.chrome.send("Target.activateTarget", { targetId: page.id }); // a hidden tab doesn't load its video
  await page.run("v.muted = true; v.play(); 1");
  await s.until("the video", () => page.run("v.currentTime > 0"));
  await sleep(5000);
  await measure("off");
  await s.press(page);
  await page.run("v.muted = false; 1");
  await s.until("a decision", async () => { const now = await s.status(); return now.mode === "clean" || now.reason === "slow"; });
  for (let i = 0; i < 6 && (await s.status()).mode !== "clean"; i++) { // busy just then? Look again, as the extension does
    await sleep(8000);
    await (await s.sound()).run("(async () => { const { session, engine } = tests; session.cleanest = await engine.timeAgain(); session.slow = !session.cleanest; session.decide(); })()");
  }
  await sleep(8000);
  if ((await s.status()).mode === "clean") await measure("cleanest"); else console.log("cleanest  | this computer is too busy for it just now");
  await (await s.sound()).run('tests.session.choice = "quick"; tests.session.decide(); 1');
  await s.playing("quick");
  await sleep(5000);
  await measure("quick");
  await page.run("v.muted = true; 1");
} finally { await s.close(); }
