// What a viewer meets, in a real Chrome with the real models.
import { after, before, test as run } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beginnings, loud, sleep, stage } from "../helpers/stage.mjs";

let s, page, mode; // `mode` is what this computer can do: "clean", or "quick" when it is slow
before(async () => { s = await stage(); }, { timeout: 120000 });
after(() => s?.close());

const HELD = '[data-music-remover="picture"]';
const held = (page) => page.run(`(() => {
  const c = document.querySelector('${HELD}'), v = document.querySelector("video");
  if (!c || !v) return null;
  const a = c.getBoundingClientRect(), b = v.getBoundingClientRect();
  return { off: Math.max(...["left", "top", "width", "height"].map((side) => Math.abs(a[side] - b[side]))), width: c.width };
})()`);
// The tests must not be heard: a page only gets its voice while its tab is captured.
const hush = (muted) => page.run(`(() => { const all = (w) => { try { if (w.v) w.v.muted = ${muted}; for (let i = 0; i < w.frames.length; i++) all(w.frames[i]); } catch {} }; all(window); })()`);
const click = async () => {
  assert.deepEqual(await s.press(page), { ok: true });
  await hush(false);
};
const begin = async (path, wanted) => {
  page = await s.show(path);
  await page.run("if (window.v) { v.muted = true; v.play(); }");
  await click();
  return s.playing(wanted);
};
const off = async () => {
  await page.run('for (const video of document.querySelectorAll("video")) video.muted = true');
  await hush(true);
  if (await s.status()) await s.press(page);
  await s.until("off", async () => !(await s.status()));
};

/** The first few tests share a tab. The others get a clean start, whatever happened before them. */
const test = (name, options, act) => (act ? run(name, options, act) : run(name, options));
const fresh = (name, options, act) => run(name, options, async (t) => {
  if (await s.status().catch(() => null)) await (await s.sound()).run('tests.session.stop("you"); 1');
  await act(t);
});

test("one click: music goes, voices stay, picture and sound together", { timeout: 180000 }, async (t) => {
  await begin("/pages/video.html");
  await s.until("a decision", async () => { const now = await s.status(); return now.mode === "clean" || now.reason === "slow"; });
  const sums = async () => { const { late, played } = await s.status(); return { late, played }; }, start = await sums();
  // Too slow just now? The extension itself looks again after 45 seconds. Here we don't wait that long.
  for (let i = 0; i < 4 && (await s.status()).mode !== "clean"; i++) {
    await sleep(5000);
    await (await s.sound()).run("(async () => { const { session, engine } = tests; session.cleanest = await engine.timeAgain(); session.slow = !session.cleanest; session.decide(); })()");
  }
  mode = (await s.playing()).mode;
  const tried = await sums();
  t.diagnostic(`${mode} mode, delay ${(await s.status()).delay.toFixed(2)} s`);
  await s.until("the held picture", async () => (await held(page))?.width);
  await sleep(4500);
  // White flash and spoken word start together every two seconds.
  await page.run(`(() => {
    const small = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    window.flashes = [];
    let was = false;
    document.addEventListener("held-frame", ({ target }) => {
      small.drawImage(target, 0, 0, 1, 1);
      const white = small.getImageData(0, 0, 1, 1).data[0] > 150;
      if (white && !was) flashes.push(performance.timeOrigin + performance.now());
      was = white;
    }, true);
  })()`);
  const heard = await s.listen(12);
  t.diagnostic(`status: ${JSON.stringify(await s.status())}, picture: ${JSON.stringify(await page.run("({ flashes: flashes.length, paused: v.paused, at: v.currentTime, muted: v.muted })"))}, in ${loud(heard.in).toFixed(0)} dB, out ${loud(heard.out).toFixed(0)} dB, ${(heard.out.length / heard.rate).toFixed(1)} s heard`);
  if (!(await s.status()).measured) t.diagnostic("the capture lag could not be measured");
  const flashes = await page.run("flashes"), words = beginnings(heard.out, heard.rate, Math.max(0.02, heard.out.reduce((most, v) => Math.max(most, Math.abs(v)), 0) * 0.12)).map((at) => heard.at + at * 1000);
  const apart = flashes.map((flash) => words.map((word) => word - flash).sort((a, b) => Math.abs(a) - Math.abs(b))[0]).filter((d) => Math.abs(d) < 900).sort((a, b) => a - b);
  t.diagnostic(`sound after picture, ms: ${apart.map(Math.round).join(" ")}`);
  assert.ok(apart.length >= 3, `heard ${words.length} words and saw ${flashes.length} flashes`);
  assert.ok(Math.abs(apart[apart.length >> 1]) < 130, "picture and sound are apart");
  // Between words only the hiss is left to hear.
  const quietest = (sound) => {
    const step = heard.rate / 10, all = [];
    for (let i = heard.rate; i + step < sound.length; i += step) all.push(loud(sound, i, i + step));
    return all.sort((a, b) => a - b)[all.length >> 2];
  };
  t.diagnostic(`between words: ${quietest(heard.in).toFixed(0)} dB before, ${quietest(heard.out).toFixed(0)} dB after`);
  assert.ok(quietest(heard.out) < quietest(heard.in) - 10);
  assert.ok((await held(page)).off < 2, "the held picture is not where the video is");
  const now = await s.status();
  for (const [name, from, to] of [["starting", { late: 0, played: 0 }, start], ["our own extra looks", start, tried], ["after that", tried, now]]) t.diagnostic(`late while ${name}: ${(to.late - from.late).toFixed(2)} of ${(to.played - from.played).toFixed(0)} s`);
  t.diagnostic(`late: ${now.late.toFixed(2)} of ${now.played.toFixed(0)} s, slices ${JSON.stringify(now.work)}`);
  assert.ok(now.late < now.played * 0.02, `${now.late} s of ${now.played} s came late`);
});

test("pausing stands still, and playing goes on without losing anything", { timeout: 60000 }, async () => {
  // Asked of the whole page: when the delay changes, a new held picture takes the old one's place.
  await page.run(`window.seen = []; document.addEventListener("held-frame", () => seen.push(performance.now()), true); v.pause()`);
  await sleep(700);
  const count = await page.run("seen.length");
  await sleep(1200);
  assert.equal(await page.run("seen.length"), count, "the picture kept moving");
  if (mode === "clean") {
    const { played } = await s.status();
    await sleep(1500);
    assert.equal((await s.status()).played, played, "the sound went on");
  }
  await page.run("v.play()");
  await s.until("the picture to move again", async () => (await page.run("seen.length")) > count + 5, 6000);
  await s.playing();
});

test("a longer delay chosen during a pause doesn't stop the picture", { timeout: 60000 }, async () => {
  await page.run(`v.pause(); window.old = document.querySelector('${HELD}'); window.stale = 0; old.addEventListener("held-frame", () => stale++)`);
  await sleep(500);
  await (await s.sound()).run("tests.session.restart(); 1");
  await sleep(500);
  const count = await page.run("window.stale = 0, seen.length");
  await page.run("v.play()");
  await s.until("the picture to move again", async () => (await page.run("seen.length")) > count + 5, 6000);
  assert.deepEqual(await page.run(`[old.isConnected, stale]`), [false, 0], "the old picture should be gone, and a new one moving");
});

test("jumping drops what was on its way", { timeout: 60000 }, async () => {
  const before = await s.status();
  assert.ok(Math.abs(await page.run("window.was = v.currentTime, v.currentTime = (was + 15) % 38, v.currentTime - was")) > 5);
  if (mode === "clean") await s.until("a fresh start", async () => (await s.status()).round > before.round, 5000);
  await s.playing(mode);
  assert.ok(await held(page));
});

test("full screen, by the site's player and by the video alone", { timeout: 60000 }, async () => {
  const inPlace = () => s.until("the picture to lie over the video", async () => (await held(page))?.off < 2, 8000);
  for (const what of ["document.querySelector('.player')", "v"]) {
    await page.run(`${what}.requestFullscreen()`);
    await s.until("full screen", () => page.run("!!document.fullscreenElement && v.getBoundingClientRect().width > 700"), 8000);
    await inPlace();
    await page.run("document.exitFullscreen()");
    await s.until("the page again", () => page.run("!document.fullscreenElement && v.getBoundingClientRect().width === 640"), 8000);
    await inPlace();
  }
});

test("turning it off gives the page back as it was", { timeout: 30000 }, async () => {
  await off();
  assert.equal(await page.run('document.querySelectorAll("[data-music-remover]").length'), 0);
  assert.equal(await page.run("v.paused"), false);
});

fresh("a muted video beside it is left alone", { timeout: 90000 }, async () => {
  await begin("/pages/two.html", mode);
  await s.until("one held picture", () => page.run(`document.querySelectorAll('${HELD}').length === 1`));
  assert.ok(await page.run('v.nextSibling.dataset.musicRemover === "picture"'));
  await off();
});

fresh("short videos in a feed use quick mode", { timeout: 60000 }, async () => {
  const status = await begin("/shorts/clip.html", "quick");
  if (mode === "clean") assert.equal(status.reason, "feed");
  assert.ok(status.delay < 0.5);
  await off();
});

fresh("our own pause never leaves a video muted, and the viewer's mute stays", { timeout: 60000 }, async () => {
  page = await s.show("/pages/video.html");
  await page.run(readFileSync("extension/page/still.js", "utf8") + "; 1");
  // As Facebook does: whoever starts the video, it goes back to muted.
  await page.run("v.volume = 0.6; v.addEventListener('play', () => { if (window.strict) { v.muted = true; v.volume = 1; } }); v.play(); 1");
  const pauseAndPlay = async (between = async () => {}) => {
    await page.run("window.strict = true; musicRemover.still.pause(v); 1");
    await sleep(200);
    await between();
    await page.run("musicRemover.still.play(v); 1");
    await sleep(500);
    return page.run("[v.muted, v.volume, v.paused]");
  };
  assert.deepEqual(await pauseAndPlay(), [false, 0.6, false], "the site muted it");
  await page.run("document.addEventListener('keydown', () => { v.muted = true; }); 1");
  const key = async () => { for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: "m", code: "KeyM" }); };
  assert.equal((await pauseAndPlay(key))[0], true, "the viewer muted it during the pause");
  await page.run("window.strict = false; v.muted = false; v.volume = 0.6; 1");
  await pauseAndPlay();
  await page.run("v.muted = false; 1");
  await key();
  await sleep(300);
  assert.equal(await page.run("v.muted"), true, "the viewer muted it just after");
  assert.equal((await pauseAndPlay())[0], true, "it was muted before");
});

fresh("a site that mutes what it didn't start is still heard", { timeout: 90000 }, async (t) => {
  page = await s.show("/pages/video.html");
  await page.run("v.play().then(() => { window.pauses = 0; v.addEventListener('pause', () => pauses++); v.addEventListener('play', () => { v.muted = true; }); }); 1");
  await sleep(500);
  assert.deepEqual(await s.press(page), { ok: true });
  await s.playing(mode);
  await sleep(1000);
  t.diagnostic(`paused by us: ${await page.run("pauses")} times`);
  assert.deepEqual(await page.run("[v.muted, v.paused]"), [false, false]);
  await off();
});

fresh("a player from another site is cleaned in quick mode", { timeout: 60000 }, async () => {
  page = await s.show("/pages/inside.html");
  const inner = await s.chrome.attach((target) => target.type === "iframe" && target.url.includes("localhost"));
  await inner.run("v.muted = true; v.play()");
  await click();
  await inner.run("v.muted = false");
  const status = await s.playing("quick");
  if (mode === "clean") assert.equal(status.reason, "loose");
  await inner.run("v.muted = true");
  await off();
});

fresh("only the player's site is asked for, not an advert's", { timeout: 60000 }, async () => {
  page = await s.show("/pages/inside.html?advert");
  await click();
  await s.until("the sign", () => page.run(`!!document.querySelector('[data-music-remover="sign"]')?.shadowRoot`));
  await page.run(`document.querySelector('[data-music-remover="sign"]').shadowRoot.querySelector(".allow").click()`);
  const question = await s.chrome.attach((target) => target.type === "page" && target.url.includes("pages/allow.html"));
  await s.until("the question", () => question.run('document.readyState === "complete" && !!document.querySelector("#yes").onclick'));
  assert.deepEqual(await question.run('[document.querySelector("#site").textContent, document.querySelector("#yes").disabled]'), ["localhost", false]);
  // Chrome itself: does the manifest allow this question? It waits for an answer, or refuses at once.
  const ask = (site) => question.run(`Promise.race([chrome.permissions.request({ origins: ["${site}/*"] }).then(() => "answered", () => "refused"), new Promise((done) => setTimeout(done, 1500, "asking"))])`);
  assert.equal(await ask("ftp://example.com"), "refused");
  assert.notEqual(await ask("https://example.com"), "refused");
  await question.run('window.close = () => {}; chrome.permissions.request = async (wanted) => (window.asked = wanted.origins, false); document.querySelector("#yes").click(); 1');
  assert.deepEqual(await question.run("asked"), [`${s.web.url.replace("127.0.0.1", "localhost")}/*`]);
  await s.chrome.send("Target.closeTarget", { targetId: question.target.targetId });
  await off();
});

fresh("a player in a frame of the same site is held too", { timeout: 60000 }, async () => {
  page = await s.show("/pages/inside.html?same");
  await s.until("the frame", () => page.run("f.contentWindow.v?.readyState > 2"));
  await page.run("f.contentWindow.v.muted = true; f.contentWindow.v.play(); 1");
  await click();
  await s.playing(mode);
  await s.until("the held picture", () => page.run(`!!f.contentDocument.querySelector('${HELD}')`));
  await off();
});

fresh("a video inside a closed-off part of the page is found", { timeout: 60000 }, async () => {
  await begin("/pages/hidden.html", mode);
  await s.until("the held picture", () => page.run('v.nextSibling?.dataset?.musicRemover === "picture"'));
  await off();
});

fresh("before the viewer has agreed, a click only opens the page that asks", { timeout: 90000 }, async (t) => {
  t.after(() => s.worker().then((worker) => worker.run("chrome.storage.local.set({ agreed: true })")));
  const worker = await s.worker(), asking = async () => (await s.chrome.targets()).filter((target) => target.type === "page" && target.url.endsWith("welcome.html"));
  await worker.run('chrome.storage.local.remove("agreed")');
  for (const { targetId } of await asking()) await s.chrome.send("Target.closeTarget", { targetId });
  page = await s.show("/pages/video.html");
  await page.run("v.muted = true; v.play(); 1");
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await s.press(page), { ok: true });
    await sleep(1500);
    assert.equal((await asking()).length, 1, "one page asks");
    assert.equal(await s.status(), null, "it started");
    // Its scripts would live where the page can't see them, so look there. The click itself allows us that.
    const { id } = await worker.run(`chrome.tabs.query({}).then((tabs) => tabs.find((tab) => tab.url?.includes("${await page.run("location.search")}")))`);
    assert.deepEqual(await worker.run(`chrome.scripting.executeScript({ target: { tabId: ${id} }, func: () => [!!globalThis.musicRemover, document.querySelectorAll("[data-music-remover]").length] }).then(([{ result }]) => result)`), [false, 0], "the page was touched");
    t.diagnostic(`the video's tab: ${await page.run("JSON.stringify({ hidden: document.hidden, paused: v.paused })")}`);
    assert.deepEqual(await worker.run('chrome.tabCapture.getCapturedTabs().then((tabs) => tabs.filter((tab) => tab.status !== "stopped"))'), []);
  }
  const [{ targetId }] = await asking(), question = await s.chrome.attach((target) => target.targetId === targetId);
  assert.match(await question.run("document.body.innerText"), /uses the sound of that tab[\s\S]*Nothing you watch is saved or sent[\s\S]*I agree, turn it on/);
  await question.run('document.querySelector("#agree").click()');
  await s.until("the next step", () => question.run('document.querySelector("#ask").hidden && !document.querySelector("#ready").hidden'));
  assert.equal(await s.status(), null, "agreeing alone starts nothing");
  await s.chrome.send("Target.closeTarget", { targetId });
  await click();
  await s.playing();
  assert.equal((await asking()).length, 0, "it asked again");
  await off();
});

fresh("the timing tone plays once, and the next page uses what it found", { timeout: 90000 }, async (t) => {
  await begin("/pages/video.html");
  const measured = await s.until("the measured delay", async () => { const now = await s.status(); return now.measured && now; }, 20000).catch(async (error) => {
    throw new Error(`${error.message} ${await (await s.sound()).run("JSON.stringify({ blip: tests.session.blip, again: tests.session.triedAgain })")}`);
  });
  await page.run('location.href = "/pages/two.html"');
  await s.until("the next page", () => page.run('document.readyState === "complete" && !!window.silent').catch(() => false));
  await (await s.sound()).run('window.asked = 0; tests.session.pages.get(0).port.onMessage.addListener((message) => { if (message.listen || message.blip) window.asked++; }); 1');
  await page.run("silent.muted = false; silent.play(); 1");
  await sleep(5000);
  assert.equal(await (await s.sound()).run("window.asked"), 0, "it played again");
  t.diagnostic(`${Math.round(measured.lag * 1000)} ms`);
  assert.ok(Math.abs((await s.status()).lag - measured.lag) < 0.03);
  await off();
});

fresh("moving to another page never lets the music through", { timeout: 90000 }, async (t) => {
  await begin("/pages/video.html?file=hum.webm", mode);
  await sleep(3500);
  const listening = s.listen(9);
  await sleep(1500);
  await page.run('location.href = "/pages/two.html"');
  await s.until("the next page", () => page.run('document.readyState === "complete" && !!window.silent').catch(() => false));
  await page.run("silent.muted = false; silent.play(); 1");
  const heard = await listening;
  t.diagnostic(`in ${loud(heard.in).toFixed(0)} dB, out ${loud(heard.out).toFixed(0)} dB`);
  assert.ok(loud(heard.out) < loud(heard.in) - 15);
  assert.equal((await s.status()).state, "on");
  await off();
});

fresh("a locked video is refused, and nothing is heard", { timeout: 60000 }, async () => {
  await begin("/pages/video.html");
  await page.run('v.dispatchEvent(new Event("encrypted"))'); // any page can make that up
  await sleep(1000);
  assert.notEqual((await s.status()).state, "locked");
  await page.run(`(async () => {
    const access = await navigator.requestMediaKeySystemAccess("org.w3.clearkey", [{ initDataTypes: ["keyids"], videoCapabilities: [{ contentType: 'video/webm; codecs="vp8"' }] }]);
    await v.setMediaKeys(await access.createMediaKeys());
  })()`);
  await s.until("refusal", async () => (await s.status()).state === "locked", 8000);
  assert.equal(await (await s.sound()).run("tests.session.stream.getAudioTracks()[0].readyState"), "live", "the tab's own sound came back");
  // The next video, in the same place, isn't locked. Chrome lets a lock go only once its video is unloaded.
  await page.run(`(async () => {
    const { src } = v;
    v.removeAttribute("src");
    v.load();
    await v.setMediaKeys(null);
    v.src = src;
    v.play();
  })()`);
  await s.playing();
  await off();
});

fresh("a second player that can't be seen is heard while the first is paused", { timeout: 90000 }, async (t) => {
  if (mode !== "clean") return t.skip("only the cleanest mode stands still");
  const old = new Set((await s.chrome.targets()).map((target) => target.targetId)); // earlier tests left tabs with such a player open
  page = await s.show("/pages/inside.html?beside");
  const inner = await s.chrome.attach((target) => target.type === "iframe" && target.url.includes("//localhost") && !old.has(target.targetId));
  await page.run("v.muted = true; v.play(); 1");
  await click();
  await s.playing("clean");
  await page.run("v.pause()");
  await s.until("a rest", async () => (await s.status()).resting);
  await inner.run("v.play()");
  await s.playing("quick");
  assert.equal((await s.status()).reason, "loose");
  await inner.run("v.muted = true; v.pause()");
  await page.run("v.play(); 1");
  await s.playing("clean");
  await off();
});

fresh("a site that throws its page away gets the sign back", { timeout: 60000 }, async () => {
  await begin("/pages/video.html");
  await page.run(`window.old = document.querySelector('[data-music-remover="sign"]'); document.body.replaceWith(document.body.cloneNode(true)); 1`);
  await page.run(`for (const one of document.querySelectorAll('[data-music-remover="sign"]')) one.remove()`);
  await s.until("the sign", () => page.run(`document.querySelector('[data-music-remover="sign"]') === old && old.matches(":popover-open")`), 5000);
  // And no style of the page can hide it.
  await page.run(`document.head.append(Object.assign(document.createElement("style"), { textContent: "div { opacity: 0 !important; left: 300px !important; visibility: hidden !important; display: none !important }" })); 1`);
  assert.equal(await page.run(`old.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && old.getBoundingClientRect().left < 200`), true);
  // A click on a sign that a script has made invisible was meant for something else.
  await page.run(`old.style.setProperty("opacity", "0", "important"); old.shadowRoot.querySelector(".off").click(); 1`);
  await sleep(1500);
  assert.notEqual(await s.status(), null, "a stolen click turned it off");
  assert.equal(await page.run("getComputedStyle(old).opacity"), "1");
  await off();
});

fresh("if the engine breaks, the tab stays silent", { timeout: 60000 }, async () => {
  await begin("/pages/video.html");
  await (await s.sound()).run("tests.breakEngine()");
  await s.until("failure", async () => (await s.status()).state === "failed", 8000);
  assert.equal(await (await s.sound()).run("tests.session.stream.getAudioTracks()[0].readyState"), "live", "the tab's own sound came back");
  s.errors.length = 0;
  await off();
});

fresh("when sound goes missing the sign says so, and in the end it asks what to do", { timeout: 90000 }, async () => {
  await begin("/pages/video.html");
  await s.until("a settled mode", async () => (await s.status()).state === "on");
  const sound = await s.sound(), text = () => page.run(`document.querySelector('[data-music-remover="sign"]').shadowRoot.querySelector(".name").textContent`);
  const press = (name) => page.run(`document.querySelector('[data-music-remover="sign"]').shadowRoot.querySelector("${name}").click(); 1`);
  const shown = (name) => page.run(`document.querySelector('[data-music-remover="sign"]').shadowRoot.querySelector("${name}").getBoundingClientRect().width > 0`);
  // From here on we say what is lost, not this computer.
  const lose = (share) => sound.run(`tests.session.count = () => {}; tests.session.notice(${share}); tests.session.notice(${share}); 1`);
  await lose(1);
  await s.until("the truth", async () => (await text()) === "Your computer is busy, catching up", 5000);
  assert.equal(await shown(".wait"), false, "it asks too soon");
  // The longest sign has to fit a phone's width.
  await page.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 1, mobile: false });
  await sleep(1000);
  const [from, to] = await page.run(`(() => { const box = (name) => document.querySelector('[data-music-remover="sign"]').shadowRoot.querySelector(name).getBoundingClientRect(); return [box(".pill").left, Math.max(box(".pill").right, box(".off").right)]; })()`);
  assert.ok(from >= 0 && to <= 360, `the sign runs from ${from} to ${to}`);
  await page.send("Emulation.clearDeviceMetricsOverride");
  await sound.run("tests.session.busySince -= 20000; 1");
  await lose(1);
  await s.until("the question", async () => (await text()) === "Your computer is too busy" && (await shown(".wait")) && (await shown(".leave")), 5000);
  assert.equal((await s.status()).state, "on", "it gave up by itself");
  await press(".wait");
  await s.until("waiting", async () => (await text()) === "Your computer is busy, catching up", 5000);
  await lose(1);
  assert.equal((await s.status()).busy, "now", "it asks again and again");
  await lose(0);
  await s.until("all is well", async () => (await text()) === "Music removed", 5000);
  await lose(1);
  await sound.run("tests.session.busySince -= 20000; 1");
  await lose(1);
  await s.until("the question again", () => shown(".leave"), 5000);
  await press(".leave");
  await s.until("off", async () => !(await s.status()));
  await page.run("v.muted = true; 1");
});

fresh("the tone is measured whichever is told first, and tried only once more if it isn't heard", { timeout: 60000 }, async () => {
  await begin("/pages/video.html");
  const measured = (order) => s.sound().then((sound) => sound.run(`(() => { const { session } = tests; session.base = undefined; session.latency = 0; session.blip = {}; for (const told of ${JSON.stringify(order)}) session.measure(told); return session.base === undefined ? null : Math.round(session.lag * 1000); })()`));
  assert.equal(await measured([{ heard: 5070 }, { played: 5000 }]), 70);
  assert.equal(await measured([{ played: 5000 }, { heard: 5070 }]), 70);
  assert.equal(await measured([{ played: 5000 }]), null);
  await off();
});

fresh("a busy start doesn't keep the cleanest mode away for good", { timeout: 90000 }, async (t) => {
  if (mode !== "clean") return t.skip("this computer is too busy for the cleanest mode");
  await begin("/pages/video.html", "clean");
  // As if both models had been slow at the start, and the first time to look again has come.
  const again = await (await s.sound()).run(`(async () => {
    const { session, engine } = tests;
    Object.assign(engine, { hop: 0.02, light: true });
    session.cleanest = null; session.slow = true; session.decide();
    const before = session.mode;
    session.cleanest = await engine.timeAgain(); session.slow = !session.cleanest; session.decide();
    return [before, session.mode, engine.hop < 0.0058];
  })()`);
  // Which of the two small models it ends with depends on how busy this computer is just then.
  assert.deepEqual(again, ["quick", "clean", true]);
  await off();
});

fresh("trying again after a failure keeps hold of the tab all the while", { timeout: 60000 }, async () => {
  await begin("/pages/video.html");
  const sound = await s.sound();
  await sound.run("window.track = tests.session.stream.getAudioTracks()[0]; tests.breakEngine()");
  await s.until("failure", async () => (await s.status()).state === "failed", 8000);
  await sound.run("tests.session.again(); 1");
  await s.playing();
  assert.equal(await sound.run("track.readyState === 'live' && track === tests.session.stream.getAudioTracks()[0]"), true);
  s.errors.length = 0;
  await off();
});

fresh("a second click while it is starting turns it off again, completely", { timeout: 60000 }, async () => {
  page = await s.show("/pages/video.html");
  await page.run("v.muted = true; v.play(); 1");
  await Promise.all([s.press(page), sleep(30).then(() => s.press(page))]);
  await sleep(1500);
  if (await s.status()) await off();
  assert.equal(await page.run("v.paused"), false, "the video was left paused");
  await click(); // refused by Chrome if anything still held the tab
  await s.playing();
  await off();
});

fresh("two clicks at the very same moment leave it off, without an error", { timeout: 60000 }, async () => {
  page = await s.show("/pages/video.html");
  await page.run("v.muted = true; v.play(); 1");
  const before = s.errors.length, windows = async () => (await s.chrome.targets()).filter((target) => target.url.includes("sorry.html")).length;
  await s.pressTwice(page);
  await sleep(3000);
  assert.deepEqual(s.errors.slice(before), []);
  assert.equal(await windows(), 0, "it says it failed");
  const open = (await s.chrome.targets()).some((target) => target.url.endsWith("offscreen.html"));
  assert.equal(open ? await s.status() : null, null, "it is on");
  assert.equal(await page.run("v.paused"), false, "the video was left paused");
  await click();
  await s.playing();
  await off();
});

fresh("a click before the page is there says so, and the next one works", { timeout: 60000 }, async () => {
  page = await s.show("/pages/video.html?wait=6000", { ready: false });
  const before = s.errors.length;
  await s.press(page);
  const window = await s.chrome.attach((target) => target.type === "page" && target.url.includes("sorry.html"));
  await s.until("its text", () => window.run('document.querySelector("#why")?.textContent'));
  assert.equal(await window.run('document.querySelector("h1").textContent'), "The page is still loading");
  assert.equal(await window.run('document.querySelector("#detail").textContent'), "");
  await window.run('document.querySelector("#ok").click()').catch(() => {}); // it closes while we ask
  s.errors.length = before; // Chrome's refusal, as expected
  await s.until("the page", () => page.run("window.v?.readyState > 2").catch(() => false));
  await page.run("v.muted = true; v.play(); 1");
  await click();
  await s.playing();
  await off();
});

fresh("a new address in the same page changes nothing", { timeout: 60000 }, async () => {
  await begin("/pages/video.html"); // in whatever mode the computer manages just now
  await s.until("a settled mode", async () => (await s.status()).state === "on");
  await sleep(1000);
  const before = await s.status();
  await page.run('history.pushState({}, "", "?another"); history.replaceState({}, "", "?third"); location.hash = "part"');
  await sleep(2000);
  const now = await s.status();
  if (now.mode === before.mode && now.delay === before.delay) assert.equal(now.round, before.round, "it started over"); // a busy computer may have changed gear
  await off();
});

fresh("moving to a second tab leaves the first one paused and muted", { timeout: 90000 }, async (t) => {
  const worker = await s.worker();
  const muted = () => worker.run('chrome.tabs.query({}).then((tabs) => tabs.filter((tab) => tab.mutedInfo.muted && tab.mutedInfo.reason === "extension").map((tab) => tab.id))');
  t.diagnostic(`muted before: ${JSON.stringify(await worker.run('chrome.storage.session.get("muted")'))}`);
  const before = await muted();
  await begin("/pages/video.html");
  const first = page;
  await begin("/pages/video.html?second");
  await s.until("the first tab to be quiet", () => first.run("v.paused"));
  assert.equal((await muted()).length, before.length + 1);
  assert.match(await first.run(`document.querySelector('[data-music-remover="sign"]').shadowRoot.textContent`), /Cleaning moved to another tab/);
  await off();
  page = first;
  await page.run("v.muted = true; v.play(); 1");
  await click();
  await s.playing();
  await s.until("its video to go on", () => page.run("!v.paused"));
  await off();
  // While a tab is captured Chrome calls it muted, whoever did it. Now it has to be free again.
  await s.until("its sound to be allowed again", async () => (await muted()).length === before.length, 8000);
});

fresh("two quick clicks in a second tab never bring the first one's music back", { timeout: 90000 }, async () => {
  const worker = await s.worker();
  await begin("/pages/video.html");
  const first = page, id = (await s.status()).tabId;
  page = await s.show("/pages/video.html?second");
  await s.pressTwice(page);
  await sleep(3000);
  const now = await s.status(), { muted } = await worker.run(`chrome.tabs.get(${id}).then((tab) => ({ muted: tab.mutedInfo.muted }))`);
  assert.ok(now?.tabId === id || (muted && (await first.run("v.paused"))), "the first tab plays its own sound");
  if (now) await (await s.sound()).run('tests.session.stop("you"); 1');
  await first.run("v.pause()");
});

test("nothing went wrong unseen", () => assert.deepEqual(s.errors, []));

test("where the viewer allowed the player's site, its picture is held as well", { timeout: 180000 }, async () => {
  await s.close();
  s = await stage({}, { allowed: true });
  page = await s.show("/pages/inside.html?advert");
  const inner = await s.chrome.attach((target) => target.type === "iframe" && target.url.includes("//localhost"));
  await inner.run("v.muted = true; v.play()");
  await click();
  await inner.run("v.muted = false");
  const status = await s.until("a decision", async () => { const now = await s.status(); return now?.state === "on" && now.reason !== "loose" && (now.mode === "clean" || now.reason === "slow") && now; }, 90000);
  await s.playing(status.mode);
  await s.until("the held picture", () => inner.run(`!!document.querySelector('${HELD}')`));
  await inner.run("v.muted = true");
  await off();
  assert.deepEqual(s.errors, []);
});
