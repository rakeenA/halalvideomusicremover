// The button. Starts and stops cleaning a tab, and keeps the button's face true.
const PAGE = ["page/still.js", "page/captions.js", "page/hold.js", "page/pill.js", "page/page.js"];

const FACE = {
  loading: ["…", "#5b6b63", "Getting ready"],
  preparing: ["…", "#5b6b63", "Getting ready"],
  on: ["ON", "#1c7a4f", "Music is being removed. Click to stop."],
  busy: ["…", "#a3401f", "Your computer is busy: some of the sound is missing. Click to stop."],
  failed: ["!", "#a3401f", "Cleaning failed, so this tab is silent. Click to turn off (its music comes back)."],
  muted: ["!", "#a3401f", "Muted, so its music doesn't come back. Click to clean this tab again."],
  locked: ["!", "#a3401f", "Locked video: it can't be cleaned, so this tab is silent. Click to turn off (its music comes back)."],
};
/** What the icon says about a tab that is being cleaned. */
const seen = ({ state, busy, dead }) => ((busy || dead) && FACE[state] === FACE.on ? "busy" : state);
const REST = "Take the music out of this tab";

const sound = async (message) => {
  const reply = await chrome.runtime.sendMessage({ to: "sound", ...message });
  if (reply?.error) throw new Error(reply.error);
  return reply?.value;
};
async function hasSound() {
  return (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length > 0;
}
let opening;
async function openSound() {
  if (await hasSound()) return;
  opening ??= chrome.offscreen.createDocument({
    url: "sound/offscreen.html",
    reasons: ["USER_MEDIA"],
    justification: "Takes the music out of the sound of the tab you chose, on this computer.",
  }).finally(() => (opening = null));
  await opening;
}
async function face(tabId, state) {
  const [text, color, title] = FACE[state] ?? ["", "#1c7a4f", REST];
  await Promise.all([
    chrome.action.setBadgeText({ tabId, text }),
    chrome.action.setBadgeBackgroundColor({ tabId, color }),
    chrome.action.setTitle({ tabId, title }),
  ]).catch(() => {}); // the tab is gone
}

/** Only ever the tab that was clicked: another one may be cleaned right now, and must not get its music back. */
const stop = (tabId, by = "you") => sound({ do: "stop", tabId, by });
const DOUBLE = 1000, woke = new Map(); // when a tab that we had muted was started again

let starting = null; // { id, cancelled }
const last = new Map(); // the newest start of each tab
async function toggle(tab) {
  if (starting?.id === tab.id) {
    // Clicked again before it was ready: that means no. And a third click may start it again.
    const mine = starting;
    mine.cancelled = true;
    starting = null;
    if (await hasSound()) await stop(tab.id, mine.silenced ? "lost" : "you").catch(() => {});
    if (last.get(tab.id) === mine) {
      if (mine.silenced) await mute(tab.id, "cancelled"); // nobody asked for the music
      await plain(tab.id);
    }
    return;
  }
  // Said before anything else happens: the next click may already be on its way.
  const mine = (starting = { id: tab.id, cancelled: false });
  last.set(tab.id, mine);
  try {
    const current = (await hasSound()) ? await sound({ do: "status" }) : null;
    // Two quick clicks on a tab that we had muted: that is no wish for its music.
    if (current?.tabId === tab.id) return await stop(tab.id, performance.now() - (woke.get(tab.id) ?? -Infinity) < DOUBLE ? "lost" : "you");
    if (!mine.cancelled) await begin(tab, mine);
  } finally {
    if (starting === mine) starting = null;
  }
}
async function begin(tab, mine) {
  let held = false, silenced = false;
  await face(tab.id, "loading");
  try {
    // Muted by us when cleaning ended without being asked to? Then let the page stand still, so that nothing slips out.
    silenced = mine.silenced = await isMuted(tab.id);
    if (silenced) held = await standStill(tab.id, true);
    // Ask for the stream soon: Chrome only allows it right after the click.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    await openSound();
    const { choice } = await chrome.storage.local.get({ choice: "auto" });
    if (mine.cancelled) return;
    // Chrome can't undo a mute while a tab is captured, so do it just before.
    await muting; // it may have been left only just now
    if (silenced || (await isMuted(tab.id))) {
      silenced = mine.silenced = true;
      woke.set(tab.id, performance.now());
      await unmute(tab.id);
    }
    if (mine.cancelled) return;
    const started = sound({ do: "start", streamId, tabId: tab.id, choice });
    await addToPage(tab.id);
    await started;
    if (mine.cancelled) return; // whoever called it off has stopped it
    if ((await sound({ do: "status" }))?.tabId !== tab.id) return void (await part(tab.id, "moved")); // another tab was faster
    if (held) await standStill(tab.id, false);
  } catch (error) {
    if (mine.cancelled) return;
    if (!(await chrome.tabs.get(tab.id).catch(() => null))) return; // closed meanwhile
    console.error(error);
    await stop(tab.id).catch(() => {});
    if (silenced) await mute(tab.id, "failed"); // cleaning was asked for, and not the music
    await sorry(tab, error, silenced);
  } finally {
    // The viewer said no. That is no wish for the music of a tab we had muted.
    if (mine.cancelled && last.get(tab.id) === mine) {
      if (silenced) await mute(tab.id, "cancelled");
      await plain(tab.id);
    }
    if (last.get(tab.id) === mine) last.delete(tab.id);
  }
}
/** The icon of a tab that isn't being cleaned. */
const plain = async (tabId) => face(tabId, (await isMuted(tabId)) ? "muted" : null);
/** Pauses whatever plays in the page, or lets exactly that go on again. */
async function standStill(tabId, still) {
  const act = (still) => {
    if (still) {
      const playing = [...document.querySelectorAll("video, audio")].filter((media) => !media.paused);
      globalThis.stoodStill = [...new Set([...(globalThis.stoodStill ?? []), ...playing])]; // a start before this one may have paused some
      for (const media of playing) globalThis.musicRemover.still.pause(media);
    } else {
      for (const media of globalThis.stoodStill ?? []) globalThis.musicRemover.still.play(media);
      globalThis.stoodStill = null;
    }
  };
  const target = { tabId, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, files: ["page/still.js"] });
    await chrome.scripting.executeScript({ target, func: act, args: [still] });
    return true;
  } catch {
    return false;
  }
}
async function addToPage(tabId) {
  // Frames from other sites are only included if the viewer allowed it.
  const add = (target) => chrome.scripting.executeScript({ target, files: PAGE, injectImmediately: true });
  try {
    await add({ tabId, allFrames: true });
  } catch {
    await add({ tabId }).catch(() => {}); // sound alone still works
  }
}
/** Chrome does not let any extension into some pages. Say so where the viewer is looking. */
async function sorry(tab, error, silenced) {
  await face(tab.id, silenced ? "muted" : "failed");
  // A new tab whose site hasn't answered yet: Chrome allows nothing there, and only a new click can change that.
  const early = tab.status === "loading" && !tab.url;
  await chrome.action.setTitle({ tabId: tab.id, title: early ? "The page was still loading. Click again." : silenced ? "This page wasn't cleaned, so it is still muted. Click to try again." : "This page wasn't cleaned, so its music can still be heard. Click to try again." }).catch(() => {});
  const own = /^(chrome|edge|brave|about|devtools|chrome-extension|view-source):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(tab.url ?? "");
  const page = `pages/sorry.html?why=${early ? "early" : own ? "browser" : "other"}&detail=${encodeURIComponent(String(error?.message ?? error).slice(0, 200))}`;
  await chrome.windows.create({ url: chrome.runtime.getURL(page), type: "popup", width: 460, height: 340 }).catch(() => {});
}

// ---- ask first ----
/** Nothing is captured, and no page is touched, before the viewer has read what the extension uses and agreed to it. */
async function clicked(tab) {
  await woken;
  const { agreed } = await chrome.storage.local.get("agreed");
  return agreed === true ? toggle(tab) : welcome(tab);
}
let welcoming = null;
/** The page that explains and asks. One is enough: if it is open already, go there. */
function welcome(tab) {
  return (welcoming ??= (async () => {
    const url = chrome.runtime.getURL("pages/welcome.html");
    const [open] = (await chrome.runtime.getContexts({ contextTypes: ["TAB"] })).filter((page) => page.documentUrl?.startsWith(url));
    if (open) {
      await chrome.windows.update(open.windowId, { focused: true });
      return void (await chrome.tabs.update(open.tabId, { active: true }));
    }
    // Opened from the video's tab, so that closing it leads back there. Not possible from a private window.
    await chrome.tabs.create({ url, openerTabId: tab?.id }).catch(() => chrome.tabs.create({ url }));
  })().finally(() => (welcoming = null)));
}
chrome.runtime.onInstalled.addListener(({ reason }) => { if (reason === "install") welcome(); });
chrome.action.onClicked.addListener((tab) => void clicked(tab).catch(console.error));

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.to !== "background" || (sender.origin ?? new URL(sender.url).origin) !== location.origin) return;
  const { tabId, status, off, by, remember, allow } = message;
  if (remember) chrome.storage.local.set({ choice: remember });
  if (status) {
    face(tabId, seen(status));
    chrome.storage.session.set({ cleaning: tabId });
  }
  if (off) {
    chrome.storage.session.remove("cleaning");
    if (["you", "failed", "again"].includes(by)) {
      face(tabId, null);
      if (by === "you") free(tabId);
    }
    else {
      // The sound part holds on to the tab until this is done.
      mute(tabId, by).then(() => reply(true), () => reply(false));
      return true;
    }
  }
  if (allow) chrome.windows.create({ url: chrome.runtime.getURL(`pages/allow.html?tab=${tabId}&site=${encodeURIComponent(allow)}`), type: "popup", width: 460, height: 420 });
  if (message.allowed) allowed(tabId);
  if (message.unmute) {
    unmute(tabId).then(() => reply(true), () => reply(false));
    return true;
  }
});

/** Access to one more site. By the time it was given, cleaning may be over. */
async function allowed(tabId) {
  const status = (await hasSound()) ? await sound({ do: "status" }).catch(() => null) : null;
  if (status?.tabId === tabId) await addToPage(tabId);
}

// ---- when cleaning ends, but nobody asked for the music back ----
/** Muted by us, and still so? Chrome remembers it after an update too, when our own list is gone. The viewer can undo it by hand. */
async function isMuted(tabId) {
  const { muted = {} } = await chrome.storage.session.get("muted"), info = (await chrome.tabs.get(tabId).catch(() => null))?.mutedInfo;
  return !!info?.muted && (tabId in muted || info.extensionId === chrome.runtime.id);
}
let muting = Promise.resolve();
/** One after the other, or two of them would overwrite each other's notes. */
const mute = (tabId, why) => (muting = muting.catch(() => {}).then(() => muteNow(tabId, why)));
async function muteNow(tabId, why) {
  const { muted = {} } = await chrome.storage.session.get("muted");
  const { touched = [] } = await chrome.storage.session.get("touched");
  await chrome.storage.session.set({ muted: { ...muted, [tabId]: why }, touched: [...new Set([...touched, tabId])] });
  await chrome.tabs.update(tabId, { muted: true }).catch(() => {}); // closed
  await face(tabId, "muted");
  if (why === "moved" || why === "lost") await part(tabId, why);
}
/** The page may not have noticed that cleaning is over. */
const part = (tabId, why) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: (why) => globalThis.musicRemover?.lost?.(why), args: [why] }).catch(() => {});
const unmute = (tabId) => (muting = muting.catch(() => {}).then(() => unmuteNow(tabId)));
async function unmuteNow(tabId) {
  const { muted = {} } = await chrome.storage.session.get("muted");
  delete muted[tabId];
  await chrome.storage.session.set({ muted });
  // Chrome refuses while an earlier hold on the tab still lasts.
  for (let i = 0; i < 16; i++) {
    const tab = await chrome.tabs.update(tabId, { muted: false }).catch(() => null);
    if (!tab?.mutedInfo?.muted) return;
    await new Promise((done) => setTimeout(done, 50));
  }
}
/** Turned off by the viewer. When a capture ends, Chrome can bring back a mute from before it: lift ours for good. */
async function free(tabId) {
  const { touched = [] } = await chrome.storage.session.get("touched");
  if (!touched.includes(tabId)) return;
  await chrome.storage.session.set({ touched: touched.filter((id) => id !== tabId) });
  for (const wait of [300, 1200]) {
    await new Promise((done) => setTimeout(done, wait));
    const { muted = {} } = await chrome.storage.session.get("muted");
    if (tabId in muted) return; // cleaned again meanwhile, and left again
    await chrome.tabs.update(tabId, { muted: false }).catch(() => {});
  }
}
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "sound") return;
  port.onDisconnect.addListener(() => void lost().catch(console.error));
});
/** Is the hidden page gone, and with it the hold on the tab? Then mute that tab. */
async function lost() {
  const { cleaning } = await chrome.storage.session.get("cleaning");
  if (cleaning === undefined || (await hasSound())) return;
  await chrome.storage.session.remove("cleaning");
  await mute(cleaning, "lost");
}
// Both parts can die together, and then nobody was left to notice. So look every time this one starts.
const woken = lost().catch(console.error);

// The page changed under us: the sound is still captured, so put the picture part back.
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (change.mutedInfo?.reason === "user" && !change.mutedInfo.muted) {
    // The viewer wants to hear it as it is.
    const { muted = {} } = await chrome.storage.session.get("muted");
    if (tabId in muted) {
      delete muted[tabId];
      await chrome.storage.session.set({ muted });
      await face(tabId, null);
      await chrome.scripting.executeScript({ target: { tabId }, func: () => globalThis.musicRemover?.goodbye?.remove() }).catch(() => {});
    }
  }
  if (!change.status) return;
  // Chrome forgets the icon's face with every new page. The tab is still muted, so say why.
  if (await isMuted(tabId)) await face(tabId, "muted");
  if (!(await hasSound())) return;
  const status = await sound({ do: "status" }).catch(() => null);
  if (status?.tabId !== tabId) return;
  await face(tabId, seen(status));
  await addToPage(tabId);
});
