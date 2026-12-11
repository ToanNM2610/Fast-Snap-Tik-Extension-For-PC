import { DOUYIN_REFERER } from "./constants.js";
import { ExtractorError } from "./error_info.js";
import { LinkParser } from "./link_parser.js";

const MODAL_ID_REGEX = /[?&]modal_id=(\d+)/;
const ID_KEYS = ["aweme_id", "awemeId"];
const MAX_DEPTH = 14;
const MAX_VISITED = 60000;
const STATIC_EXTENSIONS = [
  ".js",
  ".css",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".svg",
  ".json",
  ".woff",
  ".woff2",
  ".ico",
];

function isPlainObject(val) {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

function firstObj(obj, ...keys) {
  if (!isPlainObject(obj)) return null;
  for (const key of keys) {
    if (isPlainObject(obj[key])) return obj[key];
  }
  return null;
}

function firstStr(obj, ...keys) {
  if (!isPlainObject(obj)) return null;
  for (const key of keys) {
    const val = obj[key];
    if (val === null || val === undefined || typeof val === "object" || typeof val === "boolean") {
      continue;
    }
    const text = String(val);
    if (text.trim()) return text;
  }
  return null;
}

function firstInt(obj, ...keys) {
  if (!isPlainObject(obj)) return null;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const val = obj[key];
    if (val === null || val === undefined || typeof val === "boolean" || typeof val === "object") {
      continue;
    }
    const num = Number(val);
    if (Number.isFinite(num)) return Math.trunc(num);
  }
  return null;
}

function parseJsonOrObj(jsonOrObj) {
  if (jsonOrObj === null || jsonOrObj === undefined) return null;
  if (typeof jsonOrObj === "string") {
    if (!jsonOrObj.trim()) return null;
    try {
      return JSON.parse(jsonOrObj);
    } catch {
      return null;
    }
  }
  if (typeof jsonOrObj === "object") return jsonOrObj;
  return null;
}

export const DouyinUrls = Object.freeze({
  /**
   * Turns ?modal_id=ID links into canonical /video/ID links; strips query & fragment otherwise.
   */
  canonical(url) {
    if (typeof url !== "string") return "";
    const match = MODAL_ID_REGEX.exec(url);
    if (match) return `https://www.douyin.com/video/${match[1]}`;
    return url.split("#", 1)[0].split("?", 1)[0];
  },

  /**
   * Builds the mobile share URL for a Douyin video/note ID (avoids desktop verification walls).
   */
  mobileShareUrl(url) {
    const canonical = DouyinUrls.canonical(url);
    const vid = LinkParser.videoId(canonical) || LinkParser.videoId(url);
    if (!vid) return canonical;
    const kind = /\/note\//i.test(canonical) || /\/note\//i.test(url || "") ? "note" : "video";
    return `https://www.iesdouyin.com/share/${kind}/${vid}/`;
  },

  /**
   * Normalizes a Douyin media URL: // -> https://, http:// -> https://, /playwm/ -> /play/,
   * and rejects non-HTTP(S) schemes such as blob: or javascript:.
   */
  normalize(raw) {
    if (typeof raw !== "string") return null;
    let url = raw.trim();
    if (!url) return null;
    if (url.startsWith("//")) url = `https:${url}`;
    if (url.startsWith("http://")) url = `https://${url.slice("http://".length)}`;
    if (!url.startsWith("https://")) return null;
    return url.replaceAll("/playwm/", "/play/");
  },
});

const AUDIO_EXTENSIONS = [".mp3", ".m4a", ".aac", ".wav", ".ogg"];
const DASH_VIDEO_ONLY_REGEX = /\/media-video-[a-z0-9]+\//i;

function isDashVideoOnlyUrl(url) {
  return DASH_VIDEO_ONLY_REGEX.test(String(url || ""));
}

function isAudioOnlyUrl(url) {
  const lower = String(url || "").toLowerCase();
  const schemeSep = lower.indexOf("://");
  const afterScheme = schemeSep >= 0 ? lower.slice(schemeSep + 3) : lower;
  const slash = afterScheme.indexOf("/");
  const path = slash >= 0 ? afterScheme.slice(slash + 1).split("?", 1)[0] : "";
  return (
    AUDIO_EXTENSIONS.some((ext) => path.endsWith(ext)) ||
    lower.includes("mime_type=audio") ||
    lower.includes("media_type=audio") ||
    lower.includes("/audio/")
  );
}

export const MediaUrlSniffer = Object.freeze({
  isVideoRequest(url) {
    if (typeof url !== "string") return false;
    const lower = url.toLowerCase();
    if (!lower.startsWith("http")) return false;
    const schemeSep = lower.indexOf("://");
    const afterScheme = schemeSep >= 0 ? lower.slice(schemeSep + 3) : lower;
    const slash = afterScheme.indexOf("/");
    const host = slash >= 0 ? afterScheme.slice(0, slash) : afterScheme;
    const path = slash >= 0 ? afterScheme.slice(slash + 1).split("?", 1)[0] : "";

    if (STATIC_EXTENSIONS.some((ext) => path.endsWith(ext))) return false;
    if (isAudioOnlyUrl(lower)) return false;
    return (
      lower.includes("mime_type=video_mp4") ||
      lower.includes("/video/tos/") ||
      path.endsWith(".mp4") ||
      host.includes("douyinvod.com")
    );
  },
});

function hasImageKeys(obj) {
  return (
    Object.prototype.hasOwnProperty.call(obj, "images") ||
    Object.prototype.hasOwnProperty.call(obj, "image_post_info") ||
    Object.prototype.hasOwnProperty.call(obj, "imagePostInfo")
  );
}

function isAwemeNode(obj) {
  const hasMedia = isPlainObject(obj.video) || hasImageKeys(obj);
  const hasMeta =
    ID_KEYS.some((k) => Object.prototype.hasOwnProperty.call(obj, k)) ||
    Object.prototype.hasOwnProperty.call(obj, "desc");
  return hasMedia && hasMeta;
}

function idOf(node) {
  return firstStr(node, ...ID_KEYS);
}

function collectNodes(root) {
  const out = [];
  let visited = 0;

  function walk(node, depth) {
    if (depth > MAX_DEPTH || visited > MAX_VISITED || node === null || node === undefined) return;
    visited++;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        walk(node[i], depth + 1);
      }
    } else if (typeof node === "object") {
      if (isAwemeNode(node)) out.push(node);
      const values = Object.values(node);
      for (let i = 0; i < values.length; i++) {
        walk(values[i], depth + 1);
      }
    }
  }

  walk(root, 0);
  return out;
}

function hasNonEmptyArray(root, key) {
  let visited = 0;

  function walk(node, depth) {
    if (depth > MAX_DEPTH || visited > MAX_VISITED || node === null || node === undefined) {
      return false;
    }
    visited++;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (walk(node[i], depth + 1)) return true;
      }
    } else if (typeof node === "object") {
      if (Array.isArray(node[key]) && node[key].length > 0) return true;
      const values = Object.values(node);
      for (let i = 0; i < values.length; i++) {
        if (walk(values[i], depth + 1)) return true;
      }
    }
    return false;
  }

  return walk(root, 0);
}

/**
 * Only reads play/display URL keys — never touches download_addr, download_url_list,
 * owner_watermark_image, or user_watermark_image.
 */
function urlsOf(value) {
  const urls = [];
  const seen = new Set();

  function add(val) {
    if (typeof val === "string") {
      const norm = DouyinUrls.normalize(val);
      if (norm !== null && !seen.has(norm)) {
        seen.add(norm);
        urls.push(norm);
      }
    } else if (Array.isArray(val)) {
      for (const item of val) add(item);
    } else if (isPlainObject(val)) {
      for (const key of ["url_list", "urlList", "src", "url", "play_url", "playUrl"]) {
        if (Object.prototype.hasOwnProperty.call(val, key)) {
          add(val[key]);
        }
      }
    }
  }

  add(value);
  return urls;
}

function readFormats(video) {
  const out = [];
  const seen = new Set();

  function add(addr, width, height, bitrate, h265, sizeBytes) {
    const urls = urlsOf(addr).filter((u) => !isAudioOnlyUrl(u));
    if (urls.length === 0 || seen.has(urls[0])) return;
    seen.add(urls[0]);
    const codec = h265 ? "bytevc1" : "h264";
    out.push({
      urls,
      width,
      height,
      codec,
      bitrate,
      sizeBytes,
      shortSide: Math.min(width, height),
      isHevc: h265,
    });
  }

  let rates = null;
  for (const key of ["bit_rate", "bitRateList", "bitRate"]) {
    if (Array.isArray(video[key])) {
      rates = video[key];
      break;
    }
  }

  if (rates !== null) {
    for (const entry of rates) {
      if (!isPlainObject(entry)) continue;
      const addr = entry.play_addr !== undefined ? entry.play_addr : entry.playAddr;
      const addrObj = isPlainObject(addr) ? addr : null;
      const sizeRaw = firstInt(addrObj, "data_size", "dataSize");
      add(
        addr,
        firstInt(entry, "width") ?? firstInt(addrObj, "width") ?? 0,
        firstInt(entry, "height") ?? firstInt(addrObj, "height") ?? 0,
        firstInt(entry, "bit_rate", "bitRate") ?? 0,
        (firstInt(entry, "is_h265", "isH265") ?? 0) !== 0,
        sizeRaw !== null && sizeRaw > 0 ? sizeRaw : null
      );
    }
  }

  for (const key of ["play_addr", "playAddr", "play_addr_h264", "playAddrH264", "play_addr_265", "playAddr265"]) {
    const addr = video[key];
    if (addr === null || addr === undefined) continue;
    const addrObj = isPlainObject(addr) ? addr : null;
    const sizeRaw = firstInt(addrObj, "data_size", "dataSize");
    add(
      addr,
      firstInt(addrObj, "width") ?? firstInt(video, "width") ?? 0,
      firstInt(addrObj, "height") ?? firstInt(video, "height") ?? 0,
      firstInt(video, "bit_rate", "bitRate") ?? 0,
      key.includes("265"),
      sizeRaw !== null && sizeRaw > 0 ? sizeRaw : null
    );
  }

  const muxed = out.filter((f) => !f.urls.every(isDashVideoOnlyUrl));
  return muxed.length > 0 ? muxed : out;
}

function clipUrlsOf(entry) {
  const video = firstObj(entry, "video", "live_photo", "livePhoto", "video_info", "videoInfo");
  if (video === null) return [];
  const formats = readFormats(video);
  if (formats.length > 0) {
    let best = formats[0];
    for (let i = 1; i < formats.length; i++) {
      const f = formats[i];
      if (f.shortSide > best.shortSide || (f.shortSide === best.shortSide && f.bitrate > best.bitrate)) {
        best = f;
      }
    }
    return best.urls;
  }
  return urlsOf(video);
}

function readImages(node) {
  const out = [];
  const seen = new Set();

  function add(entry) {
    if (!isPlainObject(entry)) return;
    const source = firstObj(entry, "display_image", "displayImage") || entry;
    const urls = urlsOf(source);
    if (urls.length === 0 || seen.has(urls[0])) return;
    seen.add(urls[0]);
    const clipUrls = clipUrlsOf(entry);
    out.push({
      urls,
      width: firstInt(source, "width") ?? 0,
      height: firstInt(source, "height") ?? 0,
      clipUrls,
      isLive: clipUrls.length > 0,
    });
  }

  const imagePost = firstObj(node, "image_post_info", "imagePostInfo");
  if (imagePost && Array.isArray(imagePost.images)) {
    for (const item of imagePost.images) add(item);
  }
  if (Array.isArray(node.images)) {
    for (const item of node.images) add(item);
  }

  return out;
}

export const DouyinPageParser = Object.freeze({
  parse(jsonOrObj, expectedId = null, requestHeaders = { Referer: DOUYIN_REFERER }) {
    const root = parseJsonOrObj(jsonOrObj);
    if (root === null) return null;

    const nodes = collectNodes(root);
    if (nodes.length === 0) {
      if (hasNonEmptyArray(root, "filter_list")) {
        throw ExtractorError.unavailable();
      }
      return null;
    }

    const node =
      (expectedId ? nodes.find((n) => idOf(n) === expectedId) : null) || nodes[0];
    const video = isPlainObject(node.video) ? node.video : null;
    const formats = video !== null ? readFormats(video) : [];
    const images = readImages(node);

    if (formats.length === 0 && images.length === 0) {
      if (hasImageKeys(node)) {
        throw ExtractorError.noMedia();
      }
      return null;
    }

    const author = firstObj(node, "author", "authorInfo", "author_info");
    const authorName =
      firstStr(author, "nickname", "unique_id", "uniqueId", "short_id") || "douyin";
    const durationRaw = firstInt(video, "duration") ?? firstInt(node, "duration") ?? 0;
    const durationSec =
      durationRaw >= 1000 ? Math.floor(durationRaw / 1000) : Math.trunc(durationRaw);

    let cover = null;
    if (video !== null) {
      for (const key of ["cover", "origin_cover", "originCover", "coverUrlList", "cover_url_list"]) {
        if (video[key] !== null && video[key] !== undefined) {
          cover = video[key];
          break;
        }
      }
    }

    const music = firstObj(node, "music");
    const musicPlay =
      music !== null
        ? music.play_url !== undefined
          ? music.play_url
          : music.playUrl
        : null;
    const audioUrls = urlsOf(musicPlay);
    const coverUrls = urlsOf(cover);
    const posterUrl =
      coverUrls.length > 0 ? coverUrls[0] : images.length > 0 ? images[0].urls[0] : null;

    return {
      id: idOf(node) || expectedId || "unknown",
      title: firstStr(node, "desc", "caption") || "Douyin",
      author: authorName,
      durationSec,
      posterUrl,
      videoFormats: formats,
      audioUrl: audioUrls.length > 0 ? audioUrls[0] : null,
      requestHeaders,
      images,
      isPhotoPost: images.length > 0,
      liveCount: images.filter((img) => img.isLive).length,
    };
  },

  /**
   * Extracts the balanced JSON object assigned to _ROUTER_DATA inside an HTML document,
   * safely ignoring trailing JS statements in the same <script> tag and braces inside strings.
   */
  extractRouterDataFromHtml(html) {
    if (typeof html !== "string" || !html) return null;
    const marker = "_ROUTER_DATA";
    const idx = html.indexOf(marker);
    if (idx < 0) return null;
    const eq = html.indexOf("=", idx + marker.length);
    if (eq < 0) return null;
    const start = html.indexOf("{", eq);
    if (start < 0) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) {
          return html.slice(start, i + 1);
        }
      }
    }
    return null;
  },

  rootKeys(jsonOrObj) {
    let root;
    if (typeof jsonOrObj === "string") {
      try {
        root = JSON.parse(jsonOrObj);
      } catch {
        return "(invalid JSON)";
      }
    } else if (jsonOrObj !== null && typeof jsonOrObj === "object") {
      root = jsonOrObj;
    } else {
      return "(invalid JSON)";
    }

    if (!isPlainObject(root)) return "(not an object)";
    const names = Object.keys(root);
    if (names.length === 0) return "(empty)";
    const shown = names
      .slice(0, 8)
      .map((n) => n.slice(0, 30))
      .join(", ");
    return names.length > 8 ? `${shown}, … (+${names.length - 8})` : shown;
  },
});

function diagnoseSnapshot(snapshot, sniffed) {
  const source = (name, val) =>
    val === null || val === undefined || val === ""
      ? `${name}: no`
      : `${name}: yes (keys: ${DouyinPageParser.rootKeys(val)})`;
  const intercepted = Array.isArray(snapshot?.interceptedJsons)
    ? snapshot.interceptedJsons.length
    : 0;
  const renderJson = snapshot?.renderJson ?? snapshot?.render ?? null;
  const routerJson = snapshot?.routerJson ?? snapshot?.router ?? null;
  const videos = Array.isArray(snapshot?.videoUrls)
    ? snapshot.videoUrls
    : Array.isArray(snapshot?.videos)
      ? snapshot.videos
      : [];
  const htmlLen = Number(snapshot?.htmlLength ?? snapshot?.len) || 0;
  const title =
    typeof snapshot?.title === "string" && snapshot.title.trim()
      ? snapshot.title.trim()
      : "(none)";
  const url =
    typeof snapshot?.url === "string" && snapshot.url.trim()
      ? snapshot.url.trim().slice(0, 90)
      : "(none)";
  return (
    `Douyin page found no video; intercepted: ${intercepted}; ` +
    `${source("RENDER_DATA", renderJson)}; ${source("_ROUTER_DATA", routerJson)}; ` +
    `<video>: ${videos.length}; network: ${sniffed.length}; ` +
    `page ${htmlLen} characters, title: ${title}; address: ${url}`
  );
}

export const DouyinOutcome = Object.freeze({
  /**
   * Priority: interceptedJsons -> routerJson -> renderJson -> direct <video>/sniffed -> verify -> Parse.
   */
  resolve(snapshot, inputUrl = "", requestHeaders = { Referer: DOUYIN_REFERER }) {
    const expectedId =
      (snapshot?.url ? LinkParser.videoId(snapshot.url) : null) ||
      LinkParser.videoId(inputUrl);

    const intercepted = Array.isArray(snapshot?.interceptedJsons)
      ? snapshot.interceptedJsons
      : [];
    const routerJson = snapshot?.routerJson ?? snapshot?.router ?? null;
    const renderJson = snapshot?.renderJson ?? snapshot?.render ?? null;

    const structuredSources = [...intercepted];
    if (routerJson) structuredSources.push(routerJson);
    if (renderJson) structuredSources.push(renderJson);

    let firstFallback = null;
    let deferredError = null;
    for (const src of structuredSources) {
      if (src === null || src === undefined || src === "") continue;
      try {
        const parsed = DouyinPageParser.parse(src, expectedId, requestHeaders);
        if (parsed !== null) {
          if (!expectedId || parsed.id === expectedId) {
            return parsed;
          }
          if (firstFallback === null) firstFallback = parsed;
        }
      } catch (err) {
        if (err instanceof ExtractorError) {
          if (deferredError === null) deferredError = err;
        } else {
          throw err;
        }
      }
    }

    if (!expectedId && firstFallback !== null) return firstFallback;
    if (deferredError !== null) throw deferredError;

    const rawVideos = Array.isArray(snapshot?.videoUrls)
      ? snapshot.videoUrls
      : Array.isArray(snapshot?.videos)
        ? snapshot.videos
        : [];
    const sniffed = Array.isArray(snapshot?.sniffed) ? snapshot.sniffed : [];
    const direct = [];
    const seen = new Set();
    for (const candidate of [...rawVideos, ...sniffed]) {
      const norm = DouyinUrls.normalize(candidate);
      if (norm !== null && !isAudioOnlyUrl(norm) && !seen.has(norm)) {
        seen.add(norm);
        direct.push(norm);
      }
    }

    if (direct.length > 0) {
      const rawTitle = typeof snapshot?.title === "string" ? snapshot.title : "";
      const cleanedTitle = rawTitle.replace(/\s*-\s*抖音\s*$/, "").trim() || "Video Douyin";
      const vw = Number(snapshot?.videoWidth ?? snapshot?.vw) || 0;
      const vh = Number(snapshot?.videoHeight ?? snapshot?.vh) || 0;
      return {
        id: expectedId || "unknown",
        title: cleanedTitle,
        author: "douyin",
        durationSec: 0,
        posterUrl: null,
        videoFormats: [
          {
            urls: direct,
            width: vw,
            height: vh,
            codec: null,
            bitrate: 0,
            sizeBytes: null,
            shortSide: Math.min(vw, vh),
            isHevc: false,
          },
        ],
        audioUrl: null,
        requestHeaders,
        images: [],
        isPhotoPost: false,
        liveCount: 0,
      };
    }

    if (snapshot?.verify === true) {
      throw ExtractorError.verification("Douyin");
    }
    const httpStatus = Number(snapshot?.httpStatus) || 0;
    if (httpStatus === 403 || httpStatus === 429) {
      throw ExtractorError.blocked(`HTTP ${httpStatus}`, "Douyin");
    }
    throw ExtractorError.parse(diagnoseSnapshot(snapshot, sniffed), "Douyin");
  },
});
