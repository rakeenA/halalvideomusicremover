// What a viewer meets, in a real Chrome with the real models.
import { after, before, test as run } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { early } from "../../extension/sound/plan.js";
import { HOP } from "../../extension/sound/speech.js";
import { beginnings, loud, sleep, stage } from "../helpers/stage.mjs";

let s, page, mode; // `mode` is what this computer can do: "clean", or "quick" when it is slow
before(async () => { s = await stage(); }, { timeout: 60000 });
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
  mode = (await s.playing()).mode;
  t.diagnostic(`${mode} mode, delay ${(await s.status()).delay.toFixed(2)} s`);
  await s.until("the held picture", async () => (await held(page))?.width);
  await sleep(4500);
  // White flash and spoken word start together every two seconds.
  await page.run(`(() => {
    const c = document.querySelector('${HELD}'), small = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    window.flashes = [];
    let was = false;
    c.addEventListener("held-frame", () => {
      small.drawImage(c, 0, 0, 1, 1);
      const white = small.getImageData(0, 0, 1, 1).data[0] > 150;
      if (white && !was) flashes.push(performance.timeOrigin + performance.now());
      was = white;
    });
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
  t.diagnostic(`late: ${now.late.toFixed(2)} of ${now.played.toFixed(0)} s, slices ${JSON.stringify(now.work)}`);
  assert.ok(now.late < now.played * 0.02, `${now.late} s of ${now.played} s came late`);
});

test("pausing stands still, and playing goes on without losing anything", { timeout: 60000 }, async () => {
  await page.run(`window.seen = []; document.querySelector('${HELD}').addEventListener("held-frame", () => seen.push(performance.now())); v.pause()`);
  await sleep(700);
  const count = await page.run("seen.length");
  await sleep(1200);
  assert.equal(await page.run("seen.length"), count, "the picture kept moving");
  if (mode === "clean") assert.equal(await (await s.sound()).run("tests.session.context.state"), "suspended");
  await page.run("v.play()");
  await s.until("the picture to move again", async () => (await page.run("seen.length")) > count + 5, 6000);
  assert.equal(await (await s.sound()).run("tests.session.context.state"), "running");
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

for (const kind of ["webm", "mp4"]) {
  fresh(`a streaming player (${kind}) is cleaned ahead of time, with nothing running late`, { timeout: 120000 }, async (t) => {
    page = await s.show("about:blank");
    // What the extension does itself where the viewer allowed it.
    await page.send("Page.enable");
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source: readFileSync("extension/page/tap.js", "utf8") });
    await page.run(`location.href = "${s.web.url}/pages/stream.html?sound=${kind}"`);
    await s.until("the player", () => page.run("window.v?.readyState > 2").catch(() => false));
    await page.run("v.muted = true; v.play(); 1");
    await click();
    await s.until("a decision", async () => { const now = await s.status(); return now?.state === "on" && now.speed; }, 90000);
    const { speed } = await s.status();
    t.diagnostic(`one second and a half of sound takes ${(speed.window + speed.hop * 128).toFixed(2)} s`);
    if (!early(speed.window, speed.hop, HOP * 128)) return await off(), t.skip(`this computer is too busy: ${JSON.stringify(speed)}`);
    await s.playing("early");
    await s.until("early sound", async () => (await s.status()).early > 3);
    assert.equal(await page.run(`document.querySelectorAll('${HELD}').length`), 0, "no picture has to wait");
    const before = await s.status(), heard = await s.listen(8), after = await s.status();
    t.diagnostic(`early for ${(after.early - before.early).toFixed(1)} of ${(after.played - before.played).toFixed(1)} s, in ${loud(heard.in).toFixed(0)} dB, out ${loud(heard.out).toFixed(0)} dB`);
    assert.ok(after.early - before.early > (after.played - before.played) * 0.9);
    // Where are the words in what comes out, and where is the video? They belong at even seconds.
    const [media, at] = await page.run("[v.currentTime, performance.timeOrigin + performance.now()]");
    const apart = beginnings(heard.out, heard.rate, heard.out.reduce((most, v) => Math.max(most, Math.abs(v)), 0) * 0.3).filter((word) => word > 0.7).map((word) => { // the recording may begin inside a word
      const place = media + (heard.at + word * 1000 - at) / 1000, d = ((place % 2) + 2) % 2; return Math.round((d > 1 ? d - 2 : d) * 1000); });
    t.diagnostic(`words after their moment in the video, ms: ${apart.join(" ")}`);
    assert.ok(apart.length >= 2 && apart.every((d) => Math.abs(d) < 90));
    await page.run("v.currentTime = 30");
    await s.until("sound after a jump", async () => (await s.status()).early > after.early + 1, 15000);
    await off();
  });
}

fresh("a locked video is refused, and nothing is heard", { timeout: 60000 }, async () => {
  await begin("/pages/video.html");
  await page.run('v.dispatchEvent(new Event("encrypted"))');
  await s.until("refusal", async () => (await s.status()).state === "locked", 8000);
  assert.equal(await (await s.sound()).run("tests.session.stream.getAudioTracks()[0].readyState"), "live", "the tab's own sound came back");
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
  const worker = await s.chrome.attach((target) => target.type === "service_worker" && target.url.includes(s.chrome.extensionId));
  const muted = () => worker.run('chrome.tabs.query({}).then((tabs) => tabs.filter((tab) => tab.mutedInfo.muted && tab.mutedInfo.reason === "extension").map((tab) => tab.id))');
  t.diagnostic(`muted before: ${JSON.stringify(await worker.run('chrome.storage.session.get("muted")'))}`);
  const before = await muted();
  await begin("/pages/video.html");
  const first = page;
  await begin("/pages/video.html?second");
  await s.until("the first tab to be quiet", () => first.run("v.paused"));
  assert.equal((await muted()).length, before.length + 1);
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

test("nothing went wrong unseen", () => assert.deepEqual(s.errors, []));
