// Runs in every frame of a tab being cleaned: finds what plays, holds its picture, and reports.
// Added again to a page that has it already (its address changed, say): leave the running one alone.
if (!globalThis.musicRemover.alive?.()) globalThis.musicRemover.stop = (() => {
  const { Hold, Pill, still } = globalThis.musicRemover;
  const FEED = /\/(shorts|reels?|clips)(\/|$)|(^|\.)tiktok\.com|(^|\.)snapchat\.com\/spotlight/;
  const top = window === window.top;
  const holds = new Map(), starts = [], known = new WeakMap(), listen = new AbortController();
  let status = { state: "loading" }, port = null, sent = "", over = false, waitUntil = 0, feed = false, blipped = false, casting = false, roots = [document];
  globalThis.musicRemover.goodbye?.remove(); // what the last one left to say
  const pill = top ? new Pill((message) => over ? pill.remove() : port?.postMessage(message.allow ? { allow: embed() } : message)) : null;

  // ---- what plays here ----
  const everything = () => roots.flatMap((root) => [...root.querySelectorAll("video, audio")]);
  const large = (video) => { const box = video.getBoundingClientRect(); return box.width >= 160 && box.height >= 90 ? box.width * box.height : 0; };
  const loud = (media) => !media.muted && media.volume > 0;
  /** Playing, about to, or just over with its last seconds still on their way. */
  const plays = (media) => {
    const notes = known.get(media);
    return (!media.paused && !media.ended && (media.readyState > 1 || holds.has(media))) || notes?.resume || (media.ended && notes?.on && performance.now() - (notes?.ended ?? 0) < (status.delay + status.lag) * 1000 + 100);
  };
  /** Pages built from closed-off parts keep their videos inside them. Look there too, now and then. */
  function explore() {
    roots = [document];
    for (let i = 0; i < roots.length && i < 200; i++) for (const node of roots[i].querySelectorAll("*")) { const inside = node.shadowRoot ?? (node.localName.includes("-") && node instanceof HTMLElement ? chrome.dom?.openOrClosedShadowRoot?.(node) : null); if (inside && !globalThis.musicRemover.ours.has(node)) roots.push(inside); }
    for (const root of roots) if (!known.has(root)) { known.set(root, {}); for (const name of ["play", "playing", "pause", "ended", "volumechange", "loadeddata", "emptied", "encrypted", "seeked", "ratechange", "enterpictureinpicture", "leavepictureinpicture"]) root.addEventListener(name, heard, { capture: true, signal: listen.signal, passive: true }); }
  }
  function heard({ type, target, isTrusted }) {
    if (!isTrusted || !(target instanceof HTMLMediaElement)) return; // a page can make events up
    if (type === "volumechange") still.check(target);
    if (!known.has(target)) known.set(target, {});
    const notes = known.get(target);
    if (type === "encrypted") notes.locked = true;
    if (type === "emptied") notes.source = notes.locked = notes.on = null;
    if (target.ended && (type === "pause" || type === "ended")) notes.ended ??= performance.now();
    else if (type === "playing") notes.ended = null;
    if (type === "playing" && target instanceof HTMLVideoElement && large(target) && loud(target)) {
      const source = target.currentSrc || target;
      if (notes.source !== source) { notes.source = source; starts.push(performance.now()); }
    }
    // Another moment of the video: the sound on its way belongs to the old one.
    const hold = holds.get(target);
    if ((type === "seeked" || type === "playing") && hold?.jumped && !target.paused) {
      hold.jumped = false;
      port?.postMessage({ jumped: true });
    }
    look();
  }

  function look() {
    if (over) return;
    const media = everything(), cast = media.filter((one) => one.remote && one.remote.state !== "disconnected");
    // On a television the video plays by itself, music and all.
    for (const one of cast) if (!one.paused) one.pause();
    const playing = media.filter((one) => plays(one) && loud(one));
    const videos = playing.filter((one) => one instanceof HTMLVideoElement && large(one));
    const now = performance.now();
    // What has been heard here with its sound running late, so that a pause keeps what is on its way.
    if (status.mode === "clean") {
      // One was paused, and now another begins? What is left of the first must not be heard over it.
      const left = playing.some((one) => !known.get(one)?.on) ? media.filter((one) => one.paused && !one.ended && known.get(one)?.on && !known.get(one).resume) : [];
      for (const one of left) known.get(one).on = false;
      if (left.length) port?.postMessage({ jumped: true });
      for (const one of playing) known.set(one, { ...known.get(one), on: true });
    }
    const standing = media.some((one) => one.paused && !one.ended && known.get(one)?.on);
    while (starts.length && now - starts[0] > 90000) starts.shift();
    const short = videos.length > 0 && videos.every((video) => video.duration < 180);
    feed = FEED.test(location.hostname + location.pathname) || ((starts.length >= 4 || feed) && short);
    const locked = videos.some((video) => video.mediaKeys || known.get(video)?.locked);
    const loose = videos.some((video) => (video.getRootNode().pictureInPictureElement ?? document.pictureInPictureElement) === video || !video.requestVideoFrameCallback);
    keepUp(videos, locked || loose);
    const facts = {
      playing: playing.length > 0, media: media.length > 0, held: holds.size > 0 || standing, feed, locked, loose, cast: cast.length > 0,
      volume: playing.length ? Math.max(...playing.map((one) => one.volume)) : media.some((one) => plays(one)) ? 0 : null,
    };
    const text = JSON.stringify(facts);
    if (text === sent) return seat();
    port?.postMessage({ facts });
    sent = text;
    casting = facts.cast;
    speak();
  }

  // ---- the picture ----
  function keepUp(videos, impossible) {
    const on = (status.state === "on" || status.state === "preparing") && status.mode && !impossible;
    for (const [video, hold] of holds) {
      if (!on || !video.isConnected || !loud(video) || !large(video) || !(plays(video) || video.paused) || (video.ended && !plays(video))) { hold.stop(); holds.delete(video); }
    }
    if (!on || document.hidden) return;
    for (const video of videos) if (!holds.has(video)) holds.set(video, new Hold(video, { delay: status.delay, lag: status.lag, onWait: waits }));
  }
  function waits(seconds) {
    if (seconds < 1) return;
    waitUntil = performance.now() + seconds * 1000;
    speak();
    setTimeout(speak, seconds * 1000 + 30);
  }
  function hear(message) {
    if (message.off) return leave(message);
    const before = status;
    status = message.status;
    // Loading the big model takes a moment. Nobody should miss what is said meanwhile.
    if (status.settling && !before.settling) {
      for (const video of everything()) if (plays(video) && loud(video) && video.duration < 1e6) { known.set(video, { ...known.get(video), resume: true }); still.pause(video); }
      setTimeout(goOn, 7000); // a slow computer: go on in quick mode until the big model is there
    }
    if (status.round !== before.round) for (const [video, hold] of holds) { hold.stop(); holds.delete(video); }
    look();
    if (!status.settling) goOn();
    if (message.again) blipped = false; // the tone wasn't heard
    if (status.mode && !status.timed) blip();
    if (status.lag !== before.lag) for (const hold of holds.values()) hold.setLag(status.lag);
    speak();
  }
  /**
   * How long does this page's sound take to reach the extension? Play one short blip, too high and too
   * soft to hear and in a tab that is silent anyway, and let the other side time it. Once each time the
   * viewer turns cleaning on: the next pages of the tab use what was found. If it wasn't heard, it is played once more.
   */
  async function blip() {
    if (blipped || !top) return;
    blipped = true;
    const context = new AudioContext();
    try {
      for (let i = 0; i < 20 && (context.state !== "running" || !context.getOutputTimestamp().performanceTime); i++) await new Promise((done) => setTimeout(done, 100));
      if (context.state !== "running" || over) return;
      port?.postMessage({ listen: true });
      const tone = new OscillatorNode(context, { frequency: 19000 }), shape = new GainNode(context, { gain: 0 }), at = context.currentTime + 0.4;
      shape.gain.setValueAtTime(0.02, at);
      shape.gain.setValueAtTime(0, at + 0.03);
      tone.connect(shape).connect(context.destination);
      tone.start(at);
      tone.stop(at + 0.05);
      await new Promise((done) => setTimeout(done, 1100));
      const { contextTime, performanceTime } = context.getOutputTimestamp();
      port?.postMessage({ blip: performance.timeOrigin + performanceTime + (at - contextTime) * 1000 });
    } catch {
      // Then the usual value has to do.
    } finally {
      context.close();
    }
  }
  function goOn() {
    if (over) return;
    for (const video of everything()) {
      const notes = known.get(video);
      if (!notes?.resume) continue;
      notes.resume = false;
      still.play(video);
    }
  }

  /** The site of the player in this page that comes from elsewhere. Only one, so that no advert's site is asked for with it. */
  function embed() {
    const found = [...document.querySelectorAll("iframe")].flatMap((frame) => {
      const { width, height } = frame.getBoundingClientRect();
      let site = "";
      try { site = new URL(frame.src).origin; } catch {}
      return width >= 280 && height >= 150 && /^https?:/.test(site) && site !== location.origin ? [{ site, size: width * height, full: frame.allowFullscreen || /fullscreen/.test(frame.allow) }] : [];
    });
    return found.sort((a, b) => b.full - a.full || b.size - a.size)[0]?.site; // a player may fill the screen, an advert hardly ever
  }

  // ---- the sign ----
  function speak() {
    if (!pill || over) return;
    const { state, mode, reason, delay, choice } = status;
    const playing = everything().filter(plays), inside = reason === "loose" && !playing.length && !!embed();
    // "loose" also means that nothing can be heard. Then say that, and not that the picture is the trouble.
    const why = reason !== "loose" || playing.some(loud) ? reason : playing.some((one) => one instanceof HTMLVideoElement && large(one)) ? "muted" : null;
    const running = ["on", "preparing"].includes(state);
    const key = (casting || status.cast) && state !== "failed" ? "cast" : status.dead && state !== "failed" ? "dead" : status.silent && running ? "silent" : status.busy && running ? (status.busy === "long" ? "stuck" : "busy") : state === "preparing" && !status.settling && mode === "quick" && playing.length ? (why === "muted" ? why : "quick") : state !== "on" ? state : performance.now() < waitUntil ? "wait" : mode === "clean" ? "clean" : inside ? "embed" : ["feed", "slow", "loose", "muted"].includes(why) ? why : mode ? "quick" : "loading";
    pill.say(key, { delay, choice, allow: inside });
    seat();
  }
  function seat() {
    if (!pill) return;
    if (!pill.up) pill.raise();
    const biggest = everything().filter((one) => one instanceof HTMLVideoElement).map((video) => video.getBoundingClientRect()).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    pill.sit(biggest?.width > 100 && biggest.bottom > 40 && biggest.top < innerHeight - 40 ? biggest : null);
  }

  function leave({ by, back }) {
    if (over) return;
    if (by !== "moved") goOn();
    over = true;
    for (const [video, hold] of holds) {
      hold.stop();
      // What the viewer has not seen yet, because it was still on its way.
      if (back && Number.isFinite(video.duration)) video.currentTime = Math.max(0, video.currentTime - back);
    }
    // Cleaning moved to another tab: this one's own sound would come back, music and all.
    // (A start that failed never took the sound, so then there is nothing to protect from.)
    const quieted = ["moved", "closed", "lost"].includes(by);
    if (quieted) quiet();
    finish(quieted && (by === "moved" ? "moved" : "ended"));
  }
  /** Not turned off by the viewer: the page's own sound comes back, music and all, so nothing may play. */
  function quiet() {
    still.forget();
    for (const media of everything()) if (!media.paused) media.pause();
  }
  function finish(goodbye) {
    if (!over) goOn();
    over = true;
    for (const hold of holds.values()) hold.stop();
    holds.clear();
    clearInterval(timer);
    clearInterval(explorer);
    listen.abort();
    if (pill && goodbye) {
      pill.say(goodbye);
      globalThis.musicRemover.goodbye = pill;
    } else pill?.remove();
    port?.disconnect();
    port = null;
  }

  explore();
  const timer = setInterval(look, 700), explorer = setInterval(explore, 4000);
  for (const name of ["scroll", "resize", "visibilitychange"]) addEventListener(name, look, { capture: true, passive: true, signal: listen.signal });
  let moved = 0;
  addEventListener("pointermove", () => { if (performance.now() - moved > 300) { moved = performance.now(); pill?.wake(); } }, { capture: true, passive: true, signal: listen.signal });
  function connect(tries = 20) {
    if (over) return;
    try { port = chrome.runtime.connect({ name: "page" }); } catch { return finish(); } // the extension was updated or removed
    let heardBack = false;
    port.onMessage.addListener((message) => {
      // The sound part may still be opening.
      if (message.off && !message.by && !heardBack && tries > 0) return void setTimeout(connect, 200, tries - 1);
      heardBack = true;
      hear(message);
    });
    port.onDisconnect.addListener(() => { if (!over) { if (tries > 0 && !heardBack) return void setTimeout(connect, 200, tries - 1);
      over = true;
      quiet();
      try { chrome.runtime.sendMessage({ to: "background" }).catch(() => {}); } catch {} // if the background died too, this wakes it, and it mutes the tab
      finish(chrome.runtime?.id && "ended"); // without an id the extension itself is gone, and nobody mutes the tab
    } });
    sent = "";
    look();
  }
  pill?.say("loading");
  connect();
  globalThis.musicRemover.alive = () => !over;
  globalThis.musicRemover.lost = (by = "lost") => leave({ by });
  document.addEventListener("fullscreenchange", () => setTimeout(() => pill?.raise(), 120), { signal: listen.signal });
  return finish;
})();
