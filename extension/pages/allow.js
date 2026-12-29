const query = new URLSearchParams(location.search), site = query.get("site") ?? "", fine = /^https?:\/\/[^/*\s]+$/.test(site);
document.querySelector("#site").textContent = fine ? new URL(site).hostname : "";
document.querySelector("#yes").disabled = !fine;
document.querySelector("#yes").onclick = async () => {
  if (await chrome.permissions.request({ origins: [`${site}/*`] })) {
    await chrome.runtime.sendMessage({ to: "background", tabId: +query.get("tab"), allowed: true }).catch(() => {});
  }
  window.close();
};
document.querySelector("#no").onclick = () => window.close();
