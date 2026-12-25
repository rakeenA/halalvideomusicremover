const query = new URLSearchParams(location.search);
document.querySelector("#why").textContent = query.get("why") === "browser"
  ? "Your browser doesn't let any extension work on its own pages or in its web store. Open the video on its website and click the button there."
  : "The sound of this tab could not be taken over, so nothing was changed. Reload the page and click the button again.";
if (query.get("why") !== "browser") document.querySelector("#detail").textContent = query.get("detail");
document.querySelector("#ok").onclick = () => window.close();
document.querySelector("#ok").focus();
