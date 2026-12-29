// A stand-in for Chrome: tabs with one video each, the icon, messages, ports and the hidden sound page.
// The extension's own files run in it unchanged, each part in a world of its own, on a clock that only
// moves when a test says wait(). Not real: the sound hardware, the voice models, and the parts of the
// page script that only draw (picture, captions, sign).
import vm from "node:vm";
import { readFileSync } from "node:fs";

const ID = "abcdefghijklmnopabcdefghijklmnop", OWN = `chrome-extension://${ID}`, RATE = 44100;
const read = (file) => readFileSync(new URL(`../../extension/${file}`, import.meta.url), "utf8");
const IMPORT = /^import \{(.+)\} from "\.\/(.+)";$/gm;
const parts = {};
for (const [, , file] of read("sound/offscreen.js").matchAll(IMPORT)) Object.assign(parts, await import(`../../extension/sound/${file}`));
const DRAWN = ["page/captions.js", "page/hold.js", "page/pill.js"];

const event = () => {
  const all = [];
  return { all, addListener: (hear) => void all.push(hear), fire: (...told) => all.map((hear) => hear(...told)) };
};
const gone = (id) => new Error(`No tab with id: ${id}.`);
/** Answers to anything it is asked to do, by doing nothing. */
const willing = (known) => new Proxy(known, { get: (it, name) => (name in it ? it[name] : () => {}) });

class Media extends EventTarget {
  paused = false; ended = false; muted = false; volume = 1; readyState = 4; duration = 3000; currentTime = 5; currentSrc = "video"; isConnected = true; dataset = {}; mediaKeys = null;
  constructor(root) { super(); this.getRootNode = () => root; }
  async play() { this.paused = false; }
  pause() { this.paused = true; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 640, bottom: 360, width: 640, height: 360 }; }
  requestVideoFrameCallback() {}
}

/** One place where scripts run: the background, the sound page, a page of ours, or a frame of a website. */
class World {
  constructor(browser, url, more = {}) {
    Object.assign(this, { browser, url, alive: true, timers: new Set(), waiting: new Set() }, more);
    const later = (again) => (act, ms = 0, ...told) => browser.timer(this, () => act(...told), ms, again), stop = (timer) => this.timers.delete(timer);
    this.context = vm.createContext({
      chrome: this.ours ? browser.api(this) : { runtime: { connect: (to) => browser.connect(this, to), sendMessage: (message) => browser.send(this, message) } },
      setTimeout: later(false), setInterval: later(true), clearTimeout: stop, clearInterval: stop,
      performance: { now: () => browser.now, timeOrigin: 0 }, location: new URL(url), console: { error: (...told) => browser.errors.push(told.map(String).join(" ")) },
      URL, URLSearchParams, AbortController, structuredClone, ...this.globals,
    });
    browser.worlds.push(this);
  }
  get ours() { return this.url.startsWith(OWN); }
  /** As Chrome tells it: the background worker has an address, but no origin. */
  get sender() { return { id: ID, url: this.url, ...(this.worker ? {} : { origin: new URL(this.url).origin }), ...(this.tab ? { tab: this.tab.seen(), frameId: this.frameId } : {}) }; }
  run(file, change = (text) => text) { vm.runInContext(change(read(file)), this.context, { filename: `extension/${file}` }); }
  end() {
    if (!this.alive) return;
    this.alive = false;
    this.timers.clear();
    this.browser.worlds = this.browser.worlds.filter((world) => world !== this);
    for (const track of this.tracks ?? []) track.stop();
    for (const no of this.waiting) no(new Error("The message channel closed before a response was received."));
    for (const line of [...this.browser.lines]) line.leave(this);
  }
}

class Tab {
  heard = 0; muted = false; badge = ""; title = ""; status = "complete"; tracks = new Set(); mutedInfo = { muted: false }; frames = [];
  constructor(browser, id, { url = "https://video.example/watch", player = null, closed = false, refuses = false } = {}) {
    Object.assign(this, { browser, id, player, closed, refuses }); // player: a site whose video sits inside this page
    this.load(url);
  }
  seen() { return { id: this.id, url: this.url, status: this.status, mutedInfo: { ...this.mutedInfo } }; }
  load(url) {
    this.url = url;
    for (const frame of this.frames) frame.end();
    this.frames = [url, ...(this.player ? [`${this.player}/embed`] : [])].map((address, frameId) => {
      const window = new EventTarget(), document = Object.assign(new EventTarget(), { hidden: false }), video = new Media(document), signs = (this.signs = []);
      const frame = { src: `${this.player}/embed`, allowFullscreen: true, getBoundingClientRect: video.getBoundingClientRect };
      document.querySelectorAll = (what) => (what === "video, audio" ? [video] : what === "iframe" && this.player && !frameId ? [frame] : []);
      const world = new World(this.browser, address, { tab: this, frameId, video, globals: {
        document, innerHeight: 800, innerWidth: 1200, HTMLElement: Media, HTMLMediaElement: Media, HTMLVideoElement: Media,
        addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
        AudioContext: class { close() {} },
        ...(frameId ? { top: {} } : {}),
      } });
      world.context.window = world.context;
      if (!frameId) world.context.top = world.context;
      const tab = this;
      world.context.musicRemover = {
        Hold: function () { return willing({}); },
        Pill: function (act) { tab.press = act; return willing({ up: true, say: (key) => void (tab.sign = key), remove: () => void (tab.sign = null) }); },
      };
      return world;
    });
    this.sign = null;
  }
  get video() { return this.frames[0].video; }
  get captured() { return this.tracks.size > 0; }
  /** Can this tab's own sound, music and all, be heard right now? */
  get loud() { return !this.muted && !this.captured && this.frames.some(({ video }) => !video.paused && !video.muted); }
  mute(muted, reason) {
    this.muted = muted;
    this.mutedInfo = { muted, reason, ...(reason === "extension" ? { extensionId: ID } : {}) };
    this.browser.background?.api.tabs.onUpdated.fire(this.id, { mutedInfo: this.mutedInfo }, this.seen());
  }
}

export class Browser {
  now = 0; worlds = []; lines = new Set(); tabs = new Map(); errors = [];
  popups = []; opened = []; asked = []; access = new Set(); // windows and tabs we opened, sites we asked for, sites we were given
  answer = true; // what the viewer says when Chrome asks about access
  engineTakes = 300; // milliseconds until the sound part is ready the first time
  late = 0; // the share of the cleaned sound that comes too late
  constructor({ agreed = true } = {}) {
    this.local = agreed ? { agreed: true } : {};
    this.session = {};
    this.wake();
  }

  // ---- what a test does ----
  tab(id) { return this.tabs.get(id); }
  open(id, how) { this.tabs.set(id, new Tab(this, id, how)); return this.tab(id); }
  click(id) { this.wake().api.action.onClicked.fire(this.tab(id).seen()); }
  async wait(ms) {
    const end = this.now + ms;
    for (;;) {
      await new Promise(setImmediate); // let everything that needs no time happen
      let next = null;
      for (const { timers } of [this, ...this.worlds]) for (const timer of timers) if (timer.at <= end && (!next || timer.at < next.at || (timer.at === next.at && timer.turn < next.turn))) next = timer;
      this.pass(next?.at ?? end);
      if (!next) return;
      next.again ? (next.at += Math.max(1, next.ms)) : next.world.timers.delete(next);
      next.act();
    }
  }
  /** Clicks, and waits until cleaning runs. */
  async clean(id) { this.click(id); await this.wait(3000); this.tab(id).heard = 0; }
  navigate(id, url) {
    const tab = this.tab(id), tell = (status) => { tab.status = status; this.wake().api.tabs.onUpdated.fire(id, { status }, tab.seen()); };
    tab.load(url);
    tab.badge = tab.title = ""; // Chrome forgets them with every new page
    tell("loading");
    this.timer(this, () => tell("complete"), 100);
  }
  close(id) {
    const tab = this.tab(id);
    this.tabs.delete(id);
    for (const frame of tab.frames) frame.end();
    for (const track of [...tab.tracks]) { tab.tracks.delete(track); track.onended?.(); }
  }
  /** Chrome puts the background to sleep. Whatever happens next starts it afresh. */
  sleep() { this.background.end(); this.background = null; }
  /** The hidden sound page dies. */
  crash() { this.sound.end(); }
  /** The extension is updated: all of it starts afresh, and pages keep only the old scripts. */
  update() {
    for (const world of [...this.worlds]) if (world.ours) world.end(); else world.orphan = true;
    this.background = null;
    this.session = {};
    this.wake().api.runtime.onInstalled.fire({ reason: "update" });
  }
  /** Opens one of our own pages, and gives a way to press its buttons. */
  visit(address) {
    const things = {}, thing = (name) => (things[name] ??= { classList: { toggle() {} }, focus() {} });
    const world = new World(this, `${OWN}/${address}`, { globals: { document: { querySelector: thing, body: thing("body") } } });
    world.context.window = { close: () => world.end() };
    world.run(address.split("?")[0].replace(".html", ".js"));
    return { thing, press: (name) => (thing(name).disabled ? null : thing(name).onclick()) };
  }

  // ---- what makes it run ----
  timers = new Set(); turn = 0;
  timer(world, act, ms, again = false) {
    const timer = { world, act, ms: +ms || 0, again, at: this.now + (+ms || 0), turn: this.turn++ };
    if (world === this || world.alive) world.timers.add(timer);
    return timer;
  }
  pass(until) {
    for (const tab of this.tabs.values()) if (tab.loud) tab.heard += until - this.now;
    this.now = until;
  }
  wake() {
    if (this.background) return this.background;
    this.background = new World(this, `${OWN}/`, { worker: true });
    this.background.run("background.js");
    return this.background;
  }
  get sound() { return this.worlds.find((world) => world.url.endsWith("offscreen.html")); }
  others(from, name) { this.wake(); return this.worlds.filter((world) => world.ours && world !== from && world.api.runtime[name].all.length); }
  send(from, message) {
    message = structuredClone(message);
    return new Promise((yes, no) => {
      from.waiting?.add(no);
      this.timer(this, () => {
        const others = this.others(from, "onMessage");
        if (!others.length) return no(new Error("Could not establish connection. Receiving end does not exist."));
        let waits = false;
        for (const world of others) {
          const reply = (value) => { world.waiting.delete(no); this.timer(this, () => yes(structuredClone(value)), 1); };
          if (world.api.runtime.onMessage.fire(structuredClone(message), from.sender, reply).includes(true)) { waits = true; world.waiting.add(no); }
        }
        if (!waits) yes();
      }, 1);
    });
  }
  connect(from, { name }) {
    if (from.orphan) throw new Error("Extension context invalidated.");
    const end = (sender) => ({ name, sender, onMessage: event(), onDisconnect: event() });
    const near = end(), far = new Map(), lines = this.lines;
    let open = true;
    const tell = (port, message) => { if (!open) throw new Error("Attempting to use a disconnected port object"); message = structuredClone(message); this.timer(this, () => port().forEach((one) => one.onMessage.fire(message)), 1); };
    const line = {
      leave: (world) => {
        if (world === from) { open = false; lines.delete(line); for (const port of far.values()) port.onDisconnect.fire(port); }
        else if (far.delete(world) && !far.size) { open = false; lines.delete(line); near.onDisconnect.fire(near); }
      },
    };
    lines.add(line);
    near.postMessage = (message) => tell(() => [...far.values()], message);
    near.disconnect = () => line.leave(from);
    this.timer(this, () => {
      if (!open) return;
      for (const world of this.others(from, "onConnect")) far.set(world, Object.assign(end(from.sender), { postMessage: (message) => tell(() => (open ? [near] : []), message), disconnect: () => line.leave(world) }));
      for (const [world, port] of [...far]) world.api.runtime.onConnect.fire(port);
    }, 1);
    return near;
  }
  /** The hidden page, with a sound card that always works and models that are always fast enough. */
  startSound() {
    const browser = this, tracks = [];
    class Part { port = { postMessage() {} }; gain = { value: 1, setTargetAtTime() {} }; connect(next) { return next; } disconnect() {} }
    class AudioContext {
      state = "running"; currentTime = 0; outputLatency = 0; audioWorklet = { addModule: async () => {} };
      createMediaStreamSource() { return new Part(); }
      getOutputTimestamp() { return { contextTime: 0, performanceTime: 0 }; }
      async resume() {} async suspend() {} async close() { this.state = "closed"; }
    }
    class AudioWorkletNode extends Part {
      constructor(context) {
        super();
        const count = { late: 0, played: 0, zero: 0 };
        world.context.setInterval(() => {
          if (context.state === "closed") return;
          count.played += RATE;
          count.late += RATE * browser.late;
          this.port.onmessage?.({ data: { count: { ...count } } });
        }, 1000);
      }
    }
    class Worker {
      constructor(file) { this.big = file.includes("voices"); }
      postMessage({ load, again, port }) {
        if (load || (again && !this.big)) world.context.setTimeout(() => this.onmessage({ data: { ready: true, hop: 0.001, light: false } }), browser.engineTakes);
        if (this.big && (port || again)) world.context.setTimeout(() => this.onmessage({ data: { seconds: 0.3 } }), 1000);
      }
      terminate() {}
    }
    const getUserMedia = ({ audio }) => new Promise((yes, no) => this.timer(world, () => {
      const id = +audio.mandatory.chromeMediaSourceId, tab = this.tab(id);
      if (!tab || tab.refuses) return no(new Error("Error starting tab capture"));
      const track = { stop: () => tab.tracks.delete(track) };
      tab.tracks.add(track);
      tracks.push(track);
      yes({ getTracks: () => [track], getAudioTracks: () => [track] });
    }, 20));
    const world = new World(this, `${OWN}/sound/offscreen.html`, { tracks, globals: { ...parts, AudioContext, AudioWorkletNode, GainNode: Part, Worker, MessageChannel: class { port1 = {}; port2 = {}; }, navigator: { hardwareConcurrency: 8, mediaDevices: { getUserMedia } } } });
    world.context.window = { close: () => world.end() };
    world.run("sound/offscreen.js", (text) => text.replace(IMPORT, "")); // its two imports are handed over above
  }
  api(world) {
    /** Everything Chrome does takes a moment. */
    const after = (ms, act) => (...told) => new Promise((yes, no) => this.timer(world, () => { try { yes(act(...told)); } catch (error) { no(error); } }, ms));
    const known = (id) => { const tab = this.tab(id); if (!tab) throw gone(id); return tab; };
    const store = (name) => ({
      get: after(1, (ask) => structuredClone(typeof ask === "string" ? (ask in this[name] ? { [ask]: this[name][ask] } : {}) : { ...ask, ...this[name] })),
      set: after(1, (values) => void Object.assign(this[name], structuredClone(values))),
      remove: after(1, (key) => void delete this[name][key]),
    });
    return (world.api = {
      storage: { local: store("local"), session: store("session") },
      runtime: {
        id: ID, getURL: (path) => `${OWN}/${path}`, onMessage: event(), onConnect: event(), onInstalled: event(),
        sendMessage: (message) => this.send(world, message), connect: (to) => this.connect(world, to),
        getContexts: after(1, ({ contextTypes: [type] }) => (type === "OFFSCREEN_DOCUMENT" ? (this.sound ? [{}] : []) : this.opened.map((documentUrl, tabId) => ({ documentUrl, tabId, windowId: 1 })))),
      },
      offscreen: { createDocument: after(50, () => this.startSound()) },
      action: {
        onClicked: event(), getUserSettings: after(1, () => ({ isOnToolbar: true })), setBadgeBackgroundColor: after(1, () => {}),
        setBadgeText: after(1, ({ tabId, text }) => void (known(tabId).badge = text)), setTitle: after(1, ({ tabId, title }) => void (known(tabId).title = title)),
      },
      tabs: {
        onUpdated: event(), onRemoved: event(), get: after(1, (id) => known(id).seen()), create: after(5, ({ url }) => void this.opened.push(url)),
        // A mute can't be lifted while the tab is captured.
        update: after(1, (id, { muted }) => { if (muted !== undefined && !(known(id).captured && !muted)) known(id).mute(muted, "extension"); }),
      },
      windows: { create: after(5, ({ url }) => void this.popups.push(url.slice(OWN.length + 1))), update: after(1, () => {}) },
      permissions: { onAdded: event(), onRemoved: event(), request: after(1, ({ origins }) => { this.asked.push(...origins); if (this.answer) for (const site of origins) this.access.add(site); return this.answer; }) },
      tabCapture: { getMediaStreamId: after(20, ({ targetTabId }) => { if (known(targetTabId).closed) throw new Error("Chrome pages cannot be captured."); return String(targetTabId); }) },
      scripting: {
        executeScript: after(5, ({ target, files = [], func, args = [] }) => {
          const tab = known(target.tabId);
          if (tab.closed) throw new Error("Cannot access a chrome:// URL");
          for (const frame of tab.frames) {
            if (frame.frameId && !(target.allFrames && this.access.has(`${new URL(frame.url).origin}/*`))) continue;
            for (const file of files) if (!DRAWN.includes(file)) frame.run(file);
            if (func) vm.runInContext(`(${func})`, frame.context)(...args);
          }
          return [];
        }),
      },
    });
  }
}
