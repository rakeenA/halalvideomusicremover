// Hands live sound to the engine and plays the cleaned sound exactly `delay` samples later.
// A sample that has not been cleaned in time is replaced by silence, never by the original.
const BLOCK = 512, SIZE = 1 << 19;

registerProcessor("cleaner", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = [new Float32Array(SIZE), new Float32Array(SIZE)];
    this.block = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    this.now = 0; // samples heard so far
    this.epoch = 0;
    this.first = this.ready = Infinity; // cleaned sound exists for first <= n < ready
    this.delay = 0;
    this.late = this.played = 0;
    this.level = 0; // short fade at every start, so it never clicks
    this.port.onmessage = ({ data }) => {
      if (data.pipe) {
        this.pipe = data.pipe;
        this.pipe.onmessage = ({ data }) => this.receive(data);
      }
      if (data.restart) this.restart(data.restart);
      if (data.record) this.tape = { in: [], out: [], from: this.now, time: currentTime };
      if (data.giveRecording) this.port.postMessage({ recording: this.tape });
    };
  }
  /** Forget everything heard so far, and go on from the next block with this mode and delay. */
  restart({ mode, delay, plan }) {
    const at = Math.ceil(this.now / BLOCK) * BLOCK;
    this.epoch++;
    this.delay = delay;
    this.first = this.ready = at;
    this.level = 0;
    this.pipe.postMessage({ restart: { epoch: this.epoch, at, mode, usePlan: plan } });
  }
  receive({ epoch, start, left, right }) {
    if (epoch !== this.epoch || start !== this.ready) return;
    for (let i = 0; i < left.length; i++) {
      this.ring[0][(start + i) % SIZE] = left[i];
      this.ring[1][(start + i) % SIZE] = right[i];
    }
    this.ready = start + left.length;
  }
  process([input], [output]) {
    const [outLeft, outRight] = output, length = outLeft.length;
    const left = input[0], right = input[1] ?? left;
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
      if (n >= this.ready) {
        this.late++;
        this.level = 0;
        continue;
      }
      this.level = Math.min(1, this.level + 1 / 256);
      outLeft[i] = this.ring[0][n % SIZE] * this.level;
      outRight[i] = this.ring[1][n % SIZE] * this.level;
    }
    if (this.tape) {
      this.tape.in.push(Float32Array.from(left ?? outLeft.map(() => 0)));
      this.tape.out.push(outLeft.slice());
    }
    if (this.now % 44032 < length) this.port.postMessage({ count: { late: this.late, played: this.played } });
    return true;
  }
});
