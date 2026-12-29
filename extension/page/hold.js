// Shows a video a little late, so its picture matches the cleaned sound.
// Frames are only drawn on screen. They are never read, stored in a file or sent anywhere.
(() => {
class Slot {
  constructor(due, media) {
    Object.assign(this, { due, media });
  }
  close() {
    this.closed = true;
    this.picture?.close();
  }
}
class Stopwatch {
  total = 0;
  since = performance.now();
  run(on) {
    if (on === (this.since !== null)) return;
    this.total = this.read();
    this.since = on ? performance.now() : null;
  }
  /** Show this much from now on. */
  set(total, on) {
    this.total = total;
    this.since = on ? performance.now() : null;
  }
  read() {
    return this.total + (this.since === null ? 0 : performance.now() - this.since);
  }
}

(globalThis.musicRemover ??= {}).Hold ??= class Hold {
  /** @param video the element  @param delay seconds to hold back  @param lag seconds Chrome's sound arrives late */
  constructor(video, { delay, lag, onWait }) {
    Object.assign(this, { video, onWait, lag });
    this.queue = [];
    this.stats = { shown: 0, dropped: 0, failed: 0 };
    this.taken = new Stopwatch(); // runs while the page plays
    this.played = new Stopwatch(); // the same, as heard: `lag` later
    this.turns = new Set(); // stops and starts on their way to it
    this.canvas = musicRemover.mark(document.createElement("canvas"), "picture");
    this.pen = this.canvas.getContext("2d", { alpha: false });
    this.captions = new musicRemover.Captions(video, this.canvas);
    this.listen = new AbortController();
    const on = (target, names, act) => names.split(" ").forEach((name) => target.addEventListener(name, (event) => event.isTrusted && act(event), { signal: this.listen.signal, passive: true }));
    on(video, "pause", () => video.ended || this.run(false)); // at the end, what is still on its way plays out
    on(video, "play", () => {
      this.run(true);
      if (this.fresh) this.onWait?.(this.hold / 1000);
    });
    // An advert, or the next video, in the same place: that is no jump. Both picture and sound simply go on.
    on(video, "emptied", () => {
      this.swapped = true;
      if (video.paused) this.run(false); // no "pause" comes when a player changes what it plays
    });
    on(video, "seeking", () => this.swapped || this.continues() || this.jump());
    on(document, "fullscreenchange", () => this.place(true));
    on(document, "visibilitychange", () => document.hidden || this.wake());
    on(video, "pointermove", () => this.reveal());
    this.watcher = new ResizeObserver(() => this.place(true));
    this.watcher.observe(video);
    this.setDelay(delay);
    if (video.paused) this.run(false);
    this.place(true);
    this.draw(video);
    this.flush();
    video.requestVideoFrameCallback((now, frame) => this.take(now, frame));
    requestAnimationFrame(() => this.show());
  }
  /** Better measured now. What is on its way moves along, so nothing jumps by more than the difference. */
  setLag(lag) {
    const change = (lag - this.lag) * 1000;
    this.lag = lag;
    this.hold += change;
    if (this.taken.since === null) this.played.total += change; // standing still: it will start that much later
    for (const slot of this.queue) slot.due += change;
  }
  setDelay(delay) {
    this.hold = (delay + this.lag) * 1000;
    // Keep a few seconds of frames affordable, on small computers above all.
    this.budget = ((navigator.deviceMemory ?? 8) <= 4 ? 180e6 : 380e6) / 4 / Math.max(0.5, delay + this.lag);
  }
  run(playing) {
    this.taken.run(playing);
    const turn = setTimeout(() => { this.turns.delete(turn); this.played.run(playing); }, this.lag * 1000); // every stop and start, however short
    this.turns.add(turn);
  }
  /** Seen again. Chrome lets the clocks of a hidden page run late, so set the second one by the first. */
  wake() {
    const playing = this.taken.since !== null;
    for (const turn of this.turns) clearTimeout(turn);
    this.turns.clear();
    this.played.set(this.taken.read() + (playing ? 0 : this.lag * 1000), playing);
    this.flush();
  }
  /** Not every "seek" is a jump: a video may loop, or its player may hop over a tiny hole. */
  continues() {
    const { loop, duration, currentTime } = this.video, before = this.lastMedia ?? -1;
    return Math.abs(currentTime - before) < 0.4 || (loop && currentTime < 0.4 && (document.hidden || duration - before < 1));
  }
  jump() {
    this.jumped = true; // read by the page script, which tells the sound part
    this.flush();
  }
  /** What was on its way no longer matters. */
  flush() {
    for (const slot of this.queue) slot.close();
    this.queue = [];
    this.captions.clear();
    this.fresh = true;
    if (!this.video.paused) this.onWait?.(this.hold / 1000);
  }

  take(now, frame) {
    if (this.stopped) return;
    this.video.requestVideoFrameCallback((now, frame) => this.take(now, frame));
    this.lastMedia = frame.mediaTime;
    this.swapped = false;
    if (this.video.paused || this.video.seeking) return this.draw(this.video, frame.mediaTime); // looking around while paused
    if (this.fresh) {
      this.fresh = false;
      this.draw(this.video, frame.mediaTime); // where we are, while the sound catches up
    }
    const gap = (now - (this.lastTake ?? 0)) / 1000;
    this.lastTake = now;
    if (gap < 0.2) this.rate = (this.rate ?? 1 / gap) * 0.95 + (1 / gap) * 0.05;
    const shown = this.box?.width ? (this.box.width * devicePixelRatio) / frame.width : 1;
    const wanted = frame.width * frame.height * Math.min(1, shown) ** 2;
    let perSecond = this.rate ?? 30;
    // At 60 frames a second, a sharp picture at 30 is worth more than a blurred one at 60.
    if (perSecond > 45 && wanted * perSecond > this.budget * 1.5) {
      perSecond /= 2;
      if ((this.odd = !this.odd)) return;
    }
    const scale = Math.min(1, shown, Math.sqrt(this.budget / perSecond / (frame.width * frame.height)));
    const slot = new Slot(this.taken.read() + frame.expectedDisplayTime - performance.now() + this.hold, frame.mediaTime);
    this.queue.push(slot);
    createImageBitmap(this.video, scale < 0.98 ? { resizeWidth: Math.max(2, Math.round(frame.width * scale)), resizeHeight: Math.max(2, Math.round(frame.height * scale)), resizeQuality: "medium" } : undefined)
      .then((picture) => (slot.closed ? picture.close() : (slot.picture = picture)), () => { slot.due = -Infinity; this.stats.failed++; this.queue = this.queue.filter((one) => one !== slot); });
  }
  show() {
    if (this.stopped) return;
    requestAnimationFrame(() => this.show());
    const now = this.played.read() + 8;
    // The newest frame that is due and ready. One that isn't ready yet is shown a moment late, not skipped.
    let at = -1;
    for (let i = 0; i < this.queue.length && this.queue[i].due <= now; i++) if (this.queue[i].picture) at = i;
    for (const passed of this.queue.splice(0, Math.max(0, at))) {
      passed.close();
      this.stats.dropped++;
    }
    const next = at >= 0 ? this.queue.shift() : null;
    if (next) {
      this.draw(next.picture, next.media);
      this.stats.shown++;
      this.stats.last = { media: next.media, at: performance.now() };
      this.canvas.dispatchEvent(new Event("held-frame"));
      next.close();
    }
    if ((this.ticks = (this.ticks ?? 0) + 1) % 12 === 0) this.place();
  }
  draw(picture, media = this.video.currentTime) {
    const width = picture.videoWidth ?? picture.width, height = picture.videoHeight ?? picture.height;
    if (!width) return;
    // One size for the whole video; the page's own layout decides how large it looks.
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height });
    try {
      this.pen.drawImage(picture, 0, 0);
    } catch {
      this.stats.failed++;
    }
    this.captions.at(media);
  }

  /** Lie exactly over the video, whatever the page does with it. */
  place(sure) {
    const { video, canvas } = this;
    if (this.stopped || !video.isConnected) return;
    if (video.nextSibling !== canvas) video.after(canvas);
    const alone = document.fullscreenElement === video || video.getRootNode().fullscreenElement === video;
    if (alone !== this.alone) {
      this.alone = alone;
      if (alone) {
        canvas.popover = "manual"; // the only way to be seen above a video that fills the screen by itself
        canvas.showPopover();
      } else if (canvas.popover) {
        canvas.hidePopover();
        canvas.popover = null;
      }
      sure = true;
    }
    const box = (this.box = video.getBoundingClientRect());
    if (!sure) {
      const mine = canvas.getBoundingClientRect();
      if (["left", "top", "width", "height"].every((side) => Math.abs(mine[side] - box[side]) < 1)) return;
    }
    const look = getComputedStyle(video);
    const set = (style) => { for (const [name, value] of Object.entries(style)) canvas.style.setProperty(name, value, "important"); };
    set({
      display: "block", "pointer-events": "none", margin: "0", padding: "0", border: "0", "max-width": "none", "max-height": "none", "min-width": "0", "min-height": "0",
      "object-fit": look.objectFit === "fill" ? "contain" : look.objectFit, "object-position": look.objectPosition, "border-radius": look.borderRadius,
      transition: "none", animation: "none", visibility: "visible", opacity: look.opacity, filter: look.filter, background: "#000",
    });
    if (alone) return set({ position: "fixed", inset: "0", width: "100vw", height: "100vh", transform: "none", "z-index": "auto" });
    set({
      position: "absolute", inset: "auto", left: `${video.offsetLeft}px`, top: `${video.offsetTop}px`, width: `${video.offsetWidth}px`, height: `${video.offsetHeight}px`,
      transform: look.transform, "transform-origin": look.transformOrigin, "z-index": look.zIndex,
    });
    // Some pages place things in ways the numbers above don't tell. Look, and correct.
    const got = canvas.getBoundingClientRect();
    if (look.transform === "none" && (Math.abs(got.left - box.left) > 1 || Math.abs(got.top - box.top) > 1)) {
      set({ left: `${video.offsetLeft + box.left - got.left}px`, top: `${video.offsetTop + box.top - got.top}px` });
    }
  }
  /** The browser's own controls are part of the video, so uncover them while they are wanted. */
  reveal() {
    if (!this.video.controls) return;
    this.canvas.style.setProperty("clip-path", "inset(0 0 72px 0)");
    clearTimeout(this.cover);
    this.cover = setTimeout(() => this.canvas.style.removeProperty("clip-path"), 2600);
  }
  stop() {
    this.stopped = true;
    this.listen.abort();
    this.watcher.disconnect();
    clearTimeout(this.cover);
    for (const slot of this.queue) slot.close();
    this.captions.stop();
    this.canvas.remove();
  }
};
})();
