const query = new URLSearchParams(location.search);
document.querySelector("#why").textContent = query.get("why") === "browser"
  ? "Your browser doesn't let extensions work on its own pages or in its web store, so any music here still plays. Open the video on its website and click the button there."
  : "This tab's sound couldn't be taken over, so it was not cleaned and music can still be heard. Reload the page and click the button again.";
if (query.get("why") !== "browser") document.querySelector("#detail").textContent = query.get("detail");
document.querySelector("#ok").onclick = () => window.close();
document.querySelector("#ok").focus();
