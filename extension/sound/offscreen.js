// Owns the captured sound of one tab: which mode it is cleaned in, and what the page is told.
//
// While a tab is captured, Chrome itself no longer plays it. Only what we play is heard,
// so whatever goes wrong here ends in silence and not in music.
import { EVERY } from "./early.js";
import { Pieces } from "./pieces.js";
import { cleanest, early, QUICK } from "./plan.js";
import { RATE } from "./voices.js";

/** Chrome hands over a tab's sound about this long after its picture. Measured again in every session, if the page allows it. */
const CAPTURE_LAG = 0.1;
const IDLE_MINUTES = 5;

let engine; // kept ready between uses
let session = null;
let idle;

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.to !== "sound") return;
  const answer = { start, stop: async () => session?.stop("you"), status: async () => session?.status() ?? null }[message.do];
  answer(message).then((value) => reply({ value }), (error) => reply({ error: String(error?.message || error) }));
  return true;
});
// If this page is ever torn down, the background sees this line go dead and mutes the tab.
(function line() {
  chrome.runtime.connect({ name: "sound" }).onDisconnect.addListener(() => setTimeout(line, 50));
})();
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "page") return;
  if (session?.tabId === port.sender.tab?.id) session.join(port);
  else port.postMessage({ off: true });
});

async function start({ streamId, tabId, choice, quiet, pretend }) {
  session?.stop(session.tabId === tabId ? "again" : "moved");
  clearTimeout(idle);
  const mine = (session = new Session(tabId, choice, quiet, pretend));
  try {
    await mine.open(streamId);
  } catch (error) {
    // Once the tab is ours, a failure must not give its music back: stay, silent, and say so.
    if (mine.stream) return mine.fail(String(error?.message || error));
    mine.stop("failed");
    throw error;
  }
}

/** Minutes to wait before asking a computer that was too slow once more. */
const PATIENCE = [0.75, 2, 5, 10];

/** Leave the browser itself some room. */
const threads = (cores = navigator.hardwareConcurrency || 2) => Math.max(1, Math.min(6, cores <= 4 ? cores - 1 : cores - 2));

class Engine {
  constructor() {
    this.small = this.hire("engine.js", (data) => {
      if (data.ready) this.isReady(data.hop);
      if (data.ready) this.light = data.light;
      if (data.progress) session?.progress(data.progress);
      if (data.earlyReady) session?.feedAgain();
    });
    this.ready = new Promise((yes, no) => { this.isReady = yes; this.isBroken = no; });
    this.ready.catch(() => {});
    this.small.postMessage({ load: true });
  }
  hire(file, hear) {
    const worker = new Worker(file, { type: "module" });
    worker.onmessage = ({ data }) => (data.failed ? this.broke(data.failed) : hear(data));
    worker.onerror = (event) => this.broke(event.message || `${file} could not start.`);
    return worker;
  }
  broke(why) {
    console.error(why);
    if (engine === this) engine = null;
    this.isBroken(new Error(why));
    this.small.terminate();
    this.large?.terminate();
    session?.fail(why);
  }
  /** Loads the big model and times it. Resolves to the best plan for this computer, or null if it is too slow. */
  cleanest(pretend) {
    return (this.plan ??= new Promise((yes) => {
      this.timed = yes;
      this.large = this.hire("voices-worker.js", async ({ seconds }) => {
        const hop = await this.ready;
        this.speed = { window: seconds, hop };
        this.early = early(seconds, hop, EVERY);
        this.timed(cleanest(seconds, this.speed.hop));
      });
      const wire = new MessageChannel();
      this.small.postMessage({ big: wire.port1 }, [wire.port1]);
      this.large.postMessage({ port: wire.port2, threads: threads(), pretend }, [wire.port2]);
    }));
  }
  timeAgain() {
    return (this.plan = new Promise((yes) => {
      this.timed = yes;
      this.large.postMessage({ again: true });
    }));
  }
}

class Session {
  constructor(tabId, choice = "auto", quiet = false, pretend = false) {
    // Both are for the tests. `quiet`: no sound reaches the loudspeaker. `pretend`: a stand-in for the
    // big model answers at once, to check everything around it on a computer of any speed.
    Object.assign(this, { tabId, choice, quiet, pretend, state: "loading", mode: null, plan: null, pages: new Map(), counts: { late: 0, played: 0 }, work: null });
    this.behind = 0;
    this.patience = 0; // which of the quick plans
    this.volumes = [];
    this.heardPage = new Promise((yes) => (this.pageSpoke = yes));
  }
  async open(streamId) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } } });
    if (this.stopped) return stream.getTracks().forEach((track) => track.stop()); // turned off meanwhile
    this.stream = stream;
    stream.getAudioTracks()[0].onended = () => this.stop("closed");
    await this.begin();
  }
  /** After a failure, or a locked page left behind: start over on the sound we already hold. */
  async again() {
    this.context?.close();
    this.pieces?.close();
    Object.assign(this, { state: "loading", why: null, mode: null, plan: null, cleanest: null, pieces: null, place: null, preparing: false, slow: false, noEarly: false, resting: false, behind: 0, counts: { late: 0, played: 0 }, round: 0, work: null });
    this.update();
    await this.begin().catch((error) => this.fail(String(error?.message || error)));
  }
  async begin() {
    engine ??= new Engine();
    await engine.ready;
    if (this.stopped) return;
    const context = (this.context = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" }));
    await context.audioWorklet.addModule("worklet.js");
    this.node = new AudioWorkletNode(context, "cleaner", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
    this.node.port.onmessage = ({ data }) => {
      if (data.count) this.count(data.count);
      if (data.blip) this.blip = this.heardAt(data.blip);
      if (data.recording) this.recorded?.(data.recording);
    };
    this.node.onprocessorerror = () => this.fail("The sound player stopped.");
    const wire = new MessageChannel();
    engine.small.postMessage({ pipe: wire.port1 }, [wire.port1]);
    this.node.port.postMessage({ pipe: wire.port2 }, [wire.port2]);
    this.volume = new GainNode(context, { gain: this.quiet ? 0 : 1 });
    this.node.port.postMessage({ volume: this.volumes.at(-1)?.volume ?? 1 });
    context.createMediaStreamSource(this.stream).connect(this.node).connect(this.volume).connect(context.destination);
    await context.resume();
    // Let the page say what it is playing before choosing.
    await Promise.race([this.heardPage, new Promise((done) => setTimeout(done, 900))]);
    if (this.stopped || this.state !== "loading") return;
    this.state = "on";
    this.decide();
  }

  // ---- what the page is doing ----
  join(port) {
    const key = port.sender.frameId ?? 0;
    this.pages.set(key, { port, facts: {} });
    if (this.state === "locked" && key === 0) this.again(); // a new page: maybe this one isn't
    port.onDisconnect.addListener(() => {
      if (this.pages.get(key)?.port === port) this.pages.delete(key);
      if (!this.stopped) this.decide();
    });
    port.onMessage.addListener((message) => {
      if (this.stopped) return;
      if (message.facts) {
        const page = this.pages.get(key);
        if (page) page.facts = message.facts;
        this.pageSpoke();
        this.follow(message.facts.volume);
        this.decide();
      }
      if (message.ahead) this.ahead(message.ahead);
      if (message.listen) this.node?.port.postMessage({ listen: true });
      if (message.blip) this.measure(message.blip);
      // Sound from before the jump is still arriving; let it pass first.
      if (message.jumped && this.mode === "clean") setTimeout(() => (this.stopped || this.mode !== "clean" ? null : this.restart()), CAPTURE_LAG * 1000);
      if (message.choice) {
        this.choice = message.choice;
        this.tell("background", { remember: message.choice });
        this.decide();
      }
      if (message.stop) this.stop("you");
      if (message.retry) this.again();
      if (message.allow) this.tell("background", { allow: message.allow });
      if (message.faster) this.tell("background", { faster: true });
    });
    this.update();
  }
  get facts() {
    const all = [...this.pages.values()].map((page) => page.facts);
    const any = (name) => all.some((facts) => facts[name]);
    return Object.fromEntries(["playing", "media", "held", "feed", "locked", "loose", "early"].map((name) => [name, any(name)]));
  }

  /** Which mode fits what is on the page now? */
  async decide() {
    if (this.state !== "on" || this.stopped) return;
    const { feed, locked, loose, playing, media, held, early } = this.facts;
    if (locked) return this.end("locked");
    // Quick needs no wait: right for short videos one after another, and for pictures that cannot be held back.
    this.reason = this.choice === "quick" ? "chosen" : this.slow ? "slow" : feed ? "feed" : loose ? "loose" : null;
    // What plays without our seeing it (inside another site's frame, say) cannot be held back either.
    if (!this.reason && !playing && !(held && this.mode === "clean")) this.reason = "loose";
    // The best of all: the page has loaded the sound already, so nobody has to wait for it.
    if (early && !this.noEarly && engine.early && !["chosen", "feed"].includes(this.reason) && (playing || this.mode === "early")) {
      this.reason = null;
      this.rest(false);
      return this.use((this.earlyPlan ??= { ...QUICK[1], mode: "early" }));
    }
    this.rest(!this.reason && held && !playing);
    this.use(this.reason || !this.cleanest ? QUICK[this.patience] : this.cleanest);
    if (!this.reason && !this.cleanest) this.prepare();
    if (this.reason === "loose" && media && !this.cleanest) this.prepare(); // be ready for when it plays
  }
  async prepare() {
    if (this.preparing) return;
    this.preparing = true;
    this.update();
    this.cleanest = await engine.cleanest(this.pretend);
    if (this.stopped) return;
    this.preparing = false;
    this.slow = !this.cleanest;
    if (this.slow) this.tryLater();
    this.decide();
  }
  /** Too slow a moment ago may only mean busy: a page still loading, say. */
  tryLater() {
    const minutes = PATIENCE[this.tries ?? 0];
    if (!minutes || this.trying) return;
    this.tries = (this.tries ?? 0) + 1;
    this.trying = setTimeout(async () => {
      if (this.stopped || !engine) return;
      this.cleanest = await engine.timeAgain();
      this.trying = null;
      if (this.stopped) return;
      this.slow = !this.cleanest;
      this.noEarly = false;
      this.slow ? this.tryLater() : this.decide();
    }, minutes * 60000);
  }
  use(plan) {
    if (this.plan === plan) return this.update();
    this.plan = plan;
    this.mode = plan.mode;
    this.restart();
  }
  restart() {
    this.behind = 0;
    this.round = (this.round ?? 0) + 1;
    this.node.port.postMessage({ restart: this.plan.mode === "quick" ? this.plan : { ...this.plan, plan: this.plan } });
    this.update();
  }
  /** Nothing is playing: stand still with everything that is on its way, and go on from there. */
  rest(wanted) {
    if (wanted === this.resting) return;
    this.resting = wanted;
    clearTimeout(this.restTimer);
    this.restTimer = setTimeout(() => (this.stopped ? null : wanted ? this.context.suspend() : this.context.resume()), CAPTURE_LAG * 1000);
  }
  /** The big model reports after every slice. If it keeps missing its turn, stop asking it to. */
  progress({ done, missed }) {
    if (this.mode !== "clean") return;
    this.work = { done, missed };
    this.behind = missed > (this.lastMissed ?? 0) ? this.behind + 1 : Math.max(0, this.behind - 0.34);
    this.lastMissed = missed;
    if (this.behind >= 6) {
      this.slow = true;
      this.tryLater();
      this.decide();
    }
  }

  /** What a page has loaded, and where its video is. */
  /** When a sample that reaches us at `time` of our clock would leave the loudspeaker, on the clock all pages share. */
  heardAt(time) {
    const { contextTime, performanceTime } = this.context.getOutputTimestamp();
    return performance.timeOrigin + performanceTime + (time - contextTime) * 1000;
  }
  /** The page played the blip at this moment. */
  measure(played) {
    const lag = (this.blip - played) / 1000;
    if (!(lag > 0.01 && lag < 0.6)) return;
    this.lag = lag;
    this.update();
  }
  feedAgain() {
    if (this.mode !== "early" || !this.pieces) return;
    if (this.place) this.ahead(this.place);
    this.pieces.again();
  }
  ahead({ fresh, media, at, still, end, ...piece }) {
    if (fresh) {
      this.pieces?.close();
      this.pieces = new Pieces(
        (start, left, right) => this.mode === "early" ? engine?.small.postMessage({ early: { sound: { start, left, right } } }, [left.buffer, right.buffer]) : null,
        (why) => { console.info(`not cleaning ahead: ${why}`); this.noEarly = true; this.decide(); },
      );
      this.noEarly = false;
      if (this.mode === "early") this.restart();
      return;
    }
    if (piece.stream) return this.pieces?.take(piece);
    if (!this.pieces) return;
    this.place = { media, at, still, end };
    this.pieces.at(media);
    if (this.mode !== "early") return;
    const { contextTime, performanceTime } = this.context.getOutputTimestamp();
    this.node.port.postMessage({ place: { media: media * RATE, still, time: contextTime + (at - performance.timeOrigin - performanceTime) / 1000 } });
    engine.small.postMessage({ early: { at: Math.round(media * RATE), end: Math.round(end * RATE) } });
  }

  /** Once a second: did cleaned sound keep arriving too late? Then allow it more time. */
  count(counts) {
    const late = counts.late - this.counts.late, played = counts.played - this.counts.played;
    this.counts = counts;
    if (["early", "clean"].includes(this.mode) && this.state !== "failed" && played > RATE / 2) {
      // Holes for a few seconds in a row: this computer can't keep this up now, so step down.
      this.holes = late > played * 0.2 ? (this.holes ?? 0) + 1 : 0;
      if (this.holes < (this.mode === "early" ? 5 : 3)) return;
      this.holes = 0;
      if (this.mode === "early") this.noEarly = true;
      this.slow = true;
      this.patience = QUICK.length - 1; // no time to find out how little delay will do
      this.tryLater();
      return this.decide();
    }
    if (this.mode !== "quick" || this.state !== "on" || played < RATE / 2) return;
    this.tardy = late > played * 0.03 ? (this.tardy ?? 0) + 1 : 0;
    if (this.tardy < 2 || this.patience >= QUICK.length - 1) return;
    this.tardy = 0;
    this.patience++;
    this.decide();
  }

  /** The page's own volume is already in the sound on its way, only late. Make a change count at once. */
  follow(volume) {
    if (volume == null || volume === this.volumes.at(-1)?.volume) return;
    this.volumes.push({ volume, at: performance.now() });
    this.node?.port.postMessage({ volume }); // for sound that did not come through the page
    const apply = () => {
      if (this.stopped || !this.volume || this.quiet) return;
      const then = performance.now() - ((this.plan?.delay ?? 0) / RATE + CAPTURE_LAG) * 1000;
      while (this.volumes.length > 1 && this.volumes[1].at <= then) this.volumes.shift();
      const now = this.volumes.at(-1).volume, was = this.volumes[0].volume;
      this.volume.gain.setTargetAtTime(this.mode !== "early" && was > 0.01 ? Math.min(4, now / was) : 1, this.context.currentTime, 0.015);
    };
    apply();
    setTimeout(apply, ((this.plan?.delay ?? 0) / RATE + CAPTURE_LAG) * 1000 + 20);
  }

  // ---- telling people ----
  status() {
    const { state, mode, choice, reason, preparing, tabId, why, resting } = this;
    return { state: preparing ? "preparing" : state, settling: preparing && !reason && this.round === 1 && !this.facts.early, mode, choice, reason, tabId, why, resting, round: this.round, delay: (this.plan?.delay ?? 0) / RATE, lag: this.lag ?? CAPTURE_LAG + (this.context?.outputLatency ?? 0), measured: !!this.lag, late: this.counts.late / RATE, played: this.counts.played / RATE, early: (this.counts.early ?? 0) / RATE, work: this.work, speed: engine?.speed, light: !!engine?.light };
  }
  update() {
    const status = this.status();
    for (const { port } of this.pages.values()) port.postMessage({ status });
    this.tell("background", { status });
  }
  tell(to, message) {
    chrome.runtime.sendMessage({ to, tabId: this.tabId, ...message }).catch(() => {});
  }

  // ---- ends ----
  fail(why) {
    this.end("failed", why);
  }
  /** Stay captured, so the tab stays silent, until the viewer decides. */
  end(state, why) {
    if (this.stopped || this.state === state) return;
    this.state = state;
    this.why = why;
    this.preparing = false;
    this.node?.disconnect();
    this.update();
  }
  stop(by) {
    if (this.stopped) return;
    this.stopped = true;
    this.pieces?.close();
    clearTimeout(this.restTimer);
    clearTimeout(this.trying);
    const message = { off: true, by, back: by === "you" && this.mode === "clean" ? this.plan.delay / RATE : 0 };
    for (const { port } of this.pages.values()) port.postMessage(message);
    this.tell("background", { off: true, by });
    // Give a page that is being left behind a moment to pause before its own sound returns.
    setTimeout(() => {
      this.stream?.getTracks().forEach((track) => track.stop());
      this.context?.close();
    }, by === "moved" ? 400 : 0);
    if (session === this) session = null;
    clearTimeout(idle);
    idle = setTimeout(() => (session ? null : window.close()), IDLE_MINUTES * 60000);
  }
}

// Used by the tests, which run without a loudspeaker.
globalThis.tests = {
  get session() { return session; },
  breakEngine() { engine.broke("broken on purpose"); },
  record() { session.node.port.postMessage({ record: true }); },
  take() { return new Promise((done) => { session.recorded = done; session.node.port.postMessage({ giveRecording: true }); }); },
};
