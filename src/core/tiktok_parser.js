import { TIKTOK_REFERER } from "./constants.js";
import { ExtractorError } from "./error_info.js";

const DETAIL_KEYS = ["webapp.video-detail", "webapp.reflow.video.detail"];
const TITLE_OPEN_REGEX = /<title\b[^>]*>/i;
const TITLE_CLOSE_REGEX = /<\/title>/i;

function isPlainObject(val) {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

function httpsOf(url) {
  return url.startsWith("http://") ? "https://" + url.slice("http://".length) : url;
}

function strOf(obj, name) {
  if (!isPlainObject(obj)) return null;
  const val = obj[name];
  if (val === null || val === undefined || typeof val === "object" || typeof val === "boolean") {
    return null;
  }
  const text = String(val);
  return text.trim() ? text : null;
}

function optInt(obj, name, fallback = 0) {
  if (!isPlainObject(obj)) return fallback;
  const val = obj[name];
  if (val === null || val === undefined || typeof val === "boolean") return fallback;
  const num = Number(val);
  return Number.isFinite(num) ? Math.trunc(num) : fallback;
}

function toUrlList(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const item of arr) {
    if (typeof item === "string" && item.startsWith("http")) {
      out.push(item);
    }
  }
  return out;
}

function urlValue(obj, name) {
  if (!isPlainObject(obj)) return null;
  const val = obj[name];
  if (typeof val === "string") {
    return val.startsWith("http") ? val : null;
  }
  if (isPlainObject(val)) {
    const urls = toUrlList(val.UrlList);
    return urls.length > 0 ? urls[0] : null;
  }
  return null;
}

function isHevcCodec(codec) {
  if (typeof codec !== "string") return false;
  const lower = codec.toLowerCase();
  return lower.includes("bytevc1") || lower.includes("265") || lower.includes("hevc");
}

function keyNames(obj) {
  if (!isPlainObject(obj)) return "(empty)";
  const names = Object.keys(obj);
  if (names.length === 0) return "(empty)";
  const shown = names
    .slice(0, 10)
    .map((n) => n.slice(0, 40))
    .join(", ");
  return names.length > 10 ? `${shown}, … (+${names.length - 10})` : shown;
}

function missingDetailMessage(root, scope, pageUrl) {
  const where = scope !== null ? "in __DEFAULT_SCOPE__" : "at the data root";
  const page = typeof pageUrl === "string" && pageUrl ? `; page: ${pageUrl.slice(0, 90)}` : "";
  return `missing video-detail; keys ${where}: ${keyNames(scope !== null ? scope : root)}${page}`;
}

function readImages(item) {
  const imagePost = isPlainObject(item.imagePost) ? item.imagePost : null;
  const rawList = imagePost && Array.isArray(imagePost.images) ? imagePost.images : null;
  if (!rawList) return [];

  const out = [];
  const seen = new Set();
  for (const entry of rawList) {
    if (!isPlainObject(entry)) continue;
    const imageUrl = isPlainObject(entry.imageURL) ? entry.imageURL : null;
    const urls = toUrlList(imageUrl?.urlList).map(httpsOf);
    if (urls.length === 0 || seen.has(urls[0])) continue;
    seen.add(urls[0]);
    out.push({
      urls,
      width: optInt(entry, "imageWidth", 0),
      height: optInt(entry, "imageHeight", 0),
      clipUrls: [],
      isLive: false,
    });
  }
  return out;
}

function readFormats(video) {
  const out = [];
  if (Array.isArray(video.bitrateInfo)) {
    for (const entry of video.bitrateInfo) {
      if (!isPlainObject(entry)) continue;
      const play = isPlainObject(entry.PlayAddr) ? entry.PlayAddr : null;
      if (!play) continue;
      const urls = toUrlList(play.UrlList);
      if (urls.length === 0) continue;
      const width = optInt(play, "Width", 0);
      const height = optInt(play, "Height", 0);
      const codec = strOf(entry, "CodecType");
      const dataSize = optInt(play, "DataSize", 0);
      out.push({
        urls,
        width,
        height,
        codec,
        bitrate: optInt(entry, "Bitrate", 0),
        sizeBytes: dataSize > 0 ? dataSize : null,
        shortSide: Math.min(width, height),
        isHevc: isHevcCodec(codec),
      });
    }
  }

  if (out.length === 0) {
    const playUrl = urlValue(video, "playAddr");
    if (playUrl !== null) {
      const width = optInt(video, "width", 0);
      const height = optInt(video, "height", 0);
      out.push({
        urls: [playUrl],
        width,
        height,
        codec: null,
        bitrate: optInt(video, "bitrate", 0),
        sizeBytes: null,
        shortSide: Math.min(width, height),
        isHevc: false,
      });
    }
  }
  return out;
}

function resolveArgs(pageUrlOrHeaders, maybePageUrl) {
  if (isPlainObject(pageUrlOrHeaders)) {
    return {
      requestHeaders: pageUrlOrHeaders,
      pageUrl: typeof maybePageUrl === "string" ? maybePageUrl : null,
    };
  }
  return {
    requestHeaders: { Referer: TIKTOK_REFERER },
    pageUrl: typeof pageUrlOrHeaders === "string" ? pageUrlOrHeaders : null,
  };
}

export const TikTokPageParser = Object.freeze({
  parseHtml(html, expectedId = "", pageUrl = null, maybePageUrl = null) {
    const text = typeof html === "string" ? html : "";
    const json = TikTokPageParser.extractRehydrationJson(text);
    if (json === null) {
      if (TikTokPageParser.looksBlocked(text)) {
        throw ExtractorError.blocked(
          `verification page, title: ${TikTokPageParser.pageTitle(text)}`,
          "TikTok"
        );
      }
      throw ExtractorError.parse(
        `no embedded data; page ${text.length} characters, title: ${TikTokPageParser.pageTitle(text)}`,
        "TikTok"
      );
    }
    return TikTokPageParser.parseJson(json, expectedId, pageUrl, maybePageUrl);
  },

  parseJson(jsonText, expectedId = "", pageUrlOrHeaders = null, maybePageUrl = null) {
    const { requestHeaders, pageUrl } = resolveArgs(pageUrlOrHeaders, maybePageUrl);

    let root;
    if (isPlainObject(jsonText)) {
      root = jsonText;
    } else if (typeof jsonText === "string") {
      try {
        root = JSON.parse(jsonText);
      } catch {
        throw ExtractorError.parse("invalid JSON", "TikTok");
      }
    } else {
      throw ExtractorError.parse("invalid JSON", "TikTok");
    }

    if (!isPlainObject(root)) {
      throw ExtractorError.parse("invalid JSON", "TikTok");
    }

    const scope = isPlainObject(root.__DEFAULT_SCOPE__) ? root.__DEFAULT_SCOPE__ : null;
    let detail = null;
    if (scope !== null) {
      for (const key of DETAIL_KEYS) {
        if (isPlainObject(scope[key])) {
          detail = scope[key];
          break;
        }
      }
    } else if (isPlainObject(root.itemInfo) && isPlainObject(root.itemInfo.itemStruct)) {
      // Direct /api/item/detail JSON payload captured from page XHR/fetch.
      detail = root;
    }

    if (detail === null) {
      throw ExtractorError.parse(missingDetailMessage(root, scope, pageUrl), "TikTok");
    }

    const itemInfo = isPlainObject(detail.itemInfo) ? detail.itemInfo : null;
    const item =
      (itemInfo && isPlainObject(itemInfo.itemStruct) ? itemInfo.itemStruct : null) ??
      (isPlainObject(detail.itemStruct) ? detail.itemStruct : null);

    if (item === null) {
      if (optInt(detail, "statusCode", 0) !== 0) {
        throw ExtractorError.unavailable();
      }
      throw ExtractorError.parse(
        `missing itemStruct; keys in the video section: ${keyNames(detail)}`,
        "TikTok"
      );
    }

    const images = readImages(item);
    const video = isPlainObject(item.video) ? item.video : null;
    const formats = video !== null ? readFormats(video) : [];
    if (images.length === 0 && formats.length === 0) {
      throw ExtractorError.noMedia();
    }

    const author = isPlainObject(item.author) ? item.author : null;
    const authorName = strOf(author, "uniqueId") || strOf(author, "nickname") || "unknown";
    const music = isPlainObject(item.music) ? item.music : null;
    const posterUrl =
      strOf(video, "originCover") ||
      strOf(video, "cover") ||
      strOf(video, "dynamicCover") ||
      (images.length > 0 ? images[0].urls[0] : null);

    return {
      id: strOf(item, "id") || expectedId || "",
      title: strOf(item, "desc") || `@${authorName}`,
      author: authorName,
      durationSec: video !== null ? optInt(video, "duration", 0) : 0,
      posterUrl,
      videoFormats: formats,
      audioUrl: strOf(music, "playUrl"),
      requestHeaders,
      images,
      isPhotoPost: images.length > 0,
      liveCount: 0,
    };
  },

  extractRehydrationJson(html) {
    if (typeof html !== "string") return null;
    const marker = html.indexOf("__UNIVERSAL_DATA_FOR_REHYDRATION__");
    if (marker < 0) return null;
    const start = html.indexOf(">", marker);
    if (start < 0) return null;
    const end = html.indexOf("</script>", start);
    if (end < 0) return null;
    const content = html.slice(start + 1, end).trim();
    return content.length > 0 ? content : null;
  },

  looksBlocked(html) {
    if (typeof html !== "string") return false;
    const lower = html.toLowerCase();
    return (
      lower.includes("captcha") ||
      html.includes("tiktok-verify-page") ||
      html.includes("verify-ele") ||
      lower.includes("please wait")
    );
  },

  pageTitle(html) {
    if (typeof html !== "string") return "(none)";
    const openMatch = TITLE_OPEN_REGEX.exec(html);
    if (!openMatch) return "(none)";
    const contentStart = openMatch.index + openMatch[0].length;
    const rest = html.slice(contentStart);
    const closeMatch = TITLE_CLOSE_REGEX.exec(rest);
    if (!closeMatch) return "(none)";
    const title = rest.slice(0, closeMatch.index).trim().slice(0, 60);
    return title || "(empty)";
  },
});
