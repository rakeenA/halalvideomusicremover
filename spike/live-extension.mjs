// The real extension on a real clip: what comes out, recorded, for live_score.py.   node spike/live-extension.mjs <clip> <tag>
import { mkdirSync, writeFileSync } from "node:fs";
import { stage, sleep } from "../test/helpers/stage.mjs";
const [, , clip, tag] = process.argv, s = await stage({ "/media/": "spike/results/media" });
try {
  const page = await s.show(`/pages/video.html?file=${clip}.wav`);
  await page.run("v.loop = false; 1");
  await s.press(page); // nothing plays yet, so the big model loads first
  const ready = await s.until("the big model's speed", async () => { const now = await s.status(); return now?.speed && now.state === "on" && now; }, 90000);
  console.log("speed", JSON.stringify(ready.speed));
  const sound = await s.sound();
  await page.run("v.play(); 1");
  await sleep(400);
  const listening = s.listen(43);
  await sleep(20000);
  const middle = await s.status();
  const heard = await listening, now = await s.status();
  mkdirSync("spike/results/live", { recursive: true });
  for (const side of ["in", "out"]) writeFileSync(`spike/results/live/${clip}-${tag}-${side}.f32`, Buffer.from(heard[side].buffer));
  const facts = { clip, tag, mode: middle.mode, delay: middle.delay, lateSeconds: +(now.late).toFixed(2), work: now.work, speed: now.speed, reason: middle.reason, light: middle.light };
  writeFileSync(`spike/results/live/${clip}-${tag}.json`, JSON.stringify(facts));
  console.log(JSON.stringify(facts), s.errors.join("; "));
} finally { await s.close(); }
