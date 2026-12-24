import { FFT } from "./fft.js";
import { live } from "./live-window.js";

const RATE = 44100;
let ort;

export async function load({ model, device = "webgpu", threads = 4, adapter: power, hop = 2, ahead = 0.5, fade = 0.1, allowance = 1 }) {
  // The build without graphics support is smaller and quicker on the processor.
  ort = await import(device === "webgpu" ? "./vendor/ort.webgpu.min.mjs" : "./vendor/ort.wasm.min.mjs");
  ort.env.wasm.wasmPaths = new URL("./vendor/", import.meta.url).href;
  // Chrome lets extension pages share memory between threads without cross-origin isolation.
  ort.env.wasm.numThreads = typeof SharedArrayBuffer === "undefined" ? 1 : threads;
  let name = "";
  if (device === "webgpu") {
    const adapter = await navigator.gpu?.requestAdapter(power ? { powerPreference: power } : {});
    if (!adapter) throw new Error("no graphics acceleration here");
    name = `${adapter.info.vendor} ${adapter.info.architecture} ${adapter.info.description}`;
    if (power) ort.env.webgpu.powerPreference = power;
  }
  const make = (file) => ort.InferenceSession.create(new URL(`./vendor/${file}`, import.meta.url).href, { executionProviders: [device] });
  const began = performance.now();
  const { separate, window } = await { scnet, spleeter }[model.split(":")[0]](make, model.split(":")[1]);
  const quiet = () => [0, 1].map(() => Float32Array.from({ length: Math.round(window * RATE) }, (_, i) => 0.01 * Math.sin(i * 0.05)));
  await separate(quiet()); // the first run compiles, so it says nothing about speed
  const loaded = performance.now() - began;
  const times = [];
  for (let i = 0; i < 3; i++) { const t = performance.now(); await separate(quiet()); times.push(performance.now() - t); }
  const info = { model, device, adapter: name, threads: ort.env.wasm.numThreads, loadMs: Math.round(loaded), windowMs: Math.round(Math.min(...times)) };
  return Object.assign(live({ separate, rate: RATE, window, hop, ahead, fade, allowance, info }), { separate });
}

/** Frames of both channels at once: left in the real part, right in the imaginary part. */
function transform({ size, hop, frames, taper }) {
  const fft = new FFT(size), re = new Float32Array(size), im = new Float32Array(size), bins = size / 2 + 1;
  return {
    bins,
    forward([left, right], at, put) {
      for (let f = 0; f < frames; f++) {
        for (let i = 0; i < size; i++) {
          const n = at(f * hop + i), w = taper ? taper[i] : 1;
          re[i] = n < 0 ? 0 : left[n] * w; im[i] = n < 0 ? 0 : right[n] * w;
        }
        fft.run(re, im);
        for (let k = 0; k < bins; k++) {
          const m = (size - k) & (size - 1);
          put(f, k, (re[k] + re[m]) / 2, (im[k] - im[m]) / 2, (im[k] + im[m]) / 2, (re[m] - re[k]) / 2);
        }
      }
    },
    inverse(get, length, offset) {
      const total = size + hop * (frames - 1), out = [new Float32Array(total), new Float32Array(total)], weight = new Float32Array(total);
      for (let f = 0; f < frames; f++) {
        for (let k = 0; k < bins; k++) {
          const [lr, li, rr, ri] = get(f, k), m = (size - k) & (size - 1);
          re[k] = lr - ri; im[k] = li + rr;
          if (m !== k) { re[m] = lr + ri; im[m] = rr - li; }
        }
        fft.run(re, im, true);
        for (let i = 0; i < size; i++) {
          const w = taper ? taper[i] : 1, n = f * hop + i;
          out[0][n] += (re[i] / size) * w; out[1][n] += (im[i] / size) * w; weight[n] += w * w;
        }
      }
      return out.map((channel) => Float32Array.from({ length }, (_, i) => channel[i + offset] / Math.max(weight[i + offset], 1e-6)));
    },
  };
}

async function scnet(make, version = "476") {
  const frames = parseInt(version);
  const size = 4096, hop = 1024, half = size / 2, inner = hop * (frames - 1);
  const window = frames === 476 ? 11 : inner / RATE, length = Math.round(window * RATE);
  const session = await make(version === "476" ? "scnet.int8.onnx" : `scnet-${version}.onnx`);
  const t = transform({ size, hop, frames }), scale = 1 / Math.sqrt(size), F = t.bins, plane = F * frames;
  const mirror = (i) => { i -= half; if (i < 0) i = -i; if (i >= inner) i = 2 * inner - 2 - i; return i < length ? i : -1; };
  return {
    window,
    async separate(stereo) {
      let sum = 0, square = 0;
      for (const channel of stereo) for (let i = 0; i < length; i++) { sum += channel[i]; square += channel[i] ** 2; }
      const mean = sum / (2 * length), spread = Math.sqrt(Math.max(square / (2 * length) - mean ** 2, 0)) + 1e-8;
      const x = new Float32Array(4 * plane);
      const level = stereo.map((channel) => channel.map((v) => (v - mean) / spread));
      t.forward(level, mirror, (f, k, lr, li, rr, ri) => {
        const at = k * frames + f;
        x[at] = lr * scale; x[plane + at] = li * scale; x[2 * plane + at] = rr * scale; x[3 * plane + at] = ri * scale;
      });
      const result = await session.run({ mix_spec: new ort.Tensor("float32", x, [1, 4, F, frames]) });
      const y = result.stems_spec.data, voice = (result.stems_spec.dims[1] - 4) * plane, // the voice comes last
         four = [0, 0, 0, 0];
      const out = t.inverse((f, k) => {
        const at = voice + k * frames + f;
        four[0] = y[at] / scale; four[1] = y[at + plane] / scale; four[2] = y[at + 2 * plane] / scale; four[3] = y[at + 3 * plane] / scale;
        return four;
      }, length, half);
      result.stems_spec.dispose();
      return out.map((channel) => channel.map((v) => v * spread));
    },
  };
}

async function spleeter(make) {
  const size = 4096, hop = 1024, frames = 512, bins = 1024, plane = frames * bins;
  const voiceNet = await make("spleeter-vocals.onnx"), musicNet = await make("spleeter-accompaniment.onnx");
  const taper = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const t = transform({ size, hop, frames, taper }), half = size / 2, inner = hop * (frames - 1), window = inner / RATE;
  const mirror = (i) => { i -= half; if (i < 0) i = -i; if (i >= inner) i = 2 * inner - 2 - i; return i; };
  return {
    window,
    async separate(stereo) {
      const spec = new Float32Array(4 * frames * t.bins), x = new Float32Array(2 * plane);
      t.forward(stereo, mirror, (f, k, lr, li, rr, ri) => {
        const s = 4 * (f * t.bins + k); spec[s] = lr; spec[s + 1] = li; spec[s + 2] = rr; spec[s + 3] = ri;
        if (k < bins) { x[f * bins + k] = Math.hypot(lr, li); x[plane + f * bins + k] = Math.hypot(rr, ri); }
      });
      const input = () => new ort.Tensor("float32", x, [2, 1, frames, bins]);
      const v = Object.values(await voiceNet.run({ x: input() }))[0].data, a = Object.values(await musicNet.run({ x: input() }))[0].data;
      const four = [0, 0, 0, 0];
      return t.inverse((f, k) => {
        if (k >= bins) return four.fill(0);
        const s = 4 * (f * t.bins + k), i = f * bins + k, j = plane + i;
        const l = v[i] ** 2 / (v[i] ** 2 + a[i] ** 2 + 1e-10), r = v[j] ** 2 / (v[j] ** 2 + a[j] ** 2 + 1e-10);
        four[0] = spec[s] * l; four[1] = spec[s + 1] * l; four[2] = spec[s + 2] * r; four[3] = spec[s + 3] * r;
        return four;
      }, inner, half);
    },
  };
}
