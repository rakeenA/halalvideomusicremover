// Hands live sound to the engine, and plays cleaned sound when it is due.
// What has not been cleaned in time is replaced by silence, never by the original.
//
// There are two shelves of cleaned sound. "live" is numbered by when we heard it, and is played
// `delay` samples later. "early" is numbered by its place in the video, was cleaned before it was
// due, and is played exactly when the video gets there. Where both have something, early wins.
const BLOCK = 512, SIZE = 1 << 19, BLOCKS = SIZE / BLOCK;

/** A test tone far above speech, which the page plays once so that we can time how long sound takes to reach us. */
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
    this.live = new Shelf();
    this.early = new Shelf();
    this.block = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    this.now = 0; // samples heard so far
    this.epoch = 0;
    this.first = Infinity; // the first live sample that counts
    this.delay = 0;
    this.shift = this.aim = null; // from `now` to the place in the video
    this.source = null;
    this.volume = this.wanted = 1; // the page's own volume: already in live sound, not in early sound
    this.level = 0; // short fade at every start, so it never clicks
    this.late = this.played = this.before = 0;
    this.port.onmessage = ({ data }) => {
      if (data.pipe) {
        this.pipe = data.pipe;
        this.pipe.onmessage = ({ data }) => data.epoch === this.epoch && (data.early ? this.early : this.live).put(data.start, data.left, data.right);
      }
      if (data.restart) this.restart(data.restart);
      if (data.place) this.follow(data.place);
      if (data.listen) this.ear = { left: Math.round((sampleRate * 3) / 128), usual: 1e-7 };
      if ("volume" in data) this.wanted = data.volume;
      if (data.record) this.tape = { in: [], out: [], from: this.now, time: currentTime };
      if (data.giveRecording) this.port.postMessage({ recording: this.tape });
    };
  }
  /** Forget everything heard so far, and go on from the next block in this mode. */
  restart({ mode, delay, plan }) {
    const at = Math.ceil(this.now / BLOCK) * BLOCK;
    this.epoch++;
    this.mode = mode;
    this.delay = delay;
    this.first = at;
    this.source = this.shift = null;
    this.live.clear();
    this.early.clear();
    this.pipe.postMessage({ restart: { epoch: this.epoch, at, mode, delay, plan } });
  }
  /** The video shows sample `media` at the moment `time` of our clock, or stands still. */
  follow({ media, time, still }) {
    if (still) {
      this.shift = null;
      return;
    }
    const aim = Math.round(media - (this.now - (currentTime - time) * sampleRate));
    if (this.shift === null || Math.abs(aim - this.shift) > sampleRate * 0.04) {
      this.shift = aim;
      this.source = null;
    }
    this.aim = aim;
  }
  /** Waits for the blip: how strong is that one pitch in this block, compared with the blocks before? */
  hark(sound) {
    let re = 0, im = 0;
    for (let i = 0; i < sound.length; i++) {
      const turn = (2 * Math.PI * BLIP * i) / sampleRate;
      re += sound[i] * Math.cos(turn);
      im += sound[i] * Math.sin(turn);
    }
    const power = (re * re + im * im) / sound.length ** 2;
    if (power > 4e-6 && power > this.ear.usual * 30) {
      this.port.postMessage({ blip: currentTime });
      this.ear = null;
    } else {
      this.ear.usual += (power - this.ear.usual) * 0.1;
      if (--this.ear.left <= 0) this.ear = null;
    }
  }
  process([input], [output]) {
    const [outLeft, outRight] = output, length = outLeft.length;
    const left = input[0], right = input[1] ?? left;
    if (this.ear && left) this.hark(left);
    // Small differences are walked off one sample at a time, too little to hear.
    if (this.shift !== null && Math.abs(this.aim - this.shift) > 40) this.shift += Math.sign(this.aim - this.shift);
    for (let i = 0; i < length; i++, this.now++) {
      const at = this.now % BLOCK, n = this.now - this.delay;
      this.block[0][at] = left ? left[i] : 0;
      this.block[1][at] = left ? right[i] : 0;
      if (at === BLOCK - 1 && this.epoch) {
        const [l, r] = this.block.map((channel) => channel.slice());
        this.pipe.postMessage({ start: this.now + 1 - BLOCK, left: l, right: r }, [l.buffer, r.buffer]);
      }
      const place = this.mode === "early" && this.shift !== null ? this.now + this.shift : -1;
      const source = place >= 0 && this.early.has(place) ? this.early : n >= this.first && this.live.has(n) ? this.live : null;
      if (n >= this.first) this.played++;
      if (!source && n >= this.first && (this.mode !== "early" || this.shift !== null)) this.late++;
      if (source === this.early) this.before++;
      if (source !== this.source) {
        this.source = source;
        this.level = 0;
      }
      if (!source) continue;
      this.level = Math.min(1, this.level + 1 / 256);
      this.volume += (this.wanted - this.volume) * 0.002;
      const from = (source === this.early ? place : n) % SIZE, level = source === this.early ? this.level * this.volume : this.level;
      outLeft[i] = source.left[from] * level;
      outRight[i] = source.right[from] * level;
    }
    if (this.tape) {
      this.tape.in.push(Float32Array.from(left ?? outLeft.map(() => 0)));
      this.tape.out.push(outLeft.slice());
    }
    if (this.now % 44032 < length) this.port.postMessage({ count: { late: this.late, played: this.played, early: this.before } });
    return true;
  }
});
