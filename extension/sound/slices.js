// Turns a model that needs a long stretch of sound into one that runs live.
//
// Every `every` samples the newest window is separated again, and only a slice near its end
// is used: late enough to be recent, with AHEAD samples after it so the model has heard what
// comes next. Slices are cross-faded over FADE samples.
import { AHEAD, FADE } from "./plan.js";

export class Slices {
  /**
   * @param window   samples the model hears at once
   * @param separate the model
   * @param plan     { every, delay }
   * @param out      async (start, left, right, raw) => void, called in order without gaps
   * @param now      a clock in samples
   */
  constructor({ window, separate, plan, first, spare, usual, out, clock }) {
    Object.assign(this, { window, separate, plan, spare, usual, out, clock });
    this.ring = [new Float32Array(window * 4), new Float32Array(window * 4)];
    this.first = first; // the first sample that counts; everything before it is silence
    this.captured = first;
    this.next = first; // where the next slice starts
    this.tail = null;
    this.busy = false;
    this.missed = this.done = 0;
  }
  add(start, left, right) {
    const size = this.window * 4;
    for (let i = 0; i < left.length; i++) {
      const at = (start + i) % size;
      this.ring[0][at] = left[i];
      this.ring[1][at] = right[i];
    }
    this.captured = start + left.length;
  }
  read(from, length) {
    const size = this.window * 4;
    return this.ring.map((channel) => {
      const piece = new Float32Array(length);
      for (let i = Math.max(0, this.first - from); i < length; i++) piece[i] = channel[(from + i) % size];
      return piece;
    });
  }
  /** Works through every slice that is ready. */
  async run() {
    if (this.busy) return;
    this.busy = true;
    const { every } = this.plan, length = every + FADE;
    try {
      while (!this.closed && this.captured >= this.next + length + AHEAD) {
        const end = this.next + length + AHEAD;
        // Would the big model be done before this slice has to be heard? If not, the small one takes it.
        const deadline = this.next + length + AHEAD + this.spare;
        const raw = this.clock() + this.usual > deadline;
        let piece;
        if (raw) {
          piece = this.read(this.next, length);
          this.usual *= 0.85; // keep trying: the computer may be free again
          this.missed++;
        } else {
          const began = this.clock();
          const voices = await this.separate(this.read(end - this.window, this.window));
          if (this.closed) return;
          this.usual = Math.max(this.usual * 0.7 + (this.clock() - began) * 0.3, this.clock() - began);
          piece = voices.map((channel) => channel.slice(this.window - AHEAD - length, this.window - AHEAD));
          this.done++;
        }
        const ready = piece.map((channel, c) => {
          const send = channel.slice(0, every);
          for (let i = 0; i < FADE; i++) {
            const g = (i + 0.5) / FADE;
            send[i] = send[i] * g + (this.tail ? this.tail.piece[c][i] * (1 - g) : 0);
          }
          return send;
        });
        const mixed = raw || this.tail?.raw;
        this.tail = { raw, piece: piece.map((channel) => channel.slice(every)) };
        const start = this.next;
        this.next += every;
        await this.out(start, ready[0], ready[1], raw ? every : mixed ? FADE : 0);
      }
    } finally {
      this.busy = false;
    }
  }
}
