// The small sign on the page that says what is happening, with the few choices there are.
(globalThis.musicRemover ??= {}).Pill ??= class Pill {
  static TEXT = {
    loading: ["Getting ready…", "The sound comes back in a moment, without the music."],
    preparing: ["Getting ready…", "Loading the voice model. No music gets through while you wait."],
    wait: ["Starting…", "The picture waits so it matches the voices."],
    clean: ["Music removed", "Cleanest voices. Picture and sound run about {delay} seconds late, together."],
    quick: ["Music removed", "Quick mode: almost no wait, voices a little less clear."],
    feed: ["Music removed", "Quick mode, because short videos follow one another here."],
    slow: ["Music removed", "Quick mode, because this computer is too busy or too slow for the cleanest voices."],
    busy: ["Your computer is busy, catching up", "Some of the sound is missing for now. No music gets through. Closing other programs or tabs helps."],
    stuck: ["Your computer is too busy", "Some of the sound has been missing for a while. You can wait until the computer has more room, or turn this off. Then the page's own sound comes back, music included."],
    loose: ["Music removed", "Quick mode, because this video's picture can't be held back."],
    muted: ["Video is muted", "Turn its sound on to hear the voices, without the music."],
    embed: ["Music removed", "This video sits inside another site's player. Allow it once to get the cleanest voices here."],
    dead: ["Waiting for sound", "Your computer's sound stopped. The extension keeps trying to start it again. No music gets through."],
    silent: ["No sound from this page", "It plays, but nothing can be heard. If you expected sound, turn this off and on again."],
    cast: ["Playing on another screen", "There its music can't be removed, so the video was paused. Play it here, or turn this off to play it there, music included."],
    moved: ["Paused and muted", "Cleaning moved to another tab. Click the extension's icon to clean this one."],
    ended: ["Paused and muted", "Cleaning stopped by itself, so this tab was muted. Click the extension's icon to start again."],
    failed: ["Sound is off", "Something went wrong, so this tab is silent and no music gets through. Try again, or turn off to get the page's own sound back, music included."],
    locked: ["Not possible here", "This site locks its video, so it can't be cleaned. The tab is silent now. Turn off to hear it as usual, music included."],
  };
  static LOOK = `
      :host { color-scheme: dark }
      .pill { font: 500 13px/1.4 system-ui, "Segoe UI", sans-serif; color: #f3f7f4; background: #14201acc; backdrop-filter: blur(14px) saturate(1.3); border-radius: 18px; box-shadow: 0 1px 2px #0004, 0 6px 20px #0005; width: max-content; max-width: min(290px, 100vw - 24px); opacity: 1; transition: opacity .25s }
      .pill.rest { opacity: 0; pointer-events: none }
      .top { display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 12px }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: #58c98c; flex: none }
      .busy .dot { background: none; border: 2px solid #ffffff40; border-top-color: #fff; box-sizing: border-box; width: 12px; height: 12px; animation: turn .8s linear infinite }
      .bad .dot { background: #f0a27c }
      @keyframes turn { to { rotate: 1turn } }
      @media (prefers-reduced-motion: reduce) { .busy .dot { animation-duration: 3s } .pill { transition: none } }
      .name { margin-right: 6px } .top { white-space: nowrap } .top button { flex: none } .long .name { white-space: normal; text-wrap: balance }
      button { all: unset; box-sizing: border-box; cursor: pointer; font: inherit; border-radius: 12px; padding: 4px 11px; background: #ffffff1f }
      button:hover { background: #ffffff33 } button:active { background: #ffffff26 }
      button:focus-visible { outline: 2px solid #9be0bd; outline-offset: 1px }
      .more { padding: 0 12px 11px; display: none } .open .more { display: block }
      .note { margin: 0 0 9px; color: #d3ddd7; font-weight: 400; text-wrap: pretty }
      .row { display: flex; gap: 6px; flex-wrap: wrap } .row + .row { margin-top: 6px } .row[hidden], button[hidden] { display: none }
      [aria-pressed=true] { background: #e9f5ee; color: #14201a }`;
  // "important", so that no style of the page can hide the sign, or lay it under something else that people click.
  static PLACE = "all:initial;position:fixed;inset:auto;margin:0;border:0;padding:0;background:none;overflow:visible;z-index:2147483647;display:block;".replaceAll(";", "!important;");
  constructor(act) {
    this.host = musicRemover.mark(document.createElement("div"), "sign");
    this.host.popover = "manual"; // above everything, in full screen too
    this.put(12, 12);
    const root = (this.root = this.host.attachShadow({ mode: "closed" }));
    const look = new CSSStyleSheet();
    look.replaceSync(Pill.LOOK);
    root.adoptedStyleSheets = [look];
    // Built piece by piece: some sites forbid turning text into page parts.
    const make = (tag, properties, ...inside) => {
      const node = document.createElement(tag);
      for (const [name, value] of Object.entries(properties)) node.setAttribute(name, value);
      node.append(...inside);
      return node;
    };
    const button = (name, text, more = {}) => make("button", { type: "button", class: name, ...more }, text);
    root.append(make("div", { class: "pill", role: "status" },
      make("div", { class: "top" }, make("span", { class: "dot" }), make("span", { class: "name" }), button("info", "More", { "aria-expanded": "false" }), button("off", "Turn off")),
      make("div", { class: "more" },
        make("p", { class: "note" }),
        make("div", { class: "row modes" }, button("choice", "Automatic", { "data-choice": "auto" }), button("choice", "Always quick", { "data-choice": "quick" })),
        make("div", { class: "row acts" }, button("allow", "Allow"), button("retry", "Try again"), button("wait", "Keep waiting"), button("leave", "Turn off")))));
    this.$ = (name) => root.querySelector(name);
    this.pill = this.$(".pill");
    const does = act;
    act = (wish) => this.shown() ? does(wish) : this.raise();
    this.$(".off").onclick = () => act({ stop: true });
    this.$(".retry").onclick = () => act({ retry: true });
    this.$(".leave").onclick = () => act({ stop: true });
    this.$(".wait").onclick = () => act({ wait: true });
    this.$(".allow").onclick = () => act({ allow: true });
    this.$(".info").onclick = () => this.open(!this.pill.classList.contains("open"));
    for (const button of root.querySelectorAll("[data-choice]")) button.onclick = () => act({ choice: button.dataset.choice });
    // Clicks here are not meant for the player underneath.
    for (const name of ["click", "dblclick", "pointerdown", "mousedown", "keydown", "keyup"]) this.host.addEventListener(name, (event) => event.stopPropagation());
    this.host.addEventListener("pointerenter", () => this.wake(1e9));
    this.host.addEventListener("pointerleave", () => this.wake(2500));
    this.raise();
  }
  /** Is it as we put it, for all to see? If a script of the page changed it, a click on it was meant for something else. */
  shown() {
    return this.up && this.host.style.cssText === this.look;
  }
  put(left, top) {
    const style = `${Pill.PLACE}left:${left}px!important;top:${top}px!important`;
    if (style === this.style && this.host.style.cssText === this.look) return;
    this.host.style.cssText = this.style = style;
    this.look = this.host.style.cssText;
  }
  /** Still in the page, and above it? Some sites replace their whole page without loading a new one. */
  get up() {
    try { return this.host.isConnected && this.host.matches(":popover-open"); } catch { return false; }
  }
  /** Popovers opened later cover earlier ones, so come back on top. */
  raise() {
    if (this.gone) return;
    if (!this.host.isConnected) (document.body ?? document.documentElement).append(this.host);
    try {
      if (this.host.matches(":popover-open")) this.host.hidePopover();
      this.host.showPopover();
    } catch {}
  }
  open(on) {
    this.pill.classList.toggle("open", on);
    this.$(".info").setAttribute("aria-expanded", on);
    this.$(".info").textContent = on ? "Less" : "More";
  }
  say(key, { delay = 0, choice = "auto", allow = false } = {}) {
    const bye = key === "moved" || key === "ended", bad = bye || ["failed", "locked", "cast"].includes(key), stuck = key === "stuck", holey = ["busy", "dead"].includes(key) || stuck, busy = ["loading", "preparing", "wait"].includes(key);
    const [name, note] = Pill.TEXT[key];
    this.$(".name").textContent = name;
    this.$(".note").textContent = note.replace("{delay}", Math.round(delay));
    this.pill.classList.toggle("bad", bad || holey);
    this.pill.classList.toggle("busy", busy);
    this.pill.classList.toggle("long", holey);
    this.$(".modes").hidden = bad || busy || holey;
    this.$(".retry").hidden = key !== "failed";
    this.$(".allow").hidden = !allow;
    for (const name of [".wait", ".leave"]) this.$(name).hidden = !stuck;
    this.$(".off").hidden = stuck;
    this.$(".off").textContent = bye ? "OK" : "Turn off";
    this.$(".acts").hidden = !allow && !stuck && key !== "failed";
    this.$(".info").hidden = bad || stuck;
    if (bad || stuck) this.pill.classList.add("open");
    else if (this.key === "stuck") this.open(false);
    for (const button of this.root.querySelectorAll("[data-choice]")) button.setAttribute("aria-pressed", (button.dataset.choice === "quick") === (choice === "quick"));
    this.steady = bad || busy || holey;
    if (key !== this.key) this.wake(4000);
    this.key = key;
  }
  /** Show, then get out of the way. */
  wake(time = 2500) {
    this.pill.classList.remove("rest");
    clearTimeout(this.timer);
    if (!this.steady && time < 1e6) this.timer = setTimeout(() => { this.open(false); this.pill.classList.add("rest"); }, time);
  }
  /** Sit in the top left corner of the video. */
  sit(box) {
    const left = Math.max(12, Math.min(innerWidth - (this.pill.offsetWidth || 208) - 12, (box?.left ?? 0) + 12)), top = Math.max(12, Math.min(innerHeight - 60, (box?.top ?? 0) + 12));
    this.put(left, top);
  }
  remove() {
    this.gone = true;
    clearTimeout(this.timer);
    this.host.remove();
  }
};
