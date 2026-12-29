// A pretend computer: a clock that only moves when told, a Chrome with tabs, a loudspeaker that can break,
// and a viewer who notes what is heard and seen. The extension's own files run in it, unchanged.
//
// Only two things are pretended about the extension itself: the voice models (they take the music tone out,
// in the time a good computer needs), and Chrome's side of it. All sound is made-up tones: a "voice" that
// tells by its balance between left and right which moment of the video it belongs to, and a "music".
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import vm from "node:vm";

const FOLDER = resolve(process.env.EXTENSION ?? fileURLToPath(new URL("../../extension", import.meta.url))); // another folder: to try the tests on an older version
const RATE = 44100, QUANTUM = 128, TICK = 4 * QUANTUM, TICK_MS = (TICK / RATE) * 1000;
const turn = setImmediate; // the real one: everything else in here runs on the pretend clock
const real = new Map(); // globals to put back
let worlds = 0;

/** Runs one of the extension's own scripts afresh. (Node keeps a script without imports, and would run it only once.) */
async function load(file, number) {
  const path = `${FOLDER}/${file}`, text = readFileSync(path, "utf8");
  if (/^(import|export)\b/m.test(text)) await import(`${pathToFileURL(path)}?${number}`);
  else vm.runInThisContext(`(() => {${text}\n})()`, { filename: path });
}

// ---- the clock ----
class Clock {
  now = 1000;
  slept = 0;
  timers = new Map();
  pending = new Set(); // files being read: that takes real time, and none of the pretend kind
  ids = 0;
  get awake() { return this.now - this.slept; }
  add(act, ms = 0, every = null) {
    const id = ++this.ids;
    this.timers.set(id, { id, act, at: this.now + Math.max(0, +ms || 0), every });
    return id;
  }
  drop(id) { this.timers.delete(id); }
  async settle() {
    do {
      await new Promise((done) => turn(done));
      if (this.pending.size) await Promise.allSettled(this.pending);
    } while (this.pending.size);
  }
  wait(promise) {
    this.pending.add(promise);
    const done = () => this.pending.delete(promise);
    promise.then(done, done);
    return promise;
  }
  async run(ms) {
    const end = this.now + ms;
    await this.settle();
    for (;;) {
      let next = null;
      for (const timer of this.timers.values()) if (!next || timer.at < next.at || (timer.at === next.at && timer.id < next.id)) next = timer;
      if (!next || next.at > end) break;
      this.now = Math.max(this.now, next.at);
      if (next.every === null) this.timers.delete(next.id);
      else next.at = Math.max(next.at + next.every, this.now + (next.every ? 0.001 : 1));
      next.act();
      await this.settle();
    }
    this.now = end;
  }
  /** The lid is closed: time goes by and nothing runs. */
  sleep(ms) {
    this.now += ms;
    this.slept += ms;
  }
}

// ---- events, as Chrome sends them ----
class Target {
  #heard = [];
  addEventListener(type, act, how = {}) {
    const { capture = false, signal, once = false } = typeof how === "boolean" ? { capture: how } : how;
    if (signal?.aborted || this.#heard.some((one) => one.type === type && one.act === act && one.capture === capture && !one.signal?.aborted)) return;
    this.#heard.push({ type, act, capture, signal, once });
  }
  removeEventListener(type, act, how = {}) {
    const capture = typeof how === "boolean" ? how : !!how.capture;
    this.#heard = this.#heard.filter((one) => one.type !== type || one.act !== act || one.capture !== capture);
  }
  call(event, capture) {
    this.#heard = this.#heard.filter((one) => !one.signal?.aborted);
    for (const one of [...this.#heard]) {
      if (one.type !== event.type || one.signal?.aborted || (capture !== null && one.capture !== capture)) continue;
      if (one.once) this.#heard = this.#heard.filter((other) => other !== one);
      typeof one.act === "function" ? one.act.call(this, event) : one.act.handleEvent(event);
    }
    if (capture !== true) this[`on${event.type}`]?.(event);
  }
  /** From Chrome itself: trusted. */
  tell(type, more = {}) {
    this.send({ type, isTrusted: true, bubbles: false, ...more });
  }
  /** From a script: not trusted. */
  dispatchEvent(event) {
    this.send({ type: event.type, isTrusted: false, bubbles: event.bubbles });
    return true;
  }
  send(event) {
    Object.assign(event, { target: this, stopPropagation() {}, preventDefault() {}, composedPath: () => [this, ...above] });
    const above = this.above?.() ?? [];
    for (const node of [...above].reverse()) node.call(event, true);
    this.call(event, null);
    if (event.bubbles) for (const node of above) node.call(event, false);
  }
}
const signal = () => {
  const all = [];
  return { all, addListener: (act) => all.push(act), removeListener: (act) => all.splice(all.indexOf(act) >>> 0, 1), hasListener: (act) => all.includes(act), fire: (...told) => [...all].map((act) => act(...told)) };
};

// ---- a small page ----
const VOID = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
const box = (left, top, width, height) => ({ left, top, x: left, y: top, width, height, right: left + width, bottom: top + height });

export class Element extends Target {
  constructor(page, name = "div") {
    super();
    Object.assign(this, { page, localName: name, tagName: name.toUpperCase(), inside: [], parent: null, attributes_: {}, dataset: {}, size: null, words: "", popover: null, shadowRoot: null });
    const look = (this.look = {}), changed = () => page.changed(this, { type: "attributes", attributeName: "style" });
    const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    this.style = new Proxy({
      setProperty: (name, value) => { if (look[name] === String(value)) return; look[name] = String(value); changed(); },
      removeProperty: (name) => { delete look[name]; changed(); },
      getPropertyValue: (name) => look[name] ?? "",
    }, {
      get: (own, name) => own[name] ?? look[kebab(String(name))] ?? "",
      set: (own, name, value) => {
        if (name === "cssText") for (const rule of String(value).split(";")) { const at = rule.indexOf(":"); if (at > 0) look[rule.slice(0, at).trim()] = rule.slice(at + 1).replace("!important", "").trim(); }
        else own.setProperty(kebab(name), value);
        return true;
      },
    });
    const classes = () => (this.attributes_.class ?? "").split(" ").filter(Boolean), keep = (all) => this.setAttribute("class", all.join(" "));
    this.classList = {
      contains: (name) => classes().includes(name),
      add: (name) => classes().includes(name) || keep([...classes(), name]),
      remove: (name) => keep(classes().filter((one) => one !== name)),
      toggle: (name, on = !classes().includes(name)) => (on ? this.classList.add(name) : this.classList.remove(name)),
    };
  }
  above() {
    const all = [];
    for (let node = this.parent; node; node = node.parent) all.push(node);
    if (this.isConnected || this === this.page.document) all.push(this.page.window);
    return all;
  }
  get childNodes() { return [...this.inside]; }
  get children() { return this.inside.filter((node) => node.localName !== "#text"); }
  get firstChild() { return this.inside[0] ?? null; }
  get firstElementChild() { return this.children[0] ?? null; }
  get parentNode() { return this.parent; }
  get parentElement() { return this.parent === this.page.document ? null : this.parent; }
  get nextSibling() { return this.parent?.inside[this.parent.inside.indexOf(this) + 1] ?? null; }
  get previousSibling() { return this.parent?.inside[this.parent.inside.indexOf(this) - 1] ?? null; }
  get isConnected() { return this.getRootNode() === this.page.document; }
  getRootNode() { let node = this; while (node.parent) node = node.parent; return node; }
  contains(node) { for (; node; node = node.parent) if (node === this) return true; return false; }
  get nodeType() { return this.localName === "#text" ? 3 : 1; }
  put(at, nodes) {
    const addedNodes = [];
    for (const one of nodes) {
      const node = one instanceof Element ? one : this.page.text(one);
      if (node.parent === this && this.inside.indexOf(node) < at) at--;
      node.remove();
      node.parent = this;
      this.inside.splice(at++, 0, node);
      addedNodes.push(node);
    }
    this.page.changed(this, { type: "childList", addedNodes, removedNodes: [] });
  }
  append(...nodes) { this.put(this.inside.length, nodes); }
  appendChild(node) { this.append(node); return node; }
  prepend(...nodes) { this.put(0, nodes); }
  insertBefore(node, before) { this.put(before ? this.inside.indexOf(before) : this.inside.length, [node]); return node; }
  after(...nodes) { this.parent?.put(this.parent.inside.indexOf(this) + 1, nodes); }
  before(...nodes) { this.parent?.put(this.parent.inside.indexOf(this), nodes); }
  replaceWith(...nodes) { this.after(...nodes); this.remove(); }
  replaceChildren(...nodes) { for (const node of [...this.inside]) node.remove(); this.append(...nodes); }
  remove() {
    const { parent } = this;
    if (!parent) return;
    parent.inside.splice(parent.inside.indexOf(this), 1);
    this.parent = null;
    for (const node of [this, ...this.all()]) { node.open = false; node.left?.(); }
    this.page.changed(parent, { type: "childList", addedNodes: [], removedNodes: [this] });
  }
  removeChild(node) { node.remove(); return node; }
  all() { return this.inside.flatMap((node) => [node, ...node.all()]); }
  is(query) {
    return query.split(",").some((part) => {
      const want = part.trim();
      if (want === "*") return this.localName !== "#text";
      if (want === ":popover-open") return !!this.open;
      if (want[0] === ".") return this.classList.contains(want.slice(1));
      if (want[0] === "#") return this.attributes_.id === want.slice(1);
      const [, name, , value] = want.match(/^\[([\w-]+)(="?([^"\]]*)"?)?\]$/) ?? [];
      if (name) return name in this.attributes_ && (value === undefined || this.attributes_[name] === value);
      return want === this.localName;
    });
  }
  matches(query) { return this.is(query); }
  closest(query) { for (let node = this; node?.is; node = node.parent) if (node.is(query)) return node; return null; }
  querySelectorAll(query) { return this.all().filter((node) => node.is(query)); }
  querySelector(query) { return this.querySelectorAll(query)[0] ?? null; }
  getAttribute(name) { return this.attributes_[name] ?? null; }
  hasAttribute(name) { return name in this.attributes_; }
  setAttribute(name, value) {
    this.attributes_[name] = String(value);
    if (name.startsWith("data-")) this.dataset[name.slice(5).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] = String(value);
    this.page.changed(this, { type: "attributes", attributeName: name });
  }
  removeAttribute(name) { delete this.attributes_[name]; }
  get id() { return this.attributes_.id ?? ""; }
  set id(value) { this.setAttribute("id", value); }
  get className() { return this.attributes_.class ?? ""; }
  set className(value) { this.setAttribute("class", value); }
  get textContent() { return this.localName === "#text" ? this.words : this.inside.map((node) => node.textContent).join(""); }
  set textContent(value) { this.localName === "#text" ? (this.words = value) : this.replaceChildren(...(value ? [String(value)] : [])); }
  cloneNode(deep) {
    const copy = new Element(this.page, this.localName);
    copy.words = this.words;
    Object.assign(copy.attributes_, this.attributes_);
    Object.assign(copy.dataset, this.dataset);
    Object.assign(copy.look, this.look);
    copy.size = this.size;
    if (deep) copy.append(...this.inside.map((node) => node.cloneNode(true)));
    return copy;
  }
  getBoundingClientRect() {
    if (!this.isConnected) return VOID;
    const at = (name) => parseFloat(this.look[name]);
    return Number.isFinite(at("left")) ? box(at("left"), at("top") || 0, at("width") || 0, at("height") || 0) : (this.size ?? VOID);
  }
  get offsetLeft() { return this.size?.left ?? 0; }
  get offsetTop() { return this.size?.top ?? 0; }
  get offsetWidth() { return this.size?.width ?? 0; }
  get offsetHeight() { return this.size?.height ?? 0; }
  checkVisibility() { return this.isConnected && this.look.display !== "none" && this.look.opacity !== "0" && this.look.visibility !== "hidden"; }
  attachShadow() { return (this.shadow = Object.assign(new Element(this.page, "#shadow"), { adoptedStyleSheets: [] })); }
  showPopover() { if (!this.isConnected || this.open) throw new Error("this popover can't be shown now"); this.open = true; }
  hidePopover() { this.open = false; }
}

class Canvas extends Element {
  width = 300;
  height = 150;
  shows = null; // which moment of the video is painted on it
  getContext() { return { drawImage: (picture) => (this.shows = picture instanceof Media ? picture.currentTime : picture.media), clearRect: () => (this.shows = null), fillRect() {} }; }
}

const EDGE = 0.1, SPAN = 1.3, ROUND = 20; // seconds after which the balance between left and right starts again
/** A video or audio element that really keeps time. Its sound: a voice, and music under it. */
export class Media extends Element {
  constructor(page, name = "video", { src = "one", duration = 3000, at = 0, voice = 0.3, music = 0.2, tone = "voice", controls = false } = {}) {
    super(page, name);
    Object.assign(this, { currentSrc: src, src, duration, voice, music, tone, controls, readyState: 4, loop: false, mediaKeys: null, textTracks: [], videoWidth: 640, videoHeight: 360, playbackRate: 1, seeking: false, ended: false });
    this.state = { playing: false, at, since: 0, muted: false, volume: 1, frames: new Map(), ids: 0 };
    this.size = name === "video" ? box(0, 0, 640, 360) : VOID;
    if (name === "video") {
      this.requestVideoFrameCallback = (act) => (this.state.frames.set(++this.state.ids, act), this.state.ids);
      this.cancelVideoFrameCallback = (id) => this.state.frames.delete(id);
    }
    page.films.push(page.clock.add(() => this.frame(), 40, 40));
  }
  get paused() { return !this.state.playing; }
  get currentTime() { return Math.min(this.duration, this.state.at + (this.state.playing ? (this.page.clock.awake - this.state.since) / 1000 : 0)); }
  set currentTime(at) {
    Object.assign(this.state, { at, since: this.page.clock.awake });
    this.seeking = true;
    this.ended = false;
    this.soon("seeking");
    this.page.clock.add(() => { this.seeking = false; this.page.visible && this.paint(); this.tell("seeked"); }, 60);
  }
  get volume() { return this.state.volume; }
  set volume(value) { if (value !== this.state.volume) { this.state.volume = value; this.soon("volumechange"); } }
  get muted() { return this.state.muted; }
  set muted(value) { if (value !== this.state.muted) { this.state.muted = value; this.soon("volumechange"); } }
  soon(...types) { for (const type of types) this.page.clock.add(() => this.tell(type), 0); }
  async play() {
    if (this.state.playing) return;
    if (this.ended) this.currentTime = 0;
    Object.assign(this.state, { playing: true, since: this.page.clock.awake });
    this.soon("play", "playing");
  }
  pause() {
    if (!this.state.playing) return;
    Object.assign(this.state, { at: this.currentTime, playing: false });
    this.soon("pause");
  }
  /** What a site does for the next video in the same player. */
  load(more = {}) {
    const playing = this.state.playing;
    Object.assign(this.state, { at: 0, playing: false });
    this.ended = false;
    this.tell("emptied");
    Object.assign(this, { mediaKeys: null, ...more });
    if ("src" in more) this.currentSrc = more.src;
    if (playing) this.play();
  }
  left() { this.pause(); } // Chrome pauses a video that is taken out of the page
  frame() {
    if (!this.state.playing) return;
    if (this.currentTime >= this.duration) {
      this.pause();
      this.ended = true;
      return this.soon("ended");
    }
    if (this.page.visible && this.isConnected) this.paint();
  }
  paint() {
    const { now } = this.page.clock, acts = [...this.state.frames.values()];
    this.state.frames.clear();
    for (const act of acts) act(now, { mediaTime: this.currentTime, width: this.videoWidth, height: this.videoHeight, expectedDisplayTime: now, presentationTime: now });
  }
  /** Loudness left and right of each tone at this moment. */
  sound() {
    if (!this.state.playing || this.state.muted || !this.state.volume || (!this.voice && !this.music)) return null;
    const angle = EDGE + SPAN * ((this.currentTime % ROUND) / ROUND), loud = this.state.volume;
    return { tone: this.tone, left: Math.cos(angle) * this.voice * loud, right: Math.sin(angle) * this.voice * loud, music: this.music * loud };
  }
}

const CAPTIONS = "vjs-text-track-display";
class Page {
  constructor(world, tab, url) {
    Object.assign(this, { world, tab, clock: world.clock, visible: true, watchers: new Set(), painters: new Map(), ports: [], beeps: [], films: [], quietSince: world.clock.now });
    const page = this, { clock } = this, window = (this.window = new Target());
    const document = (this.document = new Element(this, "#document"));
    this.body = new Element(this, "body");
    this.html = new Element(this, "html");
    document.append(this.html);
    this.html.append(this.body);
    Object.defineProperties(document, { hidden: { get: () => !page.visible }, visibilityState: { get: () => (page.visible ? "visible" : "hidden") } });
    Object.assign(document, { body: this.body, documentElement: this.html, fullscreenElement: null, pictureInPictureElement: null, createElement: (name) => this.make(name) });
    // Chrome wakes the timers of a hidden page that has been quiet for a while only once a second.
    const slow = (ms) => { const at = clock.now + Math.max(0, +ms || 0); return page.visible || clock.now - page.quietSince < 10000 ? ms : Math.ceil(at / 1000) * 1000 - clock.now; };
    const own = {
      document, console, URL, AbortController, structuredClone, WebAssembly, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
      location: new URL(url), navigator: { deviceMemory: 8, hardwareConcurrency: 8, userAgent: "Chrome" },
      performance: { now: () => clock.now, timeOrigin: world.origin },
      addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
      setTimeout: (act, ms, ...more) => clock.add(() => page.closed || act(...more), slow(ms)), clearTimeout: (id) => clock.drop(id),
      setInterval: (act, ms, ...more) => {
        // Asks again every time how late it may be.
        const timer = { id: 0 }, next = () => { timer.id = clock.add(() => { if (page.closed) return; next(); act(...more); }, slow(ms)); };
        next();
        return timer;
      },
      clearInterval: (timer) => (typeof timer === "object" ? clock.drop(timer?.id) : clock.drop(timer)),
      requestAnimationFrame: (act) => (page.painters.set(++clock.ids, act), clock.ids), cancelAnimationFrame: (id) => page.painters.delete(id),
      getComputedStyle: (node) => ({ transform: "none", transformOrigin: "0 0", objectFit: "contain", objectPosition: "50% 50%", borderRadius: "0px", opacity: node.look.opacity ?? "1", filter: "none", zIndex: "auto", display: "block", visibility: "visible", getPropertyValue: () => "" }),
      createImageBitmap: async (video) => ({ media: video.currentTime, width: video.videoWidth, height: video.videoHeight, close() {} }),
      HTMLElement: Element, HTMLMediaElement: Media, HTMLVideoElement: class { static [Symbol.hasInstance](one) { return one instanceof Media && one.localName === "video"; } },
      Event: class { constructor(type, { bubbles = false } = {}) { Object.assign(this, { type, bubbles, isTrusted: false }); } },
      CSSStyleSheet: class { replaceSync() {} }, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
      MutationObserver: class {
        constructor(act) { this.act = act; }
        observe(node, how) { Object.assign(this, { node, how }); page.watchers.add(this); }
        disconnect() { page.watchers.delete(this); }
        takeRecords() { return []; }
      },
      ...page.speaker(),
      chrome: world.chromeFor({ tab: { id: tab.id, url }, frameId: 0, url, origin: new URL(url).origin }, page),
    };
    this.context = vm.createContext(own);
    own.window = own.self = own.top = own.parent = vm.runInContext("globalThis", this.context);
    this.paint = clock.add(() => {
      if (!page.visible) return;
      const acts = [...page.painters.values()];
      page.painters.clear();
      for (const act of acts) act(clock.now);
    }, 16, 1000 / 60);
  }
  make(name) { return name === "canvas" ? new Canvas(this, name) : name === "video" || name === "audio" ? new Media(this, name) : new Element(this, name); }
  text(words) { const node = new Element(this, "#text"); node.words = String(words); return node; }
  /** Everything in the page, looked up again only after it changed. */
  nodes() { return (this.found ??= this.document.all()); }
  changed(node, record) {
    if (record.type === "childList") this.found = null;
    for (const watcher of this.watchers ?? []) {
      const { how } = watcher;
      if (!(node === watcher.node || (how.subtree && watcher.node.contains(node)))) continue;
      if (!(record.type === "childList" ? how.childList : how.attributes && (!how.attributeFilter || how.attributeFilter.includes(record.attributeName)))) continue;
      if (watcher.records?.push({ target: node, ...record })) continue;
      watcher.records = [{ target: node, ...record }];
      queueMicrotask(() => { const { records } = watcher; watcher.records = null; if (this.watchers.has(watcher)) watcher.act(records, watcher); });
    }
  }
  /** The page's own sound player. Used by the extension for one high, short tone. */
  speaker() {
    const { clock, beeps } = this, start = Symbol();
    const seconds = (context) => (clock.awake - context[start]) / 1000;
    return {
      AudioContext: class {
        constructor() { this[start] = clock.awake; this.state = "running"; this.destination = {}; }
        get currentTime() { return seconds(this); }
        getOutputTimestamp() { return { contextTime: seconds(this), performanceTime: clock.now }; }
        async close() { this.state = "closed"; }
      },
      GainNode: class {
        constructor(context) { Object.assign(this, { context, steps: [] }); this.gain = { setValueAtTime: (value, at) => this.steps.push({ value, at }) }; }
        connect(node) { return node; }
      },
      OscillatorNode: class {
        constructor(context, { frequency }) { Object.assign(this, { context, frequency }); }
        connect(node) { this.shape = node; return node; }
        start() { beeps.push((this.beep = { frequency: this.frequency, loud: () => this.shape.steps.filter(({ at }) => at <= seconds(this.context)).at(-1)?.value ?? 0 })); }
        stop(at) { clock.add(() => beeps.splice(beeps.indexOf(this.beep) >>> 0, 1), (at - seconds(this.context)) * 1000); }
      },
    };
  }
  close() {
    for (const id of [this.paint, ...this.films]) this.clock.drop(id);
    for (const port of [...this.ports]) port.disconnect();
    for (const node of this.document.all()) if (node instanceof Media) Object.assign(node.state, { playing: false });
    this.closed = true;
  }
}

/** One tab, as the person in front of it has it. */
class Tab {
  constructor(world, id, url) {
    Object.assign(this, { world, id, muted: false, captured: null, past: [], badge: "", unseen: null });
    this.page = new Page(world, this, url);
  }
  get url() { return this.page.context.location.href; }
  video(more = {}, place = this.page.body) { return this.add("video", more, place); }
  add(name, more, place = this.page.body) {
    const media = new Media(this.page, name, more);
    place.append(media);
    return media;
  }
  /** A player nobody can see from the page: inside another site's frame, or sound made by a script. */
  hiddenPlayer({ voice = 0.3, music = 0.2 } = {}) { this.unseen = { tone: "other", left: voice * 0.7, right: voice * 0.7, music }; }
  /** The viewer does this with their own hand: turns the site's own volume knob, say. */
  byHand(act) {
    this.page.body.tell("pointerdown", { bubbles: true });
    act();
    this.page.body.tell("pointerup", { bubbles: true });
  }
  hide() { this.page.visible = false; this.page.document.tell("visibilitychange", { bubbles: true }); }
  show() { this.page.visible = true; this.page.document.tell("visibilitychange", { bubbles: true }); }
  async goTo(url) {
    this.page.close();
    this.page = new Page(this.world, this, url);
    this.badge = "";
    const { onUpdated } = this.world.chrome.tabs;
    onUpdated.fire(this.id, { status: "loading" }, { id: this.id, url });
    await this.world.wait(0.2);
    onUpdated.fire(this.id, { status: "complete" }, { id: this.id, url });
  }
  /** Everything this tab plays in one quantum, before anyone cleans it. */
  sound() {
    const all = [this.unseen, ...this.page.nodes().map((node) => (node instanceof Media ? node.sound() : null))].filter(Boolean);
    if (all.length) this.page.quietSince = this.world.clock.now;
    const beep = this.page.beeps.map((one) => ({ frequency: one.frequency, loud: one.loud() })).filter((one) => one.loud > 0)[0];
    return all.length || beep ? { all, beep } : null;
  }
  /** The moment of the video the viewer is looking at. */
  get picture() {
    if (!this.page.visible) return null;
    const nodes = this.page.nodes(), held = nodes.filter((node) => node instanceof Canvas && node.shows !== null && node.checkVisibility()).at(-1);
    return held ? held.shows : (nodes.find((node) => node instanceof Media && node.localName === "video")?.currentTime ?? null);
  }
  get signHost() { return this.page.nodes().find((node) => node.shadow); }
  /** What the extension's sign says, or null if there is none to be seen. */
  get sign() { return this.signHost?.shadow.querySelector(".name")?.textContent ?? null; }
  /** Presses a button on the sign, if it is there to be pressed. */
  press(words) {
    const hidden = (node) => { for (; node; node = node.parent) if (node.hidden) return true; return false; };
    const button = this.signHost?.shadow.querySelectorAll("button").find((one) => one.textContent === words && !hidden(one));
    button?.onclick({ isTrusted: true, stopPropagation() {} });
    return !!button;
  }
  /** Caption boxes that can be read right now: the site's own and copies of them. */
  get captions() {
    return this.page.nodes().filter((node) => node.localName === "div" && node.checkVisibility() && node.textContent.trim() && (node.classList.contains(CAPTIONS) || (!node.shadow && node.look["white-space"] === "pre-line"))).map((node) => node.textContent);
  }
  /** A player that draws its captions itself, in a new box for every line. */
  caption(words, place) {
    this.captionBox?.remove();
    this.captionBox = new Element(this.page, "div");
    this.captionBox.className = CAPTIONS;
    this.captionBox.append(words);
    place.append(this.captionBox);
    return this.captionBox;
  }
}

// ---- tones. Each fits a whole number of times into one quantum, so they can be told apart exactly. ----
const wave = (times) => Float32Array.from({ length: QUANTUM }, (_, i) => Math.sin((2 * Math.PI * times * i) / QUANTUM));
const cosine = (times) => Float32Array.from({ length: QUANTUM }, (_, i) => Math.cos((2 * Math.PI * times * i) / QUANTUM));
const TIMES = { voice: 1, other: 2, music: 4 };
const TONES = Object.fromEntries(Object.entries(TIMES).map(([name, times]) => [name, { sin: wave(times), cos: cosine(times) }]));
/** How strong is this tone in these samples (a whole number of quanta)? */
function part(samples, name) {
  const { sin, cos } = TONES[name];
  let a = 0, b = 0;
  for (let i = 0; i < samples.length; i++) {
    a += samples[i] * sin[i % QUANTUM];
    b += samples[i] * cos[i % QUANTUM];
  }
  return { a: (2 * a) / samples.length, b: (2 * b) / samples.length, loud: (2 * Math.hypot(a, b)) / samples.length };
}
/** What the voice models are for: the same sound without the music. */
function withoutMusic(samples) {
  const out = samples.slice();
  for (let from = 0; from < out.length; from += QUANTUM) {
    const { a, b } = part(samples.subarray(from, from + QUANTUM), "music");
    for (let i = 0; i < QUANTUM; i++) out[from + i] -= a * TONES.music.sin[i] + b * TONES.music.cos[i];
  }
  return out;
}
function samples(sound, count) {
  const left = new Float32Array(QUANTUM), right = new Float32Array(QUANTUM);
  for (const { tone, left: l, right: r, music } of sound?.all ?? []) {
    const { sin } = TONES[tone], hum = TONES.music.sin;
    for (let i = 0; i < QUANTUM; i++) {
      left[i] += l * sin[i] + music * hum[i];
      right[i] += r * sin[i] + music * hum[i];
    }
  }
  if (sound?.beep) for (let i = 0; i < QUANTUM; i++) {
    const v = sound.beep.loud * Math.sin((2 * Math.PI * sound.beep.frequency * (count * QUANTUM + i)) / RATE);
    left[i] += v;
    right[i] += v;
  }
  return [left, right];
}

// ---- the computer ----
class World {
  clock = new Clock();
  origin = 1.7e12;
  tabs = new Map();
  contexts = new Set();
  /** The loudspeaker. `works`: contexts that are allowed to run do run. `latency`: seconds from us to the ear. */
  speaker = { works: true, latency: 0.02 };
  /** Seconds after which Chrome hands over a tab's sound, and whether it does. */
  capture = { lag: 0.12, works: true };
  /** Seconds this computer needs for one window of the big model. */
  computer = { seconds: 0.5 };
  log = [];
  signs = [];
  errors = [];
  count = 0;
  number = ++worlds;

  async wait(seconds) { await this.clock.run(seconds * 1000); }
  get now() { return this.clock.now / 1000; }
  tab(url = `https://site${this.tabs.size + 1}.example/watch`) {
    const tab = new Tab(this, this.tabs.size + 1, url);
    this.tabs.set(tab.id, tab);
    return tab;
  }
  /** The viewer clicks the extension's icon. */
  click(tab) { this.chrome.action.onClicked.fire({ id: tab.id, url: tab.url, status: "complete" }); }

  /** The laptop goes to sleep. `how` says what is left of the sound afterwards. */
  sleep(seconds, how) {
    this.clock.sleep(seconds * 1000);
    this.breakSound(how);
  }
  /**
   * The loudspeaker line stops.
   * "asks": the context says so, and goes on when asked to. "stuck": it says "running" and stands still; only a new
   * one works. "refuses": it says so, but only a new one works. "gone": there is no loudspeaker at all, until `mendSound`.
   */
  breakSound(how) {
    if (!how) return;
    if (how === "gone") this.speaker.works = false;
    for (const context of this.contexts) {
      if (context.state !== "running") continue;
      if (how === "stuck" || how === "refuses") context.dead = true;
      if (how !== "stuck" && how !== "gone") context.become("interrupted");
    }
  }
  mendSound() { this.speaker.works = true; for (const act of this.waiting?.splice(0) ?? []) act(); }

  // ---- one tick of the sound hardware: four quanta ----
  tick() {
    const { clock, speaker, capture } = this, out = [new Float32Array(TICK), new Float32Array(TICK)], lag = Math.round((capture.lag * RATE) / QUANTUM);
    for (let q = 0; q < 4; q++) {
      const mix = (from, gain = 1) => { for (let c = 0; c < 2; c++) for (let i = 0; i < QUANTUM; i++) out[c][q * QUANTUM + i] += from[c][i] * gain; };
      for (const tab of this.tabs.values()) {
        const sound = tab.sound();
        tab.past.push(sound);
        if (tab.past.length > 200) tab.past.shift();
        if (!tab.captured && !tab.muted && sound && speaker.works) mix(samples({ all: sound.all }, this.count)); // its own sound, music and all
      }
      for (const context of this.contexts) {
        if (context.state !== "running" || context.dead || !speaker.works) continue;
        this.playing = context;
        mix(context.destination.pull(this.count, lag));
        context.frames += QUANTUM;
      }
      this.count++;
    }
    const loud = Object.fromEntries(Object.keys(TIMES).map((name) => [name, Math.hypot(part(out[0], name).loud, part(out[1], name).loud)]));
    const media = loud.voice > 0.001 ? ((Math.atan2(part(out[1], "voice").loud, part(out[0], "voice").loud) - EDGE) / SPAN) * ROUND : null;
    this.log.push({ at: (clock.now + speaker.latency * 1000) / 1000, shown: this.now, media, ...loud, pictures: new Map([...this.tabs.values()].map((tab) => [tab.id, tab.picture])) });
    if (this.log.length % 20 === 0) for (const tab of this.tabs.values()) this.signs.push({ at: this.now, tab: tab.id, words: tab.sign, playing: !!tab.sound()?.all.length });
  }

  // ---- what the viewer noticed, `from` and `to` in seconds of the clock ----
  between(from, to = this.now) { return this.log.filter(({ at }) => at >= from && at <= to); }
  /** The middle loudness of each tone, and the loudest the music ever was. */
  heard(from, to) {
    const all = this.between(from, to), middle = (name) => all.map((one) => one[name]).sort((a, b) => a - b)[all.length >> 1] ?? 0;
    return { voice: middle("voice"), other: middle("other"), music: Math.max(0, ...all.map((one) => one.music)), silent: all.filter((one) => one.voice < 0.003 && one.other < 0.003).length / Math.max(1, all.length) };
  }
  /** Seconds the picture is ahead of the sound: the middle and the worst of it. Null if nothing could be compared. */
  apart(tab, from, to) {
    const far = [], half = ROUND / 2;
    const seen = this.log.map(({ shown, pictures }) => ({ at: shown, picture: pictures.get(tab.id) }));
    let i = 0;
    for (const { at, media } of this.between(from, to)) {
      if (media === null || media < 0.5 || media > ROUND - 0.5) continue; // too close to where the balance starts again
      while (i < seen.length - 1 && seen[i + 1].at <= at) i++;
      if (seen[i].picture != null) far.push(((((seen[i].picture - media + half) % ROUND) + ROUND) % ROUND) - half);
    }
    if (!far.length) return null;
    far.sort((a, b) => a - b);
    return { middle: far[far.length >> 1], worst: far.reduce((worst, one) => (Math.abs(one) > Math.abs(worst) ? one : worst), 0) };
  }
  /** The longest time, in seconds, that a tab played, nothing was heard, and its sign still said the music was removed and nothing else. */
  falsePromise(tab, from = 0) {
    let silentSince = null, longest = 0, i = 0;
    for (const { at, words, playing } of this.signs.filter((one) => one.tab === tab.id && one.at >= from)) {
      for (; i < this.log.length && this.log[i].at <= at; i++) {
        const quiet = this.log[i].voice < 0.003 && this.log[i].other < 0.003;
        if (!quiet) silentSince = null;
        else silentSince ??= this.log[i].at;
      }
      if (!playing) silentSince = null;
      if (silentSince !== null && /music removed/i.test(words ?? "")) longest = Math.max(longest, at - silentSince);
    }
    return longest;
  }

  // ---- Chrome ----
  /** The two ends of a line between a page and the extension. */
  line(name, sender, page) {
    const { clock } = this, ends = [0, 1].map(() => ({ name, sender, onMessage: signal(), onDisconnect: signal() }));
    let cut = false;
    ends.forEach((end, i) => {
      end.postMessage = (message) => {
        if (end.gone) throw new Error("Attempting to use a disconnected port object");
        const copy = structuredClone(message);
        clock.add(() => cut || ends[1 - i].onMessage.fire(copy, ends[1 - i]), 1);
      };
      end.disconnect = () => {
        if (cut) return;
        cut = end.gone = true;
        if (page) page.ports = page.ports.filter((port) => port !== ends[0]);
        // The other side can go on talking into the void until it hears of this.
        clock.add(() => { ends[1 - i].gone = true; ends[1 - i].onDisconnect.fire(ends[1 - i]); }, 1);
      };
    });
    page?.ports.push(ends[0]);
    clock.add(() => this.chrome.runtime.onConnect.fire(ends[1]), 1);
    return ends[0];
  }
  chromeFor(sender, page) {
    return { runtime: { id: "x", connect: ({ name }) => this.line(name, sender, page), sendMessage: async () => {}, getURL: (path) => `chrome-extension://x/${path}` } };
  }
  makeChrome() {
    const { clock } = this, own = { origin: "chrome-extension://x", url: "chrome-extension://x/sound/offscreen.html", id: "x" }, soon = (value) => new Promise((done) => clock.add(() => done(value), 2));
    const store = (kept) => ({
      get: async (what) => { await soon(); return structuredClone(typeof what === "string" ? (what in kept ? { [what]: kept[what] } : {}) : { ...what, ...kept }); },
      set: async (values) => { await soon(); Object.assign(kept, structuredClone(values)); },
      remove: async (name) => { await soon(); delete kept[name]; },
    });
    const onMessage = signal(), about = (tab) => ({ id: tab.id, url: tab.url, status: "complete", windowId: 1, audible: !!tab.sound(), mutedInfo: tab.muted ? { muted: true, reason: "extension", extensionId: "x" } : { muted: false } });
    let open = false;
    const inPage = async ({ target, files, func, args = [] }) => {
      await soon();
      const tab = this.tabs.get(target.tabId);
      if (!tab) throw new Error("No tab with that id");
      for (const file of files ?? []) vm.runInContext(readFileSync(`${FOLDER}/${file}`, "utf8"), tab.page.context, { filename: `${FOLDER}/${file}` });
      return [{ frameId: 0, result: func && vm.runInContext(`(${func})(...${JSON.stringify(args)})`, tab.page.context) }];
    };
    return {
      storage: { local: store({ agreed: true }), session: store({}) },
      runtime: {
        id: "x", onMessage, onConnect: signal(), onInstalled: signal(), onStartup: signal(), getURL: (path) => `chrome-extension://x/${path}`,
        getContexts: async ({ contextTypes }) => soon(open && contextTypes.includes("OFFSCREEN_DOCUMENT") ? [{}] : []),
        sendMessage: (message) => new Promise((done) => clock.add(() => { const waits = onMessage.all.map((act) => act(structuredClone(message), own, done)); if (!waits.includes(true)) done(); }, 1)),
        connect: ({ name }) => this.line(name, own),
      },
      offscreen: { createDocument: async () => { await soon(); await clock.wait(load("sound/offscreen.js", this.number)); open = true; }, closeDocument: async () => { open = false; } },
      action: { onClicked: signal(), setBadgeText: async ({ tabId, text }) => { const tab = this.tabs.get(tabId); if (tab) tab.badge = text; }, setBadgeBackgroundColor: async () => {}, setTitle: async () => {} },
      tabs: { onUpdated: signal(), onRemoved: signal(), create: async () => ({}), 
        get: async (id) => { await soon(); const tab = this.tabs.get(id); if (!tab) throw new Error(`No tab with id: ${id}`); return about(tab); },
        query: async () => { await soon(); return [...this.tabs.values()].map(about); },
        update: async (id, { muted }) => {
          await soon();
          const tab = this.tabs.get(id);
          if (!tab) throw new Error(`No tab with id: ${id}`);
          if (muted === undefined || muted === tab.muted) return about(tab);
          tab.muted = muted;
          this.chrome.tabs.onUpdated.fire(id, { mutedInfo: about(tab).mutedInfo }, about(tab));
          return about(tab);
        },
      },
      tabCapture: { getMediaStreamId: async ({ targetTabId }) => soon(`tab ${targetTabId}`) },
      scripting: { executeScript: inPage },
      windows: { create: async () => ({}), update: async () => {} },
      permissions: { contains: async () => false, request: async () => false },
    };
  }
  async getUserMedia({ audio }) {
    const world = this, tab = this.tabs.get(+/\d+/.exec(audio.mandatory?.chromeMediaSourceId ?? "")?.[0]);
    if (!tab || tab.captured) throw new Error("Error starting tab capture");
    const track = Object.assign(new Target(), { kind: "audio", readyState: "live", enabled: true, tab, stop() { if (this.readyState === "live") { this.readyState = "ended"; tab.captured = null; } } });
    Object.defineProperty(track, "muted", { get: () => !world.capture.works });
    tab.captured = track;
    return { active: true, getTracks: () => [track], getAudioTracks: () => [track] };
  }

  /** The parts of Web Audio the extension uses, and a few it may want. */
  sound() {
    const world = this, { clock } = this;
    class Node extends Target {
      constructor(context) { super(); Object.assign(this, { context, from: new Set(), last: -1 }); }
      connect(node) { node.from.add(this); return node; }
      disconnect(node) { for (const other of node ? [node] : this.context.nodes) other.from.delete(this); }
      pull(count, lag) {
        if (this.last === count) return this.out;
        this.last = count;
        const input = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
        let any = false;
        for (const node of this.from) {
          const sound = node.pull(count, lag);
          if (!sound) continue;
          any = true;
          for (let c = 0; c < 2; c++) for (let i = 0; i < QUANTUM; i++) input[c][i] += sound[c][i];
        }
        return (this.out = this.work(any ? input : null, count, lag) ?? null);
      }
      work(input) { return input; }
    }
    class Param {
      #value;
      #wish = null;
      constructor(value) { this.#value = value; }
      get value() { this.step(0); return this.#value; }
      set value(value) { this.#wish = null; this.#value = value; }
      setValueAtTime(value) { this.value = value; return this; }
      setTargetAtTime(target, _, time) { this.#wish = { target, time }; return this; }
      linearRampToValueAtTime(target, at) { this.#wish = { target, time: Math.max(0.001, (at - (world.playing?.currentTime ?? 0)) / 4) }; return this; }
      exponentialRampToValueAtTime(target, at) { return this.linearRampToValueAtTime(target, at); }
      cancelScheduledValues() { this.#wish = null; return this; }
      cancelAndHoldAtTime() { this.#wish = null; return this; }
      step(seconds) { if (this.#wish) this.#value += (this.#wish.target - this.#value) * (1 - Math.exp(-seconds / this.#wish.time)); return this.#value; }
    }
    class Gain extends Node {
      constructor(context, { gain = 1 } = {}) { super(context); this.gain = new Param(gain); context.nodes.add(this); }
      work(input) { const gain = this.gain.step(QUANTUM / RATE); return input?.map((channel) => channel.map((v) => v * gain)); }
    }
    class Source extends Node {
      constructor(context, stream) { super(context); this.track = stream.getAudioTracks()[0]; context.nodes.add(this); }
      work(_, count, lag) {
        const { tab, readyState } = this.track;
        if (readyState !== "live") return null;
        return samples(world.capture.works && !tab.muted ? tab.past.at(-1 - lag) : null, count - lag);
      }
    }
    class Analyser extends Node {
      constructor(context, { fftSize = 2048 } = {}) { super(context); this.fftSize = fftSize; context.nodes.add(this); }
      getFloatTimeDomainData(into) { into.fill(0).set((this.out?.[0] ?? new Float32Array(QUANTUM)).subarray(0, into.length)); }
    }
    const wire = () => {
      const ends = [{ onmessage: null }, { onmessage: null }];
      ends.forEach((end, i) => Object.assign(end, { postMessage: (data) => clock.add(() => ends[1 - i].onmessage?.({ data }), 0), start() {}, close() {}, addEventListener(_, act) { end.onmessage = act; } }));
      return ends;
    };
    let handed = null;
    const kinds = new Map();
    class WorkletNode extends Node {
      constructor(context, name, { outputChannelCount: [channels] = [2] } = {}) {
        super(context);
        const [mine, its] = wire();
        this.port = mine;
        handed = its;
        this.player = new (kinds.get(name))();
        this.channels = channels;
        context.nodes.add(this);
      }
      work(input) {
        const out = Array.from({ length: this.channels }, () => new Float32Array(QUANTUM));
        this.player.process([input ?? []], [out], {});
        return out;
      }
    }
    class Context extends Target {
      constructor() {
        super();
        Object.assign(this, { state: "suspended", frames: 0, nodes: new Set(), sampleRate: RATE, audioWorklet: { addModule: (file) => clock.wait(load(`sound/${file}`, world.number)) } });
        this.destination = new Node(this);
        this.nodes.add(this.destination);
        this.destination.work = (input) => input ?? [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
        world.contexts.add(this);
        this.start().catch(() => {});
      }
      get currentTime() { return this.frames / RATE; }
      get outputLatency() { return world.speaker.latency; }
      get baseLatency() { return 0.01; }
      getOutputTimestamp() { return { contextTime: Math.max(0, this.currentTime - world.speaker.latency), performanceTime: clock.now }; }
      become(state) { if (this.state === state || this.state === "closed") return; this.state = state; clock.add(() => this.tell("statechange"), 0); }
      /** Runs as soon as there is a loudspeaker to run on. */
      start() {
        return new Promise((done, no) => clock.add(() => {
          if (this.state === "closed") return no(new Error("closed"));
          if (!world.speaker.works) return void (world.waiting ??= []).push(() => this.start().then(done, no));
          if (this.dead && this.state !== "running") return; // promises, and never does
          this.become("running");
          done();
        }, 5));
      }
      resume() { return this.start(); }
      async suspend() { this.become("suspended"); }
      async close() { if (this.state === "closed") throw new Error("closed already"); this.become("closed"); this.state = "closed"; world.contexts.delete(this); }
      createMediaStreamSource(stream) { return new Source(this, stream); }
      createGain() { return new Gain(this); }
      createAnalyser() { return new Analyser(this); }
    }
    /** Instead of the two workers with the models in them. */
    class Worker extends Target {
      constructor(file) { super(); this.file = String(file); }
      answer(data, ms) { clock.add(() => this.gone || this.onmessage?.({ data }), ms); }
      terminate() { this.gone = true; }
      postMessage(message) {
        const small = /engine/.test(this.file);
        if (small && (message.load || message.again)) this.answer({ ready: true, hop: 0.001, light: false }, 50);
        if (!small && (message.port || message.again)) this.answer({ seconds: world.computer.seconds }, 800);
        if (!message.pipe) return;
        const { pipe } = message;
        let job = null, waiting = [], done = 0;
        pipe.onmessage = ({ data }) => {
          if (data.restart) return void ([job, waiting, done] = [data.restart, [], 0]);
          if (!job || data.start < job.at) return;
          waiting.push(data);
          // The big model hears some of what comes next before it answers.
          const age = job.mode === "clean" ? job.delay * 0.7 : 0;
          while (waiting.length && data.start - waiting[0].start >= age) {
            const { start, left, right } = waiting.shift();
            pipe.postMessage({ epoch: job.epoch, start, left: withoutMusic(left), right: withoutMusic(right) });
          }
          if (job.mode === "clean" && data.start - job.at >= (done + 1) * job.plan.every) this.answer({ progress: { epoch: job.epoch, done: ++done, missed: 0 } }, 0);
        };
      }
    }
    return {
      AudioContext: Context, GainNode: Gain, AnalyserNode: Analyser, AudioWorkletNode: WorkletNode, Worker, sampleRate: RATE,
      MediaStreamAudioSourceNode: class extends Source { constructor(context, { mediaStream }) { super(context, mediaStream); } },
      MessageChannel: class { constructor() { [this.port1, this.port2] = wire(); } },
      AudioWorkletProcessor: class { port = handed; }, registerProcessor: (name, kind) => kinds.set(name, kind),
    };
  }

  /** From here on, the globals of this process are those of the extension's own pages. */
  async open() {
    const { clock } = this, world = this;
    this.chrome = this.makeChrome();
    const globals = {
      ...this.sound(), chrome: this.chrome, performance: { now: () => clock.now, timeOrigin: this.origin }, window: globalThis, close() {},
      location: new URL("chrome-extension://x/sound/offscreen.html"),
      navigator: { hardwareConcurrency: 8, deviceMemory: 8, mediaDevices: Object.assign(new Target(), { getUserMedia: (what) => this.getUserMedia(what) }) },
      setTimeout: (act, ms, ...more) => clock.add(() => act(...more), ms), clearTimeout: (id) => clock.drop(id),
      setInterval: (act, ms, ...more) => clock.add(() => act(...more), ms, Math.max(1, +ms || 0)), clearInterval: (id) => clock.drop(id),
      console: { ...console, error: (...what) => this.errors.push(what.map((one) => one?.stack ?? String(one)).join(" ")) },
    };
    // "null" is the origin Node gives to addresses it doesn't know.
    Object.defineProperty(globals.location, "origin", { value: "chrome-extension://x" });
    for (const [name, value] of Object.entries(globals)) {
      real.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    real.set("currentTime", Object.getOwnPropertyDescriptor(globalThis, "currentTime"));
    Object.defineProperty(globalThis, "currentTime", { configurable: true, get: () => world.playing?.currentTime ?? 0 });
    await load("background.js", this.number);
    clock.add(() => this.tick(), TICK_MS, TICK_MS);
  }
  close() {
    this.clock.timers.clear();
    for (const [name, was] of real) was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name];
    real.clear();
  }
}

/** Runs one story on a computer of its own, and puts everything back afterwards. */
export async function life(story) {
  const world = new World();
  await world.open();
  try {
    return await story(world);
  } finally {
    world.close();
  }
}
