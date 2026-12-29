// No order of events between two or three tabs may let a tab's own sound out, or leave the icon or the sign telling a lie.
// Many short stories, made up by a random generator that starts from a fixed seed, are played in the stand-in for Chrome.
// A story that goes wrong is shortened to its smallest form and printed.
// Look wider:       ORDERS=20000 SEED=7 node --test test/orders.test.mjs
// Play one again:   STORY="0 click 1, 300 click 2" node --test test/orders.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { Browser } from "./helpers/fake-chrome.mjs";

const STORIES = +(process.env.ORDERS ?? 200), SEED = +(process.env.SEED ?? 1), HARSH = !!process.env.HARSH;
const RUNNING = ["loading", "preparing", "wait", "clean", "quick", "feed", "slow", "loose", "muted", "busy", "stuck", "silent", "dead"];
/** A busy computer plays fewer stories, so that the usual run stays under 20 seconds. Asked for a number, it plays them all. */
const ENOUGH = process.env.ORDERS ? Infinity : 9000, GIVE_UP = process.env.ORDERS ? Infinity : 15000;
/** Chrome lets go of a tab at once when the sound part dies, so a moment gets through (see messages.test.mjs). */
const CRASH = 50;
/** After this long without an event, everything has found its place. */
const QUIET = 5000;

/** A story: the milliseconds before each event, the event, and its tab. */
const tell = (story) => story.map(([gap, what, id]) => [gap, what, id].filter((one) => one !== undefined).join(" ")).join(", ");
const untell = (text) => text.split(",").map((one) => { const [gap, what, id] = one.trim().split(/\s+/); return id ? [+gap, what, +id] : [+gap, what]; });

/** What the viewer wants of a tab, worked out from what they saw when they clicked. */
class Viewer {
  /** wants: "off" (its own sound), "on" (never its own sound), "either" (clicked in the middle of a change: both can be meant) */
  wants = "off"; safe = false; leaked = 0; room = 0; clicked = -Infinity; ended = -Infinity; refused = false; quieted = false; startedMuted = false; upset = -Infinity; // the last event elsewhere that can end cleaning here
}

async function play(story) {
  const b = new Browser(), viewers = new Map(), faults = [];
  for (const id of [1, 2, 3]) { b.open(id); viewers.set(id, new Viewer()); }
  const pass = b.pass.bind(b);
  b.pass = (until) => {
    for (const [id, viewer] of viewers) {
      const tab = b.tab(id);
      if (!tab) continue;
      if (tab.captured || tab.muted) viewer.safe = true;
      else if (viewer.wants === "on" && viewer.safe && tab.loud) viewer.leaked += until - b.now;
      if (tab.muted) viewer.quieted = true;
    }
    pass(until);
  };
  const settled = (since) => b.now - since > 4000;
  const session = () => b.sound && vm.runInContext("session && { tabId: session.tabId, state: session.state }", b.sound.context);
  const click = (id) => {
    const tab = b.tab(id), viewer = viewers.get(id), starting = !settled(viewer.clicked);
    if (settled(Math.max(viewer.clicked, viewer.ended, viewer.upset)) && viewer.wants === "either") viewer.wants = tab.captured || tab.muted ? "on" : "off";
    const was = viewer.wants;
    if (was === "off") viewer.wants = settled(viewer.ended) ? "on" : "either";
    else if (was === "on") {
      if (tab.muted && !tab.captured && !starting && settled(viewer.upset)) viewer.wants = "on"; // "!": clean it again
      else if (settled(viewer.upset) && !(starting && viewer.startedMuted) && !viewer.refused) viewer.wants = "off";
      else viewer.wants = "either";
    }
    if (viewer.wants === "off") viewer.ended = b.now;
    if (viewer.wants === "on" && was !== "on") Object.assign(viewer, { safe: tab.muted, leaked: 0, room: 0 });
    if (viewer.wants !== "off") { viewer.startedMuted = tab.muted; viewer.refused = tab.refuses; }
    viewer.clicked = b.now;
    for (const [other, one] of viewers) if (other !== id) one.upset = b.now;
    b.click(id);
  };
  const events = {
    click,
    go: (id) => {
      const tab = b.tab(id), viewer = viewers.get(id);
      // Chrome refused this tab, it was never quiet, and the viewer was told so. A new page takes the "!" away, and nothing is being cleaned.
      if (viewer.wants === "on" && !viewer.safe && !tab.captured && !tab.muted && /can still be heard/.test(tab.title)) viewer.wants = "off";
      viewer.quieted = false;
      b.navigate(id, `https://video.example/${b.now}`);
    },
    close: (id) => { b.close(id); viewers.delete(id); },
    crash: () => { if (!b.sound) return; for (const viewer of viewers.values()) { viewer.room += CRASH; viewer.upset = b.now; } b.crash(); },
    /** The sound part stays, but its engine fails: silence, and "Try again" on the sign. */
    fail: () => { if (b.sound) vm.runInContext(`engine?.broke("made to fail")`, b.sound.context); },
    kill: () => { if (b.background) b.sleep(); },
    /** By hand, in Chrome's own menu. Impossible while the tab is captured. */
    unmute: (id) => {
      const tab = b.tab(id), viewer = viewers.get(id);
      if (!tab.muted || tab.captured) return;
      viewer.wants = settled(Math.max(viewer.clicked, viewer.upset)) ? "off" : "either";
      tab.mute(false, "user");
    },
    stop: (id) => {
      const tab = b.tab(id), viewer = viewers.get(id);
      if (!RUNNING.includes(tab.sign) && tab.sign !== "failed") return tab.sign && tab.press({ stop: true }); // "OK"
      viewer.wants = viewer.wants === "on" && settled(viewer.upset) && b.now - viewer.clicked > 1000 ? "off" : "either";
      viewer.ended = b.now;
      tab.press({ stop: true });
    },
    retry: (id) => { if (b.tab(id).sign === "failed") b.tab(id).press({ retry: true }); },
    refuse: (id) => { b.tab(id).refuses = true; },
    allow: (id) => { b.tab(id).refuses = false; },
  };
  const wrong = (kind, id, more = "") => faults.push({ kind, id, more });
  const look = (id) => { const t = b.tab(id); return `captured ${t.captured}, muted ${t.muted}, icon "${t.badge}" (${t.title}), sign ${t.sign}, video ${t.video.paused ? "paused" : "plays"}`; };
  /** Is what is true, what is shown, and what is wanted the same? */
  const check = (id, when) => {
    const tab = b.tab(id), viewer = viewers.get(id), now = session(), say = (kind) => wrong(when + kind, id, look(id));
    if (tab.captured) {
      const failed = now?.state === "failed";
      if (now?.tabId !== id) say("captured, but nobody cleans it");
      else if (failed ? tab.badge !== "!" : !["ON", "…"].includes(tab.badge)) say("cleaned, but the icon denies it");
      else if (failed ? tab.sign !== "failed" : !RUNNING.includes(tab.sign)) say("cleaned, but the sign denies it");
      if (tab.muted) say("cleaned, but muted");
      if (viewer.wants === "off") say("turned off, but still taken");
      return;
    }
    if (tab.muted) {
      if (tab.badge !== "!" || !/muted/i.test(tab.title)) say("muted, but the icon doesn't say so");
      if (viewer.wants === "off") say("turned off, but muted");
      if (viewer.quieted && !tab.video.paused && !story.some(([, what, to]) => what === "go" && to === id)) say("muted, but not paused"); // a new page plays, muted
    } else {
      const sorry = /can still be heard/.test(tab.title);
      if (tab.badge && !sorry) say("not muted, but the icon says so or worse");
      if (viewer.wants === "on" && !(sorry && !viewer.safe)) say(sorry ? "was safe, then its music came back with a sorry" : "wanted clean, but its own sound is back");
      if (viewer.wants === "off" && tab.video.paused && !viewer.quieted) say("turned off, but its video stays paused");
    }
    if (tab.sign && !(tab.muted && ["moved", "ended"].includes(tab.sign))) say(`not cleaned, but the sign says ${RUNNING.includes(tab.sign) ? "it is" : "muted"}`);
  };

  for (const [gap, what, id] of story) {
    // Chrome only puts the background to sleep after half a minute without anything to do.
    await b.wait(what === "sleep" ? 31000 : gap);
    if (what === "sleep") { if (b.background) b.sleep(); await b.wait(gap); }
    else if (id === undefined || b.tab(id)) events[what](id);
  }
  await b.wait(QUIET);
  for (const [id, viewer] of viewers) {
    if (viewer.wants === "on" && viewer.leaked > viewer.room) wrong("its own sound was heard", id, `${viewer.leaked} ms; ${look(id)}`);
    check(id, "");
  }
  // One more click on any tab still does what it should.
  if (!faults.length) for (const id of [...viewers.keys()]) {
    const tab = b.tab(id), viewer = viewers.get(id), before = tab.captured, muted = tab.muted;
    b.click(id);
    await b.wait(QUIET);
    viewer.wants = before ? "off" : "on";
    viewer.safe = muted;
    for (const [other, one] of viewers) if (other !== id && one.wants === "either") one.wants = b.tab(other).muted ? "on" : one.wants;
    if (!before && !tab.refuses && !tab.captured) wrong("one more click: does nothing", id, look(id));
    for (const other of viewers.keys()) check(other, "one more click: ");
    if (faults.length) break;
  }
  return faults;
}

// ---- making stories up ----
function* chance(seed) { // mulberry32
  for (let a = seed >>> 0; ;) { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; yield ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
}
const EVENTS = Object.entries({ click: 14, go: 3, close: 1, crash: 2, fail: 1, sleep: 1, unmute: 2, stop: 3, retry: 1, refuse: 1, allow: 1, ...(HARSH ? { kill: 3 } : {}) }).flatMap(([what, times]) => Array(times).fill(what));
function invent(seed) {
  const dice = chance(seed), roll = () => dice.next().value, pick = (all) => all[Math.floor(roll() * all.length)];
  const tabs = roll() < 0.6 ? 2 : 3;
  return Array.from({ length: 2 + Math.floor(roll() * 6) }, (_, i) => {
    const what = i ? pick(EVENTS) : "click", id = 1 + Math.floor(roll() * tabs);
    const gap = !i ? 0 : roll() < 0.12 ? 5000 : Math.floor(roll() * pick([60, 500, 1500])); // now and then long enough for the viewer to see how things are
    return ["crash", "fail", "sleep", "kill"].includes(what) ? [gap, what] : [gap, what, id];
  });
}
/** The smallest story that still goes wrong in the same way. */
async function shorten(story, kind, late) {
  const same = async (other) => !late() && (await play(other)).some((fault) => fault.kind === kind);
  for (let again = true; again;) {
    again = false;
    for (let i = story.length - 1; i >= 0; i--) {
      const less = story.toSpliced(i, 1);
      if (less.length && (await same(less))) { story = less; again = true; }
    }
    for (let i = 0; i < story.length; i++) for (const gap of [0, 100, 300, 1000, 5000]) {
      if (gap === story[i][0]) break;
      const simpler = story.with(i, [gap, ...story[i].slice(1)]);
      if (await same(simpler)) { story = simpler; again = true; break; }
    }
  }
  return story;
}

test(`made-up orders of events: no music gets out, and the icon and the sign tell the truth`, async (t) => {
  // When the sound part dies during a start, background.js hears of it a moment before it waits for it. Chrome only
  // notes that, but Node ends the test over it.
  const strict = process.listeners("unhandledRejection"), dead = /message channel closed|Receiving end does not exist/;
  const patient = (error, promise) => { if (!dead.test(error?.message)) for (const hear of strict) hear(error, promise); };
  process.removeAllListeners("unhandledRejection").on("unhandledRejection", patient);
  t.after(() => { process.off("unhandledRejection", patient); for (const hear of strict) process.on("unhandledRejection", hear); });
  const found = new Map(), counts = {}, began = performance.now();
  let played = 0;
  const given = process.env.STORY && untell(process.env.STORY);
  for (let seed = SEED; seed < SEED + (given ? 1 : STORIES) && performance.now() - began < ENOUGH; seed++, played++) {
    const story = given || invent(seed);
    for (const { kind } of await play(story)) {
      counts[kind] = (counts[kind] ?? 0) + 1;
      if (!found.has(kind)) found.set(kind, { seed, story });
    }
  }
  t.diagnostic(`${played} stories played, from seed ${SEED}`);
  const lines = [];
  for (const [kind, { seed, story }] of found) {
    const small = given ? story : await shorten(story, kind, () => performance.now() - began > GIVE_UP), { id, more } = (await play(small)).find((fault) => fault.kind === kind);
    lines.push(`${kind} (${counts[kind]}x)\n  tab ${id}: ${more}\n  seed ${seed}: ${tell(story)}\n  smallest: STORY="${tell(small)}"`);
  }
  assert.equal(lines.length, 0, `\n${lines.join("\n")}`);
});
