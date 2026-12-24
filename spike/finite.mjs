// Does the browser engine give the same numbers as the reference engine, for silence and speech alike?
import { open, sleep } from "./chrome.mjs";
const chrome = await open({ extension: "ext", headless: true });
try {
  const { targetId } = await chrome.send("Target.createTarget", { url: `chrome-extension://${chrome.extensionId}/speed.html` });
  const page = await chrome.attach((t) => t.targetId === targetId);
  while (!(await page.run('location.protocol === "chrome-extension:" && document.readyState === "complete"'))) await sleep(100);
  await chrome.fullSpeed();
  for (const model of process.argv.slice(2)) for (const threads of [1, 4]) console.log(model, threads, await page.run(`(async () => {
    const e = await (await import("./models.js")).load({ model: "${model}", device: "wasm", threads: ${threads} });
    const n = Math.round(${model.includes("88") ? 87 : 129} * 1024), say = [];
    const kinds = { zeros: () => 0, noise: () => Math.random() - .5, "late start": (_, i) => (i < n * .7 ? 0 : Math.random() - .5), sine: (_, i) => Math.sin(i / 20) };
    for (const [name, g] of Object.entries(kinds)) for (let r = 0; r < 2; r++) { const x = Float32Array.from({ length: n }, g); const [l] = await e.separate([x, x.slice()]); let bad = 0, top = 0; for (const v of l) Number.isFinite(v) ? top = Math.max(top, Math.abs(v)) : bad++; say.push(name + " bad " + bad + " top " + top.toFixed(3)); }
    return say.join(" | ");
  })()`));
} finally { await chrome.close(); }
