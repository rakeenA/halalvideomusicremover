// Puts the engine next to the extension's own files, checks nothing is missing, and packs a release.
// npm run build            makes extension/ ready to load
// npm run build -- --zip   also writes dist/halal-music-remover-<version>.zip
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1");
const from = join(root, "node_modules/onnxruntime-web/dist"), to = join(root, "extension/vendor");
mkdirSync(to, { recursive: true });
for (const file of ["ort.wasm.min.mjs", "ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"]) copyFileSync(join(from, file), join(to, file));

const manifest = JSON.parse(readFileSync(join(root, "extension/manifest.json")));
if (manifest.version !== JSON.parse(readFileSync(join(root, "package.json"))).version) throw new Error("manifest.json and package.json give different versions");
for (const file of [...Object.values(manifest.icons), "models/voices.onnx", "models/speech.onnx", "sound/offscreen.html"]) if (!existsSync(join(root, "extension", file))) throw new Error(`missing: extension/${file}`);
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
