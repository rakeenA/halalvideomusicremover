// The last steps on the way to the ears, for each way of working. One hop in, one hop out.
import { ear, gate } from "./gate.js";
import { HOP, POLISH, polisher } from "./speech.js";
import { RATE } from "./voices.js";

const LOOK = { quick: 5, clean: 20 };
/** How far behind its input each chain runs, in samples. */
export const LAG = { quick: HOP * (1 + LOOK.quick), clean: POLISH + HOP * LOOK.clean };

/** The speech model alone, then the gate. */
export function quickChain({ newSpeech, newDetector }) {
  const speech = newSpeech(), shut = gate(newDetector(), LOOK.quick);
  let before = new Float32Array(HOP);
  return async (left, right) => {
    const mix = new Float32Array(HOP);
    for (let i = 0; i < HOP; i++) mix[i] = (left[i] + right[i]) / 2;
    const voice = await speech(mix), original = before;
    before = mix;
    return shut(original, voice, voice);
  };
}

/**
 * Is there only a voice, and no music? From 0 (there may be music) to 1 (surely not), hop by hop.
 *
 * The second pass doesn't know long, sung or recited sounds and swallows parts of them, so it should
 * stand back when there is no music to tidy up after. The big model tells: it takes next to nothing out of
 * a voice with nothing behind it. That has to last five seconds. And a voice must be heard all the while,
 * because the big model takes some music for a voice, and then removes next to nothing as well.
 */
export function voiceOnly(detect) {
  const HOLD = Math.round((5 * RATE) / HOP), REFERENCE = HOLD * 2, SECOND = Math.round(RATE / HOP), PAUSE = (0.45 * RATE) / HOP;
  const listen = ear(detect), removed = new Float64Array(HOLD).fill(Infinity), levels = new Float64Array(REFERENCE);
  let count = 0, short = 0, level = 0, since = Infinity;
  return async (left, right, original, raw) => {
    const voice = middle([left, right]);
    let out = 0, kept = 0;
    for (let i = 0; i < HOP; i++) {
      kept += voice[i] ** 2;
      out += (original[i] - voice[i]) ** 2;
    }
    short += (out - short) / 8; // about a tenth of a second
    level += (kept - level) / SECOND;
    // Sound the big model had no time for says nothing about music.
    removed[count % HOLD] = raw ? Infinity : short;
    levels[count++ % REFERENCE] = level;
    const share = 10 * Math.log10(removed.reduce((a, b) => Math.max(a, b)) / (levels.reduce((a, b) => Math.max(a, b)) + 1e-9));
    // Sure when less than a hundredth of the voice was taken out, not at all from a twenty-fifth.
    const alone = 1 - Math.min(1, Math.max(0, (share + 20) / 6));
    if (!alone) return (since = Infinity), 0; // with music, that settles it: no need to spend time listening
    since = (await listen(voice)) >= 0.5 ? 0 : since + 1;
    return since > PAUSE ? 0 : alone;
  };
}

/**
 * After the big model: the second pass, then the gate. `original` is the sound as it was, in the middle.
 * Where there is only a voice, the big model's own sound is used instead.
 */
export function cleanChain({ newSpeech, newDetector }) {
  const polish = polisher(newSpeech()), shut = gate(newDetector(), LOOK.clean), sure = voiceOnly(newDetector());
  const line = Array.from({ length: POLISH / HOP }, () => new Float32Array(HOP));
  const behind = LAG.clean / HOP, plain = Array.from({ length: behind }, () => [line[0], line[0]]), trust = new Array(behind).fill(0);
  let before = 0;
  return async (left, right, original, raw) => {
    line.push(Float32Array.from(original));
    plain.push([Float32Array.from(left), Float32Array.from(right)]);
    trust.push(await sure(left, right, original, raw));
    const [l, r] = await polish(left, right, raw), hop = await shut(line.shift(), l, r);
    // What comes next is known already: at the first sign of music, the second pass was there all along.
    const untouched = plain.shift(), now = Math.min(...trust);
    trust.shift();
    if (before > 0 || now > 0) hop.forEach((channel, c) => {
      for (let i = 0; i < HOP; i++) channel[i] += (untouched[c][i] - channel[i]) * (before + ((now - before) * (i + 1)) / HOP);
    });
    before = now;
    return hop;
  };
}
/** Two channels as one. */
export const middle = ([left, right]) => left.map((v, i) => (v + right[i]) / 2);
