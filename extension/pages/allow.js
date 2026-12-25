const query = new URLSearchParams(location.search), sites = query.get("sites").split(" ").filter((site) => /^https?:\/\/[^/*]+$/.test(site));
document.querySelector("#sites").textContent = sites.map((site) => new URL(site).hostname).join(", ");
document.querySelector("#yes").disabled = !sites.length;
document.querySelector("#yes").onclick = async () => {
  if (await chrome.permissions.request({ origins: sites.map((site) => `${site}/*`) })) {
    await chrome.runtime.sendMessage({ to: "background", tabId: +query.get("tab"), allowed: true }).catch(() => {});
  }
  window.close();
};
document.querySelector("#no").onclick = () => window.close();
