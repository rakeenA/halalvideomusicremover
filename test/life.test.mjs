// Real life gets in the way: the laptop sleeps, headphones are pulled out, a second tab, sites that change their player.
// Everything here is told as the viewer would tell it: what was heard, what was seen, what the sign said.
import { test } from "node:test";
import assert from "node:assert/strict";
import { life } from "./helpers/fake-sound.mjs";

const VOICE = 0.3; // how loud the made-up voice is in the video
const near = (got, wanted, what) => assert.ok(Math.abs(got - wanted) < wanted * 0.15, `${what}: ${got.toFixed(3)} instead of ${wanted.toFixed(3)}`);
/** Only the voice can be heard, as loud as the site plays it. */
function cleaned(world, from, to, { loud = VOICE } = {}) {
  const heard = world.heard(from, to);
  near(heard.voice, loud, "loudness of the voice");
  assert.ok(heard.silent < 0.05, `${Math.round(heard.silent * 100)}% of it was silent`);
}
const noMusic = (world, from) => { const { music } = world.heard(from); assert.ok(music < 0.01, `music came through (${music.toFixed(3)})`); };
function together(world, tab, from, to) {
  const apart = world.apart(tab, from, to);
  assert.ok(apart, "nothing to be seen and heard at the same time");
  assert.ok(Math.abs(apart.middle) < 0.08, `picture and sound are ${apart.middle.toFixed(2)} s apart`);
}
const honest = (world, tab, from) => { const time = world.falsePromise(tab, from); assert.ok(time < 15, `silent for ${time.toFixed(0)} s under a sign that says "Music removed"`); };
/** A tab with one video that is being cleaned, long enough to have settled in the cleanest mode. */
async function cleaning(world, more) {
  const tab = world.tab(), video = tab.video(more);
  await video.play();
  await world.wait(1);
  world.click(tab);
  await world.wait(11);
  assert.deepEqual(world.errors, []);
  assert.match(tab.sign ?? "", /music removed/i, "cleaning didn't start");
  return { tab, video, since: world.now };
}

test("an ordinary video: the voice stays, the music goes, and the picture fits", () => life(async (world) => {
  const { tab, since } = await cleaning(world);
  await world.wait(20);
  cleaned(world, since);
  noMusic(world, since - 10);
  together(world, tab, since);
  assert.match(tab.sign, /music removed/i);
  assert.equal(tab.badge, "ON");
  assert.deepEqual(world.errors, []);
}));

test("the timing tone isn't heard the first time: it plays once more, and then the picture fits", () => life(async (world) => {
  world.capture.lag = 0.32; // far from the usual value, so that only a measured one fits
  const tab = world.tab(), video = tab.video(), { beeps } = tab.page;
  let played = 0;
  beeps.push = (beep) => (++played === 1 ? 0 : Array.prototype.push.call(beeps, beep));
  await video.play();
  await world.wait(1);
  world.click(tab);
  await world.wait(30);
  assert.equal(played, 2);
  together(world, tab, world.now - 12);
  assert.deepEqual(world.errors, []);
}));

// ---- the sound stops ----
for (const [what, how] of [
  ["stops, and goes on when asked", "asks"],
  ["stands still without saying so", "stuck"],
  ["stops, and only a new one works", "refuses"],
]) {
  test(`the loudspeaker line ${what}: cleaned sound comes back by itself`, () => life(async (world) => {
    const { tab, since } = await cleaning(world);
    world.breakSound(how);
    await world.wait(35);
    cleaned(world, world.now - 8);
    together(world, tab, world.now - 8);
    noMusic(world, since);
    honest(world, tab, since);
  }));
  test(`the same after an hour's sleep, line ${what}`, () => life(async (world) => {
    const { tab, since } = await cleaning(world);
    world.sleep(3600, how);
    await world.wait(35);
    cleaned(world, world.now - 8);
    together(world, tab, world.now - 8);
    noMusic(world, since);
    honest(world, tab, world.now - 35);
  }));
}
test("no loudspeaker at all for two minutes: the sign says so, and when there is one again the sound comes back", () => life(async (world) => {
  const { tab, since } = await cleaning(world);
  world.breakSound("gone");
  await world.wait(60);
  assert.doesNotMatch(tab.sign ?? "music removed", /music removed/i);
  await world.wait(60);
  honest(world, tab, since);
  assert.doesNotMatch(tab.sign ?? "music removed", /music removed/i);
  world.mendSound();
  await world.wait(20);
  if (world.heard(world.now - 5).voice < 0.01) assert.ok(tab.press("Try again"), `still silent, and nothing to press; the sign says "${tab.sign}"`);
  await world.wait(20);
  cleaned(world, world.now - 8);
  together(world, tab, world.now - 8);
  noMusic(world, since);
}));
test("Chrome hands over nothing but silence: the sign says so, until there is sound again", () => life(async (world) => {
  const { tab, since } = await cleaning(world);
  world.capture.works = false;
  await world.wait(40);
  honest(world, tab, since);
  assert.doesNotMatch(tab.sign ?? "music removed", /music removed/i);
  world.capture.works = true;
  await world.wait(15);
  cleaned(world, world.now - 5);
  assert.match(tab.sign, /music removed/i);
  noMusic(world, since);
}));
test("a paused video is no broken one: after three minutes it goes on where it was, without a word", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  video.pause();
  await world.wait(3);
  const before = world.log.filter((one) => one.media !== null).at(-1).media, words = tab.sign;
  await world.wait(180);
  assert.equal(world.heard(world.now - 170).silent, 1);
  assert.deepEqual([...new Set(world.signs.filter((one) => one.at > world.now - 170).map((one) => one.words))], [words]);
  await video.play();
  await world.wait(1);
  const after = world.between(world.now - 1).find((one) => one.media !== null)?.media;
  assert.ok(Math.abs(after - before) < 0.2, `heard up to second ${before.toFixed(1)}, went on at ${after?.toFixed(1)}`);
  await world.wait(12);
  cleaned(world, world.now - 8);
  together(world, tab, world.now - 8);
  noMusic(world, since);
}));
test("asleep while the video is paused: it still plays cleaned afterwards", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  video.pause();
  await world.wait(20);
  world.sleep(8 * 3600, "refuses");
  await world.wait(20);
  await video.play();
  await world.wait(30);
  cleaned(world, world.now - 8);
  together(world, tab, world.now - 8);
  noMusic(world, since);
}));

// ---- players we can't see ----
test("our video paused, a player we can't see starts: its sound comes through, cleaned", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  video.pause();
  await world.wait(5);
  tab.hiddenPlayer();
  await world.wait(10);
  const heard = world.heard(world.now - 5);
  assert.ok(heard.other > 0.2 && heard.silent < 0.05, "the other player can't be heard");
  noMusic(world, since);
  honest(world, tab, since);
  // And back to the first video.
  tab.unseen = null;
  await video.play();
  await world.wait(25);
  cleaned(world, world.now - 8);
  together(world, tab, world.now - 8);
  noMusic(world, since);
}));
test("a player we can't see goes on while our video is paused", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  tab.hiddenPlayer();
  await world.wait(5);
  video.pause();
  await world.wait(10);
  const heard = world.heard(world.now - 5);
  assert.ok(heard.other > 0.2 && heard.silent < 0.05, "the other player can't be heard");
  noMusic(world, since);
}));

// ---- locked videos ----
for (const [how, next] of [
  ["in the same player", (tab, video) => video.load({ src: "two" })],
  ["in a player of its own", (tab, video) => { video.remove(); tab.video({ src: "two" }).play(); }],
]) {
  test(`a locked video, then an ordinary one ${how}: cleaning goes on`, () => life(async (world) => {
    const { tab, video, since } = await cleaning(world);
    video.load({ src: "locked", mediaKeys: {} });
    video.tell("encrypted");
    await world.wait(10);
    assert.equal(world.heard(world.now - 5).silent, 1);
    assert.match(tab.sign, /not possible/i);
    next(tab, video);
    await world.wait(25);
    cleaned(world, world.now - 8);
    together(world, tab, world.now - 8);
    assert.match(tab.sign, /music removed/i);
    noMusic(world, since);
  }));
}
test("a page that only pretends its video is locked changes nothing", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  const { Event } = tab.page.context;
  video.dispatchEvent(new Event("encrypted"));
  tab.page.document.dispatchEvent(new Event("encrypted"));
  await world.wait(10);
  cleaned(world, since);
  assert.match(tab.sign, /music removed/i);
}));

// ---- the site's own volume ----
for (const [from, to] of [[1, 0.1], [0.1, 1]]) {
  test(`the site's volume goes from ${from} to ${to} just before the mode changes: in the end it is just that loud`, () => life(async (world) => {
    const tab = world.tab(), video = tab.video();
    video.volume = from;
    await video.play();
    await world.wait(1);
    world.click(tab);
    await world.wait(0.8); // while the voice model is still loading
    tab.byHand(() => (video.volume = to));
    await world.wait(12);
    near(world.heard(world.now - 4).voice, VOICE * to, "changed during the start");
    for (const moment of [0.02, 0.1, 0.3]) for (const [mode, loud] of [["Always quick", from], ["Automatic", to]]) {
      tab.byHand(() => (video.volume = loud));
      await world.wait(moment);
      assert.ok(tab.press(mode));
      await world.wait(8);
      near(world.heard(world.now - 3).voice, VOICE * loud, `changed ${moment} s before "${mode}"`);
    }
  }));
}
test("the volume is turned down, and right after that the video is paused: it goes on just as softly", () => life(async (world) => {
  const { tab, video } = await cleaning(world);
  tab.byHand(() => (video.volume = 0.1));
  await world.wait(0.5);
  video.pause();
  await world.wait(8);
  const from = world.now;
  await video.play();
  await world.wait(8);
  const loudest = Math.max(...world.between(from).map((one) => one.voice));
  assert.ok(loudest < VOICE * 0.1 * 1.5, `${(loudest / (VOICE * 0.1)).toFixed(1)} times too loud after the pause`);
}));

// ---- headphones ----
test("slower headphones: the picture follows, there and back", () => life(async (world) => {
  const { tab, since } = await cleaning(world);
  together(world, tab, since - 2);
  world.speaker.latency += 0.23;
  await world.wait(20);
  together(world, tab, world.now - 8);
  cleaned(world, world.now - 8);
  world.speaker.latency -= 0.23;
  await world.wait(20);
  together(world, tab, world.now - 8);
  noMusic(world, since);
}));
test("headphones pulled out: the line stops for a moment and comes back slower", () => life(async (world) => {
  const { tab, since } = await cleaning(world);
  world.breakSound("refuses");
  world.speaker.latency = 0.2;
  await world.wait(35);
  cleaned(world, world.now - 8);
  together(world, tab, world.now - 8);
  noMusic(world, since);
}));
test("slower headphones put on while the video is paused", () => life(async (world) => {
  const { tab, video } = await cleaning(world);
  video.pause();
  await world.wait(5);
  world.speaker.latency += 0.23;
  await world.wait(10);
  await video.play();
  await world.wait(20);
  together(world, tab, world.now - 8);
}));

// ---- captions ----
test("a caption box that is new for every line: no copies pile up", () => life(async (world) => {
  const tab = world.tab(), player = tab.page.make("div");
  tab.page.body.append(player);
  const video = tab.video({}, player);
  await video.play();
  world.click(tab);
  let most = 0;
  for (let line = 1; line <= 30; line++) {
    tab.caption(`Line ${line}`, player);
    await world.wait(3);
    if (line > 4) most = Math.max(most, tab.captions.length);
  }
  assert.ok(most <= 3, `${most} captions lie on the video at once`);
  assert.ok(tab.page.watchers.size <= 4, `${tab.page.watchers.size} watchers are running`);
}));

test("a caption box that is new for every line: each line comes with its own moment of the picture", () => life(async (world) => {
  const tab = world.tab(), player = tab.page.make("div");
  tab.page.body.append(player);
  const video = tab.video({}, player);
  await video.play();
  world.click(tab);
  await world.wait(11);
  for (let line = 1; line <= 8; line++) {
    tab.caption(`${video.currentTime}`, player);
    for (let i = 0; i < 15; i++) {
      await world.wait(0.2);
      if (line < 3) continue;
      const lines = tab.captions, early = Math.max(...lines.map((words) => +words - tab.picture));
      assert.ok(early < 1, `a line could be read ${early.toFixed(1)} s before its moment, with ${lines.length} lines on the video`);
    }
  }
}));

// ---- a page nobody looks at ----
test("paused for a minute in a hidden page, then played: picture and sound are together again", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  tab.hide();
  await world.wait(5);
  video.pause();
  await world.wait(60.3);
  await video.play(); // with the keyboard's media key
  await world.wait(10);
  cleaned(world, world.now - 4);
  tab.show();
  await world.wait(12);
  together(world, tab, world.now - 6);
  noMusic(world, since);
}));
test("paused in a hidden page, shown, and only then played", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  tab.hide();
  await world.wait(5);
  video.pause();
  await world.wait(60.3);
  tab.show();
  await world.wait(3);
  await video.play();
  await world.wait(12);
  cleaned(world, world.now - 6);
  together(world, tab, world.now - 6);
  noMusic(world, since);
}));

// ---- a second tab ----
test("cleaning starts in a second tab: that one is cleaned, and the first stays silent and says why", () => life(async (world) => {
  const { tab: first, video } = await cleaning(world);
  const second = world.tab(), other = second.video({ src: "two", tone: "other" });
  await other.play();
  // (Its own sound can be heard until the click.)
  await world.wait(1);
  world.click(second);
  await world.wait(12);
  const heard = world.heard(world.now - 5);
  assert.ok(heard.other > 0.2, "the second tab can't be heard");
  assert.ok(heard.voice < 0.01 && video.paused && first.muted, "the first tab goes on");
  assert.equal(first.badge, "!");
  assert.match(first.sign ?? "", /muted/i);
  noMusic(world, world.now - 11);
}));

// ---- the site changes its player ----
test("the site swaps the whole player while it plays: the new one is cleaned, and the old picture is gone", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  const next = tab.page.make("video");
  Object.assign(next, { currentSrc: "two" });
  video.replaceWith(next);
  await next.play();
  await world.wait(15);
  cleaned(world, world.now - 6);
  together(world, tab, world.now - 6);
  noMusic(world, since);
  assert.equal(tab.page.document.querySelectorAll("canvas").length, 1);
}));
test("one video paused, another one on the page started: the first isn't heard over the second", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world);
  video.pause();
  await world.wait(5);
  const next = tab.video({ src: "two", at: 0 }), from = world.now;
  await next.play();
  await world.wait(10);
  const wrong = world.between(from).filter((one) => one.media !== null && one.media > 6 && one.at < from + 5);
  assert.ok(wrong.length < 9, `${((wrong.length * 512) / 44100).toFixed(1)} s of the first video was heard after the second was started`);
  cleaned(world, world.now - 5);
  noMusic(world, since);
}));
test("Chrome takes the sound away from us: the tab stays silent and says so, and one click starts again", () => life(async (world) => {
  const { tab, video, since } = await cleaning(world), track = tab.captured;
  track.stop();
  track.tell("ended");
  await world.wait(5);
  assert.ok(world.heard(world.now - 4).silent === 1 && tab.muted);
  assert.equal(tab.badge, "!");
  world.click(tab);
  await world.wait(2);
  await video.play();
  await world.wait(12);
  cleaned(world, world.now - 5);
  assert.ok(!tab.muted);
  assert.ok(world.heard(since + 1).music < 0.01, "music came through");
}));
test("the next page in the same tab is cleaned too, without a new click", () => life(async (world) => {
  const { tab, since } = await cleaning(world);
  await tab.goTo("https://site1.example/next");
  await tab.video({ src: "two" }).play();
  await world.wait(15);
  cleaned(world, world.now - 6);
  together(world, tab, world.now - 6);
  noMusic(world, since);
  assert.match(tab.sign, /music removed/i);
}));
