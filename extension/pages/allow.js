const tabId = +new URLSearchParams(location.search).get("tab");
document.querySelector("#yes").onclick = async () => {
  if (await chrome.permissions.request({ origins: ["<all_urls>"] })) {
    await chrome.runtime.sendMessage({ to: "background", tabId, allowed: true }).catch(() => {});
  }
  window.close();
};
document.querySelector("#no").onclick = () => window.close();
