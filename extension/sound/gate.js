// Silences what is left of the music where nobody is speaking.
//
// Cutting a real voice would be worse than leaving a little music, so the detector's word alone
// is not enough. A moment is only silenced when there was no sign of a voice within a second
// before it and a little after it, and more sound was taken out than kept. A voice with nothing
// behind it, however slow or sung, is never touched.
//
// Now and then the big model takes a scrap of music for a voice, and the detector is then a little
// in doubt. So after a silence a faint sign opens the gate only partly, and a clear one all the way.
import { HOP } from "./speech.js";
import { RATE } from "./voices.js";

const BLOCK = 512, CONTEXT = 64, STEP = RATE / 16000, TAPS = 24;
const UNLIKELY = 0.1; // below this, the detector is almost sure nobody speaks
const NEAR = Math.round(RATE / HOP); // hops: one second
const LIKELY = 0.4; // music taken for a voice stays below this; nearly every first word is above it
const LEAST = 0.02, PARTLY = 0.25; // -34 and -12 dB

export async function loadDetector(ort, file) {
  const session = await ort.InferenceSession.create(file, { executionProviders: ["wasm"] });
  return () => {
    let h = new ort.Tensor("float32", new Float32Array(128), [1, 1, 128]), c = h;
    const input = new Float32Array(CONTEXT + BLOCK);
    /** How likely is a voice in these 32 milliseconds at 16 kHz? */
    return async (block) => {
      input.copyWithin(0, BLOCK);
      input.set(block, CONTEXT);
      const result = await session.run({ input: new ort.Tensor("float32", input.slice(), [1, CONTEXT + BLOCK]), h, c });
      const [likely, nextH, nextC] = session.outputNames.map((name) => result[name]);
      h = nextH;
      c = nextC;
      return likely.data[0];
    };
  };
}

// From 44.1 to 16 kHz every new sample falls on one of 160 places between two old ones.
const PLACES = 160, weights = [];
function weigh(place) {
  const all = new Float64Array(TAPS * 2);
  let whole = 0;
  for (let i = 1 - TAPS; i <= TAPS; i++) {
    const x = i - place / PLACES;
    whole += all[i + TAPS - 1] = (x === 0 ? 1 : Math.sin((Math.PI * x) / STEP) / ((Math.PI * x) / STEP)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / (TAPS + 1)));
  }
  return all.map((w) => w / whole);
}

/** Follows sound hop by hop, and says after each one how likely a voice is, or 0 while it has nothing new to say. */
export function ear(detect) {
  // Down to 16 kHz, a block at a time.
  let sound = new Float32Array(TAPS * 2), next = TAPS, small = [];
  const lower = (hop) => {
    const all = new Float32Array(sound.length + hop.length);
    all.set(sound);
    all.set(hop, sound.length);
    while (next + TAPS < all.length) {
      const place = Math.round(next * PLACES), at = Math.floor(place / PLACES), w = (weights[place % PLACES] ??= weigh(place % PLACES));
      let sum = 0;
      for (let i = 0; i < TAPS * 2; i++) sum += all[at + 1 - TAPS + i] * w[i];
      small.push(sum);
      next += STEP;
    }
    const drop = Math.max(0, Math.floor(next) - TAPS);
    sound = all.slice(drop);
    next -= drop;
  };
  return async (voice) => {
    let most = 0;
    lower(voice);
    while (small.length >= BLOCK) {
      const likely = await detect(Float32Array.from(small.slice(0, BLOCK)));
      small = small.slice(BLOCK);
      most = Math.max(most, likely);
    }
    return most;
  };
}

/** One hop in, one hop out, `look` hops later, so that it can open before a voice begins. */
export function gate(detect, look) {
  const waiting = [], listen = ear(detect);
  let kept = 0, removed = 0, gain = 1, since = Infinity, clearly = false;
  return async (original, left, right) => {
    const voice = new Float32Array(HOP);
    let energyKept = 0, energyRemoved = 0;
    for (let i = 0; i < HOP; i++) {
      voice[i] = (left[i] + right[i]) / 2;
      energyKept += voice[i] ** 2;
      energyRemoved += (original[i] - voice[i]) ** 2;
    }
    kept += (energyKept - kept) / NEAR;
    removed += (energyRemoved - removed) / NEAR;
    const likely = await listen(voice);
    since = likely >= UNLIKELY ? 0 : since + 1;
    const near = since + 1 < look + NEAR;
    clearly = near && (clearly || likely >= LIKELY);
    waiting.push([Float32Array.from(left), Float32Array.from(right)]);
    if (waiting.length <= look) return [new Float32Array(HOP), new Float32Array(HOP)];
    const hop = waiting.shift(), wanted = clearly || removed <= kept ? 1 : near ? PARTLY : LEAST;
    const from = gain, to = Math.max(wanted, gain - 0.05); // opens at once, closes over a fifth of a second
    gain = to;
    if (from < 1 || to < 1) for (const channel of hop) for (let i = 0; i < HOP; i++) channel[i] *= from + ((to - from) * i) / HOP;
    return hop;
  };
}
