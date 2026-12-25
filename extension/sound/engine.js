// The worker that does the cleaning, away from the thread that plays the sound.
import * as ort from "../vendor/ort.wasm.min.mjs";
import { loadSpeech, polisher, HOP } from "./speech.js";
import { loadVoices, RATE, WINDOW } from "./voices.js";
import { Slices } from "./slices.js";
import { QUICK, cleanest, AHEAD, FADE } from "./plan.js";
import { LAG } from "./speech.js";

const file = (path) => new URL(path, import.meta.url).href;
let newSpeech, separate, seconds, plan = null;
let pipe, job = null; // what is being cleaned right now
let queue = Promise.resolve();
const inOrder = (work) => (queue = queue.then(work).catch((error) => postMessage({ failed: String(error?.stack || error) })));

self.onmessage = ({ data }) => {
  if (data.pipe) {
    pipe = data.pipe;
    pipe.onmessage = ({ data }) => (data.restart ? restart(data.restart) : take(data));
  }
  if (data.loadQuick) inOrder(async () => {
    ort.env.wasm.wasmPaths = file("../vendor/");
    ort.env.logLevel = "error";
    ort.env.wasm.numThreads = typeof SharedArrayBuffer === "undefined" ? 1 : data.loadQuick.threads;
    newSpeech = await loadSpeech(ort, file("../models/speech.onnx"));
    await newSpeech()(new Float32Array(HOP));
    postMessage({ quick: QUICK });
  });
  if (data.loadCleanest) inOrder(async () => {
    if (separate) return postMessage({ cleanest: plan, seconds });
    const model = await loadVoices(ort, file("../models/voices.onnx"));
    // The first run also compiles, so it says nothing about speed.
    const hum = () => [0, 1].map(() => Float32Array.from({ length: WINDOW }, (_, i) => 0.05 * Math.sin(i * 0.05)));
    const times = [];
    for (let i = 0; i < 4; i++) {
      const began = performance.now();
      await model(hum());
      times.push((performance.now() - began) / 1000);
    }
    separate = model;
    seconds = Math.min(...times.slice(1));
    plan = cleanest(seconds);
    postMessage({ cleanest: plan, seconds });
  });
};

/** Start afresh from sample `at`: the mode changed, or the viewer jumped to another moment. */
function restart({ epoch, at, mode, usePlan }) {
  if (job) job.closed = true;
  if (job?.slices) job.slices.closed = true;
  const speech = newSpeech();
  const send = (start, left, right) => {
    if (job?.epoch !== epoch) return;
    // Never pass on something that is not sound.
    for (const channel of [left, right]) for (let i = 0; i < channel.length; i++) if (!(Math.abs(channel[i]) <= 4)) channel[i] = 0;
    pipe.postMessage({ epoch, start, left, right }, left === right ? [left.buffer] : [left.buffer, right.buffer]);
  };
  job = { epoch, mode, at, waiting: [], captured: at, since: performance.now() };
  if (mode === "quick") {
    job.take = async ({ start, left, right }) => {
      const mix = new Float32Array(HOP);
      for (let i = 0; i < HOP; i++) mix[i] = (left[i] + right[i]) / 2;
      const voice = Float32Array.from(await speech(mix));
      if (start - HOP >= at) send(start - HOP, voice, voice);
    };
    return;
  }
  const polish = polisher(speech);
  const mine = job;
  job.slices = new Slices({
    window: WINDOW, separate, plan: usePlan, first: at,
    spare: usePlan.delay - usePlan.every - AHEAD - FADE - LAG.polished,
    usual: seconds * RATE,
    clock: () => mine.captured + ((performance.now() - mine.since) / 1000) * RATE,
    out: async (start, left, right, raw) => {
      for (let i = 0; i < left.length; i += HOP) {
        const [l, r] = await polish(left.subarray(i, i + HOP), right.subarray(i, i + HOP), i < raw);
        const from = start + i - LAG.polished;
        if (from >= at) send(from, l, r);
      }
      const { done, missed } = mine.slices;
      postMessage({ progress: { epoch, done, missed, seconds: mine.slices.usual / RATE } });
    },
  });
}

function take(block) {
  if (!job || block.start < job.at) return;
  const mine = job;
  mine.captured = block.start + block.left.length;
  mine.since = performance.now();
  if (mine.slices) {
    mine.slices.add(block.start, block.left, block.right);
    mine.slices.run().catch((error) => postMessage({ failed: String(error?.stack || error) }));
  } else inOrder(() => mine.closed || mine.take(block));
}
