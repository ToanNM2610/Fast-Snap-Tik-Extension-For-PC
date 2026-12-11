export const Platform = Object.freeze({
  TIKTOK: "TikTok",
  DOUYIN: "Douyin",
});

/**
 * Only valid ASCII URL characters so the match stops at attached CJK share text,
 * whitespace, brackets, or quotes.
 */
const URL_REGEX = /https?:\/\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]+/gi;
const SEARCH_UNICODE_TAIL_REGEX = /^[^\s)\]"']+\?[^\s)\]"']+/;
const VIDEO_ID_REGEX = /\/(?:video|photo|note|v)\/(\d+)/;
const MODAL_ID_REGEX = /[?&]modal_id=(\d+)/;
const TRAILING_JUNK_REGEX = /[.,;!)\]"':]+$/;

function findUrl(text, accept) {
  if (typeof text !== "string" || !text) return null;
  URL_REGEX.lastIndex = 0;
  let match;
  while ((match = URL_REGEX.exec(text)) !== null) {
    let raw = match[0];
    // Preserve decoded non-ASCII keywords in Douyin search URLs (e.g. /jingxuan/search/中文?modal_id=...)
    if (/\/search\//i.test(raw) && !raw.includes("?")) {
      const tail = SEARCH_UNICODE_TAIL_REGEX.exec(text.slice(URL_REGEX.lastIndex));
      if (tail) {
        raw += tail[0];
        URL_REGEX.lastIndex += tail[0].length;
      }
    }
    const cleaned = LinkParser.cleanUrl(raw);
    if (accept(cleaned)) return cleaned;
  }
  return null;
}

export const LinkParser = Object.freeze({
  findSupportedUrl(text) {
    return findUrl(text, (url) => LinkParser.platformOf(url) !== null);
  },

  findTikTokUrl(text) {
    return findUrl(text, (url) => LinkParser.isTikTokUrl(url));
  },

  findDouyinUrl(text) {
    return findUrl(text, (url) => LinkParser.isDouyinUrl(url));
  },

  /**
   * Removes trailing share-text artifacts glued onto a link (such as Douyin's ":6pm").
   * TikTok/Douyin paths never contain ':', so the URL is cut at the first ':' inside
   * its path while keeping the query string untouched.
   */
  cleanUrl(raw) {
    if (typeof raw !== "string") return "";
    const schemeIdx = raw.indexOf("://");
    const pathStart = schemeIdx >= 0 ? raw.indexOf("/", schemeIdx + 3) : -1;
    let url = raw;
    if (pathStart >= 0) {
      const qIdx = raw.indexOf("?", pathStart);
      const hIdx = raw.indexOf("#", pathStart);
      let queryStart = raw.length;
      if (qIdx >= 0 && qIdx < queryStart) queryStart = qIdx;
      if (hIdx >= 0 && hIdx < queryStart) queryStart = hIdx;

      const colon = raw.indexOf(":", pathStart);
      if (colon >= 0 && colon < queryStart) {
        url = raw.slice(0, colon);
      }
    }
    return url.replace(TRAILING_JUNK_REGEX, "");
  },

  /**
   * Accepts only official TikTok/Douyin domains and their subdomains, never look-alike hosts.
   */
  platformOf(url) {
    if (typeof url !== "string" || !url) return null;
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
      return Platform.TIKTOK;
    }
    if (
      host === "douyin.com" ||
      host.endsWith(".douyin.com") ||
      host === "iesdouyin.com" ||
      host.endsWith(".iesdouyin.com")
    ) {
      return Platform.DOUYIN;
    }
    return null;
  },

  isTikTokUrl(url) {
    return LinkParser.platformOf(url) === Platform.TIKTOK;
  },

  isDouyinUrl(url) {
    return LinkParser.platformOf(url) === Platform.DOUYIN;
  },

  /** Extracts the numeric ID from /video/ID, /photo/ID, /note/ID, /v/ID, or ?modal_id=ID. */
  videoId(url) {
    if (typeof url !== "string" || !url) return null;
    const pathMatch = VIDEO_ID_REGEX.exec(url);
    if (pathMatch) return pathMatch[1];
    const modalMatch = MODAL_ID_REGEX.exec(url);
    return modalMatch ? modalMatch[1] : null;
  },
});
