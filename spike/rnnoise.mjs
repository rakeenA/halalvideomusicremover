// NoMusic's second stage (RNNoise twice, then its voice gate), as its worklet runs it.   node rnnoise.mjs in.f32 out.f32
// Runs the worklet file itself, so nothing is re-interpreted. Comparison only, never shipped.
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
const [, , from, to] = process.argv, home = new URL("../.downloads/live/fast/", import.meta.url);
let Processor; const failures = [];
vm.runInNewContext(readFileSync(new URL("rnnoise-worklet.js", home), "utf8"), {
  AudioWorkletProcessor: class { port = { postMessage() {}, onmessage: null }; }, registerProcessor: (_, c) => (Processor = c),
  console: { error: (...a) => failures.push(a.map(String).join(" ")) }, WebAssembly, Uint8Array, Int32Array, Float32Array,
});
const node = new Processor({ processorOptions: { wasmBytes: readFileSync(new URL("rnnoise.wasm", home)) } });
if (!node.ready) throw new Error("RNNoise did not start: " + failures.join("; "));
const data = readFileSync(from), sound = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)), out = new Float32Array(sound.length);
for (let at = 0; at + 128 <= sound.length; at += 128) node.process([[sound.subarray(at, at + 128)]], [[out.subarray(at, at + 128)]]);
writeFileSync(to, out);
