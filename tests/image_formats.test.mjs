import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ImageFormats } from "../src/core/image_formats.js";

function bytesFrom(prefix, totalLength = 16) {
  const buf = new Uint8Array(totalLength);
  for (let i = 0; i < prefix.length; i++) {
    buf[i] = typeof prefix[i] === "string" ? prefix[i].charCodeAt(0) : prefix[i];
  }
  return buf;
}

describe("ImageFormats.detect", () => {
  it("detects JPEG magic bytes", () => {
    const res = ImageFormats.detect(bytesFrom([0xff, 0xd8, 0xff, 0xe0]));
    assert.deepEqual(res, { extension: "jpg", mime: "image/jpeg" });
  });

  it("detects PNG magic bytes", () => {
    const res = ImageFormats.detect(bytesFrom([0x89, "P", "N", "G", 0x0d, 0x0a, 0x1a, 0x0a]));
    assert.deepEqual(res, { extension: "png", mime: "image/png" });
  });

  it("detects GIF magic bytes", () => {
    const res = ImageFormats.detect(bytesFrom(["G", "I", "F", "8", "9", "a"]));
    assert.deepEqual(res, { extension: "gif", mime: "image/gif" });
  });

  it("detects WebP magic bytes", () => {
    const res = ImageFormats.detect(
      bytesFrom(["R", "I", "F", "F", 0x24, 0x00, 0x00, 0x00, "W", "E", "B", "P"])
    );
    assert.deepEqual(res, { extension: "webp", mime: "image/webp" });
  });

  it("detects BMP magic bytes", () => {
    const res = ImageFormats.detect(bytesFrom(["B", "M", 0x36, 0x00, 0x00, 0x00, 0, 0, 0, 0]));
    assert.deepEqual(res, { extension: "bmp", mime: "image/bmp" });
  });

  it("detects AVIF magic bytes (avif and avis brands)", () => {
    const avif = ImageFormats.detect(
      bytesFrom([0, 0, 0, 0x1c, "f", "t", "y", "p", "a", "v", "i", "f"])
    );
    assert.deepEqual(avif, { extension: "avif", mime: "image/avif" });

    const avis = ImageFormats.detect(
      bytesFrom([0, 0, 0, 0x1c, "f", "t", "y", "p", "a", "v", "i", "s"])
    );
    assert.deepEqual(avis, { extension: "avif", mime: "image/avif" });
  });

  it("detects HEIC magic bytes (heic, mif1, etc.)", () => {
    for (const brand of ["heic", "heix", "mif1", "msf1"]) {
      const res = ImageFormats.detect(
        bytesFrom([0, 0, 0, 0x18, "f", "t", "y", "p", ...brand.split("")])
      );
      assert.deepEqual(res, { extension: "heic", mime: "image/heic" }, `brand=${brand}`);
    }
  });

  it("returns null for short buffers, unknown headers, or non-image ftyp brands", () => {
    assert.equal(ImageFormats.detect(new Uint8Array([0xff, 0xd8, 0xff])), null);
    assert.equal(ImageFormats.detect(bytesFrom(["H", "E", "L", "L", "O"])), null);
    assert.equal(
      ImageFormats.detect(bytesFrom([0, 0, 0, 0x18, "f", "t", "y", "p", "m", "p", "4", "2"])),
      null
    );
  });
});
