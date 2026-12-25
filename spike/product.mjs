// The extension's own last steps, on sound from files: what the scores are made from.
// node product.mjs quick mix.f32 out.f32 [light]      node product.mjs clean mix.f32 out.f32 voices.f32
import { readFileSync, writeFileSync } from "node:fs";
import { cleanChain, LAG, quickChain } from "../extension/sound/chain.js";
import { loadDetector } from "../extension/sound/gate.js";
import { HOP, loadSpeech } from "../extension/sound/speech.js";
const [, , mode, from, to, extra] = process.argv, home = new URL("../extension/", import.meta.url);
const ort = await import(new URL("vendor/ort.wasm.min.mjs", home).href);
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = readFileSync(new URL("vendor/ort-wasm-simd-threaded.wasm", home)); ort.env.logLevel = "error";
const floats = (file) => { const data = readFileSync(file); return new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)); };
const parts = { newSpeech: await loadSpeech(ort, readFileSync(new URL(`models/${extra === "light" ? "speech-light" : "speech"}.onnx`, home))), newDetector: await loadDetector(ort, readFileSync(new URL("models/voice-or-not.onnx", home))) };
const mix = floats(from), out = new Float32Array(mix.length), lag = LAG[mode], chain = mode === "quick" ? quickChain(parts) : cleanChain(parts), voices = mode === "clean" ? floats(extra) : null;
const piece = (sound, at) => { const hop = new Float32Array(HOP); hop.set(sound.subarray(at, at + HOP)); return hop; };
for (let at = 0; at < mix.length + lag; at += HOP) {
  const m = piece(mix, at), [left] = mode === "quick" ? await chain(m, m) : await chain(piece(voices, at), piece(voices, at), m, false);
  const start = at - lag; if (start >= 0 && start < out.length) out.set(left.subarray(0, Math.min(HOP, out.length - start)), start);
}
writeFileSync(to, out);
