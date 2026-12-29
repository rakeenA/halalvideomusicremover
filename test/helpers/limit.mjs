// Runs a command and ends it, with everything it started, when its time is up: node test/helpers/limit.mjs <minutes> <command…>
import { execFileSync, spawn } from "node:child_process";

const [minutes, command, ...rest] = process.argv.slice(2);
if (!(+minutes > 0) || !command) { console.error("usage: node test/helpers/limit.mjs <minutes> <command…>"); process.exit(2); }
const child = spawn(command, rest, { stdio: "inherit" });
const end = () => {
  // On Windows the browser is only found through the process that started it, so the whole family goes at once.
  try { process.platform === "win32" ? execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }) : child.kill("SIGKILL"); } catch {}
};
setTimeout(() => {
  console.error(`[limit] stopped after ${minutes} minutes: ${[command, ...rest].join(" ")}`);
  end();
  process.exit(124);
}, minutes * 60000);
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { end(); process.exit(130); });
child.on("error", (error) => { console.error(`[limit] ${error.message}`); process.exit(127); });
child.on("exit", (code) => process.exit(code ?? 1));
