// Turns the pieces of coded sound a page has loaded into plain sound, around where the viewer is.
import { reader } from "./containers.js";
import { RATE } from "./voices.js";

const BEFORE = 3, AFTER = 30; // seconds around the viewer

export class Pieces {
  constructor(out, trouble) {
    Object.assign(this, { out, trouble, streams: new Map(), pieces: [], position: 0, failures: 0 });
    this.decoder = new OfflineAudioContext(2, 1, RATE);
  }
  take({ stream, type, offset, data, reset }) {
    let known = this.streams.get(stream);
    if (!known) this.streams.set(stream, (known = { reader: reader(type), before: null }));
    if (!known.reader) return this.trouble("unknown kind of sound");
    if (reset) return known.reader.reset();
    const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
    for (const { header, data, time } of known.reader.push(bytes)) {
      if (time === null) return this.trouble("no times");
      const before = known.before && known.before.header === header && time > known.before.time && time - known.before.time < 12 ? known.before : null;
      const piece = { header, data, time, offset, from: time + offset, before: before && { data: before.data, time: before.time } };
      known.before = piece;
      this.pieces.push(piece);
    }
    if (known.reader.locked) this.trouble("locked");
    this.work();
  }
  /** Whoever we told has forgotten: decode again what is needed. */
  again() {
    for (const piece of this.pieces) piece.done = false;
    this.work();
  }
  at(seconds) {
    this.position = seconds;
    // Far behind the viewer: forget. If they go that far back, live sound takes over.
    if (this.pieces[0]?.from < seconds - 1200) this.pieces = this.pieces.filter((piece) => piece.from > seconds - 900);
    this.work();
  }
  async work() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (;;) {
        const wanted = this.pieces.filter((piece) => !piece.done && piece.from > this.position - BEFORE - 6 && piece.from < this.position + AFTER).sort((a, b) => (a.from < this.position - 6) - (b.from < this.position - 6) || a.from - b.from)[0];
        if (!wanted || this.closed) break;
        wanted.done = true;
        await this.decode(wanted);
      }
    } finally {
      this.busy = false;
    }
  }
  async decode({ header, data, time, from, before }) {
    // The piece before warms the decoder up, so there is no seam between them.
    const parts = before ? [header, before.data, data] : [header, data], all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of parts) { all.set(part, at); at += part.length; }
    try {
      const sound = await this.decoder.decodeAudioData(all.buffer);
      if (this.closed) return;
      // Begin a little early, over the end of the piece before: decoders drop a few milliseconds there.
      const early = before ? 2048 : 0, skip = before ? Math.round((time - before.time) * RATE) - early : 0, left = sound.getChannelData(0), right = sound.getChannelData(Math.min(1, sound.numberOfChannels - 1));
      if (skip >= 0 && skip < left.length) this.out(Math.round(from * RATE) - early, left.slice(skip), right.slice(skip));
      this.failures = 0;
    } catch (error) {
      if (++this.failures > 2) this.trouble(String(error));
    }
  }
  close() {
    this.closed = true;
    this.pieces = [];
  }
}
