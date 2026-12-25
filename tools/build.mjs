// Puts the engine next to the extension's own files, checks nothing is missing, and packs a release.
// node tools/build.mjs         makes extension/ ready to load
// node tools/build.mjs --zip   also writes dist/halal-music-remover-<version>.zip
//
// The only thing it fetches is ONNX Runtime Web, one fixed version, checked against its fingerprint.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateRawSync, gunzipSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url)), vendor = join(root, "extension/vendor");
const ENGINE = {
  url: "https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.1.tgz",
  sha512: "5GeH+bWQ+HxM10z7erGlsWqryrwMbSvm/1tkIsKTT48g0fI19VXVVC435t4t7VsPdSQeS7NmuZPXrQ73k82URw==",
  files: ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"],
};
if (!ENGINE.files.every((file) => existsSync(join(vendor, file)))) {
  console.log("fetching ONNX Runtime Web 1.31.1 from npm");
  const packed = Buffer.from(await (await fetch(ENGINE.url)).arrayBuffer());
  if (createHash("sha512").update(packed).digest("base64") !== ENGINE.sha512) throw new Error("ONNX Runtime Web is not the file we expect. Nothing was unpacked.");
  const tar = gunzipSync(packed);
  mkdirSync(vendor, { recursive: true });
  for (let at = 0; at < tar.length && tar[at]; ) {
    const text = (from, length) => tar.toString("utf8", at + from, at + from + length).split("\0")[0];
    const size = parseInt(text(124, 12), 8), file = ENGINE.files.find((name) => text(0, 100) === `package/dist/${name}`);
    if (file) writeFileSync(join(vendor, file), tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

const manifest = JSON.parse(readFileSync(join(root, "extension/manifest.json")));
for (const file of [...Object.values(manifest.icons), ...ENGINE.files.map((name) => `vendor/${name}`), "models/voices.onnx", "models/speech.onnx", "models/speech-light.onnx", "models/voice-or-not.onnx", "sound/offscreen.html", "pages/welcome.html", "licences/ONNX-Runtime-ThirdPartyNotices.txt"]) if (!existsSync(join(root, "extension", file))) throw new Error(`missing: extension/${file}`);
console.log(`extension/ is ready (version ${manifest.version})`);

if (process.argv.includes("--zip")) {
  const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));
  const parts = [], index = [];
  let at = 0;
  const add = (name, data) => {
    const packed = deflateRawSync(data, { level: 9 }), label = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x800, 6); head.writeUInt16LE(8, 8); head.writeUInt32LE(0x21, 10);
    head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(label.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(at, 42);
    parts.push(head, label, packed); index.push(entry, label); at += 30 + label.length + packed.length;
  };
  const list = files(join(root, "extension")).sort();
  for (const file of list) add("halal-music-remover/" + relative(join(root, "extension"), file).replaceAll("\\", "/"), readFileSync(file));
  for (const file of ["LICENSE", "THIRD_PARTY.md"]) { list.push(file); add("halal-music-remover/" + file, readFileSync(join(root, file))); }
  const tail = Buffer.concat(index), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(tail.length, 12); end.writeUInt32LE(at, 16);
  mkdirSync(join(root, "dist"), { recursive: true });
  const zip = join(root, `dist/halal-music-remover-${manifest.version}.zip`);
  rmSync(zip, { force: true });
  writeFileSync(zip, Buffer.concat([...parts, tail, end]));
  console.log(`${relative(root, zip)}: ${(statSync(zip).size / 1e6).toFixed(1)} MB`);
}
