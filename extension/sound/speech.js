// FastEnhancer: a small model that follows live sound 512 samples at a time and keeps the speech.
import { FFT } from "./fft.js";

export const HOP = 512;
const SIZE = 2048, STEPS = SIZE / HOP;
/** How far behind its input each kind of output runs, in samples. */
export const LAG = { quick: HOP, polished: SIZE };

export async function loadSpeech(ort, file) {
  const session = await ort.InferenceSession.create(file, { executionProviders: ["wasm"] });
  const caches = session.inputNames.filter((name) => name !== "wav_in");
  const sizes = Object.fromEntries(session.inputMetadata.map((meta) => [meta.name, meta.shape]));
  return () => {
    let memory = Object.fromEntries(caches.map((name) => [name, new ort.Tensor("float32", new Float32Array(sizes[name].reduce((a, b) => a * b)), sizes[name])]));
    /** Speech in one hop, coming out one hop later. */
    return async (hop) => {
      const result = await session.run({ wav_in: new ort.Tensor("float32", hop, [1, HOP]), ...memory });
      memory = Object.fromEntries(caches.map((name) => [name, result[name.replace("cache_in", "cache_out")]]));
      return result.wav_out.data;
    };
  };
}

/**
 * Second pass over sound the bigger model has already cleaned: turns down what the speech
 * model does not recognise, by `floor` at most, so the voice keeps its full quality.
 */
export function polisher(speech, floor = 0.1) {
  const fft = new FFT(SIZE), taper = Float32Array.from({ length: SIZE }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)));
  const line = () => new Float32Array(SIZE);
  const left = line(), right = line(), middle = line(), heard = line(), outLeft = line(), outRight = line();
  const a = [line(), line()], b = [line(), line()], gain = new Float32Array(SIZE / 2 + 1);
  let waiting = [new Float32Array(HOP), new Float32Array(HOP)], waitingRaw = false;
  const raw = new Array(STEPS).fill(false);
  const slide = (into, hop) => { into.copyWithin(0, HOP); into.set(hop, SIZE - HOP); };

  return async (l, r, isRaw) => {
    const mix = new Float32Array(HOP);
    for (let i = 0; i < HOP; i++) mix[i] = (l[i] + r[i]) / 2;
    const voice = await speech(mix); // belongs to the hop before this one
    slide(left, waiting[0]); slide(right, waiting[1]); slide(heard, voice);
    middle.copyWithin(0, HOP);
    for (let i = 0; i < HOP; i++) middle[SIZE - HOP + i] = (waiting[0][i] + waiting[1][i]) / 2;
    raw.shift(); raw.push(waitingRaw);
    waiting = [Float32Array.from(l), Float32Array.from(r)]; waitingRaw = isRaw;
    // Sound the bigger model had no time for is left entirely to the speech model.
    const least = raw.includes(true) ? 0 : floor;

    for (let i = 0; i < SIZE; i++) {
      a[0][i] = middle[i] * taper[i]; a[1][i] = heard[i] * taper[i];
      b[0][i] = left[i] * taper[i]; b[1][i] = right[i] * taper[i];
    }
    fft.run(a[0], a[1]); fft.run(b[0], b[1]);
    for (let k = 0; k <= SIZE / 2; k++) {
      const m = (SIZE - k) & (SIZE - 1);
      const before = Math.hypot(a[0][k] + a[0][m], a[1][k] - a[1][m]), after = Math.hypot(a[1][k] + a[1][m], a[0][m] - a[0][k]);
      gain[k] = Math.min(1, Math.max(least, after / (before + 1e-9)));
    }
    for (let k = 0; k < SIZE; k++) {
      const g = gain[Math.min(k, SIZE - k)];
      b[0][k] *= g; b[1][k] *= g;
    }
    fft.run(b[0], b[1], true);
    outLeft.copyWithin(0, HOP).fill(0, SIZE - HOP); outRight.copyWithin(0, HOP).fill(0, SIZE - HOP);
    for (let i = 0; i < SIZE; i++) {
      const w = taper[i] / (SIZE * 2);
      outLeft[i] += b[0][i] * w; outRight[i] += b[1][i] * w;
    }
    return [outLeft.slice(0, HOP), outRight.slice(0, HOP)];
  };
}
