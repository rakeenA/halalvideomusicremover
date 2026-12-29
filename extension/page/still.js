// Pauses a video for a moment, and plays it again as loud as it was.
// Some sites (Facebook) mute a video when anyone but their own player starts it. That is undone here;
// what the viewer mutes stays muted.
globalThis.musicRemover ??= {};
/** What we put into the page. Remembered here and not written on it, or every website could read who uses this. */
musicRemover.ours ??= new WeakSet();
musicRemover.mark ??= (node, what) => { musicRemover.ours.add(node); return node; };
musicRemover.still ??= (() => {
  const kept = new Map(); // media => { volume, tries, done }
  let touched = -Infinity;
  const touch = (event) => {
    if (!event.isTrusted || musicRemover.ours.has(event.target) || (event.type === "pointermove" && !event.buttons)) return;
    touched = performance.now();
  };
  const HANDS = ["pointerdown", "pointermove", "pointerup", "keydown", "wheel"];
  const watch = (on) => { for (const name of HANDS) (on ? addEventListener : removeEventListener)(name, touch, { capture: true, passive: true }); };

  /** Its loudness changed. By the viewer, just now? Then that is how it should be. */
  function check(media) {
    const notes = kept.get(media);
    if (!notes || (!media.muted && media.volume === notes.volume)) return;
    if (performance.now() - touched < 1000) {
      if (media.muted || !media.volume) notes.done();
      else notes.volume = media.volume;
    } else if (notes.tries++ < 5) { // never argue with a site for long
      media.volume = notes.volume;
      media.muted = false;
    }
  }
  function pause(media) {
    kept.get(media)?.done();
    if (!media.muted && media.volume > 0) {
      const heard = () => check(media);
      const done = () => {
        clearTimeout(notes.timer);
        media.removeEventListener("volumechange", heard);
        kept.delete(media);
        if (!kept.size) watch(false);
      };
      const notes = { volume: media.volume, tries: 0, done, timer: setTimeout(done, 30000) };
      if (!kept.size) watch(true);
      kept.set(media, notes);
      media.addEventListener("volumechange", heard);
    }
    media.pause();
  }
  function play(media) {
    const notes = kept.get(media);
    if (notes) { clearTimeout(notes.timer); notes.timer = setTimeout(notes.done, 3000); }
    media.play().catch(() => {});
  }
  const forget = () => { for (const { done } of [...kept.values()]) done(); };
  return { check, pause, play, forget };
})();
