// How long does one window take on each model and device?   node speed.mjs '[{"model":"scnet","device":"wasm","threads":4}]'
import { open, sleep } from "./chrome.mjs";
for (const options of JSON.parse(process.argv[2])) {
  const chrome = await open({ extension: "ext", headless: true, args: options.args ?? [] });
  try {
    const { targetId } = await chrome.send("Target.createTarget", { url: `chrome-extension://${chrome.extensionId}/speed.html` });
    const page = await chrome.attach((t) => t.targetId === targetId);
    while (!(await page.run("location.protocol === \"chrome-extension:\" && document.readyState === \"complete\""))) await sleep(100);
    const keep = setInterval(() => chrome.fullSpeed().catch(() => {}), 1500);
    const reply = await page.run(`new Promise((done) => {
      const worker = new Worker("engine.js", { type: "module" });
      worker.onmessage = ({ data }) => done(data); worker.onerror = (e) => done({ error: e.message });
      setTimeout(() => done({ error: "took over 3 minutes" }), 180000);
      worker.postMessage({ init: ${JSON.stringify(options)} });
    })`);
    clearInterval(keep); console.log(JSON.stringify(reply));
  } catch (error) { console.log(JSON.stringify(options), String(error)); } finally { await chrome.close(); }
}
