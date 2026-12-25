import { test } from "node:test";
import assert from "node:assert/strict";
import { Early } from "../extension/sound/early.js";
import { LAG } from "../extension/sound/chain.js";
import { HOP } from "../extension/sound/speech.js";
import { RATE, WINDOW } from "../extension/sound/voices.js";

const tone = (from, length) => Float32Array.from({ length }, (_, i) => Math.sin((from + i) * 0.031) * 0.3);
/** An Early that copies sound through, with the second pass only being late. */
function make() {
  const heard = new Map();
  const late = () => { const line = []; return async (l, r) => { line.push([Float32Array.from(l), Float32Array.from(r)]); return line.length > LAG.clean / HOP ? line.shift() : [new Float32Array(HOP), new Float32Array(HOP)]; }; };
  let asked = 0;
  const early = new Early({ window: WINDOW, separate: async (stereo) => { asked++; return stereo.map((c) => c.slice()); }, chain: late, out: (start, left) => heard.set(start, left) });
  return { early, heard, asked: () => asked };
}
const settle = () => new Promise((done) => setTimeout(done, 60));
const check = (heard, from, to) => { for (let at = Math.ceil(from / HOP) * HOP; at + HOP < to; at += HOP) { const got = heard.get(at); assert.ok(got, `nothing for ${at / RATE} s`); for (let i = 0; i < HOP; i += 37) assert.ok(Math.abs(got[i] - Math.sin((at + i) * 0.031) * 0.3) < 1e-4, `wrong at ${(at + i) / RATE}`); } };

test("pieces of any size become one clean stretch, ahead of the viewer", async () => {
  const { early, heard } = make();
  for (let at = 0; at < 9 * RATE; at += 31000) early.feed(at, tone(at, 31000), tone(at, 31000));
  await settle();
  check(heard, 0.2 * RATE, 6 * RATE);
});
test("it waits for sound that has not been loaded yet", async () => {
  const { early, heard } = make();
  early.feed(0, tone(0, RATE), tone(0, RATE));
  await settle();
  assert.equal(heard.size, 0);
  early.feed(RATE, tone(RATE, 4 * RATE), tone(RATE, 4 * RATE));
  await settle();
  check(heard, 0.2 * RATE, 2.5 * RATE);
});
test("a jump starts at the new place", async () => {
  const { early, heard } = make();
  early.feed(0, tone(0, 60 * RATE), tone(0, 60 * RATE));
  await settle();
  heard.clear();
  early.at(40 * RATE);
  await settle();
  assert.ok(Math.min(...heard.keys()) >= 39.9 * RATE);
  check(heard, 40.2 * RATE, 46 * RATE);
});
test("it does not run away from the viewer", async () => {
  const { early, asked } = make();
  early.feed(0, tone(0, 60 * RATE), tone(0, 60 * RATE));
  await settle();
  assert.ok(asked() <= 7, `${asked()} slices`);
  early.at(3 * RATE);
  await settle();
  assert.ok(asked() > 6);
});
test("the end of the video is cleaned too", async () => {
  const { early, heard } = make();
  early.end = 5 * RATE;
  early.feed(0, tone(0, 5 * RATE), tone(0, 5 * RATE));
  await settle();
  check(heard, 0.2 * RATE, 4.9 * RATE);
});
