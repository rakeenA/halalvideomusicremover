// Quick mode's queue: every block is cleaned as it comes in, in turn. When the computer can't keep up,
// some have to go. Which ones matters: a queue that is always a little too long makes every single block
// too late, and then nothing at all is heard, however much of it was cleaned.
import { LAG } from "./chain.js";
import { HOP } from "./speech.js";
import { RATE } from "./voices.js";

/**
 * Lets everything that has arrived be noted first. After a stall there may be a minute of sound waiting at the
 * door, and cleaning it block by block, without looking up, would keep us a minute behind.
 */
const door = new MessageChannel(), next = [];
door.port1.onmessage = () => next.shift()();
door.port1.unref?.(); // in Node this would keep the program running
export const lookUp = () => new Promise((done) => { next.push(done); door.port2.postMessage(0); });

export class Quick {
  constructor({ delay, first, clean, out, clock = () => performance.now(), look = lookUp }) {
    Object.assign(this, { delay, clean, out, clock, look, from: first, captured: first, cost: 0, behind: false, closed: false, queue: Promise.resolve() });
  }
  add({ start, left, right }) {
    this.captured = start + left.length;
    return (this.queue = this.queue.then(() => (this.closed ? null : this.turn(start, left, right))));
  }
  async turn(start, left, right) {
    if (this.behind && this.captured - start > HOP * 2) return; // known to be too old already
    await this.look();
    if (this.closed) return;
    const age = this.captured - start;
    // What comes out is LAG.quick older than what went in, so a block is of use only this long after it began.
    // With time to spare a short queue is soon cleared, and losing nothing in between is worth more.
    const room = this.cost < HOP / 2 ? this.delay : this.delay - LAG.quick - this.cost;
    if (age > HOP * 2 && age > room) this.behind = true;
    if (this.behind) {
      if (age > HOP * 2) return;
      this.behind = false; // caught up: go on from here,
      this.from = start; // but not with what the models still hold from before the gap
    }
    const began = this.clock(), [l, r] = await this.clean(left, right);
    this.cost += (((this.clock() - began) / 1000) * RATE - this.cost) * 0.1;
    if (!this.closed && start - LAG.quick >= this.from) this.out(start - LAG.quick, l, r);
  }
}
