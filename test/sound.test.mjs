import { test } from "node:test";
import assert from "node:assert/strict";
import { FFT } from "../extension/sound/fft.js";
import { polisher, HOP, POLISH } from "../extension/sound/speech.js";
import { gate } from "../extension/sound/gate.js";
import { LAG } from "../extension/sound/chain.js";
import { Quick } from "../extension/sound/quick.js";
import { Slices } from "../extension/sound/slices.js";
import { cleanest, QUICK, AHEAD, FADE } from "../extension/sound/plan.js";
import { RATE, WINDOW } from "../extension/sound/voices.js";

const noise = (length, seed = 1) => Float32Array.from({ length }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5));
/** A speech model that passes on a share of what it hears, one hop late like the real one. */
const pretend = (share) => { let before = new Float32Array(HOP); return async (hop) => { const out = before; before = hop.map((v) => v * share); return out; }; };
const feed = async (polish, left, right, raw = () => false) => {
  const out = [[], []];
  for (let at = 0; at + HOP <= left.length; at += HOP) (await polish(left.slice(at, at + HOP), right.slice(at, at + HOP), raw(at))).forEach((hop, c) => out[c].push(...hop));
  return out;
};
const loudness = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

test("the transform undoes itself", () => {
  const fft = new FFT(256), re = noise(256), im = noise(256, 7), a = re.slice(), b = im.slice();
  fft.run(a, b); fft.run(a, b, true);
  a.forEach((v, i) => { assert.ok(Math.abs(v / 256 - re[i]) < 1e-5); assert.ok(Math.abs(b[i] / 256 - im[i]) < 1e-5); });
});

test("the second pass leaves recognised speech alone, in stereo, exactly POLISH samples late", async () => {
  const left = noise(HOP * 40), right = noise(HOP * 40, 99);
  const [l, r] = await feed(polisher(pretend(1)), left, right);
  for (let i = HOP * 8; i < HOP * 30; i++) {
    assert.ok(Math.abs(l[i + POLISH] - left[i]) < 2e-3, `left ${i}`);
    assert.ok(Math.abs(r[i + POLISH] - right[i]) < 2e-3, `right ${i}`);
  }
});

test("the second pass turns the rest down, but never by more than its limit", async () => {
  const sound = noise(HOP * 40);
  const [l] = await feed(polisher(pretend(0), 0.1), sound, sound);
  const share = loudness(l.slice(HOP * 10, HOP * 30)) / loudness(sound.slice(HOP * 6, HOP * 26));
  assert.ok(Math.abs(share - 0.1) < 0.01, String(share));
});

test("sound the big model never saw is not protected by that limit", async () => {
  const sound = noise(HOP * 40);
  const [l] = await feed(polisher(pretend(0), 0.1), sound, sound, () => true);
  assert.ok(loudness(l.slice(HOP * 8)) < 1e-4);
});

/** Runs live sound through Slices with a clock we control. The model takes cost(now) seconds. */
async function live({ cost, seconds = 12, plan = cleanest(0.3), first = 0 }) {
  const total = Math.round(seconds * RATE), sound = noise(total), pieces = [];
  let clock = first;
  const slices = new Slices({
    window: WINDOW, every: plan.every, first,
    spare: plan.spare,
    clock: () => clock,
    separate: async (stereo, patience) => {
      const time = cost(clock) * RATE;
      clock += Math.min(time, patience);
      return time > patience ? null : stereo.map((c) => c.slice());
    },
    out: async (start, left, right, raw) => { pieces.push({ start, left, raw, sent: clock }); },
  });
  for (let at = first; at + HOP <= total; at += HOP) {
    slices.add(at, sound.slice(at, at + HOP), sound.slice(at, at + HOP));
    clock = Math.max(clock, at + HOP);
    await slices.run();
  }
  return { sound, pieces, plan, slices };
}

test("slices come in order, without gaps, and add up to the sound", async () => {
  const { sound, pieces, plan } = await live({ cost: () => 0.3 });
  assert.ok(pieces.length > 8);
  pieces.forEach((piece, i) => assert.equal(piece.start, i * plan.every));
  for (const { start, left } of pieces) for (let i = start ? 0 : FADE; i < left.length; i++) assert.ok(Math.abs(left[i] - sound[start + i]) < 1e-5);
});

test("every slice arrives before it has to be heard", async () => {
  for (const cost of [0.3, 0.6, 0.8, 0.95]) {
    const plan = cleanest(cost), { pieces } = await live({ cost: () => cost * 1.1, plan });
    for (const { start, sent } of pieces) assert.ok(sent <= start + plan.delay - LAG.clean);
  }
});

test("when the computer is busy, the small model takes over and the big one comes back", async () => {
  const busy = (now) => (now > 4 * RATE && now < 7 * RATE ? 3 : 0.3);
  const { pieces, slices, plan } = await live({ cost: busy, seconds: 30 });
  for (const { start, sent } of pieces) assert.ok(sent <= start + plan.delay - LAG.clean - plan.finish + HOP, "a slice came too late");
  const raw = pieces.map((piece) => piece.raw > 0);
  assert.ok(raw.includes(true), "nothing was handed over");
  assert.equal(raw.at(-1), false, "the big model never came back");
  assert.ok(slices.done > slices.missed);
});

test("nothing from before a jump is used after it", async () => {
  const { pieces } = await live({ cost: () => 0.3, first: HOP * 10 });
  assert.equal(pieces[0].start, HOP * 10);
});

test("plans suit the computer", () => {
  assert.equal(cleanest(1.2), null);
  assert.equal(cleanest(0.3, 0.008), null);
  const { every, spare, finish, delay } = cleanest(0.5);
  assert.equal(every + AHEAD + FADE + spare + finish + LAG.clean, delay);
  assert.ok(cleanest(0.3).delay / RATE < 2.7);
  assert.ok(cleanest(0.95).delay / RATE < 4.2);
  assert.ok(QUICK[0].delay / RATE < 0.15);
  for (const seconds of [0.1, 0.5, 0.9]) assert.equal(cleanest(seconds).every % HOP, 0);
});

/** Runs sound through the gate; `voice(second)` says when the pretend detector hears someone, or how sure it is. */
async function gated({ voice, original, kept, look = 10 }) {
  let blocks = 0;
  const shut = gate(async () => { const sign = voice(blocks++ * 0.032); return typeof sign === "number" ? sign : sign ? 0.9 : 0.01; }, look), out = [];
  for (let at = 0; at + HOP <= kept.length; at += HOP) out.push(...(await shut(original.subarray(at, at + HOP), kept.subarray(at, at + HOP), kept.subarray(at, at + HOP)))[0]);
  return out.slice(look * HOP);
}
test("the gate closes on leftovers when nobody speaks, and opens before a voice begins", async () => {
  const music = noise(8 * RATE), left = music.map((v) => v * 0.2);
  const out = await gated({ original: music, kept: left, voice: (t) => t > 5 });
  assert.ok(loudness(out.slice(2 * RATE, 4 * RATE)) < loudness(left) * 0.05, "still audible");
  assert.ok(loudness(out.slice(5 * RATE, 7 * RATE)) > loudness(left) * 0.98, "the voice was cut");
  assert.ok(loudness(out.slice(4.95 * RATE, 5 * RATE)) > loudness(left) * 0.9, "it opened too late");
});
test("after a silence, a faint sign of a voice opens the gate only partly", async () => {
  const music = noise(8 * RATE), left = music.map((v) => v * 0.2);
  const faint = await gated({ original: music, kept: left, voice: (t) => (t > 5 ? 0.3 : 0) }), clear = await gated({ original: music, kept: left, voice: (t) => (t > 5 ? (t < 5.1 ? 0.9 : 0.3) : 0) });
  const share = (out) => loudness(out.slice(6 * RATE, 7 * RATE)) / loudness(left);
  assert.ok(share(faint) > 0.2 && share(faint) < 0.3, `${share(faint)}`);
  assert.ok(share(clear) > 0.98, "a voice once heard clearly keeps it open");
});
test("the gate never touches a voice with nothing behind it, even one the detector misses", async () => {
  const voice = noise(5 * RATE), out = await gated({ original: voice, kept: voice, voice: () => false });
  for (let i = 0; i < 4 * RATE; i++) assert.ok(Math.abs(out[i] - voice[i]) < 1e-6);
});

test("a voice with nothing behind it is recognised, and any doubt means there may be music", async () => {
  const { voiceOnly } = await import("../extension/sound/chain.js");
  const tone = (at, loud, pitch) => Float32Array.from({ length: HOP }, (_, i) => loud * Math.sin((at * HOP + i) * pitch));
  /** Runs `seconds` of voice, with `music` behind it, and gives the last word on it. */
  const judge = (likely) => {
    const sure = voiceOnly(async () => likely.now);
    let at = 0;
    return async (seconds, { music = 0, raw = false, voice = 0.2 } = {}) => {
      let last;
      for (const end = at + Math.round((seconds * RATE) / HOP); at < end; at++) {
        const v = tone(at, voice, 0.05), original = tone(at, music, 0.11).map((m, i) => m + v[i]);
        last = await sure(v, v, original, raw);
      }
      return last;
    };
  };
  const likely = { now: 1 }, run = judge(likely);
  assert.equal(await run(4), 0, "too early to say");
  assert.equal(await run(2), 1, "only a voice");
  assert.equal(await run(0.3, { music: 0.1 }), 0, "music joins");
  assert.equal(await run(3), 0, "music may come back");
  assert.equal(await run(3), 1, "it stayed away");
  likely.now = 0;
  assert.equal(await run(0.6), 0, "whatever is left, it is not a voice");
  likely.now = 1;
  assert.equal(await run(0.1), 1, "the voice goes on");
  assert.equal(await run(0.1, { raw: true }), 0, "the big model had no time to look");
});

/**
 * Quick mode on a computer that needs `load(second)` seconds for every second of sound, in made-up time.
 * How much of the sound comes in time, and how long is the longest silence?
 */
async function busy(load, { seconds = 60, spare = 0 } = {}) {
  const { delay } = QUICK.at(spare ? 0 : -1), good = new Set(), silent = () => new Float32Array(HOP);
  let now = 0, next = 0; // samples
  const arrive = () => { for (; (next + 1) * HOP <= now && next * HOP < seconds * RATE; next++) quick.add({ start: next * HOP, left: silent(), right: silent() }); };
  const quick = new Quick({
    delay, first: 0, clock: () => (now / RATE) * 1000, look: async () => {},
    clean: async (left, right) => { now += HOP * load(now / RATE); arrive(); return [left, right]; },
    out: (start) => { if (now <= start + delay) good.add(start / HOP); },
  });
  while (next * HOP < seconds * RATE) { now = Math.max(now, (next + 1) * HOP); arrive(); await quick.queue; }
  let longest = 0, gap = 0;
  const hops = Math.floor((seconds * RATE - delay) / HOP);
  for (let i = 0; i < hops; i++) longest = Math.max(longest, (gap = good.has(i) ? 0 : gap + 1));
  return { kept: [...good].filter((i) => i < hops).length / hops, longest: (longest * HOP) / RATE };
}
test("quick mode on a computer that can't quite keep up loses little, and is never silent for long", async () => {
  for (const [load, least] of [[0.1, 1], [0.8, 1], [1.1, 0.85], [1.5, 0.5], [2, 0.35]]) {
    const { kept, longest } = await busy(() => load);
    assert.ok(kept >= least - 0.001, `${load}: only ${kept.toFixed(2)} came in time`);
    assert.ok(longest < 0.6, `${load}: silent for ${longest.toFixed(2)} s`);
  }
});
test("after a busy spell quick mode loses nothing more", async () => {
  const { longest } = await busy((second) => (second > 10 && second < 20 ? 3 : 0.9));
  assert.ok(longest < 1, `silent for ${longest.toFixed(2)} s`);
  const { kept } = await busy((second) => (second > 10 && second < 10.02 ? 9 : 0.2), { spare: 1 }); // one hiccup
  assert.ok(kept > 0.995, `${kept}`);
});
test("after a stall quick mode sees at once how late it is, and goes on with the newest sound", async () => {
  const out = [], { delay } = QUICK.at(-1), hops = 5000; // a minute of sound, all at the door together
  let cleaned = 0;
  const quick = new Quick({ delay, first: 0, clean: async (left, right) => (cleaned++, [left, right]), out: (start) => out.push(start / HOP) });
  const { port1, port2 } = new MessageChannel(), all = new Promise((done) => (port1.onmessage = ({ data }) => { const end = quick.add({ start: data * HOP, left: new Float32Array(HOP), right: new Float32Array(HOP) }); if (data === hops - 1) end.then(done); }));
  for (let i = 0; i < hops; i++) port2.postMessage(i);
  await all;
  port1.close();
  assert.ok(cleaned < hops / 4, `it cleaned ${cleaned} of ${hops} blocks nobody could hear any more`);
});

test("the timing tone is found on time, whatever else is playing", async () => {
  let Player;
  Object.assign(globalThis, { sampleRate: RATE, currentTime: 0, AudioWorkletProcessor: class { port = { postMessage: (data) => this.told?.(data) }; }, registerProcessor: (name, kind) => (Player = kind) });
  await import("../extension/sound/worklet.js");
  const wrong = [];
  for (let run = 0; run < 60; run++) {
    const player = new Player(), at = RATE * 1.2 + run * 97, level = [0, 0.1, 0.5, 0.9][run % 4], hiss = noise(RATE * 2, run + 1);
    let heard = null;
    player.told = ({ blip }) => { if (blip !== undefined) heard ??= blip; };
    player.port.onmessage({ data: { listen: true } });
    for (let from = 0; from + 128 <= RATE * 2; from += 128) {
      globalThis.currentTime = from / RATE;
      const block = Float32Array.from({ length: 128 }, (_, i) => {
        const n = from + i, speaks = Math.floor(n / 9000) % 2; // words that begin and end abruptly
        return speaks * level * (Math.sin(n * 0.021 * (1 + (run % 5))) + 0.05 * hiss[n]) + (n >= at && n < at + RATE * 0.03 ? 0.02 * Math.sin((2 * Math.PI * 19000 * n) / RATE) : 0);
      });
      player.process([[block, block]], [[new Float32Array(128), new Float32Array(128)]]);
    }
    if (heard === null || Math.abs(heard - at / RATE) > 0.006) wrong.push(`${level}: ${heard === null ? "not heard" : `${Math.round((heard - at / RATE) * 1000)} ms off`}`);
  }
  assert.deepEqual(wrong, []);
});
