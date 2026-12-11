/**
 * Fast Snap Tik — MAIN-world passive page bridge.
 *
 * Runs at document_start on TikTok and Douyin pages.
 * Passively clones relevant API JSON responses and sniffs video stream URLs
 * without ever modifying, delaying, or blocking page network traffic.
 */
(function () {
  "use strict";

  if (window.__FAST_SNAP_TIK_BRIDGE_INSTALLED__) {
    return;
  }
  window.__FAST_SNAP_TIK_BRIDGE_INSTALLED__ = true;

  var MAX_JSONS = 25;
  var MAX_JSON_CHARS = 4 * 1024 * 1024;
  var MAX_SNIFFED = 30;

  var interceptedJsons = [];
  var sniffedUrls = [];

  var API_PATTERNS = [
    /\/aweme\/v1\/web\/aweme\/detail/i,
    /\/aweme\/v1\/web\/aweme\/post/i,
    /\/aweme\/v1\/web\/tab\/feed/i,
    /\/aweme\/v1\/web\/module\/feed/i,
    /\/aweme\/v1\/web\/jingxuan/i,
    /\/aweme\/v1\/web\/aweme\/related/i,
    /\/aweme\/v1\/web\/(?:(?:general|discover)\/)?search\//i,
    /\/web\/api\/v2\/aweme\/iteminfo/i,
    /\/api\/item\/detail/i,
    /\/api\/post\/item_list/i,
    /\/api\/recommend\/item_list/i
  ];

  var VIDEO_URL_PATTERNS = [
    /douyinvod\.com/i,
    /mime_type=video_mp4/i,
    /\/video\/tos\//i,
    /tiktokcdn(?:-us)?\.com/i,
    /byteoversea\.com.*video/i,
    /v\d+-(?:webapp|web|dy)[^/]*\.(?:tiktokcdn|douyinvod|zjcdn)/i
  ];

  function toAbsoluteUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    var s = raw.trim();
    if (!s || /^blob:/i.test(s) || /^javascript:/i.test(s) || /^data:/i.test(s)) {
      return "";
    }
    if (s.indexOf("//") === 0) {
      return "https:" + s;
    }
    if (/^https?:\/\//i.test(s)) {
      return s;
    }
    try {
      return new URL(s, location.href).href;
    } catch (_) {
      return "";
    }
  }

  function isTargetApiUrl(url) {
    if (!url || typeof url !== "string") return false;
    for (var i = 0; i < API_PATTERNS.length; i++) {
      if (API_PATTERNS[i].test(url)) return true;
    }
    return false;
  }

  function isVideoStreamUrl(url) {
    if (!url || typeof url !== "string") return false;
    if (/^blob:/i.test(url) || /^data:/i.test(url) || /^javascript:/i.test(url)) {
      return false;
    }
    if (/\.(?:js|css|png|jpe?g|webp|gif|svg|woff2?|ico|json|mp3|m4a|aac|wav|ogg)(?:[?#]|$)/i.test(url)) {
      return false;
    }
    if (/mime_type=audio|media_type=audio|\/audio\//i.test(url)) {
      return false;
    }
    for (var i = 0; i < VIDEO_URL_PATTERNS.length; i++) {
      if (VIDEO_URL_PATTERNS[i].test(url)) return true;
    }
    return false;
  }

  function recordSniffedUrl(rawUrl) {
    var abs = toAbsoluteUrl(rawUrl);
    if (!abs || !isVideoStreamUrl(abs)) return;
    var existing = sniffedUrls.indexOf(abs);
    if (existing !== -1) {
      sniffedUrls.splice(existing, 1);
    }
    sniffedUrls.unshift(abs);
    if (sniffedUrls.length > MAX_SNIFFED) {
      sniffedUrls.length = MAX_SNIFFED;
    }
  }

  function recordInterceptedJson(text) {
    if (!text || typeof text !== "string") return;
    if (text.length > MAX_JSON_CHARS) return;
    var trimmed = text.trim();
    if (!trimmed) return;
    var first = trimmed.charAt(0);
    if (first !== "{" && first !== "[") return;

    // Avoid exact duplicate at head
    if (interceptedJsons.length > 0 && interceptedJsons[0] === trimmed) {
      return;
    }
    interceptedJsons.unshift(trimmed);
    if (interceptedJsons.length > MAX_JSONS) {
      interceptedJsons.length = MAX_JSONS;
    }
  }

  // Passively wrap window.fetch without altering requests or responses.
  if (typeof window.fetch === "function") {
    var origFetch = window.fetch;
    try {
      window.fetch = function () {
        var reqUrl = "";
        try {
          var input = arguments[0];
          if (typeof input === "string") {
            reqUrl = input;
          } else if (input && typeof input.url === "string") {
            reqUrl = input.url;
          }
        } catch (_) {
          reqUrl = "";
        }

        if (reqUrl) {
          recordSniffedUrl(reqUrl);
        }

        var promise = origFetch.apply(this, arguments);

        if (reqUrl && isTargetApiUrl(reqUrl) && promise && typeof promise.then === "function") {
          try {
            promise.then(
              function (response) {
                try {
                  if (!response || typeof response.clone !== "function") return;
                  if (response.type === "opaque") return;
                  var clone = response.clone();
                  clone
                    .text()
                    .then(function (bodyText) {
                      recordInterceptedJson(bodyText);
                    })
                    .catch(function () {});
                } catch (_) {}
              },
              function () {}
            );
          } catch (_) {}
        }

        return promise;
      };
    } catch (_) {
      // Ignore if window.fetch is non-writable in a locked environment.
    }
  }

  // Passively wrap XMLHttpRequest.prototype.open and send.
  if (typeof window.XMLHttpRequest === "function" && window.XMLHttpRequest.prototype) {
    var origOpen = window.XMLHttpRequest.prototype.open;
    var origSend = window.XMLHttpRequest.prototype.send;

    try {
      window.XMLHttpRequest.prototype.open = function (method, url) {
        try {
          this.__fstUrl = typeof url === "string" ? url : String(url || "");
          if (this.__fstUrl) {
            recordSniffedUrl(this.__fstUrl);
          }
        } catch (_) {}
        return origOpen.apply(this, arguments);
      };

      window.XMLHttpRequest.prototype.send = function () {
        try {
          var xhr = this;
          var trackedUrl = xhr.__fstUrl || "";
          if (trackedUrl && isTargetApiUrl(trackedUrl)) {
            xhr.addEventListener(
              "load",
              function () {
                try {
                  if (xhr.responseType && xhr.responseType !== "" && xhr.responseType !== "text") {
                    if (xhr.responseType === "json" && xhr.response && typeof xhr.response === "object") {
                      recordInterceptedJson(JSON.stringify(xhr.response));
                    }
                    return;
                  }
                  if (typeof xhr.responseText === "string") {
                    recordInterceptedJson(xhr.responseText);
                  }
                } catch (_) {}
              },
              false
            );
          }
        } catch (_) {}
        return origSend.apply(this, arguments);
      };
    } catch (_) {}
  }

  function readElementText(id) {
    try {
      var el = document.getElementById(id);
      if (!el || !el.textContent) return null;
      var txt = el.textContent.trim();
      return txt || null;
    } catch (_) {
      return null;
    }
  }

  function readRenderData() {
    var raw = readElementText("RENDER_DATA");
    if (!raw) return null;
    try {
      return decodeURIComponent(raw);
    } catch (_) {
      return raw;
    }
  }

  function readRouterData() {
    try {
      if (window._ROUTER_DATA && typeof window._ROUTER_DATA === "object") {
        return JSON.stringify(window._ROUTER_DATA);
      }
      if (typeof window._ROUTER_DATA === "string" && window._ROUTER_DATA.trim()) {
        return window._ROUTER_DATA.trim();
      }
    } catch (_) {}
    return null;
  }

  function visibleViewportArea(el) {
    try {
      var r = el.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return 0;
      var vw = window.innerWidth || document.documentElement.clientWidth || 0;
      var vh = window.innerHeight || document.documentElement.clientHeight || 0;
      var left = Math.max(0, r.left);
      var right = Math.min(vw, r.right);
      var top = Math.max(0, r.top);
      var bottom = Math.min(vh, r.bottom);
      var w = Math.max(0, right - left);
      var h = Math.max(0, bottom - top);
      return w * h;
    } catch (_) {
      return 0;
    }
  }

  function isPostUrl(href) {
    if (!href || typeof href !== "string") return false;
    return (
      /\/(?:video|photo|note|v)\/\d{8,24}/i.test(href) ||
      /[?&]modal_id=\d{8,24}/i.test(href)
    );
  }

  function normalizePostLink(href) {
    var abs = toAbsoluteUrl(href);
    if (!abs) return null;
    if (isPostUrl(abs)) return abs;
    return null;
  }

  function extractIdFromElementTree(root) {
    if (!root || !root.querySelectorAll) return null;

    // 1. Direct links to /video/ID, /photo/ID, /note/ID, or ?modal_id=ID
    try {
      var links = root.querySelectorAll(
        'a[href*="/video/"], a[href*="/photo/"], a[href*="/note/"], a[href*="modal_id="]'
      );
      for (var i = 0; i < links.length; i++) {
        var norm = normalizePostLink(links[i].getAttribute("href") || links[i].href);
        if (norm) return norm;
      }
    } catch (_) {}

    // 2. Douyin data-e2e-vid / data-aweme-id / data-item-id / waterfall_item_<id> on active slide or search card
    try {
      var host = location.hostname || "";
      var vidAttr =
        (root.getAttribute &&
          (root.getAttribute("data-e2e-vid") ||
            root.getAttribute("data-aweme-id") ||
            root.getAttribute("data-item-id") ||
            root.getAttribute("data-vid"))) ||
        "";
      if (!vidAttr) {
        var withAttr = root.querySelector("[data-e2e-vid], [data-aweme-id], [data-item-id], [data-vid]");
        if (withAttr) {
          vidAttr =
            withAttr.getAttribute("data-e2e-vid") ||
            withAttr.getAttribute("data-aweme-id") ||
            withAttr.getAttribute("data-item-id") ||
            withAttr.getAttribute("data-vid") ||
            "";
        }
      }
      if (!vidAttr && root.id) {
        var wf = /waterfall_item_(\d{12,24})/.exec(root.id);
        if (wf) vidAttr = wf[1];
      }
      if (vidAttr && /^\d{12,24}$/.test(vidAttr.trim())) {
        if (/douyin/i.test(host)) {
          return "https://www.douyin.com/video/" + vidAttr.trim();
        }
        return "https://www.tiktok.com/video/" + vidAttr.trim();
      }
    } catch (_) {}

    // 3. TikTok xgwrapper-0-<id> or data-item-id attribute
    try {
      var xg = root.id && /xgwrapper-\d+-(\d{12,24})/.exec(root.id);
      if (!xg) {
        var xgEl = root.querySelector('[id^="xgwrapper-"]');
        if (xgEl && xgEl.id) {
          xg = /xgwrapper-\d+-(\d{12,24})/.exec(xgEl.id);
        }
      }
      if (xg && xg[1]) {
        if (/douyin/i.test(location.hostname || "")) {
          return "https://www.douyin.com/video/" + xg[1];
        }
        return "https://www.tiktok.com/video/" + xg[1];
      }
    } catch (_) {}

    return null;
  }

  function collectVideosAndActivePost() {
    var result = {
      videoUrls: [],
      videoWidth: 0,
      videoHeight: 0,
      activePostUrl: null
    };

    // If current page URL is already a specific post or modal_id, prefer it
    // unless a feed active slide overrides it? On a direct post URL, keep location.href.
    var currentIsPost = isPostUrl(location.href);
    if (currentIsPost) {
      result.activePostUrl = location.href;
    }

    var videos = [];
    try {
      videos = Array.prototype.slice.call(document.querySelectorAll("video"));
    } catch (_) {
      videos = [];
    }

    var scored = [];
    for (var i = 0; i < videos.length; i++) {
      var v = videos[i];
      var area = visibleViewportArea(v);
      var playing = !v.paused && !v.ended && v.readyState >= 2;
      var score = area + (playing ? 10000000 : 0);
      scored.push({ el: v, score: score, area: area, playing: playing });
    }

    scored.sort(function (a, b) {
      return b.score - a.score;
    });

    if (scored.length > 0 && scored[0].el) {
      result.videoWidth = Number(scored[0].el.videoWidth) || 0;
      result.videoHeight = Number(scored[0].el.videoHeight) || 0;
    }

    var seenUrls = Object.create(null);
    function addVideoUrl(raw) {
      var abs = toAbsoluteUrl(raw);
      if (!abs || seenUrls[abs]) return;
      seenUrls[abs] = true;
      result.videoUrls.push(abs);
    }

    for (var j = 0; j < scored.length; j++) {
      var vid = scored[j].el;
      if (vid.currentSrc) addVideoUrl(vid.currentSrc);
      if (vid.src) addVideoUrl(vid.src);
      try {
        var sources = vid.querySelectorAll("source");
        for (var k = 0; k < sources.length; k++) {
          if (sources[k].src) addVideoUrl(sources[k].src);
        }
      } catch (_) {}
    }

    // If we are on a feed/search/profile page (not already a specific post URL),
    // inspect the best visible/playing video's modal or ancestor chain to find its post URL.
    if (!result.activePostUrl) {
      // Check Douyin active feed slide or search/detail modal explicitly first
      try {
        var activeContainers = document.querySelectorAll(
          '[data-e2e="feed-active-video"], .swiper-slide-active, [data-e2e="video-detail"], [role="dialog"]'
        );
        for (var c = 0; c < activeContainers.length; c++) {
          var container = activeContainers[c];
          if (container.getAttribute("role") === "dialog" && !container.querySelector("video")) {
            continue;
          }
          var fromSlide = extractIdFromElementTree(container);
          if (fromSlide) {
            result.activePostUrl = fromSlide;
            break;
          }
        }
      } catch (_) {}

      // Walk ancestors of the primary visible/playing <video> (React/xgplayer wraps up to ~20 levels)
      if (!result.activePostUrl && scored.length > 0 && scored[0].score > 0) {
        var node = scored[0].el;
        for (var depth = 0; depth < 24 && node && node !== document.body; depth++) {
          var found = extractIdFromElementTree(node);
          if (found) {
            result.activePostUrl = found;
            break;
          }
          node = node.parentElement;
        }
      }
    }

    return result;
  }

  function collectPerformanceSniffed() {
    var combined = sniffedUrls.slice();
    var seen = Object.create(null);
    for (var i = 0; i < combined.length; i++) {
      seen[combined[i]] = true;
    }

    try {
      if (window.performance && typeof window.performance.getEntriesByType === "function") {
        var entries = window.performance.getEntriesByType("resource") || [];
        for (var j = entries.length - 1; j >= 0 && combined.length < MAX_SNIFFED; j--) {
          var name = entries[j] && entries[j].name;
          if (!name || seen[name]) continue;
          if (isVideoStreamUrl(name)) {
            seen[name] = true;
            combined.push(name);
          }
        }
      }
    } catch (_) {}

    return combined;
  }

  function detectVerification(title) {
    try {
      var ready = document.readyState === "complete";
      var captchaEl = document.querySelector(
        '#captcha_container, .captcha_verify_container, [class*="captcha_verify"], [id*="captcha"], .secsdk-captcha-drag-wrapper'
      );
      var titleHit = /verify|captcha|安全验证|验证码/i.test(title || "");
      var pathHit = /\/verify/i.test(location.pathname || "");
      return Boolean(ready && (captchaEl || titleHit || pathHit));
    } catch (_) {
      return false;
    }
  }

  function buildSnapshot() {
    var title = "";
    try {
      title = String(document.title || "").slice(0, 160);
    } catch (_) {}

    var tiktokJson = readElementText("__UNIVERSAL_DATA_FOR_REHYDRATION__");
    var renderJson = readRenderData();
    var routerJson = readRouterData();
    var mediaInfo = collectVideosAndActivePost();
    var sniffed = collectPerformanceSniffed();
    var verify = detectVerification(title);

    var htmlLength = 0;
    try {
      if (
        !tiktokJson &&
        !renderJson &&
        !routerJson &&
        interceptedJsons.length === 0 &&
        document.documentElement
      ) {
        htmlLength = (document.documentElement.outerHTML || "").length;
      } else if (document.documentElement) {
        htmlLength = (document.documentElement.innerHTML || "").length;
      }
    } catch (_) {
      htmlLength = 0;
    }

    return {
      url: location.href,
      activePostUrl: mediaInfo.activePostUrl || null,
      title: title,
      tiktokJson: tiktokJson,
      renderJson: renderJson,
      routerJson: routerJson,
      interceptedJsons: interceptedJsons.slice(),
      videoUrls: mediaInfo.videoUrls,
      videoWidth: mediaInfo.videoWidth,
      videoHeight: mediaInfo.videoHeight,
      sniffed: sniffed,
      htmlLength: htmlLength,
      verify: verify
    };
  }

  var trackedCurrentUrl = location.href;

  function refreshCurrentUrl() {
    try {
      var href = location.href || "";
      if (/\/(?:video|photo|note|v)\/\d+|[?&]modal_id=\d+/i.test(href)) {
        trackedCurrentUrl = href;
      } else {
        var media = collectVideosAndActivePost();
        trackedCurrentUrl = (media && media.activePostUrl) || href;
      }
      window.__FAST_SNAP_TIK_CURRENT_URL__ = trackedCurrentUrl;
    } catch (_) {}
    return trackedCurrentUrl;
  }

  function wrapHistoryMethod(name) {
    try {
      var orig = history[name];
      if (typeof orig !== "function") return;
      history[name] = function () {
        var ret = orig.apply(this, arguments);
        setTimeout(refreshCurrentUrl, 60);
        return ret;
      };
    } catch (_) {}
  }

  wrapHistoryMethod("pushState");
  wrapHistoryMethod("replaceState");
  window.addEventListener("popstate", function () { setTimeout(refreshCurrentUrl, 60); }, true);
  window.addEventListener("hashchange", function () { setTimeout(refreshCurrentUrl, 60); }, true);

  var scrollRefreshTimer = null;
  function scheduleRefreshCurrentUrl() {
    if (scrollRefreshTimer) return;
    scrollRefreshTimer = setTimeout(function () {
      scrollRefreshTimer = null;
      refreshCurrentUrl();
    }, 250);
  }
  window.addEventListener("scroll", scheduleRefreshCurrentUrl, { passive: true, capture: true });
  document.addEventListener("play", scheduleRefreshCurrentUrl, true);
  refreshCurrentUrl();

  window.__FAST_SNAP_TIK_GET_CURRENT_URL__ = refreshCurrentUrl;
  window.__FAST_SNAP_TIK_SNAPSHOT__ = buildSnapshot;
})();
