// The worker every sound goes through. It runs the small speech model itself, and asks the
// big model, in a worker of its own, for clearer voices when there is time for that.
import * as ort from "../vendor/ort.wasm.min.mjs";
import { cleanChain, LAG, quickChain } from "./chain.js";
import { Early } from "./early.js";
import { loadDetector } from "./gate.js";
import { Slices } from "./slices.js";
import { HOP, loadSpeech } from "./speech.js";
import { RATE, WINDOW } from "./voices.js";

const file = (path) => new URL(path, import.meta.url).href;
const failed = (error) => postMessage({ failed: String(error?.stack || error) });
let newSpeech, newDetector, pipe, big, job = null; // `job` is what is being cleaned right now
let bigBusy = false, waiting = [], nextId = 0;
const asked = new Map();

self.onmessage = async ({ data }) => {
  try {
    if (data.load) {
      ort.env.wasm.wasmPaths = file("../vendor/");
      ort.env.logLevel = "error";
      ort.env.wasm.numThreads = 1; // the model is tiny: more threads would only wait for each other
      // The light one lets clearly more music through, so it is only for computers that can't keep up with the better one.
      newDetector = await loadDetector(ort, file("../models/voice-or-not.onnx"));
      let hop, light;
      for (const name of ["speech", "speech-light"]) {
        newSpeech = await loadSpeech(ort, file(`../models/${name}.onnx`));
        hop = await timed(newSpeech(), newDetector());
        light = name === "speech-light";
        if (hop < (HOP / RATE) * 0.65) break;
      }
      postMessage({ ready: true, hop, light });
    }
    if (data.early && job?.early) {
      const { sound, at, end } = data.early;
      if (end) job.early.end = end;
      if (sound) job.early.feed(sound.start, sound.left, sound.right);
      if (at !== undefined) job.early.at(at);
    }
    if (data.big) {
      big = data.big;
      big.onmessage = ({ data }) => {
        bigBusy = false;
        for (const go of waiting.splice(0)) go(); // everyone looks again; the first to look gets it
        asked.get(data.id)?.(data.voices);
      };
    }
    if (data.pipe) {
      pipe = data.pipe;
      pipe.onmessage = ({ data }) => (data.restart ? restart(data.restart) : take(data));
    }
  } catch (error) {
    failed(error);
  }
};

/** Seconds per hop, once warm, for the speech model and its share of the detector. */
async function timed(speech, detect) {
  const times = [], hum = Float32Array.from({ length: HOP }, (_, i) => 0.05 * Math.sin(i * 0.05));
  for (let i = 0; i < 60; i++) {
    const began = performance.now();
    await speech(hum.slice());
    times.push((performance.now() - began) / 1000);
  }
  const block = new Float32Array(512);
  for (let i = 0; i < 5; i++) await detect(block);
  const began = performance.now();
  for (let i = 0; i < 10; i++) await detect(block);
  const share = ((performance.now() - began) / 10000) * (HOP / RATE / 0.032);
  return times.slice(20).sort((a, b) => a - b)[20] + share;
}

/** The big model's voices, or null if they take longer than `patience` samples. */
function separate(stereo, patience) {
  if (bigBusy) return null; // still on something nobody waits for any more
  bigBusy = true;
  const id = nextId++;
  return new Promise((done) => {
    const end = (voices) => {
      clearTimeout(timer);
      asked.delete(id);
      done(voices);
    };
    const timer = patience < Infinity ? setTimeout(end, (patience / RATE) * 1000, null) : 0;
    asked.set(id, end);
    big.postMessage({ id, stereo }, stereo.map((channel) => channel.buffer));
  });
}

/** The same without hurry, for sound that is not due yet. */
async function separateEarly(stereo) {
  while (bigBusy) await new Promise((done) => waiting.push(done));
  return separate(stereo, Infinity);
}

/** Start afresh from sample `at`: the mode changed, or the viewer jumped to another moment. */
function restart({ epoch, at, mode, delay, plan }) {
  if (job) job.closed = true;
  for (const part of [job?.slices, job?.early]) if (part) part.closed = true;
  const parts = { newSpeech, newDetector }, mine = (job = { epoch, at, captured: at, since: performance.now(), queue: Promise.resolve() });
  const send = (start, left, right, early = false) => {
    if (mine.closed) return;
    // Never pass on something that is not sound.
    for (const channel of [left, right]) for (let i = 0; i < channel.length; i++) if (!(Math.abs(channel[i]) <= 4)) channel[i] = 0;
    pipe.postMessage({ epoch, start, left, right, early }, left === right ? [left.buffer] : [left.buffer, right.buffer]);
  };
  if (mode === "early") {
    mine.early = new Early({ window: WINDOW, separate: separateEarly, chain: () => cleanChain(parts), out: (start, left, right) => send(start, left, right, true) });
    postMessage({ earlyReady: true });
  }
  if (mode !== "clean") {
    const chain = quickChain(parts);
    mine.take = async ({ start, left, right }) => {
      // Too late to be heard: skip it, or everything after it would be late as well.
      if (mine.captured - start > delay) return;
      // Better sound is there already for the next second or so.
      if (mine.early && mine.early.next - mine.early.position > RATE * 2.5) return;
      const [l, r] = await chain(left, right);
      if (start - LAG.quick >= at) send(start - LAG.quick, l, r);
    };
    return;
  }
  const chain = cleanChain(parts);
  mine.slices = new Slices({
    window: WINDOW, separate, every: plan.every, first: at,
    spare: plan.spare,
    clock: () => mine.captured + ((performance.now() - mine.since) / 1000) * RATE,
    async out(start, left, right, raw, original) {
      for (let i = 0; i < left.length && !mine.closed; i += HOP) {
        const [l, r] = await chain(left.subarray(i, i + HOP), right.subarray(i, i + HOP), original.subarray(i, i + HOP), i < raw);
        const from = start + i - LAG.clean;
        if (from >= at) send(from, l, r);
      }
      postMessage({ progress: { epoch, done: this.done, missed: this.missed } });
    },
  });
}

function take(block) {
  const mine = job;
  if (!mine || block.start < mine.at) return;
  mine.captured = block.start + block.left.length;
  mine.since = performance.now();
  if (mine.slices) {
    mine.slices.add(block.start, block.left, block.right);
    mine.slices.run().catch(failed);
  } else mine.queue = mine.queue.then(() => mine.closed || mine.take(block)).catch(failed);
}
