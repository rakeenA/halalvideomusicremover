// The button. Starts and stops cleaning a tab, and keeps the button's face true.
const PAGE = ["page/captions.js", "page/ahead.js", "page/hold.js", "page/pill.js", "page/page.js"];

const FACE = {
  loading: ["…", "#5b6b63", "Getting ready"],
  preparing: ["…", "#5b6b63", "Getting ready"],
  on: ["ON", "#1c7a4f", "Music is being removed. Click to stop."],
  failed: ["!", "#a3401f", "Something went wrong, so this tab is silent. Click to turn off."],
  locked: ["!", "#a3401f", "This site locks its video, so it cannot be cleaned. Click to turn off."],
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

async function toggle(tab) {
  const current = (await hasSound()) ? await sound({ do: "status" }) : null;
  if (current?.tabId === tab.id) return sound({ do: "stop" });
  await begin(tab);
}
async function begin(tab) {
  await face(tab.id, "loading");
  try {
    // Ask for the stream first: Chrome only allows it right after the click.
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    await openSound();
    const { choice } = await chrome.storage.local.get({ choice: "auto" });
    const started = sound({ do: "start", streamId, tabId: tab.id, choice, quiet: globalThis.quiet });
    await addToPage(tab.id);
    await started;
  } catch (error) {
    console.error(error);
    const status = (await hasSound()) ? await sound({ do: "status" }).catch(() => null) : null;
    if (status?.tabId === tab.id) await sound({ do: "stop" }).catch(() => {});
    await sorry(tab, error);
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
  await chrome.action.setTitle({ tabId: tab.id, title: "This page can't be cleaned" }).catch(() => {});
  const own = /^(chrome|edge|brave|about|devtools|chrome-extension|view-source):|^https:\/\/(chromewebstore\.google\.com|chrome\.google\.com\/webstore)/.test(tab.url ?? "");
  const page = `pages/sorry.html?why=${own ? "browser" : "other"}&detail=${encodeURIComponent(String(error?.message ?? error).slice(0, 200))}`;
  await chrome.windows.create({ url: chrome.runtime.getURL(page), type: "popup", width: 460, height: 340 }).catch(() => {});
}

chrome.action.onClicked.addListener((tab) => {
  globalThis.outcome = toggle(tab).then(() => ({ ok: true }), (error) => ({ error: String(error?.stack || error) }));
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.to !== "background") return;
  const { tabId, status, off, by, remember, retry, allow } = message;
  if (remember) chrome.storage.local.set({ choice: remember });
  if (status) face(tabId, status.state);
  if (off && by !== "failed") face(tabId, null);
  if (allow) chrome.windows.create({ url: chrome.runtime.getURL(`pages/allow.html?tab=${tabId}`), type: "popup", width: 460, height: 420 });
  if (message.faster) chrome.tabs.get(tabId).then((tab) => chrome.windows.create({ url: chrome.runtime.getURL(`pages/faster.html?tab=${tabId}&site=${encodeURIComponent(new URL(tab.url).origin)}`), type: "popup", width: 460, height: 420 }));
  if (message.tapSite) tapSites().then(() => chrome.tabs.reload(tabId));
  if (retry) again(tabId);
  if (message.allowed) tapSites().then(() => addToPage(tabId));
});
async function again(tabId) {
  await sound({ do: "stop" }).catch(() => {});
  const tab = await chrome.tabs.get(tabId);
  await begin(tab);
}

/** Where the viewer allowed it, listen from the start of a page to the sound it loads. */
async function tapSites() {
  const { origins = [] } = await chrome.permissions.getAll();
  await chrome.scripting.unregisterContentScripts({ ids: ["tap"] }).catch(() => {});
  if (origins.length) await chrome.scripting.registerContentScripts([{ id: "tap", matches: origins, js: ["page/tap.js"], world: "MAIN", runAt: "document_start", allFrames: true }]);
}
chrome.permissions.onAdded.addListener(tapSites);
chrome.permissions.onRemoved.addListener(tapSites);

// The page changed under us: the sound is still captured, so put the picture part back.
chrome.tabs.onUpdated.addListener(async (tabId, change) => {
  if (!change.status || !(await hasSound())) return;
  const status = await sound({ do: "status" }).catch(() => null);
  if (status?.tabId !== tabId) return;
  await face(tabId, status.state);
  await addToPage(tabId);
});
