"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- talking to the app ---------- */

async function ask(action, data = {}) {
  let answer;
  try {
    const reply = await fetch(`/api/${action}`, { method: "POST", body: JSON.stringify(data) });
    answer = await reply.json();
  } catch {
    answer = { error: "The app has stopped. Please close this window and open it again." };
  }
  if (answer.error) toast(answer.error);
  return answer;
}

let toastTimer;
function toast(message) {
  const box = $("#toast");
  box.textContent = message;
  box.dataset.on = "";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => delete box.dataset.on, 6000);
}

function reportAdded({ added, skipped, error }) {
  if (error) return;
  if (!added && skipped) toast("Those videos were already done.");
  else if (added === 0) toast("No videos were found there.");
}

/* ---------- words ---------- */

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function timeLeft(seconds) {
  if (seconds == null) return "";
  if (seconds < 50) return "less than a minute left";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${plural(Math.max(minutes, 1), "minute")} left`;
  const hours = Math.floor(minutes / 60);
  return `about ${plural(hours, "hour")}${minutes % 60 ? ` ${minutes % 60} min` : ""} left`;
}

function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const two = (n) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

function describe(job) {
  switch (job.state) {
    case "waiting": return "Waiting for its turn";
    case "working": return [`${job.stage}`, job.fraction > 0 ? timeLeft(job.secondsLeft) : ""].filter(Boolean).join(", ");
    case "done": return `Saved as ${job.output}`;
    case "stopped": return "Stopped. Nothing was saved.";
    default: return job.message;
  }
}

function summarise(jobs) {
  const count = (...states) => jobs.filter((job) => states.includes(job.state)).length;
  const left = count("waiting", "working");
  const done = count("done");
  if (left) return done ? `${done} of ${done + left} done` : `Working on ${plural(left, "video")}`;
  if (count("failed")) return `${plural(done, "video")} done, ${count("failed")} could not be done`;
  return done ? `${plural(done, "video")} done` : "Nothing in progress";
}

/* ---------- the list ---------- */

const rows = new Map();
let open = null; // the job being listened to

function makeRow(job) {
  const row = $("#row").content.firstElementChild.cloneNode(true);
  $(".compare", row).onclick = () => (open?.id === job.id ? closePlayer() : openPlayer(job.id));
  $(".show", row).onclick = () => ask("show", { id: job.id });
  $(".retry", row).onclick = () => ask("retry", { id: job.id });
  $(".stop", row).onclick = () => ask("stop", { id: job.id });
  $(".remove", row).onclick = () => {
    if (open?.id === job.id) closePlayer();
    ask("remove", { id: job.id });
  };
  return row;
}

function drawRow(row, job) {
  row.dataset.state = job.state;
  row.job = job;
  $(".name", row).textContent = job.name;
  $(".name", row).title = job.name;
  $(".status", row).textContent = describe(job);
  const bar = $(".progress", row);
  bar.setAttribute("aria-valuenow", Math.round(job.fraction * 100));
  bar.setAttribute("aria-label", `Progress for ${job.name}`);
  $("span", bar).style.setProperty("--done", job.fraction);
  $(".stop", row).disabled = job.stage === "Stopping";
  if (row.notes !== job.notes.join()) {
    row.notes = job.notes.join();
    $(".notes", row).replaceChildren(...job.notes.map((note) => Object.assign(document.createElement("li"), { textContent: note })));
  }
  const detail = $(".detail", row);
  detail.toggleAttribute("data-empty", !job.detail);
  $("pre", detail).textContent = job.detail;
}

function draw(state) {
  const seen = new Set();
  for (const job of state.jobs) {
    seen.add(job.id);
    if (!rows.has(job.id)) {
      rows.set(job.id, makeRow(job));
      $("#list").append(rows.get(job.id));
    }
    drawRow(rows.get(job.id), job);
  }
  for (const [id, row] of rows) {
    if (!seen.has(id)) {
      row.remove();
      rows.delete(id);
    }
  }
  $("#app").dataset.view = state.jobs.length ? "work" : "empty";
  const summary = summarise(state.jobs);
  if ($("#summary").textContent !== summary) $("#summary").textContent = summary;
  $("#link").hidden = !state.links;
  $("#saving").textContent = state.outputFolder
    ? `Finished videos are saved in ${state.outputFolder}.`
    : canDropPaths ? "Finished videos are saved next to the originals." : "Finished videos are saved next to the originals, or in Videos if you drop them here.";
  $("#reset-folder").hidden = !state.outputFolder;
}

/* ---------- listening: before and after ---------- */

function openPlayer(id) {
  closePlayer();
  const row = rows.get(id);
  const { job } = row;
  const root = $("#player").content.firstElementChild.cloneNode(true);
  const media = { before: $(".before", root), after: $(".after", root) };
  const seek = $(".map input", root);
  const canvas = $("canvas", root);
  const player = { id, root, media, hearing: "after", soundOnly: false, frame: 0 };

  const now = () => media[player.hearing];
  const other = () => media[player.hearing === "after" ? "before" : "after"];
  const length = () => now().duration || job.map.original.length * job.map.step;
  const paint = () => {
    drawMap(canvas, job.map, now().currentTime / length(), player.hearing);
    $("time", root).textContent = `${clock(now().currentTime)} / ${clock(length())}`;
    if (document.activeElement !== seek || !seek.matches(":active")) seek.value = (now().currentTime / length()) * 1000 || 0;
    seek.setAttribute("aria-valuetext", clock(now().currentTime));
  };
  const tick = () => {
    paint();
    // Both copies run together, so switching has no gap. Nudge the silent one back into step.
    if (Math.abs(other().currentTime - now().currentTime) > 0.12 && !other().seeking) other().currentTime = now().currentTime;
    if (!now().paused) player.frame = requestAnimationFrame(tick);
  };
  const setPlaying = (playing) => {
    $(".play use", root).setAttribute("href", playing ? "#i-pause" : "#i-play");
    $(".play", root).setAttribute("aria-label", playing ? "Pause" : "Play");
  };
  const play = async () => {
    try {
      await Promise.all([now().play(), other().play()]);
      setPlaying(true);
      cancelAnimationFrame(player.frame);
      tick();
    } catch { /* replaced or closed while starting */ }
  };
  const pause = () => {
    media.before.pause();
    media.after.pause();
    setPlaying(false);
  };
  const hear = (which) => {
    const at = now().currentTime;
    player.hearing = which;
    if (Math.abs(now().currentTime - at) > 0.12) now().currentTime = at;
    media.before.muted = which !== "before";
    media.after.muted = which !== "after";
    for (const button of $$("[data-hear]", root)) {
      const on = button.dataset.hear === which;
      button.setAttribute("aria-checked", on);
      button.tabIndex = on ? 0 : -1;
    }
    paint();
  };
  const load = (soundOnly) => {
    player.soundOnly = soundOnly;
    for (const which of ["before", "after"]) media[which].src = `/media/${id}/${which}${soundOnly ? ".sound" : ""}`;
  };
  const noPicture = () => {
    if (player.soundOnly) return;
    $(".screen", root).dataset.soundOnly = "";
    const text = $(".no-picture", root);
    text.hidden = !job.isVideo;
    text.textContent = "This kind of video cannot be shown here, but you can compare the sound. The saved file is complete.";
    load(true);
  };

  for (const which of ["before", "after"]) {
    media[which].onerror = noPicture;
    media[which].onloadedmetadata = () => {
      if (!player.soundOnly && job.isVideo && !media[which].videoWidth) noPicture();
      paint();
    };
    media[which].onseeked = paint;
    media[which].onended = () => { if (which === player.hearing) pause(); };
  }
  $(".play", root).onclick = () => (now().paused ? play() : pause());
  $(".screen", root).onclick = () => (now().paused ? play() : pause());
  seek.oninput = () => {
    for (const which of ["before", "after"]) media[which].currentTime = (seek.value / 1000) * length();
    paint();
  };
  seek.onkeydown = (event) => {
    const step = { ArrowLeft: -5, ArrowRight: 5 }[event.key];
    if (!step) return;
    event.preventDefault();
    for (const which of ["before", "after"]) media[which].currentTime = Math.min(length(), Math.max(0, now().currentTime + step));
  };
  for (const button of $$("[data-hear]", root)) {
    button.onclick = () => hear(button.dataset.hear);
    button.onkeydown = (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      hear(player.hearing === "after" ? "before" : "after");
      $(`[data-hear="${player.hearing}"]`, root).focus();
    };
  }

  player.paint = paint;
  player.close = () => {
    cancelAnimationFrame(player.frame);
    for (const video of Object.values(media)) {
      video.onerror = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    root.remove();
  };
  row.append(root);
  $(".compare", row).setAttribute("aria-expanded", "true");
  $(".compare", row).textContent = "Close";
  open = player;
  if (job.isVideo) load(false);
  else noPicture();
  hear("after");
}

function closePlayer() {
  if (!open) return;
  open.close();
  const button = $(".compare", rows.get(open.id));
  button.setAttribute("aria-expanded", "false");
  button.textContent = "Compare";
  open = null;
}

/* ---------- drawing sound ---------- */

function prepare(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const scale = devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const pen = canvas.getContext("2d");
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  pen.clearRect(0, 0, width, height);
  const style = getComputedStyle(canvas);
  return { pen, width, height, voice: colour(style, "--voice"), music: colour(style, "--music") };
}

// Custom properties come back unresolved ("light-dark(...)"), so let the browser work them out.
const probe = document.createElement("i");
probe.hidden = true;
document.body.append(probe);
function colour(_, name) {
  probe.style.color = `var(${name})`;
  return getComputedStyle(probe).color;
}

function bar(pen, x, y, width, height) {
  if (height < 0.5) return;
  pen.beginPath();
  pen.roundRect(x, y, width, height, Math.min(width, height) / 2);
  pen.fill();
}

const loudness = (level) => Math.min(1, Math.max(0, (20 * Math.log10(level + 1e-6) + 55) / 50));

/** Bars show how loud each moment was; the warm part is what was taken out. */
function drawMap(canvas, map, position, hearing) {
  const { pen, width, height, voice, music } = prepare(canvas);
  const count = Math.max(1, Math.floor((width + 2) / 5));
  const per = map.original.length / count;
  for (let i = 0; i < count; i++) {
    const from = Math.floor(i * per);
    const to = Math.max(from + 1, Math.floor((i + 1) * per));
    const loud = Math.max(0, ...map.original.slice(from, to));
    const gone = Math.max(0, ...map.removed.slice(from, to));
    const share = loud ? Math.min(1, (gone / loud) ** 2) : 0;
    const full = Math.max(3, loudness(loud) * height);
    const top = share * full;
    const played = (i + 0.5) / count <= position;
    pen.globalAlpha = (played ? 1 : 0.5) * (hearing === "before" ? 1 : 0.35);
    pen.fillStyle = music;
    bar(pen, i * 5, height - full, 3, top - 1);
    pen.globalAlpha = played ? 1 : 0.5;
    pen.fillStyle = voice;
    bar(pen, i * 5, height - (full - top), 3, full - top);
  }
  pen.globalAlpha = 1;
}

/* The picture on the first screen: music sits on top of the voice, and lifts away
   when a video is held over the window. */
const heroShape = Array.from({ length: 48 }, (_, i) => {
  const phrase = Math.max(0, Math.sin(i * 0.42 + 0.6)) ** 0.7;
  const envelope = Math.sin((Math.PI * (i + 0.5)) / 48) ** 0.6;
  return {
    voice: envelope * (0.1 + 0.42 * phrase * (0.62 + 0.38 * Math.sin(i * 2.3 + 1))),
    music: envelope * (0.13 + 0.13 * (0.5 + 0.5 * Math.sin(i * 0.9))),
  };
});
let lift = 0;
function drawHero() {
  const { pen, width, height, voice, music } = prepare($("#hero"));
  if (!width) return;
  const gap = width / heroShape.length;
  const thick = Math.min(6, gap * 0.56);
  heroShape.forEach((shape, i) => {
    const x = i * gap + (gap - thick) / 2;
    const low = shape.voice * height;
    const high = shape.music * height;
    const rise = lift * (18 + 14 * Math.sin(i * 1.7));
    pen.globalAlpha = 1;
    pen.fillStyle = voice;
    bar(pen, x, height - low, thick, low);
    pen.globalAlpha = 0.95 * (1 - lift);
    pen.fillStyle = music;
    bar(pen, x, height - low - high - 4 - rise, thick, high);
  });
  pen.globalAlpha = 1;
}
let heroFrame;
function liftMusic(target) {
  cancelAnimationFrame(heroFrame);
  const step = () => {
    lift += (target - lift) * (calm.matches ? 1 : 0.14);
    if (Math.abs(target - lift) < 0.004) lift = target;
    drawHero();
    if (lift !== target) heroFrame = requestAnimationFrame(step);
  };
  step();
}

/* ---------- getting videos in ---------- */

let canDropPaths = false;
for (const button of $$("[data-pick]")) {
  button.onclick = async () => {
    for (const each of $$("[data-pick]")) each.disabled = true;
    const answer = await ask("pick", { kind: button.dataset.pick });
    for (const each of $$("[data-pick]")) each.disabled = false;
    if (answer.added || answer.skipped) reportAdded(answer);
  };
}
$("#change-folder").onclick = () => ask("output-folder");
$("#reset-folder").onclick = () => ask("output-folder", { reset: true });
$("#link-form").onsubmit = async (event) => {
  event.preventDefault();
  const answer = await ask("link", { link: $("#link-url").value, allowed: $("#link-allowed").checked });
  if (!answer.error) event.target.reset();
};

let dragDepth = 0;
const dragging = (on) => {
  if (on === "dragging" in document.body.dataset) return;
  document.body.toggleAttribute("data-dragging", on);
  liftMusic(on ? 1 : 0);
};
addEventListener("dragenter", (event) => {
  event.preventDefault();
  dragDepth++;
  dragging(true);
});
addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; dragging(false); } });
addEventListener("dragover", (event) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
});
addEventListener("drop", async (event) => {
  event.preventDefault();
  dragDepth = 0;
  dragging(false);
  if (canDropPaths) return; // the window hands over the real paths itself
  const entries = [...event.dataTransfer.items].map((item) => item.webkitGetAsEntry?.());
  const files = [...event.dataTransfer.files];
  if (entries.some((entry) => entry?.isDirectory)) toast("To add a whole folder, use the “folder” button.");
  for (const [i, file] of files.entries()) {
    if (entries[i]?.isDirectory) continue;
    toast(`Getting ${file.name} ready`);
    try {
      const reply = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file });
      const answer = await reply.json();
      if (answer.error) toast(answer.error);
      else delete $("#toast").dataset.on;
    } catch {
      toast(`${file.name} could not be read.`);
    }
  }
});

/* ---------- running ---------- */

const redraw = () => { drawHero(); open?.paint(); };
addEventListener("resize", redraw);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redraw);

(async function follow() {
  let since = -1;
  for (;;) {
    try {
      const state = await (await fetch(`/api/state?since=${since}`)).json();
      canDropPaths = state.dropPaths;
      if (state.version !== since) draw(state);
      since = state.version;
      delete document.body.dataset.lost;
    } catch {
      if (!("lost" in document.body.dataset)) toast("The app has stopped. Please close this window and open it again.");
      document.body.dataset.lost = "";
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
})();
drawHero();
