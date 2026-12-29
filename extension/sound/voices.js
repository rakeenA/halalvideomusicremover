// SCNet: hears a two-second window of stereo sound and returns only the voice in it.
import { FFT } from "./fft.js";

export const RATE = 44100;
const SIZE = 4096, HOP = 1024, FRAMES = 88, BINS = SIZE / 2 + 1, PLANE = BINS * FRAMES;
export const WINDOW = HOP * (FRAMES - 1);

export async function loadVoices(ort, file) {
  const session = await ort.InferenceSession.create(file, { executionProviders: ["wasm"] });
  const fft = new FFT(SIZE), re = new Float32Array(SIZE), im = new Float32Array(SIZE);
  const input = new Float32Array(4 * PLANE), scale = 1 / Math.sqrt(SIZE);
  const total = SIZE + HOP * (FRAMES - 1);
  // How many frames cover each sample, to undo the overlap.
  const cover = new Float32Array(total);
  for (let f = 0; f < FRAMES; f++) for (let i = 0; i < SIZE; i++) cover[f * HOP + i]++;
  // The model was trained on sound mirrored at both ends.
  const mirror = Int32Array.from({ length: total }, (_, i) => {
    const n = Math.abs(i - SIZE / 2);
    return n >= WINDOW ? 2 * WINDOW - 2 - n : n;
  });

  /** Two channels of WINDOW samples in, two channels of voice out. */
  return async function separate([left, right]) {
    let sum = 0, square = 0;
    for (let i = 0; i < WINDOW; i++) {
      sum += left[i] + right[i];
      square += left[i] ** 2 + right[i] ** 2;
    }
    const mean = sum / (2 * WINDOW), spread = Math.sqrt(Math.max(square / (2 * WINDOW) - mean ** 2, 0));
    if (spread < 1e-5) return [new Float32Array(WINDOW), new Float32Array(WINDOW)];

    // Both channels go through one transform: left as the real part, right as the imaginary part.
    for (let f = 0; f < FRAMES; f++) {
      for (let i = 0; i < SIZE; i++) {
        const n = mirror[f * HOP + i];
        re[i] = (left[n] - mean) / spread;
        im[i] = (right[n] - mean) / spread;
      }
      fft.run(re, im);
      for (let k = 0; k < BINS; k++) {
        const m = (SIZE - k) & (SIZE - 1), at = k * FRAMES + f, half = scale / 2;
        input[at] = (re[k] + re[m]) * half;
        input[PLANE + at] = (im[k] - im[m]) * half;
        input[2 * PLANE + at] = (im[k] + im[m]) * half;
        input[3 * PLANE + at] = (re[m] - re[k]) * half;
      }
    }
    const tensor = new ort.Tensor("float32", input, [1, 4, BINS, FRAMES]);
    const { stems_spec: result } = await session.run({ mix_spec: tensor });
    const y = result.data, out = [new Float32Array(total), new Float32Array(total)];
    for (let f = 0; f < FRAMES; f++) {
      for (let k = 0; k < BINS; k++) {
        const at = k * FRAMES + f, m = (SIZE - k) & (SIZE - 1);
        const lr = y[at], li = y[PLANE + at], rr = y[2 * PLANE + at], ri = y[3 * PLANE + at];
        re[k] = lr - ri;
        im[k] = li + rr;
        if (m !== k) {
          re[m] = lr + ri;
          im[m] = rr - li;
        }
      }
      fft.run(re, im, true);
      for (let i = 0; i < SIZE; i++) {
        out[0][f * HOP + i] += re[i];
        out[1][f * HOP + i] += im[i];
      }
    }
    result.dispose();
    const level = spread / (scale * SIZE);
    return out.map((channel) => {
      const voice = new Float32Array(WINDOW);
      for (let i = 0; i < WINDOW; i++) voice[i] = (channel[i + SIZE / 2] / cover[i + SIZE / 2]) * level;
      return voice;
    });
  };
}
