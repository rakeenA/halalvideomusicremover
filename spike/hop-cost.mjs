// What does one hop of the small model cost here, in each size?   node hop-cost.mjs
import { readFileSync } from "node:fs"; import { pathToFileURL } from "node:url"; import { execFileSync } from "node:child_process";
const v = new URL("./ext/vendor/", import.meta.url), home = new URL("../.downloads/live/fast/", import.meta.url);
console.log("full speed asked:", execFileSync("python", ["full_speed.py", String(process.pid)], { encoding: "utf8" }).trim());
const ort = await import(new URL("ort.wasm.min.mjs", v).href); ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = readFileSync(new URL("ort-wasm-simd-threaded.wasm", v)); ort.env.logLevel = "error";
const time = async (name, hop, rate, run) => { for (let i = 0; i < 30; i++) await run(); const all = []; for (let i = 0; i < 150; i++) { const t = performance.now(); await run(); all.push(performance.now() - t); } all.sort((a, b) => a - b); console.log(name, "ms per hop: median", all[75].toFixed(2), "worst tenth", all[135].toFixed(2), "| share of real time", (all[75] / (hop / rate * 1000)).toFixed(2)); };
for (const size of ["t", "b", "s", "m"]) {
  const s = await ort.InferenceSession.create(readFileSync(new URL(`fastenhancer_${size}.onnx`, home))); let feed = {}; for (const m of s.inputMetadata) feed[m.name] = new ort.Tensor("float32", Float32Array.from({ length: m.shape.reduce((a, b) => a * b) }, () => m.name === "wav_in" ? Math.random() * .1 : 0), m.shape); const hop = feed.wav_in.dims[1];
  await time("our engine, " + size, hop, 48000, async () => { const r = await s.run(feed); for (const k in feed) if (k !== "wav_in") feed[k] = r[k.replace("in", "out")]; });
}
for (const size of ["t", "s"]) { const { instance: { exports: fe } } = await WebAssembly.instantiate(readFileSync(new URL(`fastenhancer_${size}.wasm`, home)), {}); const h = fe.fe_stream_new(); new Float32Array(fe.memory.buffer, fe.fe_stream_input(h), 512).forEach((_, i, a) => (a[i] = Math.random() * .1)); await time("NoMusic's build, " + size, 512, 48000, () => fe.fe_stream_process(h, 1)); }
