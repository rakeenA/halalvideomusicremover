// One Chrome with the extension, one page, and plain questions about what a viewer would see and hear.
import { open, serve, sleep } from "./browser.mjs";
import { rig } from "./rig.mjs";
export { sleep };

export async function stage(roots = {}, { pretend = !!process.env.PRETEND, extension = "extension", allowed = false } = {}) {
  const web = await serve({ "/pages/": "test/pages", "/shorts/": "test/pages", "/media/": "test/browser/media", ...roots });
  const copy = rig(extension, { pretend, allowed });
  const chrome = await open({ extension: copy.folder, headless: !process.env.SHOW });
  const worker = () => chrome.attach((target) => target.type === "service_worker" && target.url.includes(chrome.extensionId), 240); // a busy computer takes its time
  const end = async () => {
    await chrome.close();
    web.close();
    copy.remove();
  };
  try {
    const background = await worker();
    for (let i = 0; i < 100 && !(await background.run("!!globalThis.chrome?.storage")); i++) await sleep(150); // it can answer before Chrome has set it up
    await background.run("chrome.storage.local.set({ agreed: true })"); // one test takes this back
  } catch (error) {
    await end(); // or it would stay open for ever
    throw error;
  }
  const errors = [], told = new Set();
  let tabs = 0;
  chrome.on((message) => {
    const { method, params } = message, thrown = method === "Runtime.exceptionThrown";
    if (!thrown && !(method === "Runtime.consoleAPICalled" && params.type === "error")) return;
    // Chrome tells the same story again to everyone who starts to listen.
    if (told.has(params.timestamp)) return;
    told.add(params.timestamp);
    const what = thrown ? (params.exceptionDetails.exception?.description ?? params.exceptionDetails.text) : params.args.map((arg) => arg.value ?? arg.description).join(" ");
    errors.push(`${new Date(params.timestamp).toISOString().slice(11, 23)} ${what}`);
  });
  const keep = setInterval(() => chrome.fullSpeed().catch(() => {}), 4000);
  let off;
  const sound = async () => (off ??= await chrome.attach((target) => target.url.endsWith("offscreen.html")));
  const until = async (what, test, time = 60000) => {
    const end = Date.now() + time;
    for (let value; ; await sleep(150)) {
      value = await test();
      if (value) return value;
      if (Date.now() > end) throw new Error(`waited ${time / 1000} s in vain for: ${what} (${JSON.stringify(await status())}) ${errors.join("; ")}`);
    }
  };
  const status = async () => (await sound()).run("tests.session?.status() ?? null");
  return {
    web, chrome, errors, until, status, sound, worker,
    async show(path, { ready = true } = {}) {
      // Every tab its own address, so that the right one gets clicked.
      if (path.startsWith("/")) path += `${path.includes("?") ? "&" : "?"}tab=${++tabs}`;
      const { targetId } = await chrome.send("Target.createTarget", { url: /^(http|about)/.test(path) ? path : web.url + path });
      const page = await chrome.attach((target) => target.targetId === targetId);
      page.id = targetId;
      if (!ready) return page;
      await until("the page", () => page.run('(location.href !== "about:blank" || ' + (path === "about:blank") + ') && document.readyState === "complete"'));
      return page;
    },
    async press(page) {
      await chrome.send("Target.activateTarget", { targetId: page.id }); // people click in the tab they see
      const answer = await chrome.press(page.id);
      await chrome.fullSpeed().catch(() => {});
      return answer;
    },
    /** A nervous double click: the second lands before the first has done anything. */
    async pressTwice(page) {
      await chrome.send("Target.activateTarget", { targetId: page.id });
      const all = await chrome.targets(), { url } = all.find((target) => target.targetId === page.id), tab = all.find((target) => target.type === "tab" && target.url === url);
      const click = () => chrome.send("Extensions.triggerAction", { id: chrome.extensionId, targetId: tab.targetId });
      await Promise.all([click(), click()]);
    },
    /** Sound really going out, in the mode we wait for. */
    async playing(mode) {
      const start = await until(`${mode ?? "any"} mode`, async () => { const now = await status(); return ["on", "preparing"].includes(now?.state) && now.mode && (!mode || now.mode === mode) && now; });
      const before = start.played;
      return until("sound", async () => { const now = await status(); return now?.played > before + 0.3 && now; });
    },
    /** What goes in and out for `seconds`, first channel, with the time each recording starts on the page's clock. */
    async listen(seconds) {
      const page = await sound();
      await page.run("tests.record()");
      await sleep(seconds * 1000);
      const { rate, at, sides } = await page.run(`(async () => {
        const tape = await tests.take(), context = tests.session.context, { contextTime, performanceTime } = context.getOutputTimestamp();
        const text = (blocks) => { const all = new Float32Array(blocks.length * 128); blocks.forEach((block, i) => all.set(block, i * 128)); const bytes = new Uint8Array(all.buffer); let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
        return { rate: context.sampleRate, at: performance.timeOrigin + performanceTime + (tape.time - contextTime) * 1000, sides: { in: text(tape.in), out: text(tape.out) } };
      })()`);
      const floats = (text) => { const bytes = Buffer.from(text, "base64"); return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)); };
      return { rate, at, in: floats(sides.in), out: floats(sides.out) };
    },
    async close() {
      clearInterval(keep);
      await end();
    },
  };
}
export const loud = (sound, from = 0, to = sound.length) => { let sum = 0; for (let i = from; i < to; i++) sum += sound[i] ** 2; return 10 * Math.log10(sum / (to - from) + 1e-12); };
/** Moments where sound begins after quiet, in seconds. */
export function beginnings(sound, rate, level = 0.03, quiet = 0.5) {
  const found = [];
  let since = Infinity;
  for (let i = 0; i < sound.length; i++) {
    if (Math.abs(sound[i]) > level) { if (since > quiet * rate) found.push(i / rate); since = 0; } else since++;
  }
  return found;
}
