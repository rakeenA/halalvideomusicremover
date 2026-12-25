// Keeps captions with the held picture. The page puts them up on time, which is too early for us.
(globalThis.musicRemover ??= {}).Captions ??= class Captions {
  // Where well-known players keep the captions they draw themselves.
  static PLACES = ".ytp-caption-window-container, .vp-captions, .jw-captions, .vjs-text-track-display, .plyr__captions, .shaka-text-container, .player-timedtext, .bmpui-ui-subtitle-overlay, .fp-captions";

  constructor(video, canvas) {
    Object.assign(this, { video, canvas, mirrors: [] });
    this.words = document.createElement("div");
    this.words.dataset.musicRemover = "captions";
    this.words.style.cssText = "position:absolute;pointer-events:none;text-align:center;white-space:pre-line;color:#fff;font:500 20px/1.35 system-ui,sans-serif;text-shadow:0 0 4px #000,0 1px 2px #000;display:none";
    this.find();
    this.finder = setInterval(() => this.find(), 2000);
  }
  find() {
    let scope = this.video.parentElement;
    for (let i = 0; i < 6 && scope?.parentElement && !scope.querySelector(Captions.PLACES); i++) scope = scope.parentElement;
    for (const place of scope?.querySelectorAll(Captions.PLACES) ?? []) {
      if (place.dataset.musicRemover || this.mirrors.some((mirror) => mirror.place === place)) continue;
      const copy = place.cloneNode(true), waiting = [];
      copy.dataset.musicRemover = "captions";
      copy.removeAttribute("id");
      copy.style.pointerEvents = "none";
      place.after(copy);
      place.style.setProperty("opacity", "0", "important");
      const look = () => waiting.push({ media: this.video.currentTime, inside: [...place.childNodes].map((node) => node.cloneNode(true)) });
      const watcher = new MutationObserver(look);
      watcher.observe(place, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] });
      this.mirrors.push({ place, copy, waiting, watcher });
    }
  }
  /** The picture now showing belongs to this moment of the video. */
  at(media) {
    for (const mirror of this.mirrors) {
      let next;
      // After a jump back, entries from later in the video no longer count.
      while (mirror.waiting.length && (mirror.waiting[0].media <= media || mirror.waiting[0].media > media + 30)) next = mirror.waiting.shift();
      if (next) mirror.copy.replaceChildren(...next.inside);
    }
    const lines = [];
    for (const track of this.video.textTracks) {
      if (track.mode !== "showing" || !/captions|subtitles/.test(track.kind)) continue;
      for (const cue of track.cues ?? []) if (cue.startTime <= media && media < cue.endTime) lines.push(cue.getCueAsHTML?.().textContent ?? cue.text);
    }
    const text = lines.join("\n");
    if (text === this.text) return;
    this.text = text;
    this.words.textContent = text;
    if (!text) return void (this.words.style.display = "none");
    if (this.canvas.nextSibling !== this.words) this.canvas.after(this.words);
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = this.canvas;
    Object.assign(this.words.style, { display: "block", left: `${offsetLeft + offsetWidth * 0.08}px`, width: `${offsetWidth * 0.84}px`, top: "auto", fontSize: `${Math.max(14, offsetHeight * 0.05)}px`, zIndex: this.canvas.style.zIndex });
    this.words.style.top = `${offsetTop + offsetHeight * 0.93 - this.words.offsetHeight}px`;
  }
  stop() {
    clearInterval(this.finder);
    this.words.remove();
    for (const { place, copy, watcher } of this.mirrors) {
      watcher.disconnect();
      copy.remove();
      place.style.removeProperty("opacity");
    }
  }
};
