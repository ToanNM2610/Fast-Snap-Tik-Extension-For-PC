const AVIF_BRANDS = new Set(["avif", "avis"]);
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (Array.isArray(input)) return Uint8Array.from(input);
  return null;
}

function ascii(bytes, from, length) {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[from + i]);
  }
  return out;
}

/** Detects image format from leading magic bytes without trusting URL extension or Content-Type. */
export const ImageFormats = Object.freeze({
  detect(bytes) {
    const b = toUint8Array(bytes);
    if (!b || b.length < 12) return null;

    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
      return { extension: "jpg", mime: "image/jpeg" };
    }
    if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") {
      return { extension: "png", mime: "image/png" };
    }
    if (ascii(b, 0, 3) === "GIF") {
      return { extension: "gif", mime: "image/gif" };
    }
    if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
      return { extension: "webp", mime: "image/webp" };
    }
    if (
      ascii(b, 0, 2) === "BM" &&
      b[6] === 0 &&
      b[7] === 0 &&
      b[8] === 0 &&
      b[9] === 0
    ) {
      return { extension: "bmp", mime: "image/bmp" };
    }
    if (ascii(b, 4, 4) === "ftyp") {
      const brand = ascii(b, 8, 4);
      if (AVIF_BRANDS.has(brand)) return { extension: "avif", mime: "image/avif" };
      if (HEIC_BRANDS.has(brand)) return { extension: "heic", mime: "image/heic" };
    }
    return null;
  },
});
