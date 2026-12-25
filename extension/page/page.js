// Runs in every frame of a tab being cleaned: finds what plays, holds its picture, and reports.
// Added again to a page that has it already (its address changed, say): leave the running one alone.
if (!globalThis.musicRemover.alive?.()) globalThis.musicRemover.stop = (() => {
  const { Ahead, Hold, Pill, still } = globalThis.musicRemover;
  const FEED = /\/(shorts|reels?|clips)(\/|$)|(^|\.)tiktok\.com|(^|\.)snapchat\.com\/spotlight/;
  const top = window === window.top;
  const holds = new Map(), starts = [], known = new WeakMap(), listen = new AbortController();
  let status = { state: "loading" }, port = null, sent = "", over = false, waitUntil = 0, feed = false, blipped = false, roots = [document];
  const pill = top ? new Pill((message) => port?.postMessage(message.allow ? { allow: embeds().sites } : message)) : null;

  const ahead = new Ahead((message) => port?.postMessage(message));

  // ---- what plays here ----
  const everything = () => roots.flatMap((root) => [...root.querySelectorAll("video, audio")]);
  const large = (video) => { const box = video.getBoundingClientRect(); return box.width >= 160 && box.height >= 90 ? box.width * box.height : 0; };
  const loud = (media) => !media.muted && media.volume > 0;
  /** Playing, about to, or just over with its last seconds still on their way. */
  const plays = (media) => {
    const notes = known.get(media);
    return (!media.paused && !media.ended && media.readyState > 1) || notes?.resume || (media.ended && notes?.on && performance.now() - (notes?.ended ?? 0) < (status.delay + status.lag) * 1000 + 100);
  };
  /** Pages built from closed-off parts keep their videos inside them. Look there too, now and then. */
  function explore() {
    roots = [document];
    for (let i = 0; i < roots.length && i < 200; i++) for (const node of roots[i].querySelectorAll("*")) { const inside = node.shadowRoot ?? (node.localName.includes("-") && node instanceof HTMLElement ? chrome.dom?.openOrClosedShadowRoot?.(node) : null); if (inside && !node.dataset?.musicRemover) roots.push(inside); }
    for (const root of roots) if (!known.has(root)) { known.set(root, {}); for (const name of ["play", "playing", "pause", "ended", "volumechange", "loadeddata", "emptied", "encrypted", "seeked", "ratechange", "enterpictureinpicture", "leavepictureinpicture"]) root.addEventListener(name, heard, { capture: true, signal: listen.signal, passive: true }); }
  }
  function heard({ type, target }) {
    if (!(target instanceof HTMLMediaElement)) return;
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
    const media = everything(), playing = media.filter((one) => plays(one) && loud(one));
    const videos = playing.filter((one) => one instanceof HTMLVideoElement && large(one));
    const now = performance.now();
    // What has been heard here with its sound running late, so that a pause keeps what is on its way.
    if (status.mode === "clean") for (const one of playing) known.set(one, { ...known.get(one), on: true });
    const standing = media.some((one) => one.paused && !one.ended && known.get(one)?.on);
    while (starts.length && now - starts[0] > 90000) starts.shift();
    const short = videos.length > 0 && videos.every((video) => video.duration < 180);
    feed = FEED.test(location.hostname + location.pathname) || starts.length >= 4 || (feed && short);
    const locked = videos.some((video) => video.mediaKeys || known.get(video)?.locked);
    const loose = videos.some((video) => (video.getRootNode().pictureInPictureElement ?? document.pictureInPictureElement) === video || !video.requestVideoFrameCallback);
    const main = videos.reduce((best, video) => (!best || large(video) > large(best) ? video : best), null) ?? (ahead.video?.isConnected ? ahead.video : null);
    const early = !!main && videos.length <= 1 && !locked && ahead.suits(main);
    ahead.follow(early ? main : null);
    keepUp(videos, locked || loose || status.mode === "early");
    const facts = {
      playing: playing.length > 0, media: media.length > 0, held: holds.size > 0 || standing, feed, locked, loose, early,
      volume: playing.length ? Math.max(...playing.map((one) => one.volume)) : media.some((one) => plays(one)) ? 0 : null,
    };
    const text = JSON.stringify(facts);
    if (text === sent) return seat();
    port?.postMessage({ facts });
    sent = text;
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
    if (status.state === "loading" && before.state !== "loading") ahead.given = null; // it started over
    // Loading the big model takes a moment. Nobody should miss what is said meanwhile.
    if (status.settling && !before.settling) {
      for (const video of everything()) if (plays(video) && loud(video) && video.duration < 1e6) { known.set(video, { ...known.get(video), resume: true }); still.pause(video); }
      setTimeout(goOn, 7000); // a slow computer: go on in quick mode until the big model is there
    }
    if (status.round !== before.round) for (const [video, hold] of holds) { hold.stop(); holds.delete(video); }
    look();
    if (!status.settling) goOn();
    if (status.mode) blip();
    if (status.lag !== before.lag) for (const hold of holds.values()) hold.setLag(status.lag);
    speak();
  }
  /**
   * How long does this page's sound take to reach the extension? Play one short blip, too high and too
   * soft to hear and in a tab that is silent anyway, and let the other side time it.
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

  /** Big players from other sites in this page, and which sites those are. */
  function embeds() {
    const frames = [...document.querySelectorAll("iframe")].filter((frame) => { const box = frame.getBoundingClientRect(); return box.width >= 280 && box.height >= 150; });
    const sites = frames.map((frame) => { try { return new URL(frame.src).origin; } catch { return "null"; } }).filter((site) => /^https?:/.test(site) && site !== location.origin);
    return { any: frames.length > 0, sites: [...new Set(sites)] };
  }

  // ---- the sign ----
  function speak() {
    if (!pill || over) return;
    const { state, mode, reason, delay, choice } = status;
    const playing = everything().filter(plays), embed = reason === "loose" && !playing.length && embeds().sites.length > 0;
    // "loose" also means that nothing can be heard. Then say that, and not that the picture is the trouble.
    const why = reason !== "loose" || playing.some(loud) ? reason : playing.some((one) => one instanceof HTMLVideoElement && large(one)) ? "muted" : null;
    const key = state === "preparing" && !status.settling && mode === "quick" && playing.length ? (why === "muted" ? why : "quick") : state !== "on" ? state : performance.now() < waitUntil ? "wait" : mode === "early" ? "early" : mode === "clean" ? "clean" : embed ? "embed" : ["feed", "slow", "loose", "muted"].includes(why) ? why : mode ? "quick" : "loading";
    pill.say(key, { delay, choice, allow: embed, faster: key === "clean" && !ahead.here });
    seat();
  }
  function seat() {
    if (!pill) return;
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
    if (["moved", "closed", "lost"].includes(by)) quiet();
    finish();
  }
  /** Not turned off by the viewer: the page's own sound comes back, music and all, so nothing may play. */
  function quiet() {
    still.forget();
    for (const media of everything()) if (!media.paused) media.pause();
  }
  function finish() {
    if (!over) goOn();
    over = true;
    for (const hold of holds.values()) hold.stop();
    holds.clear();
    ahead.stop();
    clearInterval(timer);
    clearInterval(explorer);
    listen.abort();
    pill?.remove();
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
      finish();
    } });
    sent = "";
    look();
  }
  pill?.say("loading");
  connect();
  globalThis.musicRemover.alive = () => !over;
  document.addEventListener("fullscreenchange", () => setTimeout(() => pill?.raise(), 120), { signal: listen.signal });
  return finish;
})();
