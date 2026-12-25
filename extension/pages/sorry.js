const query = new URLSearchParams(location.search), $ = (name) => document.querySelector(name);
const [title, why] = {
  early: ["The page is still loading", "The page wasn't there yet when you clicked, so its music can still be heard. Once you see the page, click the button again."],
  browser: ["This page can't be cleaned", "Your browser doesn't let extensions work on its own pages or in its web store, so any music here still plays. Open the video on its website and click the button there."],
}[query.get("why")] ?? ["This page can't be cleaned", "This tab's sound couldn't be taken over, so it was not cleaned and music can still be heard. Reload the page and click the button again."];
document.title = $("h1").textContent = title;
$("#why").textContent = why;
if (query.get("why") === "other") $("#detail").textContent = query.get("detail");
$("#ok").onclick = () => window.close();
$("#ok").focus();
