// The extension itself has no way in for tests. This makes a copy of it that has one, in a folder of
// its own: the same files, with a few lines added to some.
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ADDED = {
  // What a click led to.
  "background.js": `
const reallyClicked = clicked;
clicked = async (tab) => { try { await reallyClicked(tab); globalThis.outcome = { ok: true }; } catch (error) { globalThis.outcome = { error: String(error?.stack || error) }; } };
`,
  "sound/offscreen.js": `
globalThis.tests = {
  get session() { return session; },
  get engine() { return engine; },
  breakEngine() { engine.broke("broken on purpose"); },
  record() { session.node.port.postMessage({ record: true }); },
  take() { return new Promise((done) => {
    const { port } = session.node, hear = ({ data }) => { if (data.recording) { port.removeEventListener("message", hear); done(data.recording); } };
    port.addEventListener("message", hear);
    port.postMessage({ giveRecording: true });
  }); },
};
`,
};
/** Keeps what goes into and comes out of the sound player. */
const RECORDER = `
{
  const register = registerProcessor;
  globalThis.registerProcessor = (name, Player) => register(name, class extends Player {
    constructor(...values) {
      super(...values);
      this.port.addEventListener("message", ({ data }) => {
        if (data.record) this.tape = { in: [], out: [], time: currentTime };
        if (data.giveRecording) this.port.postMessage({ recording: this.tape });
      });
    }
    process(inputs, outputs, values) {
      const more = super.process(inputs, outputs, values), out = outputs[0][0];
      if (this.tape) {
        this.tape.in.push(Float32Array.from(inputs[0][0] ?? out.map(() => 0)));
        this.tape.out.push(out.slice());
      }
      return more;
    }
  });
}
`;
/** A stand-in for the big model that answers at once, to check everything around it on a computer of any speed. */
const PRETEND = `
loadVoices = async () => async (stereo) => stereo.map((channel) => channel.slice());
`;

/** @returns the folder of the copy, and a way to remove it */
export function rig(extension = "extension", { pretend = false, allowed = false } = {}) {
  const home = mkdtempSync(join(tmpdir(), "music-rig-")), folder = join(home, "extension");
  cpSync(extension, folder, { recursive: true });
  for (const [file, text] of Object.entries({ ...ADDED, ...(pretend ? { "sound/voices.js": PRETEND } : {}) })) appendFileSync(join(folder, file), text);
  if (allowed) {
    // As if the viewer had said yes to the question about other sites: only Chrome's own window can take that answer.
    const file = join(folder, "manifest.json"), { optional_host_permissions, ...manifest } = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...manifest, host_permissions: optional_host_permissions }));
  }
  const player = join(folder, "sound/worklet.js");
  writeFileSync(player, RECORDER + readFileSync(player, "utf8"));
  // The sign is closed to the page it sits on. The tests want to read it.
  const sign = join(folder, "page/pill.js"), text = readFileSync(sign, "utf8"), open = text.replace('attachShadow({ mode: "closed" })', 'attachShadow({ mode: "open" })');
  if (open === text) throw new Error("the sign can't be opened for the tests");
  writeFileSync(sign, open);
  // And they find our parts by name. The page isn't told: there they are unmarked.
  const marks = join(folder, "page/still.js"), plain = readFileSync(marks, "utf8"), named = plain.replace("ours.add(node);", "ours.add(node); node.dataset.musicRemover = what;");
  if (named === plain) throw new Error("our parts can't be named for the tests");
  writeFileSync(marks, named);
  return { folder, remove: () => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) };
}
