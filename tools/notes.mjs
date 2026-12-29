// Prints the notes of a release: how to install it, what the changelog says about it, and the checksum.
// node tools/notes.mjs <version> <checksum file>
import { readFileSync } from "node:fs";
const [version, sums] = process.argv.slice(2);
const log = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
const part = log.split(/^## /m).find((one) => one.startsWith(`${version} `));
if (!part) throw new Error(`the changelog says nothing about ${version}`);
const zip = `live-music-remover-${version}.zip`;
console.log(`**Install:** download \`${zip}\` below and unzip it. In Chrome, open \`chrome://extensions\`, switch on Developer mode, click **Load unpacked** and pick the \`live-music-remover\` folder. Needs Chrome 116 or newer on a computer.

${part.split("\n").slice(1).join("\n").trim()}

**Checksum (SHA-256)**
\`\`\`
${readFileSync(sums, "utf8").trim()}
\`\`\``);
