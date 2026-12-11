/**
 * Fast Snap Tik — MV3 Service Worker (ES Module).
 *
 * Manages persisted settings, download history, redacted logs,
 * TikTok/Douyin page extraction (active tab, HTML fetch, or hidden tab fallback),
 * multi-file downloads with live progress, and media data-URL fetching for Share/Copy.
 */
import {
  DEFAULT_SETTINGS,
  DOUYIN_REFERER,
  TIKTOK_REFERER,
} from "../core/constants.js";
import {
  ErrorInfo,
  ErrorKind,
  ExtractorError,
} from "../core/error_info.js";
import { LinkParser, Platform } from "../core/link_parser.js";
import { ExportOptions, MediaKind } from "../core/export_options.js";
import { TikTokPageParser } from "../core/tiktok_parser.js";
import {
  DouyinOutcome,
  DouyinPageParser,
  DouyinUrls,
} from "../core/douyin_parsing.js";
import { ImageFormats } from "../core/image_formats.js";
import { LogLevel, LogRedactor } from "../core/log_redactor.js";

const MAX_HISTORY = 200;
const MAX_LOGS = 500;
const MAX_FETCH_DATA_URL_BYTES = 50 * 1024 * 1024;
const RANGE_CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB chunks with 2 threads balance speed and memory
const RANGE_CONCURRENCY = 2;
const RANGE_MAX_BYTES = 180 * 1024 * 1024;
const RANGE_CHUNK_TIMEOUT_MS = 15000;
const RANGE_CHUNK_RETRIES = 3;
const RANGE_PROGRESS_THROTTLE_MS = 300;
const OFFSCREEN_DOCUMENT_PATH = "src/offscreen/offscreen.html";
const HIDDEN_TAB_TIMEOUT_MS = 12000;
const HIDDEN_TAB_POLL_MS = 600;
const DOWNLOAD_POLL_MS = 350;
const MAX_COMPLETED_JOBS = 40;

/** Active and recently completed download jobs (in-memory for current SW wake cycle). */
const activeJobs = new Map();
const completedJobs = new Map();
let lastCompletedContext = null;
const RECENT_DONE_TTL_MS = 5 * 60 * 1000;
/** Maps chrome.downloads downloadId -> resolver callbacks for active download items. */
const downloadWaiters = new Map();

/** Simple promise chain to avoid concurrent read-modify-write races on chrome.storage.local. */
let storageQueue = Promise.resolve();

function enqueueStorage(task) {
  const next = storageQueue.then(task, task);
  storageQueue = next.catch(() => {});
  return next;
}

function makeId(prefix = "fst") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// Storage: settings, history, logs
// ---------------------------------------------------------------------------

async function getSettings() {
  const data = await chrome.storage.local.get(["settings"]);
  return { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
}

async function saveSettings(patch) {
  return enqueueStorage(async () => {
    const current = await getSettings();
    const next = { ...current };
    if (patch && typeof patch === "object") {
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (Object.prototype.hasOwnProperty.call(patch, key)) {
          next[key] = patch[key];
        }
      }
    }
    await chrome.storage.local.set({ settings: next });
    return next;
  });
}

async function getHistory() {
  const data = await chrome.storage.local.get(["history"]);
  return Array.isArray(data.history) ? data.history : [];
}

async function addHistoryEntry(entry) {
  return enqueueStorage(async () => {
    const list = await getHistory();
    list.unshift(entry);
    if (list.length > MAX_HISTORY) {
      list.length = MAX_HISTORY;
    }
    await chrome.storage.local.set({ history: list });
    return list;
  });
}

async function deleteHistoryEntry(id, clearAll = false) {
  return enqueueStorage(async () => {
    if (clearAll) {
      await chrome.storage.local.set({ history: [] });
      return [];
    }
    const list = await getHistory();
    const filtered = list.filter((item) => item && item.id !== id);
    await chrome.storage.local.set({ history: filtered });
    return filtered;
  });
}

async function getLogs() {
  const data = await chrome.storage.local.get(["logs"]);
  return Array.isArray(data.logs) ? data.logs : [];
}

async function appendLog(level, tag, rawMessage) {
  return enqueueStorage(async () => {
    const settings = await getSettings();
    if (settings.logEnabled === false) return;
    const list = await getLogs();
    const now = Date.now();
    const redacted = LogRedactor.redact(String(rawMessage ?? ""));
    list.unshift({
      id: makeId("log"),
      time: now,
      timeMs: now,
      timestamp: now,
      level: level || LogLevel.INFO,
      tag: String(tag || "SW"),
      message: redacted,
    });
    if (list.length > MAX_LOGS) {
      list.length = MAX_LOGS;
    }
    await chrome.storage.local.set({ logs: list });
  });
}

async function clearLogs() {
  return enqueueStorage(async () => {
    await chrome.storage.local.set({ logs: [] });
    return [];
  });
}

// ---------------------------------------------------------------------------
// Tab Snapshot Collection (runs inside page MAIN world via chrome.scripting)
// ---------------------------------------------------------------------------

/**
 * Executed in the target tab's MAIN world via chrome.scripting.executeScript.
 * Prefers page_bridge.js's window.__FAST_SNAP_TIK_SNAPSHOT__() when installed,
 * with a self-contained inline fallback so it works even on pre-existing tabs.
 */
function collectMainWorldSnapshot() {
  try {
    if (typeof window.__FAST_SNAP_TIK_SNAPSHOT__ === "function") {
      return window.__FAST_SNAP_TIK_SNAPSHOT__();
    }
  } catch (_) {}

  try {
    var readText = function (id) {
      var el = document.getElementById(id);
      return el && el.textContent && el.textContent.trim() ? el.textContent.trim() : null;
    };
    var tiktokJson = readText("__UNIVERSAL_DATA_FOR_REHYDRATION__");
    var rawRender = readText("RENDER_DATA");
    var renderJson = null;
    if (rawRender) {
      try {
        renderJson = decodeURIComponent(rawRender);
      } catch (_) {
        renderJson = rawRender;
      }
    }
    var routerJson = null;
    try {
      if (window._ROUTER_DATA && typeof window._ROUTER_DATA === "object") {
        routerJson = JSON.stringify(window._ROUTER_DATA);
      }
    } catch (_) {}

    var videoUrls = [];
    var videoWidth = 0;
    var videoHeight = 0;
    try {
      var vids = document.querySelectorAll("video");
      for (var i = 0; i < vids.length; i++) {
        if (!videoWidth && vids[i].videoWidth) {
          videoWidth = Number(vids[i].videoWidth) || 0;
          videoHeight = Number(vids[i].videoHeight) || 0;
        }
        var src = vids[i].currentSrc || vids[i].src || "";
        if (src && !/^blob:/i.test(src) && videoUrls.indexOf(src) === -1) {
          videoUrls.push(src);
        }
      }
    } catch (_) {}

    var title = String(document.title || "").slice(0, 160);
    var ready = document.readyState === "complete";
    var captcha = Boolean(
      document.querySelector(
        '#captcha_container, .captcha_verify_container, [class*="captcha_verify"], [id*="captcha"], .secsdk-captcha-drag-wrapper'
      )
    );
    var verify = Boolean(
      ready &&
        (captcha ||
          /verify|captcha|安全验证|验证码/i.test(title) ||
          /\/verify/i.test(location.pathname || ""))
    );
    var htmlLength = document.documentElement
      ? (document.documentElement.innerHTML || "").length
      : 0;

    var sniffed = [];
    try {
      if (typeof performance !== "undefined" && typeof performance.getEntriesByType === "function") {
        var entries = performance.getEntriesByType("resource") || [];
        for (var j = entries.length - 1; j >= 0 && sniffed.length < 30; j--) {
          var rUrl = entries[j] && entries[j].name ? String(entries[j].name) : "";
          if (
            rUrl &&
            /^https?:\/\//i.test(rUrl) &&
            !/\.(?:js|css|png|jpe?g|webp|gif|svg|woff2?|ico|json|mp3|m4a|aac|wav|ogg)(?:[?#]|$)/i.test(rUrl) &&
            !/mime_type=audio|media_type=audio|\/audio\//i.test(rUrl) &&
            (/douyinvod\.com/i.test(rUrl) ||
              /mime_type=video_mp4/i.test(rUrl) ||
              /\/video\/tos\//i.test(rUrl)) &&
            sniffed.indexOf(rUrl) === -1
          ) {
            sniffed.push(rUrl);
          }
        }
      }
    } catch (_) {}

    return {
      url: location.href,
      activePostUrl: null,
      title: title,
      tiktokJson: tiktokJson,
      renderJson: renderJson,
      routerJson: routerJson,
      interceptedJsons: [],
      videoUrls: videoUrls,
      videoWidth: videoWidth,
      videoHeight: videoHeight,
      sniffed: sniffed,
      htmlLength: htmlLength,
      verify: verify,
    };
  } catch (err) {
    return {
      url: location.href,
      activePostUrl: null,
      title: "",
      tiktokJson: null,
      renderJson: null,
      routerJson: null,
      interceptedJsons: [],
      videoUrls: [],
      sniffed: [],
      htmlLength: 0,
      verify: false,
      error: String(err),
    };
  }
}

async function getTabSnapshot(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: collectMainWorldSnapshot,
    });
    if (Array.isArray(results) && results.length > 0 && results[0]?.result) {
      return results[0].result;
    }
  } catch (err) {
    await appendLog(LogLevel.WARN, "Snapshot", `executeScript failed on tab ${tabId}: ${err?.message || err}`);
  }
  return null;
}

async function getActiveTab() {
  let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tabs || tabs.length === 0) {
    tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  }
  return tabs && tabs.length > 0 ? tabs[0] : null;
}

// ---------------------------------------------------------------------------
// Extraction Pipeline (TikTok & Douyin)
// ---------------------------------------------------------------------------

function extractTikTokFromSnapshot(snapshot, targetUrl) {
  if (!snapshot) return null;
  const pageUrl = snapshot.url || targetUrl;
  const expectedId = LinkParser.videoId(targetUrl) || LinkParser.videoId(pageUrl) || null;

  // 1. Check intercepted TikTok API JSONs first (useful on feeds / SPA navigation)
  if (Array.isArray(snapshot.interceptedJsons)) {
    for (const rawJson of snapshot.interceptedJsons) {
      if (!rawJson || typeof rawJson !== "string") continue;
      // Fast pre-check when we know the expected ID on a feed
      if (expectedId && !rawJson.includes(expectedId)) continue;
      try {
        const parsed = parseTikTokApiJson(rawJson, expectedId, pageUrl);
        if (parsed) return parsed;
      } catch (_) {}
    }
  }

  // 2. Embedded __UNIVERSAL_DATA_FOR_REHYDRATION__ JSON
  if (snapshot.tiktokJson) {
    try {
      const info = TikTokPageParser.parseJson(snapshot.tiktokJson, expectedId, pageUrl);
      if (info && (!expectedId || !info.id || info.id === expectedId)) {
        return info;
      }
      // If page is a specific post URL and IDs differ only because expectedId was null, return it.
      if (info && !expectedId) {
        return info;
      }
    } catch (err) {
      // If explicitly Unavailable or Blocked, surface it unless we have another source.
      if (
        err instanceof ExtractorError &&
        (err.kind === ErrorKind.UNAVAILABLE || err.kind === ErrorKind.BLOCKED)
      ) {
        throw err;
      }
    }
  }

  if (snapshot.verify) {
    throw ExtractorError.verification("TikTok");
  }

  return null;
}

/**
 * Attempts to parse an intercepted TikTok XHR/fetch JSON response
 * (e.g., /api/item/detail/ or /api/recommend/item_list/ or /api/post/item_list/)
 * by wrapping itemInfo into the structure TikTokPageParser.parseJson understands.
 */
function parseTikTokApiJson(rawJson, expectedId, pageUrl) {
  let obj;
  try {
    obj = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object") return null;

  // Case A: /api/item/detail/ -> { itemInfo: { itemStruct: {...} }, statusCode: 0 }
  if (obj.itemInfo && obj.itemInfo.itemStruct) {
    const struct = obj.itemInfo.itemStruct;
    if (!expectedId || String(struct.id || "") === expectedId) {
      const wrapped = JSON.stringify({
        __DEFAULT_SCOPE__: {
          "webapp.video-detail": {
            statusCode: obj.statusCode ?? 0,
            itemInfo: { itemStruct: struct },
          },
        },
      });
      return TikTokPageParser.parseJson(wrapped, expectedId || struct.id, pageUrl);
    }
  }

  // Case B: /api/recommend/item_list/ or /api/post/item_list/ -> { itemList: [...] }
  if (Array.isArray(obj.itemList) && expectedId) {
    const match = obj.itemList.find((item) => item && String(item.id || "") === expectedId);
    if (match) {
      const wrapped = JSON.stringify({
        __DEFAULT_SCOPE__: {
          "webapp.video-detail": {
            statusCode: 0,
            itemInfo: { itemStruct: match },
          },
        },
      });
      return TikTokPageParser.parseJson(wrapped, expectedId, pageUrl);
    }
  }

  return null;
}

function extractFromSnapshot(platform, snapshot, targetUrl) {
  if (!snapshot) return null;

  if (platform === Platform.DOUYIN) {
    const canonical = DouyinUrls.canonical(targetUrl);
    const effectiveSnapshot = LinkParser.videoId(canonical)
      ? { ...snapshot, url: canonical }
      : snapshot;
    return DouyinOutcome.resolve(effectiveSnapshot, canonical);
  }

  if (platform === Platform.TIKTOK) {
    const info = extractTikTokFromSnapshot(snapshot, targetUrl);
    if (info) return info;
  }

  return null;
}

async function fetchHtmlAndParse(platform, targetUrl) {
  const fetchUrl = platform === Platform.DOUYIN ? DouyinUrls.mobileShareUrl(targetUrl) : targetUrl;
  let resp;
  try {
    resp = await fetch(fetchUrl, {
      method: "GET",
      redirect: "follow",
      credentials: "include",
    });
  } catch (err) {
    throw ExtractorError.network(err);
  }

  const finalUrl = resp.url || fetchUrl;
  if (resp.status === 403 || resp.status === 429) {
    throw ExtractorError.blocked(`HTTP ${resp.status}`, platform);
  }
  if (!resp.ok) {
    throw ExtractorError.parse(`HTTP ${resp.status}`, platform);
  }

  const html = await resp.text();
  const expectedId = LinkParser.videoId(finalUrl) || LinkParser.videoId(targetUrl) || null;

  if (platform === Platform.TIKTOK) {
    const info = TikTokPageParser.parseHtml(html, expectedId, finalUrl);
    return { info, resolvedUrl: finalUrl };
  }

  if (platform === Platform.DOUYIN) {
    // 1. Try window._ROUTER_DATA from mobile share page
    const routerRaw = DouyinPageParser.extractRouterDataFromHtml(html);
    if (routerRaw) {
      const parsed = DouyinPageParser.parse(routerRaw, expectedId);
      if (parsed) {
        return { info: parsed, resolvedUrl: finalUrl };
      }
    }
    // 2. Try RENDER_DATA embedded in HTML if SSR returned it
    const renderMatch = /<script[^>]*id=["']RENDER_DATA["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
    if (renderMatch && renderMatch[1]) {
      let decoded = renderMatch[1].trim();
      try {
        decoded = decodeURIComponent(decoded);
      } catch (_) {}
      const parsed = DouyinPageParser.parse(decoded, expectedId);
      if (parsed) {
        return { info: parsed, resolvedUrl: finalUrl };
      }
    }
    throw ExtractorError.parse("HTML contained no Douyin _ROUTER_DATA or RENDER_DATA", Platform.DOUYIN);
  }

  throw ExtractorError.invalidLink();
}

async function extractViaHiddenTab(platform, targetUrl) {
  const openUrl = platform === Platform.DOUYIN ? DouyinUrls.mobileShareUrl(targetUrl) : targetUrl;
  await appendLog(LogLevel.INFO, "Extract", `Opening hidden tab for ${platform}: ${openUrl}`);

  let tab = null;
  try {
    tab = await chrome.tabs.create({ url: openUrl, active: false });
    const tabId = tab.id;
    const deadline = Date.now() + HIDDEN_TAB_TIMEOUT_MS;
    let lastSnapshot = null;
    let lastError = null;
    let verifyStreak = 0;

    while (Date.now() < deadline) {
      await sleep(HIDDEN_TAB_POLL_MS);

      let currentTab;
      try {
        currentTab = await chrome.tabs.get(tabId);
      } catch {
        break;
      }

      const snap = await getTabSnapshot(tabId);
      if (snap) {
        lastSnapshot = snap;
        const resolvedUrl = snap.activePostUrl || snap.url || currentTab?.url || openUrl;
        const effPlatform = LinkParser.platformOf(resolvedUrl) || platform;

        if (snap.verify) {
          verifyStreak++;
          if (verifyStreak >= 3) {
            throw ExtractorError.verification(effPlatform);
          }
          continue;
        }
        verifyStreak = 0;

        try {
          const info = extractFromSnapshot(effPlatform, snap, resolvedUrl);
          if (info) {
            return { info, resolvedUrl };
          }
        } catch (err) {
          lastError = err;
          if (
            err instanceof ExtractorError &&
            (err.kind === ErrorKind.UNAVAILABLE ||
              err.kind === ErrorKind.VERIFICATION ||
              err.kind === ErrorKind.BLOCKED)
          ) {
            throw err;
          }
        }
      }
    }

    if (lastSnapshot && lastSnapshot.verify) {
      throw ExtractorError.verification(platform);
    }
    if (lastError) {
      throw lastError;
    }
    throw ExtractorError.parse("Timed out waiting for page data in background tab", platform);
  } finally {
    if (tab && tab.id != null) {
      try {
        await chrome.tabs.remove(tab.id);
      } catch (_) {}
    }
  }
}

async function extractUrlPipeline(rawInput, providedSnapshot = null) {
  const cleaned = LinkParser.findSupportedUrl(rawInput);
  if (!cleaned) {
    throw ExtractorError.invalidLink();
  }

  const platform = LinkParser.platformOf(cleaned);
  if (!platform) {
    throw ExtractorError.invalidLink();
  }

  const targetUrl = platform === Platform.DOUYIN ? DouyinUrls.canonical(cleaned) : cleaned;
  await appendLog(LogLevel.INFO, "Extract", `Start ${platform} extraction: ${targetUrl}`);

  // Step 1: If caller already passed a page snapshot (e.g. from Floating UI), try it first.
  if (providedSnapshot) {
    try {
      const info = extractFromSnapshot(platform, providedSnapshot, targetUrl);
      if (info) {
        await appendLog(LogLevel.INFO, "Extract", `Resolved from page snapshot (${info.id})`);
        return { info, resolvedUrl: targetUrl, platform };
      }
    } catch (err) {
      if (
        err instanceof ExtractorError &&
        (err.kind === ErrorKind.UNAVAILABLE || err.kind === ErrorKind.VERIFICATION)
      ) {
        throw err;
      }
      await appendLog(
        LogLevel.WARN,
        "Extract",
        `Provided snapshot fallback needed: ${err?.message || err}`
      );
    }
  }

  // Step 2: Check if the currently active tab already matches this post URL/ID.
  if (!providedSnapshot) {
    try {
      const activeTab = await getActiveTab();
      if (activeTab && activeTab.id != null && activeTab.url) {
        const activeId = LinkParser.videoId(activeTab.url);
        const targetId = LinkParser.videoId(targetUrl);
        const sameUrl = activeTab.url === targetUrl || (activeId && targetId && activeId === targetId);
        if (sameUrl) {
          const snap = await getTabSnapshot(activeTab.id);
          if (snap) {
            try {
              const info = extractFromSnapshot(platform, snap, targetUrl);
              if (info) {
                await appendLog(LogLevel.INFO, "Extract", `Resolved from matching active tab (${info.id})`);
                return { info, resolvedUrl: snap.activePostUrl || snap.url || targetUrl, platform };
              }
            } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }

  // Step 3: Fast HTTP HTML fetch (works cleanly for most TikTok links & SSR pages).
  let httpError = null;
  try {
    const res = await fetchHtmlAndParse(platform, targetUrl);
    if (res && res.info) {
      await appendLog(LogLevel.INFO, "Extract", `Resolved via HTML fetch (${res.info.id})`);
      return { info: res.info, resolvedUrl: res.resolvedUrl || targetUrl, platform };
    }
  } catch (err) {
    httpError = err;
    if (
      err instanceof ExtractorError &&
      (err.kind === ErrorKind.UNAVAILABLE || err.kind === ErrorKind.NETWORK)
    ) {
      throw err;
    }
    await appendLog(LogLevel.WARN, "Extract", `HTML fetch fallback to hidden tab: ${err?.message || err}`);
  }

  // Step 4: Hidden background tab fallback (for Douyin SPA, short links, or JS-rendered pages).
  try {
    const tabRes = await extractViaHiddenTab(platform, targetUrl);
    await appendLog(LogLevel.INFO, "Extract", `Resolved via hidden tab (${tabRes.info.id})`);
    return { info: tabRes.info, resolvedUrl: tabRes.resolvedUrl || targetUrl, platform };
  } catch (tabErr) {
    await appendLog(LogLevel.ERROR, "Extract", `Extraction failed: ${tabErr?.message || tabErr}`);
    throw tabErr || httpError || ExtractorError.parse("No media extracted", platform);
  }
}

async function extractActiveTabPipeline(explicitTabId = null) {
  let tab = null;
  if (explicitTabId != null) {
    try {
      tab = await chrome.tabs.get(explicitTabId);
    } catch {
      tab = null;
    }
  }
  if (!tab) {
    tab = await getActiveTab();
  }
  if (!tab || !tab.url) {
    throw ExtractorError.invalidLink();
  }

  const platform = LinkParser.platformOf(tab.url);
  if (!platform) {
    throw ExtractorError.invalidLink();
  }

  const snapshot = tab.id != null ? await getTabSnapshot(tab.id) : null;
  const targetUrl = (snapshot && snapshot.activePostUrl) || tab.url;

  return extractUrlPipeline(targetUrl, snapshot);
}

// ---------------------------------------------------------------------------
// Filenames & Media Format Helpers
// ---------------------------------------------------------------------------

function sanitizeFilenamePart(raw, fallback = "post", maxLen = 42) {
  const cleaned = String(raw || "")
    .replace(/^@+/, "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, maxLen);
  return cleaned || fallback;
}

function guessExtFromUrl(url) {
  if (!url || typeof url !== "string") return null;
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const match = /\.([a-z0-9]{2,5})$/.exec(pathname);
    if (!match) return null;
    const ext = match[1];
    if (ext === "jpeg") return "jpg";
    if (["jpg", "png", "webp", "gif", "bmp", "avif", "heic", "mp4", "mp3", "m4a"].includes(ext)) {
      return ext;
    }
  } catch (_) {}
  return null;
}

function extFromMime(mime) {
  if (!mime || typeof mime !== "string") return null;
  const lower = mime.toLowerCase().split(";")[0].trim();
  const map = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
    "image/bmp": "bmp",
    "image/avif": "avif",
    "image/heic": "heic",
    "image/heif": "heic",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "m4a",
    "video/mp4": "mp4",
  };
  return map[lower] || null;
}

async function detectImageExtension(url) {
  // 1. Try sniffing magic bytes with a tiny Range request (first 64 bytes)
  try {
    const resp = await fetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-63" },
      credentials: "include",
    });
    if (resp.ok) {
      const buf = await resp.arrayBuffer();
      const detected = ImageFormats.detect(new Uint8Array(buf));
      if (detected && detected.extension) {
        return detected.extension;
      }
      const fromCt = extFromMime(resp.headers.get("content-type"));
      if (fromCt) return fromCt;
    }
  } catch (_) {}

  // 2. Fallback to URL path extension, else jpg
  const fromUrl = guessExtFromUrl(url);
  if (fromUrl && ["jpg", "png", "webp", "gif", "bmp", "avif", "heic"].includes(fromUrl)) {
    return fromUrl;
  }
  return "jpg";
}

function detectAudioExtension(url) {
  const fromUrl = guessExtFromUrl(url);
  if (fromUrl === "mp3" || fromUrl === "m4a") return fromUrl;
  if (typeof url === "string" && /mp3/i.test(url)) return "mp3";
  return "m4a";
}

function inferReferer(sourceUrl, info) {
  if (info?.requestHeaders?.Referer) return info.requestHeaders.Referer;
  const platform = LinkParser.platformOf(sourceUrl || "");
  if (platform === Platform.DOUYIN) return DOUYIN_REFERER;
  return TIKTOK_REFERER;
}

// ---------------------------------------------------------------------------
// Download Management & Progress Broadcast
// ---------------------------------------------------------------------------

function broadcastProgress(status) {
  const payload = { type: "DOWNLOAD_PROGRESS", status };
  try {
    chrome.runtime.sendMessage(payload, () => {
      // Ignore receiving end does not exist when popup is closed
      void chrome.runtime.lastError;
    });
  } catch (_) {}
}

async function saveSessionState(patch) {
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.set(patch);
    }
  } catch (_) {}
}

async function loadSessionState(keys) {
  try {
    if (chrome.storage?.session) {
      return await chrome.storage.session.get(keys);
    }
  } catch (_) {}
  return {};
}

function recordCompletedJob(jobId, status) {
  completedJobs.set(jobId, status);
  if (completedJobs.size > MAX_COMPLETED_JOBS) {
    const oldestKey = completedJobs.keys().next().value;
    completedJobs.delete(oldestKey);
  }
}

chrome.downloads.onChanged.addListener((delta) => {
  if (!delta || delta.id == null) return;
  const waiter = downloadWaiters.get(delta.id);
  if (!waiter) return;

  if (delta.state && delta.state.current === "complete") {
    waiter.onComplete();
  } else if (delta.state && delta.state.current === "interrupted") {
    waiter.onInterrupted(delta.error?.current || "INTERRUPTED");
  }
});

function parseContentRangeTotal(headerValue) {
  if (!headerValue || typeof headerValue !== "string") return 0;
  const match = /\/(\d+)\s*$/.exec(headerValue);
  return match ? Number(match[1]) || 0 : 0;
}

async function fetchWithTimeout(job, url, options, timeoutMs) {
  const controller = new AbortController();
  job.abortControllers.add(controller);
  const timer = setTimeout(() => controller.abort(new Error("CHUNK_TIMEOUT")), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    job.abortControllers.delete(controller);
  }
}

async function waitForChromeDownload(downloadId) {
  return new Promise((resolve) => {
    let settled = false;
    let pollTimer = null;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (pollTimer) clearInterval(pollTimer);
      downloadWaiters.delete(downloadId);
      resolve(res);
    };
    downloadWaiters.set(downloadId, {
      onComplete: () => finish({ ok: true }),
      onInterrupted: (reason) => finish({ ok: false, reason }),
    });
    pollTimer = setInterval(async () => {
      if (settled) return;
      try {
        const items = await chrome.downloads.search({ id: downloadId });
        const item = items && items[0];
        if (!item) return;
        if (item.state === "complete") finish({ ok: true, item });
        else if (item.state === "interrupted") finish({ ok: false, reason: item.error || "INTERRUPTED" });
      } catch (_) {}
    }, 200);
  });
}

let offscreenCreating = null;

async function ensureOffscreenDocument() {
  if (!chrome.offscreen || typeof chrome.offscreen.createDocument !== "function") {
    return false;
  }
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH);
  if (typeof chrome.runtime.getContexts === "function") {
    try {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"],
        documentUrls: [offscreenUrl],
      });
      if (Array.isArray(contexts) && contexts.length > 0) return true;
    } catch (_) {}
  }
  if (!offscreenCreating) {
    offscreenCreating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_DOCUMENT_PATH,
        reasons: ["BLOBS"],
        justification: "Create memory-safe Blob URLs for chunked video downloads without Base64 spikes.",
      })
      .catch((err) => {
        if (!String(err?.message || err).includes("Only a single offscreen document")) {
          throw err;
        }
      })
      .finally(() => {
        offscreenCreating = null;
      });
  }
  await offscreenCreating;
  return true;
}

function sendOffscreenMessage(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ ...payload, target: "offscreen" }, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message || "Offscreen message failed" });
          return;
        }
        resolve(resp || { ok: false, error: "Empty offscreen response" });
      });
    } catch (err) {
      resolve({ ok: false, error: err?.message || String(err) });
    }
  });
}

/**
 * Downloads a video/audio file via the Offscreen Document using 2-thread 2 MB HTTP Range
 * requests into a zero-copy Blob URL, avoiding both CDN 60% throttling and Base64 RAM spikes.
 * Returns null if Range/Offscreen is unavailable or file exceeds RANGE_MAX_BYTES.
 */
async function downloadViaRangeChunks(job, candidates, filename, itemIndex, totalItems) {
  if (!/\.(?:mp4|m4a|mp3)$/i.test(filename)) return null;

  let resolvedUrl = null;
  let totalBytes = 0;
  let mime = /\.m4a$/i.test(filename) ? "audio/mp4" : /\.mp3$/i.test(filename) ? "audio/mpeg" : "video/mp4";
  const workingUrls = [];

  for (const url of candidates) {
    if (job.cancelled) throw new Error("USER_CANCELED");
    try {
      const probe = await fetchWithTimeout(
        job,
        url,
        { method: "GET", headers: { Range: "bytes=0-0" }, credentials: "include", redirect: "follow" },
        10000
      );
      const ct = (probe.headers.get("content-type") || "").toLowerCase();
      if (ct.startsWith("text/") || ct.includes("json")) {
        continue;
      }
      if (probe.status === 206) {
        const total = parseContentRangeTotal(probe.headers.get("content-range"));
        if (total > 0 && total <= RANGE_MAX_BYTES) {
          const finalUrl = probe.url || url;
          workingUrls.push(finalUrl);
          if (!resolvedUrl) {
            resolvedUrl = finalUrl;
            totalBytes = total;
            const cleanCt = ct.split(";")[0].trim();
            if (cleanCt && cleanCt !== "application/octet-stream") {
              mime = cleanCt;
            }
          }
        }
      }
    } catch (_) {}
  }

  if (!resolvedUrl || totalBytes <= 0) {
    return null;
  }

  let offscreenReady = false;
  try {
    offscreenReady = await ensureOffscreenDocument();
  } catch (err) {
    await appendLog(LogLevel.WARN, "Download", `Offscreen unavailable (${err?.message || err}), falling back to direct download`);
    return null;
  }
  if (!offscreenReady) {
    return null;
  }

  job.offscreenRangeMeta = { itemIndex, totalItems };
  let blobUrl = null;
  try {
    const offRes = await sendOffscreenMessage({
      type: "OFFSCREEN_RANGE_DOWNLOAD",
      jobId: job.jobId,
      workingUrls,
      totalBytes,
      mime,
      chunkSize: RANGE_CHUNK_SIZE,
      concurrency: RANGE_CONCURRENCY,
      chunkTimeoutMs: RANGE_CHUNK_TIMEOUT_MS,
      retries: RANGE_CHUNK_RETRIES,
      progressThrottleMs: RANGE_PROGRESS_THROTTLE_MS,
    });

    if (job.cancelled || offRes?.cancelled) {
      throw new Error("USER_CANCELED");
    }
    if (!offRes || !offRes.ok || !offRes.blobUrl) {
      await appendLog(
        LogLevel.WARN,
        "Download",
        `Range chunk download failed (${offRes?.error || "unknown"}), falling back to direct download`
      );
      return null;
    }

    blobUrl = offRes.blobUrl;
    const downloadId = await chrome.downloads.download({
      url: blobUrl,
      filename,
      conflictAction: "uniquify",
      saveAs: false,
    });
    job.currentDownloadId = downloadId;
    if (job.cancelled) {
      try {
        await chrome.downloads.cancel(downloadId);
      } catch (_) {}
      throw new Error("USER_CANCELED");
    }
    await saveSessionState({
      activeJobSession: job.context
        ? { ...job.context, jobId: job.jobId, downloadId, status: { ...job.status } }
        : null,
    });

    const outcome = await waitForChromeDownload(downloadId);
    if (!outcome.ok) {
      if (job.cancelled || outcome.reason === "USER_CANCELED") {
        throw new Error("USER_CANCELED");
      }
      throw new Error(outcome.reason || "SAVE_FAILED");
    }

    let finalFilename = filename;
    try {
      const items = await chrome.downloads.search({ id: downloadId });
      if (items && items[0] && items[0].filename) {
        finalFilename = items[0].filename;
      }
    } catch (_) {}

    job.status.progress = (itemIndex + 1) / totalItems;
    job.status.bytesReceived = totalBytes;
    job.status.totalBytes = totalBytes;
    broadcastProgress({ ...job.status });

    return { downloadId, url: resolvedUrl, filename: finalFilename };
  } finally {
    job.offscreenRangeMeta = null;
    if (blobUrl) {
      sendOffscreenMessage({ type: "OFFSCREEN_REVOKE_BLOB", blobUrl }).catch(() => {});
    }
  }
}

async function downloadSingleFile(job, urls, filename, itemIndex, totalItems) {
  const candidates = (Array.isArray(urls) ? urls : [urls]).filter(
    (u) => typeof u === "string" && /^https?:\/\//i.test(u)
  );
  if (candidates.length === 0) {
    throw new Error("No valid download URL available.");
  }

  // Try parallel 1 MB Range chunks first for video/audio to avoid CDN 60% / 1 KB/s throttling.
  try {
    const chunked = await downloadViaRangeChunks(job, candidates, filename, itemIndex, totalItems);
    if (chunked) {
      return chunked;
    }
  } catch (err) {
    if (job.cancelled || err?.message === "USER_CANCELED") {
      throw new Error("USER_CANCELED");
    }
    await appendLog(LogLevel.WARN, "Download", `Chunked path fallback: ${err?.message || err}`);
  }

  let lastErr = "Download failed";

  for (let i = 0; i < candidates.length; i++) {
    if (job.cancelled) {
      throw new Error("USER_CANCELED");
    }

    const url = candidates[i];
    let downloadId;
    try {
      downloadId = await chrome.downloads.download({
        url,
        filename,
        conflictAction: "uniquify",
        saveAs: false,
      });
    } catch (err) {
      lastErr = err?.message || String(err);
      await appendLog(LogLevel.WARN, "Download", `Start failed (mirror ${i + 1}): ${lastErr}`);
      continue;
    }

    job.currentDownloadId = downloadId;
    if (job.cancelled) {
      try {
        await chrome.downloads.cancel(downloadId);
      } catch (_) {}
      throw new Error("USER_CANCELED");
    }
    await saveSessionState({
      activeJobSession: job.context
        ? { ...job.context, jobId: job.jobId, downloadId, status: { ...job.status } }
        : null,
    });

    const outcome = await new Promise((resolve) => {
      let settled = false;
      let pollTimer = null;

      const finish = (res) => {
        if (settled) return;
        settled = true;
        if (pollTimer) clearInterval(pollTimer);
        downloadWaiters.delete(downloadId);
        resolve(res);
      };

      downloadWaiters.set(downloadId, {
        onComplete: () => finish({ ok: true }),
        onInterrupted: (reason) => finish({ ok: false, reason }),
      });

      const poll = async () => {
        if (settled) return;
        try {
          const items = await chrome.downloads.search({ id: downloadId });
          const item = items && items[0];
          if (!item) return;

          if (item.state === "complete") {
            finish({ ok: true, item });
            return;
          }
          if (item.state === "interrupted") {
            finish({ ok: false, reason: item.error || "INTERRUPTED" });
            return;
          }

          const total = Number(item.totalBytes) || 0;
          const received = Number(item.bytesReceived) || 0;
          let itemFrac = 0;
          let indeterminate = true;
          if (total > 0) {
            itemFrac = Math.max(0, Math.min(1, received / total));
            indeterminate = false;
          } else if (totalItems > 1) {
            indeterminate = false;
          }

          const overall = (itemIndex + itemFrac) / totalItems;
          job.status.progress = overall;
          job.status.indeterminate = indeterminate && totalItems === 1;
          job.status.bytesReceived = received;
          job.status.totalBytes = total;
          broadcastProgress({ ...job.status });
        } catch (_) {}
      };

      pollTimer = setInterval(poll, DOWNLOAD_POLL_MS);
      poll();
    });

    if (outcome.ok) {
      let finalFilename = filename;
      try {
        const items = await chrome.downloads.search({ id: downloadId });
        if (items && items[0] && items[0].filename) {
          finalFilename = items[0].filename;
        }
      } catch (_) {}
      return { downloadId, url, filename: finalFilename };
    }

    if (job.cancelled || outcome.reason === "USER_CANCELED") {
      throw new Error("USER_CANCELED");
    }

    lastErr = outcome.reason || "INTERRUPTED";
    await appendLog(LogLevel.WARN, "Download", `Mirror ${i + 1} interrupted: ${lastErr}`);
  }

  throw new Error(lastErr);
}

function buildDownloadPlan(info, optionId, sourceUrl) {
  const author = sanitizeFilenamePart(info?.author, "creator", 32);
  const postId = sanitizeFilenamePart(info?.id || LinkParser.videoId(sourceUrl || ""), "post", 28);
  const images = Array.isArray(info?.images) ? info.images : [];
  const options = ExportOptions.build(info);

  // 1. All photos
  if (optionId === ExportOptions.IMAGE_ALL) {
    if (images.length === 0) throw ExtractorError.noMedia();
    return {
      mediaKind: MediaKind.IMAGE,
      label: `All photos (${images.length})`,
      tasks: images.map((img, idx) => ({
        kind: MediaKind.IMAGE,
        urls: img.urls || [],
        baseDir: "TikTokSave/Pictures",
        baseName: `${author}_${postId}_${idx + 1}`,
      })),
    };
  }

  // 2. Selected photos (images_1_3_...)
  const selectedIndices = ExportOptions.imageSelection(optionId);
  if (selectedIndices && selectedIndices.length > 0) {
    const valid = selectedIndices.filter((idx) => idx >= 0 && idx < images.length);
    if (valid.length === 0) throw ExtractorError.noMedia();
    return {
      mediaKind: MediaKind.IMAGE,
      label: valid.length === 1 ? `Photo ${valid[0] + 1}` : `${valid.length} photos`,
      tasks: valid.map((idx) => ({
        kind: MediaKind.IMAGE,
        urls: images[idx].urls || [],
        baseDir: "TikTokSave/Pictures",
        baseName: `${author}_${postId}_${idx + 1}`,
      })),
    };
  }

  // 3. Single photo (image_N)
  const imgIdx = ExportOptions.imageIndex(optionId);
  if (imgIdx !== null) {
    const img = images[imgIdx];
    if (!img || !Array.isArray(img.urls) || img.urls.length === 0) {
      throw ExtractorError.noMedia();
    }
    return {
      mediaKind: MediaKind.IMAGE,
      label: `Photo ${imgIdx + 1}`,
      tasks: [
        {
          kind: MediaKind.IMAGE,
          urls: img.urls,
          baseDir: "TikTokSave/Pictures",
          baseName: `${author}_${postId}_${imgIdx + 1}`,
        },
      ],
    };
  }

  // 4. Live photo clip (clip_N)
  const clipIdx = ExportOptions.clipIndex(optionId);
  if (clipIdx !== null) {
    const img = images[clipIdx];
    if (!img || !Array.isArray(img.clipUrls) || img.clipUrls.length === 0) {
      throw ExtractorError.noMedia();
    }
    return {
      mediaKind: MediaKind.VIDEO,
      label: `Live photo ${clipIdx + 1}`,
      tasks: [
        {
          kind: MediaKind.VIDEO,
          urls: img.clipUrls,
          baseDir: "TikTokSave/Videos",
          baseName: `${author}_${postId}_live_${clipIdx + 1}`,
        },
      ],
    };
  }

  // 5. Video / Audio option from ExportOptions.build(info)
  const matched = options.find((opt) => opt.id === optionId && opt.enabled && opt.media);
  if (!matched) {
    throw ExtractorError.noMedia();
  }

  return {
    mediaKind: matched.kind,
    label: matched.title || optionId,
    tasks: [
      {
        kind: matched.kind,
        urls: matched.media.urls || [],
        baseDir: "TikTokSave/Videos",
        baseName: `${author}_${postId}`,
      },
    ],
  };
}

async function runDownloadJob(job, plan, info, sourceUrl, optionId) {
  const referer = inferReferer(sourceUrl, info);
  const platform = LinkParser.platformOf(sourceUrl || "") || Platform.TIKTOK;
  const total = plan.tasks.length;
  let lastDownloadId = null;
  let lastFilename = "";
  let lastUrl = "";
  let completedCount = 0;

  try {
    for (let i = 0; i < total; i++) {
      if (job.cancelled) {
        throw new Error("USER_CANCELED");
      }

      const task = plan.tasks[i];
      let ext = "mp4";
      if (task.kind === MediaKind.IMAGE) {
        ext = await detectImageExtension(task.urls[0]);
      } else if (task.kind === MediaKind.AUDIO) {
        ext = detectAudioExtension(task.urls[0]);
      }

      const relPath = `${task.baseDir}/${task.baseName}.${ext}`;
      job.status.label =
        total > 1 ? `${plan.label} (${i + 1}/${total})` : plan.label;
      job.status.completedCount = completedCount;
      job.status.totalCount = total;
      broadcastProgress({ ...job.status });

      const res = await downloadSingleFile(job, task.urls, relPath, i, total);
      lastDownloadId = res.downloadId;
      lastFilename = res.filename || relPath;
      lastUrl = res.url;
      completedCount++;
    }

    job.status = {
      ...job.status,
      state: "complete",
      progress: 1,
      indeterminate: false,
      downloadId: lastDownloadId,
      filename: lastFilename,
      mediaUrl: lastUrl,
      referer,
      mediaKind: plan.mediaKind,
      count: completedCount,
      label: plan.label,
    };

    await addHistoryEntry({
      id: job.jobId,
      downloadId: lastDownloadId,
      title: info?.title || "Fast Snap Tik",
      author: info?.author || "",
      sourceUrl: sourceUrl || "",
      platform,
      optionId,
      label: plan.label,
      mediaKind: plan.mediaKind,
      filename: lastFilename,
      count: completedCount,
      status: "complete",
      timestamp: Date.now(),
      mediaUrl: lastUrl,
      referer,
    });

    await appendLog(
      LogLevel.INFO,
      "Download",
      `Completed ${plan.label} (${completedCount} file(s)): ${lastFilename}`
    );
  } catch (err) {
    const isCancelled = job.cancelled || err?.message === "USER_CANCELED";
    if (isCancelled) {
      job.status = {
        ...job.status,
        state: "cancelled",
        indeterminate: false,
      };
      await appendLog(LogLevel.INFO, "Download", `Cancelled job ${job.jobId}`);
    } else {
      const msg = err?.message || String(err);
      job.status = {
        ...job.status,
        state: "error",
        indeterminate: false,
        errorMessage: msg,
      };
      await appendLog(LogLevel.ERROR, "Download", `Failed (${plan.label}): ${msg}`);
    }
  } finally {
    activeJobs.delete(job.jobId);
    const finalStatus = { ...job.status };
    recordCompletedJob(job.jobId, finalStatus);
    if (job.context && finalStatus.state === "complete") {
      lastCompletedContext = {
        ...job.context,
        jobId: job.jobId,
        status: finalStatus,
        finishedAt: Date.now(),
      };
      await saveSessionState({ activeJobSession: null, recentDoneSession: lastCompletedContext });
    } else {
      await saveSessionState({ activeJobSession: null });
    }
    broadcastProgress(finalStatus);
  }
}

// ---------------------------------------------------------------------------
// Media Data URL Fetcher (for Share / Copy image & video)
// ---------------------------------------------------------------------------

function bytesToBase64(bytes) {
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, slice));
  }
  return btoa(parts.join(""));
}

async function fetchMediaAsDataUrl(url) {
  if (!url || typeof url !== "string" || !/^https?:\/\//i.test(url)) {
    throw new Error("Invalid media URL");
  }

  const resp = await fetch(url, {
    method: "GET",
    credentials: "include",
    redirect: "follow",
  });

  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`);
  }

  const contentLength = Number(resp.headers.get("content-length") || 0);
  if (contentLength > MAX_FETCH_DATA_URL_BYTES) {
    throw new Error("Media exceeds 50MB share limit");
  }

  const buf = await resp.arrayBuffer();
  if (buf.byteLength > MAX_FETCH_DATA_URL_BYTES) {
    throw new Error("Media exceeds 50MB share limit");
  }

  const bytes = new Uint8Array(buf);
  const detectedImg = ImageFormats.detect(bytes);
  const headerMime = (resp.headers.get("content-type") || "").split(";")[0].trim();
  const mime =
    (detectedImg && detectedImg.mime) ||
    (headerMime && headerMime !== "application/octet-stream" ? headerMime : "") ||
    "application/octet-stream";

  const base64 = bytesToBase64(bytes);
  return {
    dataUrl: `data:${mime};base64,${base64}`,
    mime,
    sizeBytes: bytes.byteLength,
  };
}

// ---------------------------------------------------------------------------
// Message Router
// ---------------------------------------------------------------------------

function formatErrorResponse(err) {
  const info = ErrorInfo.fromError(err);
  return {
    ok: false,
    error: info,
    errorKind: info.kind,
    errorMessage: err instanceof Error ? err.message : String(err || "Unknown error"),
  };
}

async function handleMessage(msg, sender) {
  if (!msg || typeof msg !== "object" || typeof msg.type !== "string") {
    return { ok: false, errorMessage: "Invalid message" };
  }

  switch (msg.type) {
    case "GET_STATE": {
      const [settings, history, logs, activeTab] = await Promise.all([
        getSettings(),
        getHistory(),
        getLogs(),
        getActiveTab(),
      ]);
      const activeTabUrl = activeTab?.url || "";
      const activePlatform = LinkParser.platformOf(activeTabUrl);

      let activeJob = null;
      for (const job of activeJobs.values()) {
        if (job && !job.cancelled && job.context) {
          activeJob = {
            ...job.context,
            jobId: job.jobId,
            status: { ...job.status },
          };
        }
      }

      let recentDoneJob = null;
      if (!activeJob) {
        const sess = await loadSessionState(["activeJobSession", "recentDoneSession"]);
        const savedActive = sess.activeJobSession;
        if (savedActive && savedActive.downloadId != null) {
          try {
            const items = await chrome.downloads.search({ id: savedActive.downloadId });
            const item = items && items[0];
            if (item && item.state === "in_progress") {
              const total = Number(item.totalBytes) || 0;
              const received = Number(item.bytesReceived) || 0;
              activeJob = {
                ...savedActive,
                status: {
                  ...savedActive.status,
                  state: "in_progress",
                  progress: total > 0 ? Math.min(1, received / total) : 0,
                  indeterminate: total <= 0,
                  bytesReceived: received,
                  totalBytes: total,
                },
              };
            } else if (item && item.state === "complete") {
              lastCompletedContext = {
                ...savedActive,
                status: {
                  ...savedActive.status,
                  state: "complete",
                  progress: 1,
                  indeterminate: false,
                  downloadId: item.id,
                  filename: item.filename || savedActive.status?.filename || "",
                },
                finishedAt: Date.now(),
              };
              await saveSessionState({
                activeJobSession: null,
                recentDoneSession: lastCompletedContext,
              });
            } else {
              await saveSessionState({ activeJobSession: null });
            }
          } catch (_) {
            await saveSessionState({ activeJobSession: null });
          }
        }
        if (!activeJob && !lastCompletedContext && sess.recentDoneSession) {
          lastCompletedContext = sess.recentDoneSession;
        }
      }

      if (
        !activeJob &&
        lastCompletedContext &&
        Date.now() - lastCompletedContext.finishedAt <= RECENT_DONE_TTL_MS
      ) {
        recentDoneJob = {
          ...lastCompletedContext,
          status: { ...lastCompletedContext.status },
        };
      }

      return {
        ok: true,
        settings,
        history,
        logs,
        activeTabId: activeTab?.id ?? null,
        activeTabUrl,
        activePlatform,
        activeJob,
        recentDoneJob,
      };
    }

    case "UPDATE_SETTINGS": {
      const patch = msg.settings || msg.patch || msg;
      const settings = await saveSettings(patch);
      await appendLog(LogLevel.INFO, "Settings", `Updated settings`);
      return { ok: true, settings };
    }

    case "GET_ACTIVE_VIDEO_URL": {
      const activeTab = await getActiveTab();
      const tabUrl = activeTab?.url || "";
      const platform = LinkParser.platformOf(tabUrl);
      if (!activeTab || activeTab.id == null || !platform) {
        return { ok: true, tabId: activeTab?.id ?? null, url: tabUrl, platform };
      }
      let liveUrl = tabUrl;
      try {
        const probe = await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          world: "MAIN",
          func: () => Boolean(window.__FAST_SNAP_TIK_BRIDGE_INSTALLED__),
        });
        if (!Array.isArray(probe) || !probe[0]?.result) {
          await chrome.scripting.executeScript({
            target: { tabId: activeTab.id },
            world: "MAIN",
            files: ["src/content/page_bridge.js"],
          });
        }
        const results = await chrome.scripting.executeScript({
          target: { tabId: activeTab.id },
          world: "MAIN",
          func: () => {
            try {
              if (typeof window.__FAST_SNAP_TIK_GET_CURRENT_URL__ === "function") {
                return window.__FAST_SNAP_TIK_GET_CURRENT_URL__() || location.href;
              }
              return window.__FAST_SNAP_TIK_CURRENT_URL__ || location.href;
            } catch (_) {
              return location.href;
            }
          },
        });
        if (Array.isArray(results) && results[0]?.result) {
          liveUrl = String(results[0].result);
        }
      } catch (_) {}
      return {
        ok: true,
        tabId: activeTab.id,
        url: liveUrl,
        platform: LinkParser.platformOf(liveUrl) || platform,
      };
    }

    case "EXTRACT_ACTIVE_TAB": {
      const tabId = msg.tabId ?? sender?.tab?.id ?? null;
      const res = await extractActiveTabPipeline(tabId);
      const options = ExportOptions.build(res.info);
      return {
        ok: true,
        sourceUrl: res.resolvedUrl,
        platform: res.platform,
        info: res.info,
        options,
      };
    }

    case "EXTRACT_URL": {
      const res = await extractUrlPipeline(msg.input, msg.snapshot || null);
      const options = ExportOptions.build(res.info);
      return {
        ok: true,
        sourceUrl: res.resolvedUrl,
        platform: res.platform,
        info: res.info,
        options,
      };
    }

    case "START_DOWNLOAD": {
      const info = msg.info;
      const optionId = msg.optionId;
      const sourceUrl = msg.sourceUrl || "";
      if (!info || !optionId) {
        return { ok: false, errorMessage: "Missing download info or optionId" };
      }

      const plan = buildDownloadPlan(info, optionId, sourceUrl);
      const jobId = makeId("dl");
      lastCompletedContext = null;
      const job = {
        jobId,
        cancelled: false,
        currentDownloadId: null,
        abortControllers: new Set(),
        context: {
          sourceUrl,
          platform: LinkParser.platformOf(sourceUrl),
          info,
          options: ExportOptions.build(info),
          optionId,
        },
        status: {
          jobId,
          state: "in_progress",
          progress: 0,
          indeterminate: true,
          label: plan.label,
          mediaKind: plan.mediaKind,
          count: plan.tasks.length,
          completedCount: 0,
          totalCount: plan.tasks.length,
          downloadId: null,
          filename: "",
          mediaUrl: "",
          referer: inferReferer(sourceUrl, info),
        },
      };

      activeJobs.set(jobId, job);
      await saveSessionState({
        activeJobSession: { ...job.context, jobId, downloadId: null, status: { ...job.status } },
        recentDoneSession: null,
      });
      // Fire and track asynchronously so message returns immediately with jobId
      runDownloadJob(job, plan, info, sourceUrl, optionId);

      return { ok: true, jobId, status: { ...job.status } };
    }

    case "GET_DOWNLOAD_STATUS": {
      const jobId = msg.jobId;
      const active = activeJobs.get(jobId);
      if (active) {
        return { ok: true, status: { ...active.status } };
      }
      const done = completedJobs.get(jobId) || null;
      return { ok: true, status: done };
    }

    case "OFFSCREEN_RANGE_PROGRESS": {
      const job = activeJobs.get(msg.jobId);
      if (job && !job.cancelled && job.offscreenRangeMeta && msg.totalBytes > 0) {
        const { itemIndex, totalItems } = job.offscreenRangeMeta;
        const itemFrac = Math.max(0, Math.min(0.98, (Number(msg.receivedBytes) || 0) / msg.totalBytes));
        job.status.progress = (itemIndex + itemFrac) / totalItems;
        job.status.indeterminate = false;
        job.status.bytesReceived = Number(msg.receivedBytes) || 0;
        job.status.totalBytes = Number(msg.totalBytes) || 0;
        broadcastProgress({ ...job.status });
      }
      return { ok: true };
    }

    case "CANCEL_DOWNLOAD": {
      const job = activeJobs.get(msg.jobId);
      if (job) {
        job.cancelled = true;
        sendOffscreenMessage({ type: "OFFSCREEN_RANGE_CANCEL", jobId: msg.jobId }).catch(() => {});
        if (job.abortControllers) {
          for (const ctrl of job.abortControllers) {
            try {
              ctrl.abort(new Error("USER_CANCELED"));
            } catch (_) {}
          }
          job.abortControllers.clear();
        }
        if (job.currentDownloadId != null) {
          try {
            await chrome.downloads.cancel(job.currentDownloadId);
          } catch (_) {}
        }
      }
      return { ok: true };
    }

    case "OPEN_DOWNLOAD": {
      const id = Number(msg.downloadId);
      if (!Number.isFinite(id)) {
        return { ok: false, errorMessage: "Invalid downloadId" };
      }
      try {
        chrome.downloads.open(id);
        return { ok: true };
      } catch (err) {
        return { ok: false, errorMessage: err?.message || String(err) };
      }
    }

    case "SHOW_IN_FOLDER": {
      const id = Number(msg.downloadId);
      if (!Number.isFinite(id)) {
        return { ok: false, errorMessage: "Invalid downloadId" };
      }
      try {
        chrome.downloads.show(id);
        return { ok: true };
      } catch (err) {
        return { ok: false, errorMessage: err?.message || String(err) };
      }
    }

    case "FETCH_MEDIA_DATA_URL": {
      const fetched = await fetchMediaAsDataUrl(msg.url);
      return { ok: true, ...fetched };
    }

    case "DELETE_HISTORY": {
      const entryId = msg.id ?? msg.entryId ?? null;
      const history = await deleteHistoryEntry(entryId, Boolean(msg.clearAll));
      return { ok: true, history };
    }

    case "CLEAR_LOGS": {
      const logs = await clearLogs();
      return { ok: true, logs };
    }

    case "GET_LOGS": {
      const logs = await getLogs();
      return { ok: true, logs };
    }

    default:
      return { ok: false, errorMessage: `Unknown message type: ${msg.type}` };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.target === "offscreen") return false;
  handleMessage(msg, sender)
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse(formatErrorResponse(err)));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  getSettings()
    .then((s) => chrome.storage.local.set({ settings: s }))
    .catch(() => {});
});
