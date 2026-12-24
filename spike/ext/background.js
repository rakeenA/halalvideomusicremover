// Click: capture this tab's sound and hold its picture back by the same amount.
export async function start(tab, options = {}) {
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "Takes the music out of the sound of the tab you chose.",
    });
  }
  // From here on Chrome itself no longer plays the tab. Only what we play is heard,
  // so if anything below fails, the result is silence and not music.
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
  const reply = await chrome.runtime.sendMessage({ to: "offscreen", do: "start", streamId, options });
  if (reply?.error) throw new Error(reply.error);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["picture.js"] });
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: (delay) => globalThis.__holdPicture(delay),
    args: [reply.delay + (options.pictureTrim ?? 0)],
  });
  return reply;
}
chrome.action.onClicked.addListener((tab) => {
  globalThis.outcome = start(tab, globalThis.testOptions).catch((error) => ({ error: String(error?.stack || error) }));
});
