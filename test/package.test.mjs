// What must be true of the files people install, before anything runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.name === "vendor" ? [] : entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name).replaceAll("\\", "/")]));
const all = files("extension"), code = all.filter((file) => /\.(js|html|css)$/.test(file)), text = Object.fromEntries(code.map((file) => [file, readFileSync(file, "utf8")]));

test("no test tools are in the package", () => {
  for (const [file, inside] of Object.entries(text)) assert.doesNotMatch(inside, /globalThis\.(tests|outcome|quiet|pretend)|recording|breakEngine|on purpose|for the tests/i, file);
});
test("nothing in it reaches for the network", () => {
  for (const [file, inside] of Object.entries(text)) if (file.endsWith(".js")) assert.doesNotMatch(inside, /XMLHttpRequest|WebSocket|sendBeacon|EventSource|importScripts|\beval\(|new Function/, file);
  assert.match(JSON.parse(readFileSync("extension/manifest.json")).content_security_policy.extension_pages, /connect-src 'self'/);
});
test("every script and page is used by another", () => {
  const manifest = readFileSync("extension/manifest.json", "utf8"), everything = manifest + Object.values(text).join("\n");
  for (const file of code) assert.ok(everything.includes(file.split("/").at(-1)), `${file} is left over`);
});
test("every permission is used", () => {
  const { permissions } = JSON.parse(readFileSync("extension/manifest.json")), js = Object.values(text).join("\n");
  for (const name of permissions) assert.ok(name === "activeTab" || js.includes(`chrome.${name}.`), name);
});
test("only web pages can be asked for, and one site at a time", () => {
  assert.deepEqual(JSON.parse(readFileSync("extension/manifest.json")).optional_host_permissions, ["http://*/*", "https://*/*"]);
  assert.match(text["extension/pages/allow.js"], /request\(\{ origins: \[`\$\{site\}\/\*`\] \}\)/);
});
test("the sound part and the page part can be lifted into another extension", () => {
  // All they ask of Chrome. Icon, tabs, storage and permissions are background.js's business alone.
  for (const [file, inside] of Object.entries(text)) if (/^extension\/(sound|page)\//.test(file)) for (const [, name] of inside.matchAll(/\bchrome\??\.(\w+)/g)) assert.ok(["runtime", "dom"].includes(name), `${file} uses chrome.${name}`);
});
test("the licences of what is built in come with it", () => {
  assert.match(readFileSync("extension/licences/ONNX-Runtime-ThirdPartyNotices.txt", "utf8"), /protobuf/i);
  assert.match(readFileSync("THIRD_PARTY.md", "utf8"), /Copyright \(C\) 2026[\s\S]*GPL-3\.0/);
});
