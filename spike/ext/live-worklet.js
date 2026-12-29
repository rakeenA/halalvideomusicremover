// Hands live sound to the engine, and plays the cleaned sound exactly `delay` samples
// later. If a cleaned sample has not arrived in time, silence is played in its place.
const BLOCK = 2048;
registerProcessor("live", class extends AudioWorkletProcessor {
  constructor({ processorOptions: { delay, record } }) {
    super();
    this.delay = delay;
    this.size = 1 << Math.ceil(Math.log2(delay + sampleRate * 14));
    this.ring = [new Float32Array(this.size), new Float32Array(this.size)];
    this.ready = 0; // cleaned samples received so far
    this.now = 0; // samples captured so far
    this.block = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    this.late = 0;
    this.quiet = this.quietIn = 1e9;
    this.tape = record ? { in: [], out: [] } : null;
    this.port.onmessage = ({ data }) => {
      if (data.pipe) {
        this.pipe = data.pipe;
        this.pipe.onmessage = ({ data }) => this.receive(data);
      }
      if (data.give) this.port.postMessage({ recording: this.tape });
    };
  }
  receive({ start, left, right }) {
    if (start !== this.ready) return; // out of order: leave silence rather than guess
    for (let i = 0; i < left.length; i++) {
      const at = (start + i) & (this.size - 1);
      this.ring[0][at] = left[i];
      this.ring[1][at] = right[i];
    }
    this.ready += left.length;
  }
  process([input], [output]) {
    const length = output[0].length;
    const left = input[0] ?? new Float32Array(length);
    const right = input[1] ?? left;
    for (let i = 0; i < length; i++) {
      const n = this.now + i;
      this.block[0][n % BLOCK] = left[i];
      this.block[1][n % BLOCK] = right[i];
      if (n % BLOCK === BLOCK - 1 && this.pipe) {
        const copy = this.block.map((channel) => channel.slice());
        this.pipe.postMessage({ start: n + 1 - BLOCK, left: copy[0], right: copy[1] }, copy.map((c) => c.buffer));
      }
      const from = n - this.delay;
      const have = from >= 0 && from < this.ready;
      if (from >= 0 && !have) this.late++;
      const at = from & (this.size - 1);
      output[0][i] = have ? this.ring[0][at] : 0;
      output[1][i] = have ? this.ring[1][at] : 0;
      if (Math.abs(left[i]) > 0.1) {
        if (this.quietIn > sampleRate / 2) this.port.postMessage({ heard: currentTime + i / sampleRate });
        this.quietIn = 0;
      } else this.quietIn++;
      // Test beeps: the first loud sample after a silence.
      if (Math.abs(output[0][i]) > 0.1) {
        if (this.quiet > sampleRate / 2) this.port.postMessage({ beep: currentTime + i / sampleRate });
        this.quiet = 0;
      } else this.quiet++;
    }
    if (this.tape) { this.tape.in.push(left.slice()); this.tape.out.push(output[0].slice()); }
    this.now += length;
    if (this.now % (sampleRate * 2) < length) this.port.postMessage({ count: { late: this.late, played: this.now } });
    return true;
  }
});
