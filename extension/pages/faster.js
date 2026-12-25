const query = new URLSearchParams(location.search), site = query.get("site");
document.querySelector("#site").textContent = new URL(site).hostname;
document.querySelector("#yes").onclick = async () => {
  if (await chrome.permissions.request({ origins: [`${site}/*`] })) {
    await chrome.runtime.sendMessage({ to: "background", tabId: +query.get("tab"), tapSite: site }).catch(() => {});
  }
  window.close();
};
document.querySelector("#no").onclick = () => window.close();
