// The button. Starts and stops cleaning a tab, and keeps the button's face true.
const PAGE = ["page/still.js", "page/captions.js", "page/ahead.js", "page/hold.js", "page/pill.js", "page/page.js"];

const FACE = {
  loading: ["…", "#5b6b63", "Getting ready"],
  preparing: ["…", "#5b6b63", "Getting ready"],
  on: ["ON", "#1c7a4f", "Music is being removed. Click to stop."],
  failed: ["!", "#a3401f", "Cleaning failed, so this tab is silent. Click to turn off (its music comes back)."],
  muted: ["!", "#a3401f", "Muted, so its music doesn't come back. Click to clean this tab again."],
  locked: ["!", "#a3401f", "Locked video: it can't be cleaned, so this tab is silent. Click to turn off (its music comes back)."],
};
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

let starting = null; // { id, cancelled }
async function toggle(tab) {
  if (starting?.id === tab.id) {
    // Clicked again before it was ready: that means no.
    starting.cancelled = true;
    if (await hasSound()) await sound({ do: "stop" }).catch(() => {});
    return face(tab.id, null);
  }
  // Said before anything else happens: the next click may already be on its way.
  const mine = (starting = { id: tab.id, cancelled: false });
  try {
    const current = (await hasSound()) ? await sound({ do: "status" }) : null;
    if (current?.tabId === tab.id) return await sound({ do: "stop" });
    if (!mine.cancelled) await begin(tab, mine);
  } finally {
    if (starting === mine) starting = null;
  }
}
async function begin(tab, mine) {
  let held = false;
  await face(tab.id, "loading");
  try {
    // Muted by us when cleaning ended without being asked to? Chrome can't undo that while a tab is
    // captured, so do it now, with the page standing still so that nothing slips out.
    const { muted = {} } = await chrome.storage.session.get("muted");
    if (tab.id in muted) {
      held = await standStill(tab.id, true);
      await unmute(tab.id);
    }
    // Ask for the stream soon: Chrome only allows it right after the click.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    await openSound();
    const { choice } = await chrome.storage.local.get({ choice: "auto" });
    if (mine.cancelled) return;
    const started = sound({ do: "start", streamId, tabId: tab.id, choice, quiet: globalThis.quiet, pretend: globalThis.pretend });
    await addToPage(tab.id);
    await started;
    if (mine.cancelled) return await sound({ do: "stop" });
    if (held) await standStill(tab.id, false);
  } catch (error) {
    if (!mine.cancelled) console.error(error);
    const status = (await hasSound()) ? await sound({ do: "status" }).catch(() => null) : null;
    if (status?.tabId === tab.id) await sound({ do: "stop" }).catch(() => {});
    if (!mine.cancelled) await sorry(tab, error);
  } finally {
    if (mine.cancelled && held) await standStill(tab.id, false); // the viewer said no: the page is theirs again
    if (mine.cancelled) await face(tab.id, null);
  }
}
/** Pauses whatever plays in the page, or lets exactly that go on again. */
async function standStill(tabId, still) {
  const act = (still) => {
    if (still) {
      globalThis.stoodStill = [...document.querySelectorAll("video, audio")].filter((media) => !media.paused);
      for (const media of globalThis.stoodStill) globalThis.musicRemover.still.pause(media);
    } else for (const media of globalThis.stoodStill ?? []) globalThis.musicRemover.still.play(media);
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
async function sorry(tab, error) {
  await face(tab.id, "failed");
  // A new tab whose site hasn't answered yet: Chrome allows nothing there, and only a new click can change that.
  const early = tab.status === "loading" && !tab.url;
  await chrome.action.setTitle({ tabId: tab.id, title: early ? "The page was still loading. Click again." : "This page wasn't cleaned, so its music can still be heard. Click to try again." }).catch(() => {});
  const own = /^(chrome|edge|brave|about|devtools|chrome-extension|view-source):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(tab.url ?? "");
  const page = `pages/sorry.html?why=${early ? "early" : own ? "browser" : "other"}&detail=${encodeURIComponent(String(error?.message ?? error).slice(0, 200))}`;
  await chrome.windows.create({ url: chrome.runtime.getURL(page), type: "popup", width: 460, height: 340 }).catch(() => {});
}

chrome.action.onClicked.addListener((tab) => {
  globalThis.outcome = toggle(tab).then(() => ({ ok: true }), (error) => ({ error: String(error?.stack || error) }));
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.to !== "background") return;
  const { tabId, status, off, by, remember, allow } = message;
  if (remember) chrome.storage.local.set({ choice: remember });
  if (status) {
    face(tabId, status.state);
    chrome.storage.session.set({ cleaning: tabId });
  }
  if (off) {
    chrome.storage.session.remove("cleaning");
    if (["you", "failed", "again"].includes(by)) {
      face(tabId, null);
      if (by === "you") free(tabId);
    }
    else mute(tabId, by);
  }
  if (allow) chrome.windows.create({ url: chrome.runtime.getURL(`pages/allow.html?tab=${tabId}&sites=${encodeURIComponent(allow.join(" "))}`), type: "popup", width: 460, height: 420 });
  if (message.faster) chrome.tabs.get(tabId).then((tab) => chrome.windows.create({ url: chrome.runtime.getURL(`pages/faster.html?tab=${tabId}&site=${encodeURIComponent(new URL(tab.url).origin)}`), type: "popup", width: 460, height: 420 }));
  if (message.tapSite) addSite(message.tapSite).then(() => chrome.tabs.reload(tabId));
  if (message.allowed) addToPage(tabId);
});

// ---- when cleaning ends, but nobody asked for the music back ----
async function mute(tabId, why) {
  const { muted = {} } = await chrome.storage.session.get("muted");
  const { touched = [] } = await chrome.storage.session.get("touched");
  await chrome.storage.session.set({ muted: { ...muted, [tabId]: why }, touched: [...new Set([...touched, tabId])] });
  await chrome.tabs.update(tabId, { muted: true }).catch(() => {}); // closed
  await face(tabId, "muted");
}
async function unmute(tabId) {
  const { muted = {} } = await chrome.storage.session.get("muted");
  if (!(tabId in muted)) return;
  delete muted[tabId];
  await chrome.storage.session.set({ muted });
  await chrome.tabs.update(tabId, { muted: false }).catch(() => {});
}
/** Turned off by the viewer. When a capture ends, Chrome can bring back a mute from before it: lift ours for good. */
async function free(tabId) {
  const { touched = [] } = await chrome.storage.session.get("touched");
  if (!touched.includes(tabId)) return;
  await chrome.storage.session.set({ touched: touched.filter((id) => id !== tabId) });
  for (const wait of [300, 1200]) {
    await new Promise((done) => setTimeout(done, wait));
    await chrome.tabs.update(tabId, { muted: false }).catch(() => {});
  }
}
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "sound") return;
  port.onDisconnect.addListener(async () => {
    // Either this worker was put to sleep, or the hidden page is gone and with it the hold on the tab.
    const { cleaning } = await chrome.storage.session.get("cleaning");
    if (cleaning === undefined || (await hasSound())) return;
    await chrome.storage.session.remove("cleaning");
    await mute(cleaning, "lost");
  });
});

// ---- "no wait", site by site ----
let sites = Promise.resolve();
/** Listen, from the start of a page, to the sound it loads: only on sites the viewer chose for this. */
function addSite(site) {
  return (sites = sites.catch(() => {}).then(async () => {
    const { noWait = [] } = await chrome.storage.local.get("noWait");
    const all = site ? [...new Set([...noWait, site])] : noWait, allowed = [];
    for (const one of all) if (await chrome.permissions.contains({ origins: [`${one}/*`] })) allowed.push(one);
    await chrome.storage.local.set({ noWait: allowed });
    await chrome.scripting.unregisterContentScripts({ ids: ["tap"] }).catch(() => {});
    if (allowed.length) await chrome.scripting.registerContentScripts([{ id: "tap", matches: allowed.map((one) => `${one}/*`), js: ["page/tap.js"], world: "MAIN", runAt: "document_start", allFrames: true }]);
  }));
}
chrome.permissions.onRemoved.addListener(() => addSite());

// The page changed under us: the sound is still captured, so put the picture part back.
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (!change.status || !(await hasSound())) return;
  const status = await sound({ do: "status" }).catch(() => null);
  if (status?.tabId !== tabId) return;
  await face(tabId, status.state);
  await addToPage(tabId);
});
