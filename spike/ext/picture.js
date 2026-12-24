// Shows the video `delay` seconds late, so the picture matches the cleaned sound.
// Frames are only drawn, never read: a page's video can be shown this way but not copied.
globalThis.__holdPicture = (delay) => {
  const video = [...document.querySelectorAll("video")].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  if (!video) return { error: "no video" };
  globalThis.__held?.stop();
  const canvas = document.createElement("canvas");
  canvas.id = "held-picture";
  Object.assign(canvas.style, { position: "absolute", pointerEvents: "none", zIndex: 1 });
  video.after(canvas);
  const pen = canvas.getContext("2d");
  const queue = [];
  const stats = { shown: 0, dropped: 0, peak: 0, errors: 0, width: 0, height: 0 };
  let running = true;
  const place = () => {
    canvas.style.left = `${video.offsetLeft}px`;
    canvas.style.top = `${video.offsetTop}px`;
    canvas.style.width = `${video.offsetWidth}px`;
    canvas.style.height = `${video.offsetHeight}px`;
  };
  const grab = async (now, frame) => {
    if (!running) return;
    video.requestVideoFrameCallback(grab);
    // No larger than it is shown, to keep a few seconds of frames affordable.
    const scale = Math.min(1, (video.clientHeight * devicePixelRatio) / frame.height, 720 / frame.height);
    const size = { resizeWidth: Math.round(frame.width * scale), resizeHeight: Math.round(frame.height * scale) };
    const slot = { due: frame.expectedDisplayTime + delay * 1000, media: frame.mediaTime, bitmap: null };
    queue.push(slot);
    stats.peak = Math.max(stats.peak, queue.length);
    try { slot.bitmap = await createImageBitmap(video, size); } catch (error) { stats.errors++; stats.error = String(error); }
  };
  const show = (now) => {
    if (!running) return;
    requestAnimationFrame(show);
    let next = null;
    while (queue.length && queue[0].due <= now + 8) {
      if (next) { next.bitmap?.close(); stats.dropped++; }
      next = queue.shift();
    }
    if (!next?.bitmap) return;
    if (canvas.width !== next.bitmap.width || canvas.height !== next.bitmap.height) {
      canvas.width = stats.width = next.bitmap.width;
      canvas.height = stats.height = next.bitmap.height;
      place();
    }
    pen.drawImage(next.bitmap, 0, 0);
    next.bitmap.close();
    stats.shown++;
    canvas.dispatchEvent(new CustomEvent("held-frame", { detail: next.media }));
  };
  place();
  new ResizeObserver(place).observe(video);
  video.requestVideoFrameCallback(grab);
  requestAnimationFrame(show);
  globalThis.__held = { stats, delay, stop() { running = false; canvas.remove(); queue.forEach((s) => s.bitmap?.close()); } };
  return { width: video.videoWidth, height: video.videoHeight };
};
