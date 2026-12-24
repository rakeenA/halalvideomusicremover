// The browser's transforms against plain definitions, before trusting any score.
import { FFT } from "./ext/fft.js"; import { live } from "./ext/live-window.js";
const n = 64, f = new FFT(n), re = Float32Array.from({ length: n }, Math.random), im = Float32Array.from({ length: n }, Math.random), a = re.slice(), b = im.slice();
f.run(re, im); let worst = 0;
for (let k = 0; k < n; k++) { let x = 0, y = 0; for (let t = 0; t < n; t++) { const p = -2 * Math.PI * k * t / n; x += a[t] * Math.cos(p) - b[t] * Math.sin(p); y += a[t] * Math.sin(p) + b[t] * Math.cos(p); } worst = Math.max(worst, Math.abs(x - re[k]), Math.abs(y - im[k])); }
f.run(re, im, true); for (let i = 0; i < n; i++) worst = Math.max(worst, Math.abs(re[i] / n - a[i])); console.log("fft error", worst);
globalThis.postMessage = () => {};
const rate = 1000, e = live({ separate: async (w) => w.map((c) => c.slice()), rate, window: 3, hop: 0.5, ahead: 0.1, fade: 0.05, allowance: 1 });
const got = [], input = Float32Array.from({ length: 9000 }, (_, i) => Math.sin(i * 0.05)); let next = 0, ok = true;
e.send = (start, left) => { ok &&= start === next; next += left.length; got.push(...left); };
for (let s = 0; s + 100 <= input.length; s += 100) await e.push({ start: s, left: input.slice(s, s + 100), right: input.slice(s, s + 100) });
let d = 0; for (let i = 50; i < got.length; i++) d = Math.max(d, Math.abs(got[i] - input[i])); console.log("live window: in order", ok, "samples", got.length, "error", d);
