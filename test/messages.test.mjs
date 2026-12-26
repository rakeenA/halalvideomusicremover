// Who can start it, stop it, unmute a tab or ask for access? Only the viewer, and only for the tab they mean.
// The rule: when cleaning ends without the viewer asking for that tab, it is paused and muted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser } from "./helpers/fake-chrome.mjs";

const SITE = "https://video.example", PLAYER = "https://player.example";
const browser = (how) => { const b = new Browser(how); b.open(1); b.open(2); return b; };
/** Ended, but not by the viewer: nothing plays, nothing was heard, and the icon says so. */
const silenced = (tab, when = "") => {
  assert.equal(tab.heard, 0, `${when} its own sound was heard`);
  assert.ok(tab.muted, `${when} not muted`);
  assert.ok(tab.video.paused, `${when} not paused`);
  assert.equal(tab.badge, "!", `${when} the icon says "${tab.badge}"`);
};
const cleaned = (tab, when = "") => { assert.ok(tab.captured && tab.badge === "ON", `${when} not being cleaned`); assert.equal(tab.heard, 0, `${when} its own sound was heard`); };
const off = (tab, when = "") => { assert.ok(!tab.captured && !tab.muted, `${when} still taken`); assert.equal(tab.badge, "", when); };
/** The second click of a double click can come at any moment of the start. */
const GAPS = [0, 1, 3, 5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150, 200, 300, 400, 600, 1000];

// ---- the icon ----
test("before the viewer agrees, clicks only open one page that asks", async () => {
  const b = browser({ agreed: false });
  b.click(1); b.click(1);
  await b.wait(500);
  b.click(2);
  await b.wait(2000);
  assert.equal(b.opened.length, 1);
  assert.ok(!b.sound && !b.tab(1).captured && !b.tab(2).captured);
  b.visit("pages/welcome.html?agreed=true").press("#agree");
  await b.wait(2000);
  assert.ok(!b.sound, "agreeing started something");
  await b.clean(1);
  cleaned(b.tab(1));
});

test("one click cleans a tab, the next gives its sound back", async () => {
  const b = browser();
  await b.clean(1);
  await b.wait(3000);
  cleaned(b.tab(1));
  b.click(1);
  await b.wait(2000);
  off(b.tab(1));
  assert.ok(!b.tab(1).video.paused);
});

test("a double click, however fast, leaves the tab as it was", async () => {
  for (const gap of GAPS) {
    const b = browser();
    b.click(1); await b.wait(gap); b.click(1);
    await b.wait(4000);
    off(b.tab(1), `${gap} ms:`);
    assert.deepEqual(b.popups, []);
  }
});

test("called off while it was still loading, a third click starts it after all", async () => {
  const b = browser();
  b.engineTakes = 5000; // the very first time it takes long
  b.click(1); await b.wait(400); b.click(1); await b.wait(1500); b.click(1);
  await b.wait(12000);
  assert.ok(b.tab(1).captured, "the third click did nothing");
});

test("a double click in a second tab never brings the first one's music back", async () => {
  for (const gap of GAPS) {
    const b = browser();
    await b.clean(1);
    b.click(2); await b.wait(gap); b.click(2);
    await b.wait(4000);
    off(b.tab(2), `${gap} ms:`);
    b.tab(1).captured ? cleaned(b.tab(1), `${gap} ms:`) : silenced(b.tab(1), `${gap} ms:`);
  }
});

test("a start that was called off doesn't stop the tab that was clicked next", async () => {
  const b = browser();
  b.engineTakes = 5000;
  b.click(1); await b.wait(400); b.click(1); await b.wait(400);
  await b.clean(2);
  await b.wait(9000);
  cleaned(b.tab(2));
  off(b.tab(1));
});

test("cleaning a second tab pauses and mutes the first, also inside another site's player", async () => {
  const b = browser();
  b.open(1, { player: PLAYER });
  await b.clean(1);
  await b.clean(2);
  silenced(b.tab(1));
  cleaned(b.tab(2));
});

test("the muted tab says so on its next pages too, until the viewer unmutes it", async () => {
  const b = browser();
  await b.clean(1);
  await b.clean(2);
  b.navigate(1, `${SITE}/next`);
  await b.wait(1000);
  assert.ok(b.tab(1).muted);
  assert.equal(b.tab(1).badge, "!", "silent, and the icon doesn't say why");
  b.tab(1).mute(false, "user");
  b.navigate(1, `${SITE}/third`);
  await b.wait(1000);
  assert.equal(b.tab(1).badge, "", "it says muted, but it isn't");
});

test("a double click on a muted tab: the icon tells whether it is still muted", async () => {
  for (const gap of GAPS) {
    const b = browser();
    await b.clean(1);
    await b.clean(2);
    b.click(1); await b.wait(gap); b.click(1);
    await b.wait(4000);
    silenced(b.tab(1), `${gap} ms:`);
  }
});

test("a muted tab that then can't be cleaned stays muted", async () => {
  const b = browser();
  await b.clean(1);
  await b.clean(2);
  b.tab(1).refuses = true;
  b.click(1);
  await b.wait(2000);
  assert.equal(b.popups.length, 1);
  assert.ok(b.tab(1).muted, "asked for cleaning, got the music back");
});

test("a muted tab is unmuted at the last moment, so that hardly any of its music gets out", async () => {
  const b = browser();
  b.open(1, { player: PLAYER }); // a player we may not enter, so can't pause
  await b.clean(1);
  await b.clean(2);
  b.crash(); // the sound part has to be opened again
  await b.wait(1000);
  b.tab(1).heard = 0;
  b.click(1);
  await b.wait(3000);
  assert.ok(b.tab(1).captured && !b.tab(1).muted);
  assert.ok(b.tab(1).heard < 50, `heard for ${b.tab(1).heard} ms`); // what Chrome itself needs
});

test("off, on again, and over to another tab: the first stays muted", async () => {
  const b = browser();
  await b.clean(1);
  await b.clean(2);
  await b.clean(1); // muted once, so turning it off lifts the mute again a little later
  b.click(1); await b.wait(200); b.click(1); await b.wait(400); b.click(2);
  await b.wait(3000);
  silenced(b.tab(1));
});

test("a page that can't be cleaned leaves the cleaned tab alone, and says so", async () => {
  const b = browser();
  b.open(2, { url: "chrome://settings", closed: true });
  await b.clean(1);
  b.click(2);
  await b.wait(2000);
  cleaned(b.tab(1));
  assert.match(b.popups[0], /^pages\/sorry\.html\?why=browser/);
});

test("closing a tab while it gets ready opens no window about it", async () => {
  for (const gap of [0, 10, 40, 80, 200]) {
    const b = browser();
    b.click(1); await b.wait(gap); b.close(1);
    await b.wait(3000);
    assert.deepEqual(b.popups, [], `${gap} ms`);
    await b.clean(2);
    cleaned(b.tab(2), `${gap} ms:`);
  }
});

test("a tab that was left says muted, not ON, even if it was short of sound just then", async () => {
  for (const moment of [0, 250, 500, 750]) {
    const b = browser();
    await b.clean(1);
    await b.wait(moment);
    b.late = 1;
    await b.wait(1000);
    b.click(2);
    await b.wait(3000);
    silenced(b.tab(1), `${moment} ms:`);
  }
});

// ---- when a part of it goes away ----
test("the background sleeps: cleaning goes on, and a click still turns it off", async () => {
  const b = browser();
  await b.clean(1);
  b.sleep();
  await b.wait(2000);
  cleaned(b.tab(1));
  b.sleep();
  b.click(1);
  await b.wait(2000);
  off(b.tab(1));
});

test("the sound part dies: the tab is paused and muted, and the sign no longer says all is well", async () => {
  for (const slept of [false, true]) {
    const b = browser();
    await b.clean(1);
    if (slept) { b.sleep(); await b.wait(200); }
    b.crash();
    await b.wait(2000);
    assert.ok(b.tab(1).heard < 50, "it took too long"); // Chrome lets go of the tab at once, so a moment gets through
    b.tab(1).heard = 0;
    silenced(b.tab(1));
    assert.ok([null, "ended"].includes(b.tab(1).sign), b.tab(1).sign);
  }
});

test("both parts die together: the tab is still muted", async () => {
  for (const how of [{}, { player: PLAYER }]) {
    const b = browser();
    b.open(1, how);
    await b.clean(1);
    b.sleep(); b.crash();
    await b.wait(2000);
    assert.ok(b.tab(1).muted && b.tab(1).badge === "!");
    b.tab(1).heard = 0;
    b.tab(1).video.play();
    await b.wait(3000);
    assert.equal(b.tab(1).heard, 0);
  }
});

test("two quick clicks across two tabs: neither is cleaned and muted at once", async () => {
  for (const gap of GAPS) {
    const b = browser();
    await b.clean(1);
    b.click(2); await b.wait(gap); b.click(1);
    await b.wait(5000);
    for (const id of [1, 2]) assert.ok(!(b.tab(id).captured && b.tab(id).muted), `${gap} ms: tab ${id} is silent under "Music removed"`);
  }
});

test("an update starts nothing, opens nothing, and lets no music out", async () => {
  const b = browser();
  await b.clean(1);
  b.update();
  await b.wait(3000);
  assert.ok(!b.sound && !b.opened.length && !b.popups.length);
  assert.equal(b.tab(1).heard, 0);
});

test("a tab muted before an update can be heard again once it is cleaned", async () => {
  const b = browser();
  await b.clean(1);
  await b.clean(2);
  b.click(2);
  await b.wait(1000);
  b.update();
  await b.clean(1);
  cleaned(b.tab(1));
  assert.ok(!b.tab(1).muted, "the sign says the voices are there, but the tab is silent");
});

// ---- messages from anyone else ----
test("no website can stop it, start it, unmute a tab, or ask for access", async () => {
  const b = browser();
  await b.clean(1);
  await b.clean(2);
  const [page] = b.tab(1).frames, before = JSON.stringify(b.local);
  for (const message of [
    { to: "sound", do: "stop", tabId: 2 }, { to: "sound", do: "start", tabId: 1, streamId: "1" }, { to: "sound", do: "status" },
    { to: "background", tabId: 1, off: true, by: "you" }, { to: "background", tabId: 2, off: true, by: "closed" }, { to: "background", tabId: 1, status: { state: "on" } },
    { to: "background", tabId: 1, allow: PLAYER }, { to: "background", tabId: 1, allowed: true }, { to: "background", tabId: 1, remember: "quick" },
  ]) {
    const answer = await Promise.race([b.send(page, message), b.wait(2500)]).catch(() => {});
    assert.equal(answer, undefined, `${JSON.stringify(message)} was answered`);
    silenced(b.tab(1), JSON.stringify(message));
    cleaned(b.tab(2), JSON.stringify(message));
    assert.ok(!b.tab(2).muted && !b.popups.length && JSON.stringify(b.local) === before, JSON.stringify(message));
  }
});

test("a page can only speak for its own tab", async () => {
  const b = browser();
  await b.clean(1);
  const line = b.connect(b.tab(2).frames[0], { name: "page" }), heard = [];
  line.onMessage.addListener((message) => heard.push(message));
  await b.wait(50);
  line.postMessage({ stop: true });
  line.postMessage({ allow: PLAYER });
  b.connect(b.tab(2).frames[0], { name: "sound" }).disconnect();
  await b.wait(2000);
  assert.deepEqual(heard, [{ off: true }]);
  assert.deepEqual(b.popups, []);
  cleaned(b.tab(1));
});

test("turning it off on the page's own sign works", async () => {
  const b = browser();
  await b.clean(1);
  b.tab(1).press({ stop: true });
  await b.wait(1000);
  off(b.tab(1));
});

// ---- access to a player from another site ----
/** The viewer presses "Allow" on the sign. Gives the page that then asks. */
async function allow(b) {
  b.open(1, { player: PLAYER });
  await b.clean(1);
  b.tab(1).press({ allow: true });
  await b.wait(100);
  assert.equal(b.popups.length, 1);
  return b.visit(b.popups[0]);
}
const inside = (b) => !!b.tab(1).frames[1].context.musicRemover.alive;

test("access is asked for one site, only after a yes, and used only then", async () => {
  for (const [button, answer] of [["#no", true], ["#yes", false], ["#yes", true]]) {
    const b = browser(), page = await allow(b);
    b.answer = answer;
    assert.deepEqual(b.asked, []);
    page.press(button);
    await b.wait(500);
    assert.deepEqual(b.asked, button === "#yes" ? [`${PLAYER}/*`] : []);
    assert.equal(inside(b), button === "#yes" && answer);
    cleaned(b.tab(1));
  }
});

test("the page that asks can't be made to ask for more than a site", () => {
  for (const site of ["", "*", "https://*", "*://*", "<all_urls>", "https://*.example", "https://a.example/*", "https://a.example https://b.example", "file:///c:", "javascript:1"]) {
    const b = browser();
    b.visit(`pages/allow.html?tab=1&site=${encodeURIComponent(site)}`).press("#yes");
    assert.deepEqual(b.asked, [], site);
  }
});

test("a late yes puts nothing in a tab that is no longer cleaned", async () => {
  const b = browser(), page = await allow(b);
  b.click(1);
  await b.wait(1000);
  page.press("#yes");
  await b.wait(1000);
  assert.ok(!inside(b));
  assert.equal(b.tab(1).sign, null, "the sign is back, though cleaning is off");
});

test("access taken away again: the next page is still cleaned, and still muted when cleaning moves on", async () => {
  const b = browser(), page = await allow(b);
  page.press("#yes");
  await b.wait(500);
  b.access.clear();
  b.navigate(1, `${SITE}/next`);
  await b.wait(2000);
  assert.ok(!inside(b));
  cleaned(b.tab(1));
  await b.clean(2);
  silenced(b.tab(1));
});
