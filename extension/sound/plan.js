// Decides how to work, from how long this computer takes to clean one window.
import { LAG } from "./chain.js";
import { HOP } from "./speech.js";
import { RATE } from "./voices.js";

const hops = (seconds) => Math.round((seconds * RATE) / HOP) * HOP;
export const FADE = hops(0.1), AHEAD = hops(0.2);

/** Quick mode: the speech model's own delay, and time for the trip to the worker and back. More of it when the computer is busy. */
export const QUICK = [0.06, 0.16, 0.4].map((spare) => ({ mode: "quick", delay: LAG.quick + hops(spare) }));

/**
 * For sound the page has already loaded: nothing waits, so it only takes a computer with time to spare.
 * Until it is ahead, quick mode runs beside it and takes its share of the small model's time.
 */
export function early(seconds, hop, every) {
  const share = hop / (HOP / RATE);
  return share < 0.6 && seconds + ((every / HOP) * hop) / (1 - share) < (every / RATE) * 0.8;
}

/**
 * The best plan for a computer that needs `seconds` per window of the big model and `hop` seconds
 * per hop of the small one. Null if it is too slow for the big model.
 */
export function cleanest(seconds, hop = 0.002) {
  for (const step of [1, 1.25, 1.5]) {
    const every = hops(step), second = (every / HOP) * hop; // the second pass over one slice
    if (seconds > step * 0.66 || second > step * 0.5) continue;
    const spare = hops(Math.max(0.5, seconds * 1.45)), finish = hops(0.1 + second * 0.5);
    return { mode: "clean", every, spare, finish, delay: every + AHEAD + FADE + spare + finish + LAG.clean };
  }
  return null;
}
