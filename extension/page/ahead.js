// Passes on what the tap hears, for the one video that matters, and keeps the sound part
// informed of exactly where that video is.
(globalThis.musicRemover ??= {}).Ahead ??= class Ahead {
  constructor(send) {
    Object.assign(this, { send, addresses: new Map(), entries: [], sent: 0, source: null, here: false });
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    port1.onmessage = ({ data }) => {
      if (data.here) this.here = true;
      else if (data.address) this.addresses.set(data.address, data.source);
      else {
        this.entries.push(data);
        if (this.entries.length > 4000) this.entries.splice(0, 1000);
        if (data.source === this.source) this.pass(data);
      }
    };
    window.postMessage("music-remover: listen", "*", [port2]);
  }
  /** Can this video be cleaned ahead of time? */
  suits(video) {
    const source = this.addresses.get(video.currentSrc);
    return this.here && source !== undefined && video.playbackRate === 1 && Number.isFinite(video.duration) && this.entries.some((entry) => entry.source === source);
  }
  follow(video) {
    const source = video ? this.addresses.get(video.currentSrc) : null;
    if (video === this.video && source === this.source) return;
    this.video = video;
    this.source = source;
    clearInterval(this.timer);
    if (!video) return;
    this.send({ ahead: { fresh: true } });
    for (const entry of this.entries) if (entry.source === source) this.pass(entry);
    const where = () => {
      if (this.video !== video) return;
      this.send({ ahead: { media: video.currentTime, at: performance.timeOrigin + performance.now(), still: video.paused || video.seeking || video.readyState < 3, end: video.duration } });
    };
    // Each frame says when it is on screen and which moment it shows: better than any clock.
    const frame = (now, { mediaTime, expectedDisplayTime }) => {
      if (this.video !== video) return;
      video.requestVideoFrameCallback(frame);
      if (now - (this.last ?? 0) < 400) return;
      this.last = now;
      if (!video.paused && !video.seeking) this.send({ ahead: { media: mediaTime, at: performance.timeOrigin + expectedDisplayTime, still: false, end: video.duration } });
    };
    video.requestVideoFrameCallback(frame);
    this.listen?.abort();
    this.listen = new AbortController();
    for (const name of ["pause", "seeking", "seeked", "playing", "waiting"]) video.addEventListener(name, where, { signal: this.listen.signal });
    this.timer = setInterval(() => { if (document.hidden || video.paused) where(); }, 1000);
    where();
  }
  pass({ stream, type, offset, bytes, reset }) {
    if (reset) return this.send({ ahead: { stream, type, reset } });
    let text = "";
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    this.send({ ahead: { stream, type, offset, data: btoa(text) } });
  }
  stop() {
    this.follow(null);
    this.listen?.abort();
    this.port.postMessage("stop");
    this.port.close();
  }
};
