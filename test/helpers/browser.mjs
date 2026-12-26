// A tiny Chrome driver over the debugging pipe: separate profile, our extension.
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

export async function open({ extension, args = [], headless = false }) {
  const profile = mkdtempSync(join(tmpdir(), "music-live-"));
  const child = spawn(CHROME, [
    `--user-data-dir=${profile}`, "--remote-debugging-pipe", "--enable-unsafe-extension-debugging",
    "--no-first-run", "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required",
    "--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
    "--disable-audio-output", // silent for the room, while a captured tab is still heard
    "--window-size=1000,760", ...(headless ? ["--headless=new"] : ["--window-position=-2400,100"]), ...args, "about:blank",
  ], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const waiting = new Map(), listeners = [];
  let id = 0, buffer = Buffer.alloc(0);
  child.stdio[4].on("data", (data) => {
    buffer = Buffer.concat([buffer, data]);
    for (let end; (end = buffer.indexOf(0)) >= 0; buffer = buffer.subarray(end + 1)) {
      const message = JSON.parse(buffer.subarray(0, end));
      if (message.id) {
        if (!waiting.has(message.id)) continue; // too late, we gave up on it
        const { yes, no, method } = waiting.get(message.id); waiting.delete(message.id);
        message.error ? no(new Error(`${method}: ${message.error.message}`)) : yes(message.result);
      } else listeners.forEach((listen) => listen(message));
    }
  });
  // Chrome leaves some questions open for ever: a hidden tab doesn't load its video, so its play() never answers. So each has a limit.
  const send = (method, params = {}, sessionId) => new Promise((yes, no) => {
    const mine = ++id, about = `${method} ${String(params.expression ?? "").slice(0, 200)}`;
    const limit = setTimeout(() => { waiting.delete(mine); no(new Error(`Chrome didn't answer in 3 minutes: ${about}`)); }, 180000);
    const done = (how) => (value) => { clearTimeout(limit); how(value); };
    waiting.set(mine, { yes: done(yes), no: done(no), method });
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  });
  child.stdio[3].on("error", () => {});
  child.once("exit", () => { for (const { no, method } of waiting.values()) no(new Error(`${method}: Chrome is gone`)); waiting.clear(); });
  const targets = async () => (await send("Target.getTargets", { filter: [{}] })).targetInfos;
  const attach = async (match, tries = 60) => {
    for (; tries--; await sleep(250)) {
      const target = (await targets()).find(match);
      if (!target) continue;
      const { sessionId } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
      await send("Runtime.enable", {}, sessionId);
      return {
        target,
        async run(expression) {
          const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
          if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
          return result.value;
        },
        send: (method, params) => send(method, params, sessionId),
      };
    }
    throw new Error("target not found");
  };
  const { id: extensionId } = await send("Extensions.loadUnpacked", { path: resolve(extension) });
  /** Press the extension's button on a tab, as a person would, and wait for the answer. */
  const press = async (targetId) => {
    const worker = await attach((t) => t.type === "service_worker" && t.url.includes(extensionId));
    await worker.run(`globalThis.outcome = null; 1`);
    const all = await targets(), page = all.find((t) => t.targetId === targetId);
    const tab = all.find((t) => t.type === "tab" && t.url === page.url);
    await send("Extensions.triggerAction", { id: extensionId, targetId: tab.targetId });
    for (let i = 0; i < 480; i++, await sleep(250)) if (await worker.run("globalThis.outcome !== null")) return worker.run("globalThis.outcome");
    throw new Error("the button did nothing");
  };
  /** With nobody at the PC, Windows runs background programs at a fifth of their speed; ask it not to, for this Chrome only. */
  const fullSpeed = async () => process.platform !== "win32" || !existsSync("spike/full_speed.py") ? "" : execFileSync("python", ["spike/full_speed.py", ...(await send("SystemInfo.getProcessInfo")).processInfo.map((p) => String(p.id))], { encoding: "utf8" }).trim();
  return {
    fullSpeed, press, extensionId, send, attach, targets, on: (f) => listeners.push(f), pid: child.pid,
    async close() {
      const gone = new Promise((done) => (child.exitCode !== null ? done() : child.once("exit", done)));
      send("Browser.close").catch(() => {});
      await Promise.race([gone, sleep(10000)]);
      child.kill();
      await Promise.race([gone, sleep(3000)]);
      for (const pipe of child.stdio) pipe?.destroy(); // Chrome's crash helper can keep them open, and then we would never end
      child.unref();
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
    },
  };
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Serves pages/ and media, with byte ranges so videos can seek. `?wait=2000` answers two seconds late, like a slow site. */
export function serve(roots) {
  const types = { html: "text/html", mp4: "video/mp4", wav: "audio/wav", vtt: "text/vtt", js: "text/javascript", webm: "video/webm" };
  const server = createServer(async (request, reply) => {
    await sleep(+new URL(request.url, "http://x").searchParams.get("wait"));
    const path = decodeURIComponent(new URL(request.url, "http://x").pathname);
    const root = Object.keys(roots).find((prefix) => path.startsWith(prefix));
    const file = root && join(roots[root], path.slice(root.length).replaceAll("..", ""));
    let size; try { size = statSync(file).size; } catch { return reply.writeHead(404).end(); }
    const type = types[file.split(".").pop()] ?? "application/octet-stream";
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? "");
    if (!range) return reply.writeHead(200, { "content-type": type, "content-length": size, "accept-ranges": "bytes" }), createReadStream(file).pipe(reply);
    const start = +range[1], end = range[2] ? +range[2] : size - 1;
    reply.writeHead(206, { "content-type": type, "content-length": end - start + 1, "content-range": `bytes ${start}-${end}/${size}`, "accept-ranges": "bytes" });
    createReadStream(file, { start, end }).pipe(reply);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}
