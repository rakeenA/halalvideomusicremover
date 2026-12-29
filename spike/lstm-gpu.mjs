import { open, sleep } from "./chrome.mjs";
const chrome = await open({ extension: "ext", headless: true, args: process.argv.slice(3) });
try {
  const { targetId } = await chrome.send("Target.createTarget", { url: `chrome-extension://${chrome.extensionId}/speed.html` });
  const page = await chrome.attach((t) => t.targetId === targetId);
  while (!(await page.run('location.protocol === "chrome-extension:" && document.readyState === "complete"'))) await sleep(100);
  await chrome.fullSpeed(); console.log(JSON.stringify(await page.run(`import("./lstm-gpu.js").then((m) => m.probe(${process.argv[2]}))`)));
} finally { await chrome.close(); }
