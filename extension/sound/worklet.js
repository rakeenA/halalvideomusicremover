// Hands live sound to the engine, and plays cleaned sound when it is due.
// What has not been cleaned in time is replaced by silence, never by the original.
// Cleaned sound is numbered by when we heard it, and is played `delay` samples later.
const BLOCK = 512, SIZE = 1 << 19, BLOCKS = SIZE / BLOCK;

/** A tone far above speech, which the page plays once so that we can time how long sound takes to reach us. */
const BLIP = 19000;

class Shelf {
  constructor() {
    this.left = new Float32Array(SIZE);
    this.right = new Float32Array(SIZE);
    this.label = new Int32Array(BLOCKS).fill(-1); // which block lies in each place
  }
  put(start, left, right) {
    for (let i = 0; i < left.length; i += BLOCK) {
      const number = (start + i) / BLOCK;
      if (number < 0) continue;
      const place = number % BLOCKS;
      this.left.set(left.subarray(i, i + BLOCK), place * BLOCK);
      this.right.set(right.subarray(i, i + BLOCK), place * BLOCK);
      this.label[place] = number;
    }
  }
  has(n) {
    const number = Math.floor(n / BLOCK);
    return number >= 0 && this.label[number % BLOCKS] === number;
  }
  clear() {
    this.label.fill(-1);
  }
}

registerProcessor("cleaner", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.shelf = new Shelf();
    this.block = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    this.now = 0; // samples heard so far
    this.epoch = 0;
    this.first = Infinity; // the first sample that counts
    this.delay = 0;
    this.level = 0; // short fade at every start, so it never clicks
    this.late = this.played = 0;
    this.time = 0; // samples since the start, also while standing still
    this.zero = 0; // samples in a row without any sound at all
    this.port.onmessage = ({ data }) => {
      if (data.pipe) {
        this.pipe = data.pipe;
        this.pipe.onmessage = ({ data }) => data.epoch === this.epoch && this.shelf.put(data.start, data.left, data.right);
      }
      if (data.restart) this.restart(data.restart);
      if ("rest" in data) this.rest = data.rest ? { since: this.time, loud: 0 } : null;
      if (data.listen) this.ear = { left: Math.round((sampleRate * 3) / 128), usual: 1e-7, since: null, blocks: 0 };
    };
  }
  /** Forget everything heard so far, and go on from the next block in this mode. */
  restart({ mode, delay, plan }) {
    const at = Math.ceil(this.now / BLOCK) * BLOCK;
    this.epoch++;
    this.delay = delay;
    this.first = at;
    this.level = 0;
    this.shelf.clear();
    this.pipe.postMessage({ restart: { epoch: this.epoch, at, mode, delay, plan } });
  }
  /**
   * Waits for the blip: how strong is that one pitch in this block, compared with the blocks before?
   * Each block is faded in and out first. Cut off sharply, a loud word would seem to hold every pitch there is.
   * A click really does hold them all, but only for a moment: the blip lasts.
   */
  hark(sound) {
    let re = 0, im = 0;
    for (let i = 0; i < sound.length; i++) {
      const turn = (2 * Math.PI * BLIP * i) / sampleRate;
      const part = sound[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / sound.length));
      re += part * Math.cos(turn);
      im += part * Math.sin(turn);
    }
    const power = (re * re + im * im) / sound.length ** 2;
    if (power > 5e-6 && power > this.ear.usual * 30) {
      this.ear.since ??= currentTime;
      if (++this.ear.blocks < 3) return;
      this.port.postMessage({ blip: this.ear.since });
      this.ear = null;
    } else {
      this.ear.since = null;
      this.ear.blocks = 0;
      this.ear.usual += (power - this.ear.usual) * 0.1;
      if (--this.ear.left <= 0) this.ear = null;
    }
  }
  /**
   * All we can see on the page is paused, so we stand still too. But is it really quiet? What plays inside another site's
   * frame can't be seen, only heard: a second of sound in all, not counting what was still on its way. A short ping isn't enough.
   */
  doze(left, length) {
    let power = 0;
    if (left && this.time - this.rest.since > sampleRate / 2) for (const v of left) power += v * v;
    this.rest.loud = Math.max(0, this.rest.loud + (power > 1e-6 * length ? length : -length / 4));
    if (this.rest.loud < sampleRate) return;
    this.port.postMessage({ unseen: true });
    this.rest.loud = 0;
  }
  process([input], [output]) {
    const [outLeft, outRight] = output, length = outLeft.length;
    const left = input[0], right = input[1] ?? left;
    if (this.ear && left) this.hark(left);
    this.time += length;
    this.zero = left?.some((v) => v !== 0) || (right && right !== left && right.some((v) => v !== 0)) ? 0 : this.zero + length;
    if (this.time % 44032 < length) this.port.postMessage({ count: { late: this.late, played: this.played, zero: this.zero } });
    if (this.rest) {
      this.zero = 0; // a paused page is no silent one
      this.doze(left, length);
      return true;
    }
    for (let i = 0; i < length; i++, this.now++) {
      const at = this.now % BLOCK, n = this.now - this.delay;
      this.block[0][at] = left ? left[i] : 0;
      this.block[1][at] = left ? right[i] : 0;
      if (at === BLOCK - 1 && this.epoch) {
        const [l, r] = this.block.map((channel) => channel.slice());
        this.pipe.postMessage({ start: this.now + 1 - BLOCK, left: l, right: r }, [l.buffer, r.buffer]);
      }
      if (n < this.first) continue;
      this.played++;
      if (!this.shelf.has(n)) {
        this.late++;
        this.level = 0;
        continue;
      }
      this.level = Math.min(1, this.level + 1 / 256);
      outLeft[i] = this.shelf.left[n % SIZE] * this.level;
      outRight[i] = this.shelf.right[n % SIZE] * this.level;
    }
    return true;
  }
});
