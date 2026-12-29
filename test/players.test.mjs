// What players on real sites do: adverts, short videos one after another, loading, jumping, other speeds, another screen.
// Told as the viewer would tell it, like life.test.mjs. The stand-in's video is taught a few more habits here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Element, life, Media } from "./helpers/fake-sound.mjs";

const VOICE = 0.3, RATE = 44100;
const near = (got, wanted, what) => assert.ok(Math.abs(got - wanted) < wanted * 0.15, `${what}: ${got.toFixed(3)} instead of ${wanted.toFixed(3)}`);
function cleaned(world, from, to) {
  const heard = world.heard(from, to);
  near(heard.voice, VOICE, "loudness of the voice");
  assert.ok(heard.silent < 0.05, `${Math.round(heard.silent * 100)}% of it was silent`);
}
const noMusic = (world, from) => { const { music } = world.heard(from); assert.ok(music < 0.01, `music came through (${music.toFixed(3)})`); };
function together(world, tab, from, to, limit = 0.08) {
  const apart = world.apart(tab, from, to);
  assert.ok(apart, "nothing to be seen and heard at the same time");
  assert.ok(Math.abs(apart.middle) < limit, `picture and sound are ${apart.middle.toFixed(2)} s apart`);
}
const honest = (world, tab, from) => { const time = world.falsePromise(tab, from); assert.ok(time < 15, `silent for ${time.toFixed(0)} s under a sign that says "Music removed"`); };
/** The end of the story: a cleaned voice, the picture with it, and never any music. */
function well(world, tab, since, limit) {
  cleaned(world, world.now - 6);
  together(world, tab, world.now - 6, world.now, limit);
  noMusic(world, since);
  honest(world, tab, since);
  assert.match(tab.sign ?? "", /music removed/i);
  assert.deepEqual(world.errors, []);
}

// ---- a video with more habits: it loads, loops, and plays at other speeds ----
const place = Object.getOwnPropertyDescriptor(Media.prototype, "currentTime");
function habits(video) {
  const { state, page } = video, { clock } = page;
  let speed = 1, stuck = false;
  const mark = () => Object.assign(state, { at: video.currentTime, since: clock.awake });
  Object.defineProperties(video, {
    currentTime: { configurable: true, get: () => Math.min(video.duration, state.at + (state.playing && !stuck ? ((clock.awake - state.since) / 1000) * speed : 0)), set: (at) => place.set.call(video, at) },
    playbackRate: { configurable: true, get: () => speed, set: (value) => { mark(); speed = value; video.soon("ratechange"); } },
  });
  const hold = (on, ready = 2) => { mark(); stuck = on; video.readyState = on ? ready : 4; };
  return Object.assign(video, {
    sound: () => (stuck ? null : Media.prototype.sound.call(video)),
    frame() {
      if (stuck) return;
      if (state.playing && video.loop && video.currentTime >= video.duration) return void (video.currentTime = 0);
      Media.prototype.frame.call(video);
    },
    /** It has played all there is, and waits for more. */
    async loads(world, seconds) {
      hold(true);
      video.soon("waiting");
      await world.wait(seconds);
      hold(false);
      video.soon("playing");
    },
    /** A jump to a part that isn't there yet. */
    async jumpsAndLoads(world, at, seconds) {
      hold(true, 1);
      state.at = at;
      video.seeking = true;
      video.soon("seeking", "waiting");
      await world.wait(seconds);
      hold(false);
      video.seeking = false;
      video.soon("seeked", "playing");
    },
    /** Another film in the same player. `eager`: the site says "play" at once, and it starts when enough has come in. */
    async swaps(world, more, seconds, eager) {
      hold(true, 0);
      Object.assign(state, { at: 0, playing: eager });
      video.ended = false;
      Object.assign(video, more, { currentSrc: more.src });
      video.soon("emptied", ...(eager ? ["play"] : []));
      await world.wait(seconds);
      hold(false);
      if (eager) return video.soon("loadeddata", "playing");
      video.soon("loadeddata");
      await video.play();
    },
  });
}
async function cleaning(world, more, url) {
  const tab = world.tab(url), video = habits(tab.video(more));
  await video.play();
  await world.wait(1);
  world.click(tab);
  await world.wait(11);
  assert.deepEqual(world.errors, []);
  assert.match(tab.sign ?? "", /music removed/i, "cleaning didn't start");
  return { tab, video, since: world.now };
}
/** The film played up to second `left`. Heard all of it? The longest piece, in seconds, that was not. */
function skipped(world, from, to, left = 0) {
  const heard = world.between(from, to).filter((one) => one.voice > 0.2).map((one) => one.media).sort((a, b) => a - b);
  return Math.max(0, ...[...heard.slice(1), Math.max(left, heard.at(-1) ?? 0)].map((media, i) => media - heard[i]));
}

// ---- the site mutes its own video ----
test("the site mutes its video for 5 s and unmutes it: cleaned again, and together", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  video.muted = true;
  await world.wait(5);
  assert.match(tab.sign, /muted/i);
  video.muted = false;
  await world.wait(12);
  well(world, tab, since);
}));
test("the site mutes its video for 0.3 s: what was said just before isn't lost", { todo: "known, not fixed yet: 2.5 seconds of speech are lost" }, () => life(async (world) => {
  const { video } = await cleaning(world), from = world.now, left = video.currentTime;
  video.muted = true;
  await world.wait(0.3);
  video.muted = false;
  await world.wait(8);
  const lost = skipped(world, from - 1, world.now, left);
  assert.ok(lost < 1, `${lost.toFixed(1)} s of the film around second ${left.toFixed(0)} were never heard`);
}));

// ---- adverts, and the next film ----
for (const [what, eager] of [["starts as soon as it has loaded", true], ["is only told to play once it has loaded", false]]) {
  test(`an advert in the same player, then the film again; each ${what}`, () => life(async (world) => {
    const { tab, video, since } = await cleaning(world);
    const left = video.currentTime, at = world.now;
    await video.swaps(world, { src: "advert", tone: "other", duration: 12 }, 1.5, eager);
    await world.wait(9);
    const heard = world.heard(world.now - 3);
    assert.ok(heard.other > 0.2, "the advert can't be heard");
    await video.swaps(world, { src: "one", tone: "voice", duration: 3000 }, 1.5, eager);
    await world.wait(14);
    well(world, tab, since);
    const lost = skipped(world, at - 1, at + 9, left);
    assert.ok(lost < 0.4, `${lost.toFixed(1)} s of the film just before the advert were never heard`);
    together(world, tab, at + 0.2, at + 9, 0.3);
  }));
}
test("an advert in a player of its own, over the film, then the film again", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  video.pause();
  const advert = habits(tab.video({ src: "advert", tone: "other", duration: 8 }));
  await advert.play();
  await world.wait(7.5);
  assert.ok(world.heard(world.now - 2).other > 0.2, "the advert can't be heard");
  await world.wait(1);
  advert.remove();
  await video.play();
  await world.wait(16);
  well(world, tab, since);
}));
test("two adverts in the middle of a film: it goes on in the cleanest mode, without another wait later", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world), note = () => tab.signHost.shadow.querySelector(".note").textContent;
  for (const src of ["advert 1", "advert 2"]) {
    await video.swaps(world, { src, tone: "other", duration: 15 }, 0.3, true);
    await world.wait(14);
  }
  await video.swaps(world, { src: "one", tone: "voice", duration: 3000 }, 0.3, true);
  await world.wait(12);
  const said = note(), from = world.now;
  await world.wait(45);
  assert.ok(world.heard(from).silent < 0.01, `${(world.heard(from).silent * 45).toFixed(1)} s of silence in the middle of the film`);
  assert.doesNotMatch(said, /short videos/i);
  well(world, tab, since);
}));
test("a video ends, and the next one starts by itself in the same player", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world, { duration: 16 });
  while (!video.ended) await world.wait(0.1);
  const at = world.now;
  await world.wait(0.5);
  await video.swaps(world, { src: "two", tone: "other", duration: 3000 }, 1.5, true);
  await world.wait(12);
  assert.ok(world.heard(world.now - 5).other > 0.2, "the next video can't be heard");
  noMusic(world, since);
  honest(world, tab, since);
  const lost = skipped(world, at - 1, at + 9, 16);
  assert.ok(lost < 0.4, `${lost.toFixed(1)} s at the end of the first video were never heard`);
}));

// ---- short videos ----
test("a feed of short videos, each in its own player: every one is heard at once, and the last one is gone", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world, { duration: 15 }, "https://site1.example/shorts/1");
  let before = video;
  for (let i = 1; i <= 8; i++) {
    const tone = i % 2 ? "other" : "voice", next = habits(tab.video({ src: `short ${i}`, tone, duration: 15 }));
    before.pause();
    await next.play();
    if (i > 2) tab.page.document.querySelector("video").remove(); // the site keeps only a few
    await world.wait(4);
    const heard = world.between(world.now - 3), old = heard.filter((one) => one[i % 2 ? "voice" : "other"] > 0.01).length, own = heard.filter((one) => one[tone] > 0.2).length;
    assert.ok(own > heard.length * 0.9, `short ${i} was heard for only ${Math.round((own / heard.length) * 100)}% of seconds 1 to 4`);
    assert.ok(old < 3, `short ${i - 1} was still heard over short ${i}`);
    before = next;
  }
  await world.wait(3);
  assert.ok(tab.page.document.querySelectorAll("canvas").length <= 3, "old pictures pile up");
  well(world, tab, since);
}));
for (const hidden of [false, true]) test(`a looping video of 6 s${hidden ? " in a tab nobody looks at" : ""}: no holes where it starts again`, () => life(async (world) => {
  const { tab, video } = await cleaning(world, { duration: 6 });
  await world.wait(8);
  video.loop = true;
  await video.play();
  await world.wait(14.5); // not just where it starts again
  if (hidden) tab.hide();
  const from = world.now;
  await world.wait(13);
  cleaned(world, from);
  noMusic(world, from);
  if (!hidden) together(world, tab, from);
}));

// ---- jumping and speed ----
for (const paused of [false, true]) test(`jumping back and forth quickly${paused ? " while paused" : ""}: only the last place is heard`, () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  if (paused) { video.pause(); await world.wait(2); }
  for (const at of [40, 52, 31, 72, 11, 93, 105]) {
    tab.byHand(() => (video.currentTime = at));
    await world.wait(0.15);
  }
  if (paused) {
    await world.wait(2);
    assert.ok(Math.abs(tab.picture - 105) < 0.2, `paused at 105, and the picture shows ${tab.picture}`);
    assert.equal(world.heard(world.now - 1.5).silent, 1);
    await video.play();
  }
  const from = world.now;
  await world.wait(12);
  const wrong = world.between(from + 0.3, from + 5).filter((one) => one.media !== null && (one.media < 4.5 || one.media > 11));
  assert.ok(wrong.length < 9, `${((wrong.length * 512) / RATE).toFixed(1)} s of another place was heard`);
  well(world, tab, since);
}));
test("twice as fast, then slower, then as usual: the picture stays with the voice", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  for (const speed of [2, 0.5, 1]) {
    video.playbackRate = speed;
    await world.wait(9);
    well(world, tab, since, 0.08 * Math.max(1, speed));
  }
}));

// ---- loading ----
test(`the video stops to load for 25 s: cleaned and together afterwards`, () => life(async (world) => {
  const { tab, video, since } = await cleaning(world), from = world.now, left = video.currentTime;
  await video.loads(world, 25);
  assert.doesNotMatch(tab.sign, /music removed/i, "silent for 20 s, and the sign says it is fine");
  await world.wait(12);
  well(world, tab, since);
  assert.ok(skipped(world, from - 1, from + 4, left) < 0.4, "what was on its way was lost");
}));
test("a jump to a part that takes 4 s to load", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  await video.jumpsAndLoads(world, 105, 4);
  await world.wait(12);
  well(world, tab, since);
}));
test("a jump to a part that takes 30 s to load: the sign doesn't promise anything over the silence", () => life(async (world) => {
  const { tab, video } = await cleaning(world);
  await video.jumpsAndLoads(world, 105, 30);
  assert.doesNotMatch(world.signs.at(-1).words, /music removed/i);
}));

// ---- another screen ----
test("played on another screen, then here again", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  video.remote = { state: "disconnected" };
  await world.wait(2);
  video.remote.state = "connecting";
  await world.wait(1);
  video.remote.state = "connected";
  await world.wait(2);
  assert.ok(video.paused, "it plays there, music and all");
  assert.match(tab.sign, /another screen/i);
  await video.play(); // tries again
  await world.wait(0.5);
  assert.ok(video.paused, "it plays there, music and all");
  video.remote.state = "disconnected";
  await world.wait(2);
  assert.doesNotMatch(tab.sign, /another screen/i);
  await video.play();
  await world.wait(14);
  well(world, tab, since);
}));

// ---- two troubles at once ----
/** A computer whose big model takes `load` ms to get ready, and that loses half of the cleaned sound while `world.busy`. */
function troubled(world, load = 800) {
  const Usual = globalThis.Worker;
  globalThis.Worker = class extends Usual {
    answer(data, ms) { super.answer(data, "seconds" in data ? load : ms); }
    postMessage(message) {
      if (message.pipe) {
        const { pipe } = message, send = pipe.postMessage;
        let count = 0;
        pipe.postMessage = (data) => (world.busy && count++ % 2 ? null : send(data));
      }
      super.postMessage(message);
    }
  };
}
const troubles = [
  ["an hour's sleep after which only a new line works", (world) => world.sleep(3600, "refuses")],
  ["other, slower headphones", (world) => { world.breakSound("stuck"); world.speaker.latency = 0.25; }],
];
for (const [what, trouble] of troubles) {
  test(`${what} while the big model is still loading`, () => life(async (world) => {
    troubled(world, 5000);
    const tab = world.tab(), video = habits(tab.video());
    await video.play();
    await world.wait(1);
    world.click(tab);
    await world.wait(2.5);
    assert.match(tab.sign, /getting ready/i);
    const since = world.now;
    trouble(world);
    await world.wait(30);
    assert.ok(!video.paused, "the video was left standing");
    well(world, tab, since);
  }));
}
for (const [what, trouble] of troubles.slice(1)) {
  test(`${what} while the sign says the computer is too busy`, () => life(async (world) => {
    troubled(world);
    const { tab, since } = await cleaning(world);
    world.busy = true;
    await world.wait(26);
    assert.match(tab.sign, /too busy/i);
    trouble(world);
    await world.wait(20);
    assert.doesNotMatch(tab.sign, /music removed/i, "half of the sound is missing, and the sign says it is fine");
    world.busy = false;
    await world.wait(20);
    well(world, tab, since);
  }));
}

// ---- three hours ----
test("three hours with all of this in it: nothing keeps growing", () => life(async (world) => {
  // Every listener that is still listening, wherever it is.
  const Target = Object.getPrototypeOf(Element.prototype), { addEventListener: add, removeEventListener: drop } = Target, ears = new Set();
  Target.addEventListener = function (type, act, how = {}) { ears.add({ on: this, type, act, signal: how.signal }); return add.call(this, type, act, how); };
  Target.removeEventListener = function (type, act, how) { for (const ear of ears) if (ear.on === this && ear.type === type && ear.act === act) ears.delete(ear); return drop.call(this, type, act, how); };
  try {
    const { tab, video } = await cleaning(world), { clock } = world, { page } = tab;
    const player = page.make("div");
    page.body.append(player);
    // The loudspeaker in short: it only counts. A picture every two seconds is enough.
    for (const timer of clock.timers.values()) if (timer.every > 11 && timer.every < 12) clock.drop(timer.id);
    const beat = () => {
      for (const context of world.contexts) {
        if (context.state !== "running" || context.dead) continue;
        context.frames += RATE;
        for (const { player } of context.nodes) if (player) { player.played += RATE; player.port.postMessage({ count: { late: 0, played: player.played, zero: 0 } }); }
      }
    };
    clock.add(beat, 1000, 1000);
    const slower = () => { for (const timer of clock.timers.values()) if (timer.every > 16 && timer.every < 41) timer.every = 2000; };
    slower();
    const sizes = () => ({
      timers: clock.timers.size - page.films.length, listeners: [...ears].filter((one) => !one.signal?.aborted).length, parts: page.nodes().length, watchers: page.watchers.size,
      painters: page.painters.size, lines: page.ports.length, players: world.contexts.size, frames: video.state.frames.size,
    });
    const seen = [];
    for (let round = 1; round <= 90; round++) {
      page.changed(video, { type: "childList", addedNodes: [], removedNodes: [] });
      tab.byHand(() => (video.currentTime = 60 + round));
      tab.byHand(() => (video.volume = round % 2 ? 0.5 : 1));
      tab.caption(`Line ${round}`, player);
      await world.wait(12);
      video.muted = true;
      await world.wait(2);
      video.muted = false;
      await world.wait(8);
      video.pause();
      const advert = habits(tab.video({ src: `advert ${round}`, duration: 10 }));
      slower();
      await advert.play();
      await world.wait(10);
      advert.remove();
      clock.drop(page.films.pop());
      await video.play();
      if (round % 3 === 0) await video.swaps(world, { src: `film ${round}` }, 1, true);
      if (round % 15 === 0) world.breakSound("refuses");
      if (round % 7 === 0) { tab.hide(); await world.wait(5); tab.show(); }
      await world.wait(80); // two minutes in all
      if (![8, 23, 53, 89].includes(round)) continue;
      seen.push(sizes());
      for (const name of Object.keys(seen[0])) assert.ok(seen.at(-1)[name] <= seen[0][name] + 3, `${name} grew: ${seen.map((one) => one[name]).join(", ")}`);
    }
    assert.deepEqual(world.errors, []);
  } finally {
    Object.assign(Target, { addEventListener: add, removeEventListener: drop });
  }
}));
