// The same page without the extension doing anything: does the video play on by itself?   node test/control.mjs <url> <seconds>
import { open, sleep } from "./helpers/browser.mjs";
const chrome = await open({ extension: "extension", headless: true });
try {
  const { targetId } = await chrome.send("Target.createTarget", { url: process.argv[2] }), page = await chrome.attach((t) => t.targetId === targetId);
  await sleep(4000);
  for (let i = 0; i < +process.argv[3]; i += 4) {
    console.log(i, JSON.stringify(await page.run('(() => { const v = document.querySelector("video"); if (!v) return null; v.muted = true; if (v.paused && !window.once) { window.once = true; v.play().catch(() => {}); } return [v.paused, +v.currentTime.toFixed(1), document.querySelector(".ytp-error")?.innerText?.slice(0, 60) ?? ""]; })()').catch(String)));
    await sleep(4000);
  }
} finally { await chrome.close(); }
