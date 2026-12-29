// Runs the live proof by itself once the computer has been quiet for three minutes, and writes LIVE RESULT.md.
// node spike/when-quiet.mjs [give up at, HH:MM] [--dry]     --dry: don't wait, one short job, writes to spike/results
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const [until = "13:45"] = process.argv.slice(2).filter((a) => !a.startsWith("--")), dry = process.argv.includes("--dry");
const QUIET = 35, OWN_CHROME = 6, NEED = dry ? 1 : 6, EVERY = dry ? 5 : 30;
const file = dry ? "spike/results/dry.md" : "LIVE RESULT.md", sleep = (s) => new Promise((done) => setTimeout(done, s * 1000));
const clock = () => new Date().toTimeString().slice(0, 5), over = () => clock() >= until, notes = [];
const write = (head) => writeFileSync(file, `# Live result\n\n${head}\n\n${notes.join("\n")}\n`);

/** Processor load over four seconds, and how much of it is a person's own Chrome (not a test browser). */
function load() {
  const script = `$c=[Environment]::ProcessorCount; $own={ (Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -notmatch 'headless|music-live-|remote-debugging' } | Measure-Object -Property KernelModeTime,UserModeTime -Sum | Measure-Object -Property Sum -Sum).Sum/1e7 };
    $a=& $own; $t=Get-Date; $all=(Get-Counter '\\Processor(_Total)\\% Processor Time' -SampleInterval 4).CounterSamples.CookedValue; $b=& $own; $s=((Get-Date)-$t).TotalSeconds; "$([math]::Round($all)) $([math]::Round([math]::Max(0,($b-$a)/$s/$c*100),1))"`;
  try {
    const [all, own] = execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", timeout: 60000 }).trim().split(" ").map(Number);
    return { all, own };
  } catch { return { all: 100, own: 0 }; }
}
/** One job, through the program named in QUEUE if there is one (such as a queue for heavy jobs). Ends early if a person starts to need the computer. */
async function job(args, seconds, env = {}) {
  let text = "", ended = false, stopped = false;
  const [program, ...rest] = [...(process.env.QUEUE?.split(" ") ?? []), ...args];
  const child = spawn(program, rest, { env: { ...process.env, ...env } });
  child.stdout.on("data", (d) => (text += d)); child.stderr.on("data", (d) => (text += d));
  child.on("exit", () => (ended = true));
  const end = Date.now() + seconds * 1000;
  while (!ended) {
    await sleep(2);
    if (Date.now() > end || (Math.floor(Date.now() / 1000) % 20 < 2 && !dry && load().own > OWN_CHROME)) {
      stopped = true;
      // Only our own job and what it started.
      try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
      break;
    }
  }
  return { text, stopped };
}
async function quiet() {
  for (let calm = 0; calm < NEED; ) {
    if (over()) return false;
    const now = load();
    calm = dry || (now.all < QUIET && now.own < OWN_CHROME) ? calm + 1 : 0;
    write(`Waiting for a quiet computer. Last look at ${clock()}: ${now.all}% busy. It gives up at ${until}.`);
    if (calm < NEED) await sleep(EVERY - 4);
  }
  return true;
}
async function clip(name, tag, what) {
  const before = load(), { text, stopped } = await job(["node", "spike/live-extension.mjs", name, tag], 150);
  const line = text.split("\n").find((l) => l.startsWith("{"));
  if (stopped || !line) { notes.push(`- ${what}: no result${stopped ? " (stopped: someone needed the computer, or it took too long)" : ""}. Load before: ${before.all}%.`); return null; }
  const facts = JSON.parse(line.slice(0, line.lastIndexOf("}") + 1));
  let score = "";
  try { score = execFileSync("../.venv/Scripts/python.exe", ["live_score.py", name, tag], { cwd: "spike", encoding: "utf8", timeout: 200000, shell: false }); } catch (error) { score = String(error.message).slice(0, 120); }
  const pick = (pattern) => score.match(pattern)?.[1] ?? "?";
  notes.push(`- **${what}: ${facts.mode === "clean" ? "the cleanest mode ran" : (facts.light ? "it chose quick mode with the light model" : "it chose quick mode")}.** ${facts.delay.toFixed(1)} s delay, ${facts.lateSeconds} s of gaps, music left ${pick(/music left (-?[\d.]+)/)} dB, voice clarity ${pick(/clarity (-?[\d.]+)/)}. One slice took ${facts.speed.window.toFixed(2)} s (it needs under 1). ${facts.work ? `Slices on time: ${facts.work.done} of ${facts.work.done + facts.work.missed}. ` : ""}Load before: ${before.all}%.`);
  write(`Running since ${clock()}.`);
  return facts.mode;
}
const summary = (text) => { const n = (k) => text.match(new RegExp(`ℹ ${k} (\\d+)`))?.[1] ?? "?"; return `${n("pass")} passed, ${n("fail")} failed, ${n("skipped")} skipped`; };

let proven = false;
for (let round = 1; !proven && !over(); round++) {
  if (!(await quiet())) break;
  notes.push(`\n## Try ${round}, ${clock()}\n`);
  const mode = await clip("speech-dnr-eng-000000", `quiet${round}`, "Speech over music");
  if (dry) break;
  if (mode !== "clean") { notes.push("- Not fast enough yet, so it waits for another quiet moment."); await sleep(120); continue; }
  proven = true;
  await clip("film-dnr-eng-000001", `quiet${round}`, "Film scene");
  await clip("speech-dnr-eng-000001", `quiet${round}`, "Speech over music, second clip");
  const before = load(), { text, stopped } = await job(["node", "--test", "--test-reporter=spec", "test/browser/extension.test.mjs"], 480);
  writeFileSync("spike/results/turns/quiet-tests.log", text);
  notes.push(`- **All browser tests with the real models, no-wait mode included:** ${stopped ? "stopped early" : summary(text)}. Load before: ${before.all}%.`);
}
write(proven ? `**The cleanest mode ran live with its real voice model.** Finished at ${clock()}.` : dry ? "Dry run." : `**Not proven: the computer was never quiet and fast enough before ${until}.** Finished at ${clock()}.`);
console.log(readFileSync(file, "utf8"));
