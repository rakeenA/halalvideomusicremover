// The big model has a worker of its own, so that however busy it is, the rest keeps going.
import * as ort from "../vendor/ort.wasm.min.mjs";
import { loadVoices, WINDOW } from "./voices.js";

const file = (path) => new URL(path, import.meta.url).href;
let again;
self.onmessage = async ({ data }) => {
  if (data.again) return again?.(); // the computer may be less busy now
  try {
    ort.env.wasm.wasmPaths = file("../vendor/");
    ort.env.logLevel = "error";
    // Chrome lets extension pages share memory between threads without cross-origin isolation.
    ort.env.wasm.numThreads = typeof SharedArrayBuffer === "undefined" ? 1 : data.threads;
    const separate = data.pretend ? async (stereo) => stereo.map((channel) => channel.slice()) : await loadVoices(ort, file("../models/voices.onnx"));
    // How fast is this computer? The first run also compiles, so it doesn't count.
    const hum = () => [0, 1].map(() => Float32Array.from({ length: WINDOW }, (_, i) => 0.05 * Math.sin(i * 0.05)));
    const time = async (runs) => {
      const times = [];
      for (let i = 0; i < runs; i++) {
        const began = performance.now();
        await separate(hum());
        times.push((performance.now() - began) / 1000);
      }
      return Math.min(...times);
    };
    await time(1);
    again = async () => postMessage({ seconds: await time(2) });
    data.port.onmessage = async ({ data: { id, stereo } }) => {
      try {
        const began = performance.now(), voices = await separate(stereo);
        data.port.postMessage({ id, voices, seconds: (performance.now() - began) / 1000 }, voices.map((channel) => channel.buffer));
      } catch (error) {
        postMessage({ failed: String(error?.stack || error) });
      }
    };
    postMessage({ seconds: await time(3) });
  } catch (error) {
    postMessage({ failed: String(error?.stack || error) });
  }
};
