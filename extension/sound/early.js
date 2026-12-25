// Cleans sound before it is due. Unlike live slices, it can look at what comes next, and take
// its time: it works from where the viewer is towards the end of what the page has loaded.
import { FADE } from "./plan.js";
import { LAG, middle } from "./chain.js";
import { HOP } from "./speech.js";
import { RATE } from "./voices.js";

const PAGE = HOP * 128; // the sound is kept in pages of about a second and a half
export const EVERY = HOP * 128;
const LEAD = 8 * RATE; // how far ahead to work

export class Early {
  /** window, separate: the big model. chain: makes the last steps. out(start, left, right) */
  constructor({ window, separate, chain, out }) {
    Object.assign(this, { window, separate, chain, out });
    this.pages = new Map();
    this.position = 0;
    this.end = Infinity;
    this.jump(0);
  }
  /** Sound for the media time that starts at sample `start`. */
  feed(start, left, right) {
    for (let i = 0; i < left.length; ) {
      const at = start + i, number = Math.floor(at / PAGE), inside = at - number * PAGE, length = Math.min(PAGE - inside, left.length - i);
      if (at < 0) { i -= at; continue; }
      if (!this.pages.has(number)) this.pages.set(number, { left: new Float32Array(PAGE), right: new Float32Array(PAGE), from: Infinity, to: 0, spans: [] });
      const page = this.pages.get(number);
      page.left.set(left.subarray(i, i + length), inside);
      page.right.set(right.subarray(i, i + length), inside);
      this.cover(page, inside, inside + length);
      i += length;
    }
    this.run();
  }
  /** Notes which part of a page is filled. Pieces meet with a sample or two between them, so small holes don't count. */
  cover(page, from, to) {
    page.spans.push([from, to]);
    page.spans.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const span of page.spans) {
      const last = merged.at(-1);
      if (last && span[0] <= last[1] + 256) last[1] = Math.max(last[1], span[1]);
      else merged.push(span);
    }
    page.spans = merged;
  }
  /** How many samples are there without a hole, from `at` on? */
  have(at, most) {
    let reach = Math.max(at, 0);
    while (reach < at + most) {
      const number = Math.floor(reach / PAGE), inside = reach - number * PAGE;
      const span = this.pages.get(number)?.spans.find(([from, to]) => from <= inside + 256 && to > inside);
      if (!span) break;
      reach = number * PAGE + span[1];
      if (span[1] < PAGE - 256) break;
      reach = Math.max(reach, (number + 1) * PAGE);
    }
    return Math.min(most, reach - at);
  }
  read(start, length) {
    const out = [new Float32Array(length), new Float32Array(length)];
    for (let i = Math.max(0, -start); i < length; ) {
      const at = start + i, number = Math.floor(at / PAGE), inside = at - number * PAGE, size = Math.min(PAGE - inside, length - i), page = this.pages.get(number);
      if (page) { out[0].set(page.left.subarray(inside, inside + size), i); out[1].set(page.right.subarray(inside, inside + size), i); }
      i += size;
    }
    return out;
  }
  /** Where the viewer is now, in samples. */
  at(position) {
    const jumped = position < this.position - RATE / 2 || position > this.next + RATE / 2 || position < this.start - RATE / 2;
    this.position = position;
    if (jumped) this.jump(position);
    // Keep half a minute behind, for small steps back.
    for (const number of this.pages.keys()) if ((number + 1) * PAGE < position - 30 * RATE) this.pages.delete(number);
    this.run();
  }
  jump(position) {
    this.round = (this.round ?? 0) + 1;
    this.start = this.next = Math.max(0, Math.floor(position / HOP) * HOP);
    this.finish = this.chain();
    this.tail = null;
  }
  async run() {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      while (!this.closed && this.next < this.position + LEAD) {
        // Fell behind: go on from where the viewer is.
        if (this.next < this.position - RATE / 4) this.jump(this.position + RATE / 4);
        const { round, next: start } = this, length = EVERY + FADE, last = start + length >= this.end;
        const ready = this.have(start, this.window);
        if (!last && ready < length) break;
        // As much of what comes next as there is, up to an even share on both sides.
        const after = Math.max(0, Math.min((this.window - length) >> 1, ready - length));
        const voices = await this.separate(this.read(start + length + after - this.window, this.window));
        if (this.closed) return;
        if (round !== this.round) continue;
        const piece = voices.map((channel) => channel.slice(this.window - after - length, this.window - after));
        const send = piece.map((channel, c) => {
          const part = channel.slice(0, EVERY);
          for (let i = 0; i < FADE; i++) part[i] = part[i] * ((i + 0.5) / FADE) + (this.tail?.[c][i] ?? 0) * (1 - (i + 0.5) / FADE);
          return part;
        });
        this.tail = piece.map((channel) => channel.slice(EVERY));
        const original = middle(this.read(start, EVERY));
        for (let i = 0; i < EVERY; i += HOP) {
          const [left, right] = await this.finish(send[0].subarray(i, i + HOP), send[1].subarray(i, i + HOP), original.subarray(i, i + HOP), false);
          if (this.closed || round !== this.round) break;
          if (start + i - LAG.clean >= this.start) this.out(start + i - LAG.clean, left, right);
        }
        if (round === this.round) this.next += EVERY;
        if (last && this.next > this.end) break;
      }
    } finally {
      this.busy = false;
    }
  }
}
