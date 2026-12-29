// Says what the extension uses, and asks. Until "agreed" is stored, clicking the icon only opens this page.
const $ = (name) => document.querySelector(name);
function show(agreed) {
  $("#ask").hidden = agreed;
  $("#ready").hidden = !agreed;
  document.body.classList.toggle("is-agreed", agreed);
}
$("#agree").onclick = async () => {
  await chrome.storage.local.set({ agreed: true });
  show(true);
  $("#ready h1").focus();
};
chrome.storage.local.get("agreed").then(({ agreed }) => show(agreed === true));

// Notices by itself when the icon has been pinned.
async function look() {
  const { isOnToolbar } = (await chrome.action.getUserSettings?.()) ?? {};
  $("#pin").classList.toggle("is", !!isOnToolbar);
  document.body.classList.toggle("is-pinned", !!isOnToolbar);
}
look();
setInterval(look, 700);
