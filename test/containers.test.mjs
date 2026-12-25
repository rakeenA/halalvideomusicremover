import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { reader } from "../extension/sound/containers.js";

for (const [kind, type] of [["webm", 'audio/webm; codecs="opus"'], ["mp4", 'audio/mp4; codecs="mp4a.40.2"']]) {
  const file = new URL(`browser/media/ahead-audio.${kind}`, import.meta.url);
  const skip = existsSync(file) ? false : "make the test media first: node test/browser/make-media.mjs";
  for (const size of [1e9, 7000, 333]) {
    test(`${kind} in chunks of ${size}: every piece once, in time`, { skip }, () => {
      const bytes = new Uint8Array(readFileSync(file)), stream = reader(type), pieces = [];
      for (let at = 0; at < bytes.length; at += size) pieces.push(...stream.push(bytes.slice(at, at + size)));
      assert.ok(pieces.length >= 15, `${pieces.length} pieces`);
      assert.ok(pieces.every((piece) => piece.header.length > 50 && piece.data.length > 500));
      pieces.forEach((piece, i) => assert.ok(Math.abs(piece.time - i) < 0.35, `piece ${i} at ${piece.time}`));
      assert.ok(!stream.locked);
    });
  }
}
