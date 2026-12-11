import {
  APP_NAME,
  DEFAULT_SETTINGS,
  VERSION_CODE,
  VERSION_NAME,
} from "../core/constants.js";
import { ChangelogParser } from "../core/changelog.js";
import { ErrorInfo } from "../core/error_info.js";
import { ExportOptions, MediaKind } from "../core/export_options.js";
import { AppLanguage, LanguagePolicy, formatError, t } from "../core/i18n.js";
import { LinkParser, Platform } from "../core/link_parser.js";
import { LogFormat, LogLevel } from "../core/log_redactor.js";

const DOWNLOAD_POLL_INTERVAL_MS = 450;

const state = {
  screen: "home",
  settings: { ...DEFAULT_SETTINGS },
  lang: AppLanguage.EN,
  theme: "white",
  history: [],
  logs: [],
  logFilter: "ALL",
  logConfirmVisible: false,

  extracting: false,
  errorInfo: null,
  errorText: "",

  sourceUrl: "",
  platform: null,
  info: null,
  options: [],
  selectedVideoOptionId: null,
  selectedPhotos: new Set(),

  activeJobId: null,
  activeJobOptionId: null,
  downloadStatus: null,
  lastDoneStatus: null,
  lastDoneOptionId: null,

  changelogReleases: null,
  changelogLang: null,
  changelogError: false,
};

let pollTimer = null;
let toastTimer = null;

// ---------------------------------------------------------------------------
// DOM Helpers & Runtime Messaging
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);

function sendMessage(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          resolve({
            ok: false,
            errorMessage: chrome.runtime.lastError.message || "Runtime error",
          });
          return;
        }
        resolve(response || { ok: false, errorMessage: "Empty response" });
      });
    } catch (err) {
      resolve({ ok: false, errorMessage: err?.message || String(err) });
    }
  });
}

function showToast(message) {
  const el = $("toast");
  if (!el || !message) return;
  el.textContent = message;
  el.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add("hidden");
    toastTimer = null;
  }, 2600);
}

// ---------------------------------------------------------------------------
// Theme & Language
// ---------------------------------------------------------------------------

function resolveEffectiveTheme(storedTheme) {
  if (storedTheme === "white" || storedTheme === "black") {
    return storedTheme;
  }
  const prefersDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  return prefersDark ? "black" : "white";
}

function applyTheme() {
  state.theme = resolveEffectiveTheme(state.settings.theme);
  document.documentElement.dataset.theme = state.theme;
  const whiteRadio = $("theme-white");
  const blackRadio = $("theme-black");
  if (whiteRadio) whiteRadio.checked = state.theme === "white";
  if (blackRadio) blackRadio.checked = state.theme === "black";
}

function applyLanguage() {
  state.lang = LanguagePolicy.resolve(state.settings.language, navigator.language);
  document.documentElement.lang = state.lang;
  const viRadio = $("lang-vi");
  const enRadio = $("lang-en");
  if (viRadio) viRadio.checked = state.lang === AppLanguage.VI;
  if (enRadio) enRadio.checked = state.lang === AppLanguage.EN;
}

function formatBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDuration(sec) {
  const total = Math.floor(Number(sec) || 0);
  if (total <= 0) return "";
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${rem < 10 ? "0" : ""}${rem}`;
}

function formatAuthor(author) {
  const raw = String(author || "").trim();
  if (!raw) return "";
  return raw.startsWith("@") ? raw : `@${raw}`;
}

function localizeOptionTitle(opt) {
  const lang = state.lang;
  if (!opt) return "";
  switch (opt.id) {
    case ExportOptions.VIDEO_720:
      return t(lang, "option_mp4_720");
    case ExportOptions.VIDEO_1080:
      return t(lang, "option_mp4_1080");
    case ExportOptions.VIDEO_MAX:
      return opt.media?.quality
        ? t(lang, "option_mp4_max_quality", { quality: opt.media.quality })
        : t(lang, "option_mp4_max");
    case ExportOptions.AUDIO:
      return t(lang, "option_audio");
    default:
      return opt.title || opt.id;
  }
}

function localizeDisabledReason(opt) {
  const lang = state.lang;
  if (!opt) return "";
  switch (opt.id) {
    case ExportOptions.VIDEO_720:
      return t(lang, "reason_no_720");
    case ExportOptions.VIDEO_1080:
      return t(lang, "reason_no_1080");
    case ExportOptions.VIDEO_MAX:
      return t(lang, "reason_no_stream");
    case ExportOptions.AUDIO:
      return t(lang, "reason_no_audio");
    default:
      return opt.disabledReason || "";
  }
}

function localizeHistoryStatus(status) {
  const lang = state.lang;
  if (status === "complete") return t(lang, "status_completed");
  if (status === "cancelled" || status === "canceled") return t(lang, "status_canceled");
  return t(lang, "status_failed");
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

function showScreen(name) {
  state.screen = name;
  document.querySelectorAll(".screen").forEach((el) => {
    el.classList.toggle("active", el.dataset.screen === name);
  });

  if (name === "settings") {
    renderSettingsSummary();
  } else if (name === "history") {
    refreshStateAndRender("history");
  } else if (name === "log") {
    state.logConfirmVisible = false;
    refreshStateAndRender("log");
  } else if (name === "updates") {
    loadChangelogIfNeeded();
  }
}

async function refreshStateAndRender(target) {
  const res = await sendMessage({ type: "GET_STATE" });
  if (res && res.ok) {
    state.settings = { ...DEFAULT_SETTINGS, ...(res.settings || {}) };
    state.history = Array.isArray(res.history) ? res.history : [];
    state.logs = Array.isArray(res.logs) ? res.logs : [];
  }
  applyTheme();
  applyLanguage();
  renderSettingsSummary();
  if (target === "history") renderHistory();
  if (target === "log") renderLogs();
}

// ---------------------------------------------------------------------------
// Rendering — Static & Localized Labels
// ---------------------------------------------------------------------------

function renderStaticStrings() {
  const lang = state.lang;

  document.title = t(lang, "app_name");
  $("app-title").textContent = t(lang, "app_name");
  $("btn-open-settings").setAttribute("aria-label", t(lang, "settings_title"));
  $("btn-open-settings").setAttribute("title", t(lang, "settings_title"));

  document.querySelectorAll("[data-back]").forEach((btn) => {
    btn.setAttribute("aria-label", t(lang, "action_back"));
    btn.setAttribute("title", t(lang, "action_back"));
  });

  // Home
  $("link-input").placeholder = t(lang, "input_placeholder");
  $("btn-paste").textContent = t(lang, "action_paste");
  $("btn-clear").textContent = t(lang, "action_clear");
  $("btn-extract").textContent = t(lang, "btn_remove_watermark");
  $("btn-retry").textContent = t(lang, "btn_retry");
  $("btn-download-video").textContent = t(lang, "btn_download");
  $("photo-extra-title").textContent = t(lang, "photos_other_title");
  $("btn-cancel-download").textContent = t(lang, "action_cancel");
  $("btn-open-file").textContent = t(lang, "action_open");
  $("btn-share-copy").textContent = t(lang, "action_share_copy");
  $("btn-open-folder").textContent = t(lang, "action_open_folder");
  $("btn-download-again").textContent = t(lang, "btn_download_again");

  // Settings
  $("settings-title").textContent = t(lang, "settings_title");
  $("label-nav-about").textContent = t(lang, "settings_about");
  $("label-nav-theme").textContent = t(lang, "settings_theme");
  $("label-nav-history").textContent = t(lang, "settings_history");
  $("label-nav-log").textContent = t(lang, "settings_log");
  $("label-nav-updates").textContent = t(lang, "settings_updates");
  $("label-nav-language").textContent = t(lang, "settings_language");

  // About
  $("about-title").textContent = t(lang, "settings_about");
  $("about-app-name").textContent = APP_NAME;
  $("about-version").textContent = t(lang, "about_version", { version: VERSION_NAME });
  $("about-desc").textContent = t(lang, "about_description");
  $("about-douyin").textContent = t(lang, "about_douyin");
  $("about-copyright").textContent = t(lang, "about_note");
  $("about-owner").textContent = t(lang, "about_owner");

  // Theme
  $("theme-title").textContent = t(lang, "settings_theme");
  $("label-theme-white").textContent = t(lang, "theme_white");
  $("label-theme-black").textContent = t(lang, "theme_black");

  // History
  $("history-title").textContent = t(lang, "settings_history");
  $("history-empty").textContent = t(lang, "history_empty");

  // Log
  $("log-title").textContent = t(lang, "settings_log");
  $("label-log-enabled").textContent = t(lang, "log_switch_label");
  $("filter-all").textContent = t(lang, "log_filter_all");
  $("filter-error").textContent = t(lang, "log_level_error");
  $("filter-warn").textContent = t(lang, "log_level_warn");
  $("filter-info").textContent = t(lang, "log_level_info");
  $("btn-log-copy").textContent = t(lang, "action_copy");
  $("btn-log-export").textContent = t(lang, "action_export");
  $("btn-log-clear").textContent = t(lang, "action_clear");
  $("log-confirm-msg").textContent = t(lang, "log_clear_message");
  $("btn-log-clear-cancel").textContent = t(lang, "action_cancel");
  $("btn-log-clear-confirm").textContent = t(lang, "action_clear");

  // Updates
  $("updates-title").textContent = t(lang, "settings_updates");

  // Language
  $("language-title").textContent = t(lang, "settings_language");
  $("label-lang-vi").textContent = "Tiếng Việt";
  $("label-lang-en").textContent = "English";
}

function renderSettingsSummary() {
  const lang = state.lang;
  $("toggle-log-enabled").checked = state.settings.logEnabled !== false;

  $("sub-nav-about").textContent = `v${VERSION_NAME}`;
  $("sub-nav-theme").textContent =
    state.theme === "black" ? t(lang, "theme_black") : t(lang, "theme_white");
  $("sub-nav-history").textContent = String(state.history.length);
  $("sub-nav-log").textContent =
    state.settings.logEnabled === false
      ? t(lang, "log_disabled")
      : t(lang, "log_lines_count", { count: state.logs.length });
  $("sub-nav-updates").textContent = t(lang, "updates_version_build", {
    version: VERSION_NAME,
    build: VERSION_CODE,
  });
  $("sub-nav-language").textContent =
    state.lang === AppLanguage.VI ? "Tiếng Việt" : "English";
}

// ---------------------------------------------------------------------------
// Rendering — Home Screen
// ---------------------------------------------------------------------------

function isPhotoPost(info) {
  return Boolean(info && Array.isArray(info.images) && info.images.length > 0);
}

function renderHome() {
  const lang = state.lang;

  // Loading state
  const loadingCard = $("loading-card");
  if (state.extracting) {
    $("loading-stage").textContent = t(lang, "stage_extracting");
    loadingCard.classList.remove("hidden");
  } else {
    loadingCard.classList.add("hidden");
  }

  $("btn-extract").disabled = state.extracting;

  // Error state
  const errorCard = $("error-card");
  if (!state.extracting && (state.errorInfo || state.errorText)) {
    $("error-message").textContent = state.errorInfo
      ? formatError(lang, state.errorInfo)
      : state.errorText;
    errorCard.classList.remove("hidden");
  } else {
    errorCard.classList.add("hidden");
  }

  // Result card
  const resultCard = $("result-card");
  if (!state.info) {
    resultCard.classList.add("hidden");
    return;
  }
  resultCard.classList.remove("hidden");

  const info = state.info;
  const poster = $("result-poster");
  if (info.posterUrl) {
    poster.src = info.posterUrl;
    poster.classList.remove("hidden");
  } else {
    poster.removeAttribute("src");
    poster.classList.add("hidden");
  }

  $("result-title").textContent = info.title || info.id || APP_NAME;
  $("result-author").textContent = formatAuthor(info.author);

  const durationEl = $("result-duration");
  const dur = formatDuration(info.durationSec);
  if (dur) {
    durationEl.textContent = dur;
    durationEl.classList.remove("hidden");
  } else {
    durationEl.classList.add("hidden");
  }

  if (isPhotoPost(info)) {
    $("video-section").classList.add("hidden");
    $("photo-section").classList.remove("hidden");
    renderPhotoSection();
  } else {
    $("photo-section").classList.add("hidden");
    $("video-section").classList.remove("hidden");
    renderVideoSection();
  }

  renderDownloadStatus();
}

function renderVideoSection() {
  const list = $("video-options-list");
  list.textContent = "";

  const isBusy = Boolean(state.activeJobId);
  let hasEnabled = false;

  for (const opt of state.options) {
    if (opt.enabled) hasEnabled = true;

    const label = document.createElement("label");
    label.className = "option-item";
    if (!opt.enabled) label.classList.add("disabled");
    if (opt.enabled && opt.id === state.selectedVideoOptionId) {
      label.classList.add("selected");
    }

    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "export-option";
    radio.value = opt.id;
    radio.disabled = !opt.enabled || isBusy;
    radio.checked = opt.enabled && opt.id === state.selectedVideoOptionId;
    radio.addEventListener("change", () => {
      state.selectedVideoOptionId = opt.id;
      renderVideoSection();
    });

    const infoWrap = document.createElement("div");
    infoWrap.className = "option-info";

    const titleEl = document.createElement("span");
    titleEl.className = "option-title";
    titleEl.textContent = localizeOptionTitle(opt);

    const metaEl = document.createElement("span");
    metaEl.className = "option-meta";
    if (opt.enabled && opt.media) {
      const parts = [];
      if (opt.media.resolution) parts.push(opt.media.resolution);
      if (opt.media.isHevc) parts.push("H.265");
      const sizeStr = formatBytes(opt.media.sizeBytes);
      if (sizeStr) parts.push(sizeStr);
      metaEl.textContent = parts.join(" · ");
    } else {
      metaEl.textContent = localizeDisabledReason(opt);
    }

    infoWrap.append(titleEl, metaEl);
    label.append(radio, infoWrap);
    list.appendChild(label);
  }

  const dlBtn = $("btn-download-video");
  dlBtn.disabled = isBusy || !hasEnabled || !state.selectedVideoOptionId;
}

function renderPhotoSection() {
  const lang = state.lang;
  const images = state.info?.images || [];
  const total = images.length;
  const isBusy = Boolean(state.activeJobId);

  const btnAll = $("btn-download-all");
  btnAll.textContent = t(lang, "photos_download_all", { count: total });
  btnAll.disabled = isBusy || total === 0;

  const allSelected = total > 0 && state.selectedPhotos.size === total;
  const btnSelectToggle = $("btn-select-toggle");
  btnSelectToggle.textContent = allSelected
    ? t(lang, "photo_select_none")
    : t(lang, "photo_select_all");
  btnSelectToggle.disabled = isBusy || total === 0;

  const btnSelected = $("btn-download-selected");
  if (state.selectedPhotos.size > 0) {
    btnSelected.textContent = t(lang, "photo_download_selected", {
      count: state.selectedPhotos.size,
    });
    btnSelected.classList.remove("hidden");
    btnSelected.disabled = isBusy;
  } else {
    btnSelected.classList.add("hidden");
  }

  const photoList = $("photo-list");
  photoList.textContent = "";

  images.forEach((img, index) => {
    const row = document.createElement("div");
    row.className = "photo-row";

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = state.selectedPhotos.has(index);
    cb.disabled = isBusy;
    cb.addEventListener("change", () => {
      if (cb.checked) {
        state.selectedPhotos.add(index);
      } else {
        state.selectedPhotos.delete(index);
      }
      renderPhotoSection();
    });

    const thumb = document.createElement("img");
    thumb.className = "photo-thumb";
    thumb.alt = "";
    if (Array.isArray(img.urls) && img.urls[0]) {
      thumb.src = img.urls[0];
    }

    const infoDiv = document.createElement("div");
    infoDiv.className = "photo-info";

    const titleRow = document.createElement("div");
    titleRow.className = "photo-title-row";

    const nameSpan = document.createElement("span");
    nameSpan.className = "photo-name";
    nameSpan.textContent = t(lang, "photo_n", { n: index + 1 });
    titleRow.appendChild(nameSpan);

    const isLive = Boolean(img.isLive || (Array.isArray(img.clipUrls) && img.clipUrls.length > 0));
    if (isLive) {
      const liveBadge = document.createElement("span");
      liveBadge.className = "live-badge";
      liveBadge.textContent = t(lang, "photo_live_badge");
      titleRow.appendChild(liveBadge);
    }

    infoDiv.appendChild(titleRow);

    if (img.width > 0 && img.height > 0) {
      const dims = document.createElement("span");
      dims.className = "photo-dims";
      dims.textContent = `${img.width}x${img.height}`;
      infoDiv.appendChild(dims);
    }

    const actions = document.createElement("div");
    actions.className = "photo-actions";

    const dlBtn = document.createElement("button");
    dlBtn.type = "button";
    dlBtn.className = "btn btn-secondary btn-xs";
    dlBtn.textContent = t(lang, "action_download");
    dlBtn.disabled = isBusy;
    dlBtn.addEventListener("click", () => startDownload(ExportOptions.imageId(index)));
    actions.appendChild(dlBtn);

    if (isLive) {
      const liveBtn = document.createElement("button");
      liveBtn.type = "button";
      liveBtn.className = "btn btn-secondary btn-xs";
      liveBtn.textContent = t(lang, "photo_download_live");
      liveBtn.disabled = isBusy;
      liveBtn.addEventListener("click", () => startDownload(ExportOptions.clipId(index)));
      actions.appendChild(liveBtn);
    }

    row.append(cb, thumb, infoDiv, actions);
    photoList.appendChild(row);
  });

  // More from this post (video / audio options attached to a photo post)
  const extraOpts = state.options.filter(
    (opt) => opt.enabled && !ExportOptions.isImageOption(opt.id) && opt.id !== ExportOptions.IMAGE_ALL
  );
  const extraSection = $("photo-extra-section");
  const extraList = $("photo-extra-list");
  extraList.textContent = "";

  if (extraOpts.length > 0) {
    extraSection.classList.remove("hidden");
    for (const opt of extraOpts) {
      const row = document.createElement("div");
      row.className = "extra-row";

      const metaWrap = document.createElement("div");
      metaWrap.className = "option-info";

      const titleEl = document.createElement("span");
      titleEl.className = "option-title";
      titleEl.textContent = localizeOptionTitle(opt);

      const metaEl = document.createElement("span");
      metaEl.className = "option-meta";
      metaEl.textContent = [
        opt.media?.resolution,
        opt.media?.isHevc ? "H.265" : "",
        formatBytes(opt.media?.sizeBytes),
      ]
        .filter(Boolean)
        .join(" · ");

      metaWrap.append(titleEl, metaEl);

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-secondary btn-xs";
      btn.textContent = t(lang, "action_download");
      btn.disabled = isBusy;
      btn.addEventListener("click", () => startDownload(opt.id));

      row.append(metaWrap, btn);
      extraList.appendChild(row);
    }
  } else {
    extraSection.classList.add("hidden");
  }
}

function renderDownloadStatus() {
  const lang = state.lang;
  const progressCard = $("download-progress-card");
  const doneCard = $("download-done-card");

  if (state.activeJobId && state.downloadStatus) {
    const st = state.downloadStatus;
    progressCard.classList.remove("hidden");
    doneCard.classList.add("hidden");

    const pct = Math.max(0, Math.min(100, Math.round((Number(st.progress) || 0) * 100)));
    $("download-progress-label").textContent = st.label || t(lang, "stage_downloading");
    $("download-progress-pct").textContent = st.indeterminate ? "…" : `${pct}%`;

    const track = progressCard.querySelector(".progress-track");
    const fill = $("download-progress-fill");
    if (st.indeterminate) {
      track.classList.add("indeterminate");
      fill.style.width = "38%";
    } else {
      track.classList.remove("indeterminate");
      fill.style.width = `${pct}%`;
    }
    return;
  }

  progressCard.classList.add("hidden");

  if (state.lastDoneStatus && state.lastDoneStatus.state === "complete") {
    const done = state.lastDoneStatus;
    doneCard.classList.remove("hidden");

    const isPic = done.mediaKind === MediaKind.IMAGE;
    const label = done.label || "";
    if (isPic) {
      $("download-done-msg").textContent = label
        ? t(lang, "saved_pictures_label", { label })
        : t(lang, "saved_pictures");
    } else {
      $("download-done-msg").textContent = label
        ? t(lang, "saved_downloads_label", { label })
        : t(lang, "saved_downloads");
    }

    const hasDownloadId = Number.isFinite(Number(done.downloadId));
    $("btn-open-file").disabled = !hasDownloadId;
    $("btn-open-folder").disabled = !hasDownloadId;
    $("btn-download-again").disabled = !state.lastDoneOptionId;
  } else {
    doneCard.classList.add("hidden");
  }
}

// ---------------------------------------------------------------------------
// Rendering — History, Logs, Updates
// ---------------------------------------------------------------------------

function renderHistory() {
  const lang = state.lang;
  const listEl = $("history-list");
  const emptyEl = $("history-empty");
  listEl.textContent = "";

  if (!state.history || state.history.length === 0) {
    emptyEl.classList.remove("hidden");
    return;
  }
  emptyEl.classList.add("hidden");

  for (const item of state.history) {
    const card = document.createElement("div");
    card.className = "card history-item";

    const top = document.createElement("div");
    top.className = "history-top";

    const title = document.createElement("div");
    title.className = "history-title";
    title.textContent = item.title || item.filename || APP_NAME;

    const status = document.createElement("span");
    status.className = `history-status ${item.status === "complete" ? "ok" : "err"}`;
    status.textContent = localizeHistoryStatus(item.status);

    top.append(title, status);

    const meta = document.createElement("div");
    meta.className = "history-meta";
    const metaParts = [];
    if (item.author) metaParts.push(formatAuthor(item.author));
    if (item.timestamp) metaParts.push(LogFormat.time(item.timestamp));
    if (item.label) metaParts.push(item.label);
    meta.textContent = metaParts.join(" · ");

    const actions = document.createElement("div");
    actions.className = "history-actions";

    const hasId = Number.isFinite(Number(item.downloadId));

    const openBtn = document.createElement("button");
    openBtn.type = "button";
    openBtn.className = "btn btn-secondary btn-xs";
    openBtn.textContent = t(lang, "action_open");
    openBtn.disabled = !hasId;
    openBtn.addEventListener("click", () => handleOpenDownload(item.downloadId));

    const folderBtn = document.createElement("button");
    folderBtn.type = "button";
    folderBtn.className = "btn btn-secondary btn-xs";
    folderBtn.textContent = t(lang, "action_open_folder");
    folderBtn.disabled = !hasId;
    folderBtn.addEventListener("click", () => handleOpenFolder(item.downloadId));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-ghost btn-xs";
    delBtn.textContent = t(lang, "action_delete");
    delBtn.addEventListener("click", async () => {
      const res = await sendMessage({ type: "DELETE_HISTORY", id: item.id });
      if (res && res.ok) {
        state.history = Array.isArray(res.history) ? res.history : [];
        renderHistory();
        renderSettingsSummary();
      }
    });

    actions.append(openBtn, folderBtn, delBtn);
    card.append(top, meta, actions);
    listEl.appendChild(card);
  }
}

function getFilteredLogs() {
  const filterLevel = state.logFilter === "ALL" ? null : state.logFilter;
  return LogFormat.filter(state.logs, filterLevel);
}

function renderLogs() {
  const lang = state.lang;
  $("toggle-log-enabled").checked = state.settings.logEnabled !== false;

  document.querySelectorAll("[data-log-filter]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.logFilter === state.logFilter);
  });

  const filtered = getFilteredLogs();
  $("log-count").textContent = t(lang, "log_lines_count", { count: filtered.length });

  const confirmBar = $("log-confirm-bar");
  confirmBar.classList.toggle("hidden", !state.logConfirmVisible);

  const listEl = $("log-list");
  const emptyEl = $("log-empty");
  listEl.textContent = "";

  if (filtered.length === 0) {
    emptyEl.textContent =
      state.settings.logEnabled === false ? t(lang, "log_disabled") : t(lang, "log_empty");
    emptyEl.classList.remove("hidden");
    return;
  }
  emptyEl.classList.add("hidden");

  for (const entry of filtered) {
    const row = document.createElement("div");
    row.className = `log-entry level-${entry.level || LogLevel.INFO}`;
    row.textContent = LogFormat.line(entry);
    listEl.appendChild(row);
  }
}

async function loadChangelogIfNeeded(force = false) {
  if (!force && state.changelogReleases && state.changelogLang === state.lang) {
    renderUpdates();
    return;
  }

  const assetPath =
    state.lang === AppLanguage.VI ? "assets/changelog.md" : "assets/changelog.en.md";
  state.changelogLang = state.lang;
  state.changelogError = false;

  try {
    const url = chrome.runtime.getURL(assetPath);
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    state.changelogReleases = ChangelogParser.parse(text);
  } catch {
    state.changelogReleases = [];
    state.changelogError = true;
  }
  renderUpdates();
}

function renderUpdates() {
  const lang = state.lang;
  const container = $("updates-list");
  container.textContent = "";

  if (state.changelogError || !state.changelogReleases || state.changelogReleases.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = t(lang, "updates_load_failed");
    container.appendChild(empty);
    return;
  }

  for (const rel of state.changelogReleases) {
    const card = document.createElement("div");
    card.className = "card release-card";

    const heading = document.createElement("div");
    heading.className = "release-version";
    const isCurrent = rel.versionCode === VERSION_CODE;
    heading.textContent = isCurrent
      ? t(lang, "updates_entry_current", {
          version: rel.versionName,
          build: rel.versionCode,
        })
      : t(lang, "updates_version_build", {
          version: rel.versionName,
          build: rel.versionCode,
        });

    const ul = document.createElement("ul");
    ul.className = "release-items";
    for (const item of rel.items || []) {
      const li = document.createElement("li");
      li.textContent = item;
      ul.appendChild(li);
    }

    card.append(heading, ul);
    container.appendChild(card);
  }
}

function renderAll() {
  renderStaticStrings();
  renderSettingsSummary();
  renderHome();
  if (state.screen === "history") renderHistory();
  if (state.screen === "log") renderLogs();
  if (state.screen === "updates") loadChangelogIfNeeded();
}

// ---------------------------------------------------------------------------
// Extraction & Download Flows
// ---------------------------------------------------------------------------

function pickDefaultVideoOption(options) {
  const enabled = (options || []).filter((o) => o && o.enabled);
  if (enabled.length === 0) return null;
  const preferredOrder = [
    ExportOptions.VIDEO_1080,
    ExportOptions.VIDEO_MAX,
    ExportOptions.VIDEO_720,
    ExportOptions.AUDIO,
  ];
  for (const id of preferredOrder) {
    const match = enabled.find((o) => o.id === id);
    if (match) return match.id;
  }
  return enabled[0].id;
}

function applyExtractResult(res) {
  state.extracting = false;
  if (!res || !res.ok) {
    state.info = null;
    state.options = [];
    state.selectedVideoOptionId = null;
    state.selectedPhotos.clear();
    state.errorInfo = res?.error || ErrorInfo.fromError(res?.errorMessage || "");
    state.errorText = "";
    renderHome();
    return;
  }

  state.errorInfo = null;
  state.errorText = "";
  state.sourceUrl = res.sourceUrl || $("link-input").value.trim();
  state.platform = res.platform || LinkParser.platformOf(state.sourceUrl);
  state.info = res.info;
  state.options = Array.isArray(res.options) ? res.options : ExportOptions.build(res.info);
  state.selectedVideoOptionId = pickDefaultVideoOption(state.options);
  state.selectedPhotos.clear();
  state.lastDoneStatus = null;
  state.lastDoneOptionId = null;

  if (state.sourceUrl && !$("link-input").value.trim()) {
    $("link-input").value = state.sourceUrl;
  }

  renderHome();
}

async function runExtractActiveTab(tabId) {
  state.extracting = true;
  state.errorInfo = null;
  state.errorText = "";
  state.lastDoneStatus = null;
  renderHome();

  const res = await sendMessage({ type: "EXTRACT_ACTIVE_TAB", tabId });
  applyExtractResult(res);
}

async function runExtractUrl(rawInput) {
  const cleaned = LinkParser.findSupportedUrl(rawInput);
  if (!cleaned) {
    state.extracting = false;
    state.info = null;
    state.options = [];
    state.errorInfo = ErrorInfo.INVALID_LINK;
    state.errorText = "";
    renderHome();
    return;
  }

  state.extracting = true;
  state.errorInfo = null;
  state.errorText = "";
  state.lastDoneStatus = null;
  renderHome();

  const res = await sendMessage({ type: "EXTRACT_URL", input: cleaned });
  applyExtractResult(res);
}

function stopDownloadPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function handleDownloadStatusUpdate(status) {
  if (!status || !state.activeJobId || status.jobId !== state.activeJobId) {
    return;
  }

  state.downloadStatus = status;

  if (status.state === "in_progress") {
    renderDownloadStatus();
    return;
  }

  // Terminal state
  stopDownloadPolling();
  const finishedOptionId = state.activeJobOptionId;
  state.activeJobId = null;
  state.activeJobOptionId = null;

  if (status.state === "complete") {
    state.lastDoneStatus = status;
    state.lastDoneOptionId = finishedOptionId;
    state.errorInfo = null;
    state.errorText = "";
    refreshStateAndRender(state.screen);
  } else if (status.state === "cancelled" || status.state === "canceled") {
    state.lastDoneStatus = null;
    showToast(t(state.lang, "download_canceled"));
  } else {
    state.lastDoneStatus = null;
    state.errorInfo = null;
    state.errorText = status.errorMessage
      ? `${t(state.lang, "download_failed_generic")} (${status.errorMessage})`
      : t(state.lang, "download_failed_generic");
  }

  renderHome();
}

function startDownloadPolling(jobId) {
  stopDownloadPolling();
  pollTimer = setInterval(async () => {
    if (state.activeJobId !== jobId) {
      stopDownloadPolling();
      return;
    }
    const res = await sendMessage({ type: "GET_DOWNLOAD_STATUS", jobId });
    if (res && res.ok && res.status) {
      handleDownloadStatusUpdate(res.status);
    }
  }, DOWNLOAD_POLL_INTERVAL_MS);
}

async function startDownload(optionId) {
  if (!state.info || !optionId || state.activeJobId) return;

  state.errorInfo = null;
  state.errorText = "";
  state.lastDoneStatus = null;

  const res = await sendMessage({
    type: "START_DOWNLOAD",
    sourceUrl: state.sourceUrl || $("link-input").value.trim(),
    info: state.info,
    optionId,
  });

  if (!res || !res.ok || !res.jobId) {
    state.errorInfo = res?.error || null;
    state.errorText = res?.error
      ? ""
      : res?.errorMessage || t(state.lang, "download_failed_generic");
    renderHome();
    return;
  }

  state.activeJobId = res.jobId;
  state.activeJobOptionId = optionId;
  state.downloadStatus = res.status || {
    jobId: res.jobId,
    state: "in_progress",
    progress: 0,
    indeterminate: true,
    label: t(state.lang, "stage_preparing"),
  };

  renderHome();
  startDownloadPolling(res.jobId);
}

async function handleCancelDownload() {
  if (!state.activeJobId) return;
  await sendMessage({ type: "CANCEL_DOWNLOAD", jobId: state.activeJobId });
}

async function handleOpenDownload(downloadId) {
  const res = await sendMessage({ type: "OPEN_DOWNLOAD", downloadId });
  if (!res || !res.ok) {
    showToast(t(state.lang, "toast_open_failed"));
  }
}

async function handleOpenFolder(downloadId) {
  const res = await sendMessage({ type: "SHOW_IN_FOLDER", downloadId });
  if (!res || !res.ok) {
    showToast(t(state.lang, "toast_open_failed"));
  }
}

// ---------------------------------------------------------------------------
// Share / Copy (Photos -> PNG clipboard; Videos -> navigator.share or URL copy)
// ---------------------------------------------------------------------------

function dataUrlToPngBlob(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("PNG conversion failed"));
        }, "image/png");
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("Image decode failed"));
    img.src = dataUrl;
  });
}

async function handleShareOrCopy() {
  const done = state.lastDoneStatus;
  if (!done) return;
  const lang = state.lang;

  if (done.mediaKind === MediaKind.IMAGE && done.mediaUrl) {
    try {
      const res = await sendMessage({
        type: "FETCH_MEDIA_DATA_URL",
        url: done.mediaUrl,
        referer: done.referer || "",
      });
      if (!res || !res.ok || !res.dataUrl) {
        throw new Error(res?.errorMessage || "Fetch failed");
      }
      const pngBlob = await dataUrlToPngBlob(res.dataUrl);
      if (typeof ClipboardItem === "function" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
        showToast(t(lang, "toast_image_copied"));
        return;
      }
      throw new Error("Clipboard image write unavailable");
    } catch {
      // Fallback: copy source link
      try {
        await navigator.clipboard.writeText(state.sourceUrl || done.filename || "");
        showToast(t(lang, "toast_copied"));
      } catch {
        showToast(t(lang, "toast_share_failed"));
      }
    }
    return;
  }

  // Video / Audio share flow: try navigator.share with File, fallback to copying URL/filename
  if (typeof navigator.share === "function" && done.mediaUrl) {
    try {
      const res = await sendMessage({
        type: "FETCH_MEDIA_DATA_URL",
        url: done.mediaUrl,
        referer: done.referer || "",
      });
      if (res && res.ok && res.dataUrl) {
        const fetched = await fetch(res.dataUrl);
        const blob = await fetched.blob();
        const ext = done.mediaKind === MediaKind.AUDIO ? "m4a" : "mp4";
        const fileName = (done.filename || `fast-snap-tik.${ext}`).split(/[\\/]/).pop();
        const file = new File([blob], fileName, { type: res.mime || blob.type || "video/mp4" });
        if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: state.info?.title || APP_NAME,
          });
          showToast(t(lang, "toast_video_shared"));
          return;
        }
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }

  const fallbackText = state.sourceUrl || done.filename || "";
  if (fallbackText && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(fallbackText);
      showToast(t(lang, "toast_video_link_copied"));
      return;
    } catch {
      // fall through
    }
  }
  showToast(t(lang, "toast_share_failed"));
}

// ---------------------------------------------------------------------------
// Settings Updates & Log Actions
// ---------------------------------------------------------------------------

async function updateSettings(patch) {
  const res = await sendMessage({ type: "UPDATE_SETTINGS", settings: patch });
  if (res && res.ok && res.settings) {
    state.settings = { ...DEFAULT_SETTINGS, ...res.settings };
  } else {
    state.settings = { ...state.settings, ...patch };
  }
  applyTheme();
  applyLanguage();
  renderAll();
}

async function handleCopyLogs() {
  const filtered = getFilteredLogs();
  const header = `${APP_NAME} v${VERSION_NAME} (build ${VERSION_CODE})`;
  const text = LogFormat.toText(filtered, header);
  try {
    await navigator.clipboard.writeText(text);
    showToast(t(state.lang, "log_copied"));
  } catch {
    showToast(t(state.lang, "toast_share_failed"));
  }
}

function handleExportLogs() {
  const filtered = getFilteredLogs();
  const header = `${APP_NAME} v${VERSION_NAME} (build ${VERSION_CODE})`;
  const text = LogFormat.toText(filtered, header);
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `fast-snap-tik-log-${Date.now()}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(t(state.lang, "log_exported"));
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------

function bindEvents() {
  // Navigation
  document.querySelectorAll("[data-nav]").forEach((el) => {
    el.addEventListener("click", () => showScreen(el.dataset.nav));
  });
  document.querySelectorAll("[data-back]").forEach((el) => {
    el.addEventListener("click", () => showScreen(el.dataset.back));
  });

  // Link Input & Home Actions
  $("link-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      runExtractUrl($("link-input").value);
    }
  });

  $("btn-paste").addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        $("link-input").value = text.trim();
        $("link-input").focus();
      }
    } catch {
      showToast(t(state.lang, "toast_paste_failed"));
    }
  });

  $("btn-clear").addEventListener("click", () => {
    $("link-input").value = "";
    state.errorInfo = null;
    state.errorText = "";
    state.info = null;
    state.options = [];
    state.selectedVideoOptionId = null;
    state.selectedPhotos.clear();
    state.lastDoneStatus = null;
    state.lastDoneOptionId = null;
    renderHome();
    $("link-input").focus();
  });

  $("btn-extract").addEventListener("click", () => {
    runExtractUrl($("link-input").value);
  });

  $("btn-retry").addEventListener("click", () => {
    runExtractUrl($("link-input").value);
  });

  $("btn-download-video").addEventListener("click", () => {
    if (state.selectedVideoOptionId) {
      startDownload(state.selectedVideoOptionId);
    }
  });

  // Photo Bulk Actions
  $("btn-download-all").addEventListener("click", () => {
    startDownload(ExportOptions.IMAGE_ALL);
  });

  $("btn-select-toggle").addEventListener("click", () => {
    const total = state.info?.images?.length || 0;
    if (state.selectedPhotos.size === total) {
      state.selectedPhotos.clear();
    } else {
      state.selectedPhotos.clear();
      for (let i = 0; i < total; i++) state.selectedPhotos.add(i);
    }
    renderPhotoSection();
  });

  $("btn-download-selected").addEventListener("click", () => {
    if (state.selectedPhotos.size === 0) return;
    const optionId = ExportOptions.selectionId(Array.from(state.selectedPhotos));
    startDownload(optionId);
  });

  // Active & Completed Download Actions
  $("btn-cancel-download").addEventListener("click", handleCancelDownload);
  $("btn-open-file").addEventListener("click", () => {
    if (state.lastDoneStatus) handleOpenDownload(state.lastDoneStatus.downloadId);
  });
  $("btn-share-copy").addEventListener("click", handleShareOrCopy);
  $("btn-open-folder").addEventListener("click", () => {
    if (state.lastDoneStatus) handleOpenFolder(state.lastDoneStatus.downloadId);
  });
  $("btn-download-again").addEventListener("click", () => {
    if (state.lastDoneOptionId) startDownload(state.lastDoneOptionId);
  });

  // Settings Toggles & Choices
  $("toggle-log-enabled").addEventListener("change", (e) => {
    updateSettings({ logEnabled: Boolean(e.target.checked) });
  });

  $("theme-white").addEventListener("change", () => updateSettings({ theme: "white" }));
  $("theme-black").addEventListener("change", () => updateSettings({ theme: "black" }));

  $("lang-vi").addEventListener("change", () => updateSettings({ language: AppLanguage.VI }));
  $("lang-en").addEventListener("change", () => updateSettings({ language: AppLanguage.EN }));

  // Log Filter & Actions
  document.querySelectorAll("[data-log-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.logFilter = btn.dataset.logFilter || "ALL";
      renderLogs();
    });
  });

  $("btn-log-copy").addEventListener("click", handleCopyLogs);
  $("btn-log-export").addEventListener("click", handleExportLogs);

  $("btn-log-clear").addEventListener("click", () => {
    if (state.logs.length === 0) return;
    state.logConfirmVisible = true;
    renderLogs();
  });

  $("btn-log-clear-cancel").addEventListener("click", () => {
    state.logConfirmVisible = false;
    renderLogs();
  });

  $("btn-log-clear-confirm").addEventListener("click", async () => {
    state.logConfirmVisible = false;
    const res = await sendMessage({ type: "CLEAR_LOGS" });
    if (res && res.ok) {
      state.logs = [];
    }
    renderLogs();
    renderSettingsSummary();
  });

  // Live download progress messages from Service Worker
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "DOWNLOAD_PROGRESS" && msg.status) {
      handleDownloadStatusUpdate(msg.status);
    }
  });

  // Follow system theme changes when user hasn't forced White/Black
  if (typeof window.matchMedia === "function") {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", () => {
        if (state.settings.theme === null) {
          applyTheme();
          renderSettingsSummary();
        }
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------

let liveUrlTimer = null;
let lastTrackedVideoKey = "";

function videoTrackingKey(url) {
  if (!url) return "";
  return LinkParser.videoId(url) || url;
}

function startContinuousTabTracking() {
  if (liveUrlTimer) return;
  liveUrlTimer = setInterval(async () => {
    if (state.screen !== "home" || state.extracting || state.activeJobId) return;
    const inputEl = $("link-input");
    if (inputEl && document.activeElement === inputEl) return;

    const res = await sendMessage({ type: "GET_ACTIVE_VIDEO_URL" });
    if (!res || !res.ok || !res.url) return;
    if (res.platform !== Platform.TIKTOK && res.platform !== Platform.DOUYIN) return;

    const nextKey = videoTrackingKey(res.url);
    if (!nextKey || nextKey === lastTrackedVideoKey) return;

    lastTrackedVideoKey = nextKey;
    if (inputEl) inputEl.value = res.url;
    await runExtractActiveTab(res.tabId ?? null);
  }, 800);
}

function restoreJobState(jobPayload, isRunning) {
  state.sourceUrl = jobPayload.sourceUrl || "";
  state.platform = jobPayload.platform || LinkParser.platformOf(state.sourceUrl);
  state.info = jobPayload.info || null;
  state.options = Array.isArray(jobPayload.options) ? jobPayload.options : [];
  state.selectedVideoOptionId =
    jobPayload.optionId || pickDefaultVideoOption(state.options);
  state.selectedPhotos = new Set();
  state.errorInfo = null;
  state.errorText = "";
  lastTrackedVideoKey = videoTrackingKey(state.sourceUrl);
  const inputEl = $("link-input");
  if (inputEl && state.sourceUrl) {
    inputEl.value = state.sourceUrl;
  }

  if (isRunning) {
    state.activeJobId = jobPayload.jobId;
    state.activeJobOptionId = jobPayload.optionId || null;
    state.downloadStatus = jobPayload.status || null;
    state.lastDoneStatus = null;
    state.lastDoneOptionId = null;
    renderHome();
    if (jobPayload.jobId) {
      startDownloadPolling(jobPayload.jobId);
    }
  } else {
    state.activeJobId = null;
    state.activeJobOptionId = null;
    state.downloadStatus = null;
    state.lastDoneStatus = jobPayload.status || null;
    state.lastDoneOptionId = jobPayload.optionId || null;
    renderHome();
  }
}

async function init() {
  bindEvents();
  applyTheme();
  applyLanguage();
  renderAll();

  const res = await sendMessage({ type: "GET_STATE" });
  if (res && res.ok) {
    state.settings = { ...DEFAULT_SETTINGS, ...(res.settings || {}) };
    state.history = Array.isArray(res.history) ? res.history : [];
    state.logs = Array.isArray(res.logs) ? res.logs : [];
    applyTheme();
    applyLanguage();
    renderAll();

    // 1. Restore an active background download immediately when popup reopens
    if (res.activeJob && res.activeJob.info) {
      restoreJobState(res.activeJob, true);
      startContinuousTabTracking();
      return;
    }

    const isSupportedTab =
      (res.activePlatform === Platform.TIKTOK || res.activePlatform === Platform.DOUYIN) &&
      Boolean(res.activeTabUrl);

    let effectiveTabUrl = res.activeTabUrl || "";
    let effectiveTabId = res.activeTabId ?? null;
    if (isSupportedTab) {
      const liveRes = await sendMessage({ type: "GET_ACTIVE_VIDEO_URL" });
      if (liveRes && liveRes.ok && liveRes.url) {
        effectiveTabUrl = liveRes.url;
        effectiveTabId = liveRes.tabId ?? effectiveTabId;
      }
    }

    // 2. If a download finished while popup was closed and user is still on the same video (or non-media tab), show Done actions
    if (res.recentDoneJob && res.recentDoneJob.info) {
      const doneKey = videoTrackingKey(res.recentDoneJob.sourceUrl);
      const tabKey = videoTrackingKey(effectiveTabUrl);
      if (!isSupportedTab || (doneKey && doneKey === tabKey)) {
        restoreJobState(res.recentDoneJob, false);
        startContinuousTabTracking();
        return;
      }
    }

    // 3. 1-Click Auto-Extract when user opens popup while viewing TikTok or Douyin
    if (isSupportedTab && effectiveTabUrl) {
      lastTrackedVideoKey = videoTrackingKey(effectiveTabUrl);
      $("link-input").value = effectiveTabUrl;
      await runExtractActiveTab(effectiveTabId);
    }
  }
  startContinuousTabTracking();
}

init();
