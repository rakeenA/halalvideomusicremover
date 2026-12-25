// Decides how to work, from how long this computer takes to clean one window.
import { HOP, LAG } from "./speech.js";
import { RATE } from "./voices.js";

const hops = (seconds) => Math.round((seconds * RATE) / HOP) * HOP;
export const FADE = hops(0.1), AHEAD = hops(0.2);
/** Time kept free for the second pass, after the big model is done. */
export const FINISH = hops(0.25);
/** Quick mode: the speech model's own delay, and a little time for the trip to the worker and back. */
export const QUICK = { mode: "quick", delay: LAG.quick + hops(0.06) };

/** The best plan for a computer that needs `seconds` per window, or null if it is too slow for the big model. */
export function cleanest(seconds) {
  for (const step of [1, 1.25, 1.5]) {
    if (seconds > step * 0.66) continue;
    const every = hops(step), spare = hops(Math.max(0.5, seconds * 1.45));
    return { mode: "clean", every, delay: every + AHEAD + FADE + spare + FINISH + LAG.polished };
  }
  return null;
}
