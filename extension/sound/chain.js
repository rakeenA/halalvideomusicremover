// The last steps on the way to the ears, for each way of working. One hop in, one hop out.
import { gate } from "./gate.js";
import { HOP, POLISH, polisher } from "./speech.js";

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

/** After the big model: the second pass, then the gate. `original` is the sound as it was, in the middle. */
export function cleanChain({ newSpeech, newDetector }) {
  const polish = polisher(newSpeech()), shut = gate(newDetector(), LOOK.clean);
  const line = Array.from({ length: POLISH / HOP }, () => new Float32Array(HOP));
  return async (left, right, original, raw) => {
    line.push(Float32Array.from(original));
    const [l, r] = await polish(left, right, raw);
    return shut(line.shift(), l, r);
  };
}
/** Two channels as one. */
export const middle = ([left, right]) => left.map((v, i) => (v + right[i]) / 2);
