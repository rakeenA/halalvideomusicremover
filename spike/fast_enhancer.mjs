// NoMusic's main model, run exactly as its worker runs it (512-sample hops at 48 kHz, full strength).
// node fast_enhancer.mjs model.wasm in.f32 out.f32     Comparison only, never shipped.
import { readFileSync, writeFileSync } from "node:fs";
const [, , model, from, to] = process.argv, HOP = 512;
const { instance: { exports: fe } } = await WebAssembly.instantiate(readFileSync(model), {});
const data = readFileSync(from), sound = new Float32Array(data.buffer, data.byteOffset, data.length / 4), out = new Float32Array(sound.length);
const stream = fe.fe_stream_new();
for (let i = 0; i < 3; i++) fe.fe_stream_process(stream, 1);
fe.fe_stream_reset(stream);
const began = performance.now();
for (let at = 0; at + HOP <= sound.length; at += HOP) {
  new Float32Array(fe.memory.buffer, fe.fe_stream_input(stream), HOP).set(sound.subarray(at, at + HOP));
  fe.fe_stream_process(stream, 1);
  out.set(new Float32Array(fe.memory.buffer, fe.fe_stream_output(stream), HOP), at);
}
writeFileSync(to, out); console.log(`speed ${((performance.now() - began) / (sound.length / 48)).toFixed(3)} of real time`);
