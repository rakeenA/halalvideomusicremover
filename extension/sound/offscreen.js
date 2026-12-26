// Owns the captured sound of one tab: which mode it is cleaned in, and what the page is told.
//
// While a tab is captured, Chrome itself no longer plays it. Only what we play is heard,
// so whatever goes wrong here ends in silence and not in music.
import { cleanest, QUICK } from "./plan.js";
import { RATE } from "./voices.js";

/** Chrome hands over a tab's sound about this long after its picture. Measured again in every session, if the page allows it. */
const CAPTURE_LAG = 0.1;
const IDLE_MINUTES = 5;

let engine; // kept ready between uses
let session = null;
const leaving = new Map(); // tabs we are letting go of, until it is done
let idle;

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.to !== "sound" || (sender.origin ?? new URL(sender.url).origin) !== location.origin) return;
  const answer = { start, stop: async ({ tabId, by }) => void (session?.tabId === tabId && session.stop(by)), status: async () => session?.status() ?? null }[message.do];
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

async function start({ streamId, tabId, choice }) {
  session?.stop(session.tabId === tabId ? "again" : "moved");
  clearTimeout(idle);
  const mine = (session = new Session(tabId, choice));
  try {
    // Left only just now, and clicked again already? Then it is being muted, which can't be undone while we hold it.
    if (leaving.has(tabId)) {
      await leaving.get(tabId);
      if (mine.stopped) return;
      await mine.tell("background", { unmute: true });
      if (mine.stopped) return;
    }
    await mine.open(streamId);
  } catch (error) {
    // Once the tab is ours, a failure must not give its music back: stay, silent, and say so.
    if (mine.stream) return mine.fail(String(error?.message || error));
    mine.stop("failed");
    throw error;
  }
}

/** Minutes to wait before asking a computer that was too slow once more. The last one goes on for as long as it takes. */
const PATIENCE = [0.75, 2, 5, 10];

/** Seconds with holes in the sound after which the viewer is asked: wait, or turn it off? */
const LONG = 15;

/** How often we look whether the sound still runs, in milliseconds. It can stand still after sleep, or when headphones are pulled out. */
const LOOK = 2000;

/** Seconds without one sound from a page that plays, after which the sign says so. */
const SILENT = 10;

/** Leave the browser itself some room. */
const threads = (cores = navigator.hardwareConcurrency || 2) => Math.max(1, Math.min(6, cores <= 4 ? cores - 1 : cores - 2));

class Engine {
  constructor() {
    this.small = this.hire("engine.js", (data) => {
      if (data.ready) {
        Object.assign(this, { hop: data.hop, light: data.light });
        this.isReady();
        this.smallTimed?.();
      }
      if (data.progress) session?.progress(data.progress);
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
  cleanest() {
    return (this.plan ??= new Promise((yes) => {
      this.timed = yes;
      this.large = this.hire("voices-worker.js", async ({ seconds }) => {
        await this.ready;
        this.timed(cleanest(seconds, this.hop));
      });
      const wire = new MessageChannel();
      this.small.postMessage({ big: wire.port1 }, [wire.port1]);
      this.large.postMessage({ port: wire.port2, threads: threads() }, [wire.port2]);
    }));
  }
  /** Both models, one after the other: a busy start says nothing about now. */
  timeAgain() {
    return (this.plan = new Promise((yes) => {
      this.timed = yes;
      this.smallTimed = () => {
        this.smallTimed = null;
        this.large.postMessage({ again: true });
      };
      this.small.postMessage({ again: true });
    }));
  }
}

class Session {
  constructor(tabId, choice = "auto") {
    Object.assign(this, { tabId, choice, state: "loading", mode: null, plan: null, pages: new Map(), counts: { late: 0, played: 0 }, work: null });
    this.behind = this.loss = 0;
    this.patience = 0; // which of the quick plans
    this.volumes = [];
    this.stoodFor = 0;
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
    clearTimeout(this.trying);
    this.trying = null;
    clearTimeout(this.restTimer);
    this.context?.close();
    this.stoodAt = null;
    Object.assign(this, { silent: false, stood: 0, state: "loading", why: null, mode: null, plan: null, cleanest: null, preparing: false, slow: false, resting: false, behind: 0, counts: { late: 0, played: 0 }, round: 0, work: null });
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
      if (data.count) {
        this.beat = performance.now();
        this.count(data.count);
      }
      if (data.unseen) this.decide(true);
      if (data.blip) this.measure({ heard: this.heardAt(data.blip) });
    };
    this.node.onprocessorerror = () => this.fail("The sound player stopped.");
    const wire = new MessageChannel();
    engine.small.postMessage({ pipe: wire.port1 }, [wire.port1]);
    this.node.port.postMessage({ pipe: wire.port2 }, [wire.port2]);
    this.volume = new GainNode(context, { gain: 1 });
    context.createMediaStreamSource(this.stream).connect(this.node).connect(this.volume).connect(context.destination);
    await Promise.race([context.resume(), new Promise((done) => setTimeout(done, 3000))]); // no loudspeaker? look() keeps trying
    // Let the page say what it is playing before choosing.
    await Promise.race([this.heardPage, new Promise((done) => setTimeout(done, 900))]);
    if (this.stopped || this.state !== "loading") return;
    this.latency = context.outputLatency || 0;
    this.state = "on";
    this.beat = performance.now();
    this.guard ??= setInterval(() => this.look(), LOOK);
    this.decide();
  }
  /** Does the sound still run? Wake it if not. If that doesn't help, say so, and start over every now and then until it does. */
  look() {
    if (this.stopped || this.state !== "on") return;
    if (this.context.state === "running" && performance.now() - this.beat < 3000) return this.stands((this.stood = 0));
    this.stood = (this.stood ?? 0) + 1;
    this.context.resume().catch(() => {});
    if (this.stood < 2) return; // the computer may have been asleep just now
    this.stands(true);
    if (this.stood >= 4) this.again();
  }
  stands(still) {
    if (!!still === !!this.dead) return;
    this.dead = !!still;
    this.update();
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
      if (message.listen) {
        this.timed = true; // once is enough: a new page in this tab need not play it again
        this.blip = {};
        this.node?.port.postMessage({ listen: true });
        // Not heard, on a busy computer for example? Then once more, in this page or in the next one if that has come by now.
        setTimeout(() => {
          if (this.stopped || this.base !== undefined || this.triedAgain) return;
          this.triedAgain = true;
          this.timed = false;
          this.pages.get(0)?.port.postMessage({ status: this.status(), again: true });
        }, 5000);
      }
      if (message.blip) this.measure({ played: message.blip });
      // Sound from before the jump is still arriving; let it pass first.
      if (message.jumped && this.mode === "clean") setTimeout(() => (this.stopped || this.mode !== "clean" ? null : this.restart()), CAPTURE_LAG * 1000);
      if (message.choice) {
        this.choice = message.choice;
        this.tell("background", { remember: message.choice });
        this.decide();
      }
      if (message.stop) this.stop("you");
      if (message.wait) {
        this.waiting = true; // asked once for each busy spell
        this.notice(this.loss);
      }
      if (message.retry) this.again();
      if (message.allow) this.tell("background", { allow: message.allow });
    });
    this.update();
  }
  get facts() {
    const all = [...this.pages.values()].map((page) => page.facts);
    const any = (name) => all.some((facts) => facts[name]);
    return Object.fromEntries(["playing", "media", "held", "feed", "locked", "loose", "cast"].map((name) => [name, any(name)]));
  }

  /** Which mode fits what is on the page now? `unseen`: something can be heard, though all we see stands still. */
  async decide(unseen = false) {
    if (this.stopped) return;
    const { feed, locked, loose, playing, media, held } = this.facts;
    if (this.state === "locked" && !locked && playing) return this.again(); // the next video isn't locked
    if (this.state !== "on") return;
    if (locked) return this.end("locked");
    // Quick needs no wait: right for short videos one after another, and for pictures that cannot be held back.
    this.reason = this.choice === "quick" ? "chosen" : this.slow ? "slow" : feed ? "feed" : loose ? "loose" : null;
    // What plays without our seeing it (inside another site's frame, say) cannot be held back either.
    if (!this.reason && !playing && (unseen || !(held && this.mode === "clean"))) this.reason = "loose";
    this.rest(!this.reason && held && !playing);
    this.use(this.reason || !this.cleanest ? QUICK[this.patience] : this.cleanest);
    if (!this.reason && !this.cleanest) this.prepare();
    if (this.reason === "loose" && media && !this.cleanest) this.prepare(); // be ready for when it plays
  }
  async prepare() {
    if (this.preparing) return;
    this.preparing = true;
    this.update();
    this.cleanest = await engine.cleanest();
    if (this.stopped) return;
    this.preparing = false;
    this.slow = !this.cleanest;
    if (this.slow) this.tryLater();
    this.decide();
  }
  /** Too slow a moment ago may only mean busy: a page still loading, say. */
  tryLater() {
    const minutes = PATIENCE[Math.min(this.tries ?? 0, PATIENCE.length - 1)];
    if (this.trying) return;
    this.tries = (this.tries ?? 0) + 1;
    this.trying = setTimeout(async () => {
      if (this.stopped || !engine) return;
      if (this.busy) {
        // Not now: timing the big model would take what little is left.
        this.trying = null;
        this.tries--;
        return this.tryLater();
      }
      this.cleanest = await engine.timeAgain();
      this.trying = null;
      if (this.stopped) return;
      this.slow = !this.cleanest;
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
    // Nothing from before is on its way any more, so there is no old volume left to make up for.
    this.volumes = this.volumes.slice(-1);
    this.volume.gain.setTargetAtTime(1, this.context.currentTime, 0.015);
    this.node.port.postMessage({ restart: this.plan.mode === "quick" ? this.plan : { ...this.plan, plan: this.plan } });
    this.update();
  }
  /** Nothing is playing: stand still with everything that is on its way, and go on from there. The player keeps an ear open for what we can't see. */
  rest(wanted) {
    if (wanted === this.resting) return;
    this.resting = wanted;
    clearTimeout(this.restTimer);
    this.restTimer = setTimeout(() => (this.stopped ? null : this.stand(wanted)), CAPTURE_LAG * 1000);
  }
  stand(still) {
    this.node.port.postMessage({ rest: still });
    const now = performance.now();
    if (still) this.stoodAt ??= now;
    else if (this.stoodAt) {
      this.stoodFor += now - this.stoodAt;
      this.stoodAt = null;
      this.adjust();
    }
  }
  /** Milliseconds, not counting those in which the sound stood still. */
  get moved() {
    return (this.stoodAt ?? performance.now()) - this.stoodFor;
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

  /** When a sample that reaches us at `time` of our clock would leave the loudspeaker, on the clock all pages share. */
  heardAt(time) {
    const { contextTime, performanceTime } = this.context.getOutputTimestamp();
    return performance.timeOrigin + performanceTime + (time - contextTime) * 1000;
  }
  /** When the page played the blip, and when we heard it. On a busy computer either can be told first. */
  measure(told) {
    const { heard, played } = Object.assign((this.blip ??= {}), told), lag = (heard - played) / 1000;
    if (!(lag > 0.01 && lag < 0.6)) return;
    this.latency = this.context.outputLatency || 0;
    this.base = lag - this.latency;
    this.update();
  }
  /** How late the sound is, up to the ear. Other headphones can be slower. */
  get lag() {
    return (this.base ?? CAPTURE_LAG) + (this.latency ?? 0);
  }
  follows() {
    const latency = this.context.outputLatency || 0;
    this.other = Math.abs(latency - (this.latency ?? 0)) > 0.02 ? (this.other ?? 0) + 1 : 0;
    if (this.other < 2) return;
    this.other = 0;
    this.latency = latency;
    this.update();
  }
  /** Once a second: did cleaned sound keep arriving too late? Then allow it more time. */
  count(counts) {
    const late = counts.late - this.counts.late, played = counts.played - this.counts.played;
    this.counts = counts;
    this.follows();
    const silent = counts.zero > SILENT * RATE && this.facts.playing;
    if (silent !== !!this.silent) {
      this.silent = silent;
      this.update();
    }
    if (played > 0) this.notice(late / played);
    if (this.mode === "clean" && this.state !== "failed" && played > RATE / 2) {
      // Holes for a few seconds in a row: this computer can't keep this up now, so step down.
      this.holes = late > played * 0.2 ? (this.holes ?? 0) + 1 : 0;
      if (this.holes < 3) return;
      this.holes = 0;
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

  /** Holes in the sound? Say so, instead of "music removed" over a silence. `lost` is the share of the last second. */
  notice(lost) {
    this.loss += (lost - this.loss) * 0.25;
    this.fine = lost < 0.05 ? (this.fine ?? 0) + 1 : 0;
    if (this.fine >= 2) this.loss = 0;
    const now = performance.now(), holey = this.loss > (this.busySince ? 0.1 : 0.3);
    if (!holey) this.busySince = this.waiting = null;
    else this.busySince ??= now;
    const busy = !holey ? null : !this.waiting && now - this.busySince > LONG * 1000 ? "long" : "now";
    if (busy === this.busy) return;
    this.busy = busy;
    this.update();
  }

  /** The page's own volume is already in the sound on its way, only late. Make a change count at once. */
  follow(volume) {
    if (volume == null || volume === this.volumes.at(-1)?.volume) return;
    this.volumes.push({ volume, at: this.moved });
    this.adjust();
  }
  /** What is heard now was played `then`, as loud as the page was at that time. */
  adjust() {
    clearTimeout(this.adjusting);
    if (this.stopped || !this.volume) return;
    const then = this.moved - ((this.plan?.delay ?? 0) / RATE + (this.base ?? CAPTURE_LAG)) * 1000;
    // Not to the millisecond: rather a moment too soft than a moment too loud.
    const passes = ([was, next]) => next.at + (next.volume < was.volume ? 60 : -20);
    while (this.volumes.length > 1 && passes(this.volumes) <= then) this.volumes.shift();
    const now = this.volumes.at(-1).volume, was = this.volumes[0].volume;
    this.volume.gain.setTargetAtTime(was > 0.01 ? Math.min(4, now / was) : 1, this.context.currentTime, 0.015);
    if (this.volumes.length > 1 && !this.stoodAt) this.adjusting = setTimeout(() => this.adjust(), passes(this.volumes) - then + 5);
  }

  // ---- telling people ----
  status() {
    const { state, mode, choice, reason, preparing, tabId, why, resting } = this;
    return { state: preparing ? "preparing" : state, settling: preparing && !reason && this.round === 1, mode, choice, reason, tabId, why, resting, round: this.round, delay: (this.plan?.delay ?? 0) / RATE, lag: this.lag, timed: !!this.timed, measured: this.base !== undefined, late: this.counts.late / RATE, played: this.counts.played / RATE, work: this.work, busy: this.busy ?? null, silent: !!this.silent, dead: !!this.dead, cast: !!this.facts.cast, light: !!engine?.light };
  }
  update() {
    if (this.stopped) return; // the icon and the page say something else now
    const status = this.status();
    for (const { port } of this.pages.values()) port.postMessage({ status });
    this.tell("background", { status });
  }
  tell(to, message) {
    return chrome.runtime.sendMessage({ to, tabId: this.tabId, ...message }).catch(() => {});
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
    clearTimeout(this.restTimer);
    clearTimeout(this.trying);
    clearInterval(this.guard);
    clearTimeout(this.adjusting);
    const message = { off: true, by, back: by === "you" && this.mode === "clean" ? this.plan.delay / RATE : 0 };
    for (const { port } of this.pages.values()) port.postMessage(message);
    const muted = this.tell("background", { off: true, by });
    // Give a page that is being left behind a moment to pause before its own sound returns.
    const letGo = () => {
      this.stream?.getTracks().forEach((track) => track.stop());
      this.context?.close();
    };
    // And not before it is muted, however slow the computer is just now.
    if (by === "moved" || by === "lost") {
      const { tabId } = this, gone = Promise.race([muted, new Promise((done) => setTimeout(done, 5000))])
        .then(() => new Promise((done) => setTimeout(done, 400))).then(letGo).then(() => { if (leaving.get(tabId) === gone) leaving.delete(tabId); });
      leaving.set(tabId, gone);
    }
    else letGo();
    if (session === this) session = null;
    clearTimeout(idle);
    idle = setTimeout(() => (session ? null : window.close()), IDLE_MINUTES * 60000);
  }
}
