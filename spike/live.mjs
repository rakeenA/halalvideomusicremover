// The whole thing at once: a page plays a mix, the button is pressed, and what would reach the ears is recorded.
// node live.mjs '{"model":"scnet:130q","device":"wasm","threads":4,"hop":2}' speech-dnr-eng-000000 [tag]
import { mkdirSync, writeFileSync } from "node:fs";
import { open, serve, sleep } from "./chrome.mjs";
const [, , given, clip, tag = "live"] = process.argv, options = JSON.parse(given);
const web = await serve({ "/pages/": "pages", "/media/": "results/media" });
const chrome = await open({ extension: "ext", headless: true, args: options.args ?? [] });
try {
  const { targetId } = await chrome.send("Target.createTarget", { url: `${web.url}/pages/play.html?file=${clip}.wav` });
  const page = await chrome.attach((t) => t.targetId === targetId);
  while (!(await page.run('document.readyState === "complete" && document.querySelector("video")?.readyState >= 3'))) await sleep(200);
  await chrome.fullSpeed(); const keep = setInterval(() => chrome.fullSpeed().catch(() => {}), 3000);
  const reply = await chrome.press(targetId, { ...options, silent: true, record: true });
  if (reply.error) throw new Error(reply.error);
  await page.run('document.querySelector("video").play()');
  const length = await page.run('document.querySelector("video").duration');
  await sleep((length + reply.delay + 1) * 1000);
  clearInterval(keep); if (process.env.VERBOSE) console.log(await chrome.fullSpeed());
  const off = await chrome.attach((t) => t.url.endsWith("offscreen.html"));
  const stats = await off.run("({ ...session.stats, resolve: undefined, beeps: 0, heard: 0, gap: 0 })");
  mkdirSync("results/live", { recursive: true });
  for (const side of ["in", "out"]) {
    await off.run(`(async () => { globalThis.tape ??= await takeRecording(); const all = new Float32Array(tape.${side}.length * tape.${side}[0].length); tape.${side}.forEach((b, i) => all.set(b, i * b.length)); globalThis.flat = new Uint8Array(all.buffer); return 1; })()`);
    const total = await off.run("flat.length"), parts = [];
    for (let at = 0; at < total; at += 3e6) parts.push(Buffer.from(await off.run(`(() => { let s = ""; const p = flat.subarray(${at}, ${at + 3e6}); for (let i = 0; i < p.length; i += 8192) s += String.fromCharCode(...p.subarray(i, i + 8192)); return btoa(s); })()`), "base64"));
    writeFileSync(`results/live/${clip}-${tag}-${side}.f32`, Buffer.concat(parts));
  }
  const ms = stats.work.filter((w) => !w.skip).map((w) => w.ms).sort((a, b) => a - b);
  const facts = { clip, tag, options, ...reply.info, delay: reply.delay, lateSeconds: +(stats.late / 44100).toFixed(2), playedSeconds: +(stats.played / 44100).toFixed(1), skipped: stats.work.filter((w) => w.skip).length, slices: stats.work.length, sliceMs: [ms[ms.length >> 1], ms.at(-1)], error: stats.error };
  writeFileSync(`results/live/${clip}-${tag}.json`, JSON.stringify(facts)); console.log(JSON.stringify(facts));
} finally { await chrome.close(); web.close(); }
