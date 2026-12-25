// Reads the pieces of sound a page hands to its player, as they arrive: MP4 or WebM, cut anywhere.
// It finds the header and every complete piece with its time. The browser itself does the decoding.

const join = (a, b) => {
  if (!a.length) return b;
  const all = new Uint8Array(a.length + b.length);
  all.set(a);
  all.set(b, a.length);
  return all;
};

/**
 * One stream of sound. push() takes bytes as the page appends them, and returns the pieces that are
 * now complete: { header, data, time }, where `time` is in seconds and may be null if it isn't given.
 */
export function reader(type) {
  return /mp4/.test(type) ? new Mp4() : /webm/.test(type) ? new WebM() : null;
}

class Stream {
  rest = new Uint8Array(0);
  header = null;
  /** The page starts over in the middle of a piece. */
  reset() {
    this.rest = new Uint8Array(0);
    this.piece = null;
  }
}

class Mp4 extends Stream {
  scale = 0;
  push(bytes) {
    this.rest = join(this.rest, bytes);
    const found = [];
    for (;;) {
      const box = this.box(this.rest, 0);
      if (!box || box.end > this.rest.length) break;
      const data = this.rest.slice(0, box.end);
      this.rest = this.rest.slice(box.end);
      if (box.name === "ftyp") this.start = data;
      if (box.name === "moov") {
        this.header = join(this.start ?? new Uint8Array(0), data);
        this.scale = this.timescale(data);
        this.locked = this.has(data, "encv") || this.has(data, "enca") || this.has(data, "pssh");
      }
      if (box.name === "moof") this.piece = data;
      if (box.name === "mdat" && this.piece && this.header) {
        found.push({ header: this.header, data: join(this.piece, data), time: this.time(this.piece) });
        this.piece = null;
      }
    }
    return found;
  }
  box(data, at) {
    if (data.length < at + 8) return null;
    const view = new DataView(data.buffer, data.byteOffset);
    let size = view.getUint32(at), head = 8;
    if (size === 1) {
      if (data.length < at + 16) return null;
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    }
    if (size < head) size = 2 ** 40; // "to the end": never complete for us
    return { name: String.fromCharCode(...data.subarray(at + 4, at + 8)), body: at + head, end: at + size };
  }
  /** Walks down a path of boxes, like moof/traf/tfdt. */
  find(data, path, from = 0, to = data.length) {
    for (let at = from; at < to; ) {
      const box = this.box(data, at);
      if (!box || box.end > to) return null;
      if (box.name === path[0]) return path.length === 1 ? box : this.find(data, path.slice(1), box.body, box.end);
      at = box.end;
    }
    return null;
  }
  has(data, name) {
    const [a, b, c, d] = [...name].map((letter) => letter.charCodeAt(0));
    for (let i = 0; i + 3 < data.length; i++) if (data[i] === a && data[i + 1] === b && data[i + 2] === c && data[i + 3] === d) return true;
    return false;
  }
  timescale(moov) {
    const box = this.find(moov, ["moov", "trak", "mdia", "mdhd"]);
    if (!box) return 0;
    const view = new DataView(moov.buffer, moov.byteOffset);
    return view.getUint32(box.body + (view.getUint8(box.body) === 1 ? 20 : 12));
  }
  time(moof) {
    const box = this.find(moof, ["moof", "traf", "tfdt"]);
    if (!box || !this.scale) return null;
    const view = new DataView(moof.buffer, moof.byteOffset);
    return (view.getUint8(box.body) === 1 ? Number(view.getBigUint64(box.body + 4)) : view.getUint32(box.body + 4)) / this.scale;
  }
}

const ID = { EBML: 0x1a45dfa3, SEGMENT: 0x18538067, CLUSTER: 0x1f43b675, TIMECODE: 0xe7, INFO: 0x1549a966, SCALE: 0x2ad7b1, TRACKS: 0x1654ae6b, ENCRYPTION: 0x5035 };
class WebM extends Stream {
  scale = 1e-3;
  parts = [];
  push(bytes) {
    this.rest = join(this.rest, bytes);
    const found = [];
    for (;;) {
      const item = this.element(this.rest, 0);
      if (!item) break;
      // A segment is only a wrapper: step inside.
      if (item.id === ID.SEGMENT) {
        this.parts.push(this.wrapper(this.rest.slice(0, item.body)));
        this.rest = this.rest.slice(item.body);
        continue;
      }
      if (item.id === ID.CLUSTER && item.size === null) {
        // Length not given: it ends where the next one begins.
        const next = this.next(this.rest, item.body);
        if (next === null) break;
        item.end = next;
      }
      if (item.end > this.rest.length) break;
      const data = this.rest.slice(0, item.end);
      this.rest = this.rest.slice(item.end);
      if (item.id === ID.CLUSTER) {
        this.header ??= this.parts.reduce(join, new Uint8Array(0));
        found.push({ header: this.header, data, time: this.time(data, item.body) });
        continue;
      }
      if (item.id === ID.EBML) {
        this.parts = [];
        this.header = null;
      }
      if (item.id === ID.INFO) this.scale = (this.number(data, item.body, data.length, ID.SCALE) ?? 1e6) / 1e9;
      if (item.id === ID.TRACKS) this.locked = this.contains(data, [0x50, 0x35]);
      if (item.id === ID.EBML || item.id === ID.INFO || item.id === ID.TRACKS) this.parts.push(data);
    }
    return found;
  }
  /** The wrapper again, with its length marked as unknown, since we pass on only some of what was inside. */
  wrapper(bytes) {
    return Uint8Array.from([...bytes.subarray(0, 4), 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  }
  element(data, at) {
    const id = this.vint(data, at, true);
    if (!id) return null;
    const size = this.vint(data, id.next, false);
    if (!size) return null;
    return { id: id.value, size: size.value, body: size.next, end: size.value === null ? Infinity : size.next + size.value };
  }
  vint(data, at, keep) {
    if (at >= data.length) return null;
    const first = data[at];
    let length = 1;
    while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
    if (length > 8 || at + length > data.length) return null;
    let value = keep ? first : first & (0xff >> length), unknown = !keep && value === 0xff >> length;
    for (let i = 1; i < length; i++) {
      value = value * 256 + data[at + i];
      unknown &&= data[at + i] === 0xff;
    }
    return { value: unknown ? null : value, next: at + length };
  }
  next(data, at) {
    while (at < data.length) {
      const item = this.element(data, at);
      if (!item) return null;
      if (item.id === ID.CLUSTER || item.id === ID.EBML || item.id === ID.SEGMENT) return at;
      if (item.size === null) return null;
      at = item.end;
    }
    return null;
  }
  number(data, from, to, wanted) {
    for (let at = from; at < to; ) {
      const item = this.element(data, at);
      if (!item || item.size === null) return null;
      if (item.id === wanted) {
        let value = 0;
        for (let i = item.body; i < item.end; i++) value = value * 256 + data[i];
        return value;
      }
      at = item.end;
    }
    return null;
  }
  contains(data, bytes) {
    for (let i = 0; i + 1 < data.length; i++) if (data[i] === bytes[0] && data[i + 1] === bytes[1]) return true;
    return false;
  }
  time(cluster, body) {
    const ticks = this.number(cluster, body, cluster.length, ID.TIMECODE);
    return ticks === null ? null : ticks * this.scale;
  }
}
