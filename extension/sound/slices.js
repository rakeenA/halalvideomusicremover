// Turns a model that needs a long stretch of sound into one that runs live.
//
// Every `every` samples the newest window is separated again, and only a slice near its end
// is used: late enough to be recent, with AHEAD samples after it so the model has heard what
// comes next. Slices are cross-faded over FADE samples.
import { middle } from "./chain.js";
import { AHEAD, FADE } from "./plan.js";

export class Slices {
  /**
   * window    samples the model hears at once
   * separate  async (stereo, patience) => voices, or null if they are not there after `patience` samples
   * every     samples per slice
   * first     the first sample that counts; everything before it is taken as silence
   * spare     samples the model may take, from the moment a slice is complete
   * out       async (start, left, right, raw, original) => void, called in order and without gaps;
   *           the first `raw` samples hold sound the model did not clean
   * clock     the time now, in samples
   */
  constructor(options) {
    Object.assign(this, options);
    this.ring = [new Float32Array(this.window * 4), new Float32Array(this.window * 4)];
    this.captured = this.next = this.first;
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
  /** Works through every slice that is complete. */
  async run() {
    if (this.busy) return;
    this.busy = true;
    const { window, every } = this, length = every + FADE;
    try {
      while (!this.closed && this.captured >= this.next + length + AHEAD) {
        const start = this.next, end = start + length + AHEAD, patience = end + this.spare - this.clock();
        const voices = patience > 0 ? await this.separate(this.read(end - window, window), patience) : null;
        if (this.closed) return;
        voices ? this.done++ : this.missed++;
        const raw = !voices;
        const piece = raw ? this.read(start, length) : voices.map((channel) => channel.slice(window - AHEAD - length, window - AHEAD));
        const ready = piece.map((channel, c) => {
          const send = channel.slice(0, every);
          for (let i = 0; i < FADE; i++) {
            const g = (i + 0.5) / FADE;
            send[i] = send[i] * g + (this.tail ? this.tail.piece[c][i] * (1 - g) : 0);
          }
          return send;
        });
        const mixed = this.tail?.raw;
        this.tail = { raw, piece: piece.map((channel) => channel.slice(every)) };
        this.next += every;
        await this.out(start, ready[0], ready[1], raw ? every : mixed ? FADE : 0, middle(this.read(start, every)));
      }
    } finally {
      this.busy = false;
    }
  }
}
