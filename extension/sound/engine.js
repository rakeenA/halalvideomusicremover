// The worker every sound goes through. It runs the small speech model itself, and asks the
// big model, in a worker of its own, for clearer voices when there is time for that.
import * as ort from "../vendor/ort.wasm.min.mjs";
import { cleanChain, LAG, quickChain } from "./chain.js";
import { loadDetector } from "./gate.js";
import { lookUp, Quick } from "./quick.js";
import { Slices } from "./slices.js";
import { HOP, loadSpeech } from "./speech.js";
import { RATE, WINDOW } from "./voices.js";

const file = (path) => new URL(path, import.meta.url).href;
const failed = (error) => postMessage({ failed: String(error?.stack || error) });
let newSpeech, newDetector, pipe, big, job = null; // `job` is what is being cleaned right now
const models = {};
let bigBusy = false, nextId = 0;
const asked = new Map();

self.onmessage = async ({ data }) => {
  try {
    if (data.load) {
      ort.env.wasm.wasmPaths = file("../vendor/");
      ort.env.logLevel = "error";
      ort.env.wasm.numThreads = 1; // the model is tiny: more threads would only wait for each other
      newDetector = await loadDetector(ort, file("../models/voice-or-not.onnx"));
      await choose();
    }
    if (data.again) await choose(); // the computer may be less busy now
    if (data.big) {
      big = data.big;
      big.onmessage = ({ data }) => {
        bigBusy = false;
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

/** Which speech model? The light one lets clearly more music through, so it is only for computers that can't keep up with the better one. */
async function choose() {
  for (const name of ["speech", "speech-light"]) {
    const speech = (models[name] ??= await loadSpeech(ort, file(`../models/${name}.onnx`))), hop = await timed(speech(), newDetector()), light = name === "speech-light";
    if (!light && hop >= (HOP / RATE) * 0.65) continue;
    newSpeech = speech; // counts from the next start or change of mode
    return postMessage({ ready: true, hop, light });
  }
}

/** Seconds per hop, once warm, for the speech model and its share of the detector. */
async function timed(speech, detect) {
  const times = [], hum = Float32Array.from({ length: HOP }, (_, i) => 0.05 * Math.sin(i * 0.05));
  for (let i = 0; i < 60; i++) {
    await lookUp(); // sound that is being cleaned meanwhile goes first
    const began = performance.now();
    await speech(hum.slice());
    times.push((performance.now() - began) / 1000);
  }
  const block = new Float32Array(512);
  for (let i = 0; i < 5; i++) await detect(block);
  await lookUp();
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
    const timer = setTimeout(end, (patience / RATE) * 1000, null);
    asked.set(id, end);
    big.postMessage({ id, stereo }, stereo.map((channel) => channel.buffer));
  });
}

/** Start afresh from sample `at`: the mode changed, or the viewer jumped to another moment. */
function restart({ epoch, at, mode, delay, plan }) {
  if (job) job.closed = true;
  for (const part of [job?.slices, job?.quick]) if (part) part.closed = true;
  const parts = { newSpeech, newDetector }, mine = (job = { epoch, at, captured: at, since: performance.now() });
  const send = (start, left, right) => {
    if (mine.closed) return;
    // Never pass on something that is not sound.
    for (const channel of [left, right]) for (let i = 0; i < channel.length; i++) if (!(Math.abs(channel[i]) <= 4)) channel[i] = 0;
    pipe.postMessage({ epoch, start, left, right }, left === right ? [left.buffer] : [left.buffer, right.buffer]);
  };
  if (mode !== "clean") {
    mine.quick = new Quick({ delay, first: at, clean: quickChain(parts), out: send });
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
  } else mine.quick.add(block).catch(failed);
}
