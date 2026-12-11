<div align="right">
  <strong>English</strong> | <a href="README-vn.md">Tiếng Việt</a>
</div>

# Fast Snap Tik — Browser Extension

A lightweight Manifest V3 browser extension for **Microsoft Edge** and **Google Chrome** to download **TikTok** and **Douyin** videos, audio, photo posts, and live photos without watermarks in **1 click**.

> Intended for personal use only. **Owner:** Stone.

---

## Overview & Features

Fast Snap Tik reads the media metadata embedded directly in the TikTok or Douyin page and downloads the original watermark-free CDN stream straight to your computer—no re-encoding, no third-party servers, and no external dependencies.

- **1-Click Workflow & Live Scroll Tracking:** Click the toolbar icon to automatically grab the active TikTok/Douyin video as you scroll, choose a format, watch live 2-thread Range download progress via memory-safe Blob URLs (preserved even if you close and reopen the popup) with **Cancel**, and immediately **Open**, **Share / Copy**, or **Open folder**.
- **TikTok & Douyin Support:**
  - **Videos:** Watermark-free MP4 (`720p`, `1080p`, `Max`), prioritizing H.264 over HEVC for maximum compatibility.
  - **Audio:** Direct audio track download when available.
  - **Photo Posts:** Download all photos at once, select specific photos with checkboxes, or download individual photos while preserving their original format (`JPEG`, `PNG`, `WebP`, `GIF`, `BMP`, `AVIF`, `HEIC`).
  - **Douyin Live Photos:** Detects animated photos and lets you download each short clip as an MP4.
- **Minimalist Themes & Instant Bilingual UI:** Switch cleanly between **White** and **Black** themes (follows your system theme by default) and toggle instantly between **English** and **Tiếng Việt**.
- **Built-in History & Privacy-Safe Log:** Keeps your recent download history locally (removing an entry never deletes your file) and records redacted diagnostic logs (cookies, tokens, and query strings are automatically stripped) with level filters and `.txt` export.
- **Zero Friction & Privacy-First:** No tracking, no ads, no login required, zero external runtime dependencies, and zero build step—load directly from source.

---

## Browser Compatibility

| Browser | Standard | Status |
| --- | --- | --- |
| **Microsoft Edge** (Chromium) | Manifest V3 | Supported |
| **Google Chrome** | Manifest V3 | Supported |

**Supported Platforms & Links:**
- **TikTok:** `tiktok.com`, `vt.tiktok.com`, `vm.tiktok.com` (video, photo posts, and shared text)
- **Douyin:** `douyin.com`, `v.douyin.com`, `iesdouyin.com` (video, photo posts, live photos, search & feed `modal_id` links such as `/jingxuan/search/...`, and Chinese share text)

---

## Installation (Load Unpacked)

No build tools or `npm install` are required.

### Microsoft Edge (`edge://extensions`)

1. Download or clone this repository to your computer.
2. Open **`edge://extensions`** in Microsoft Edge.
3. Enable **Developer mode** (toggle in the left sidebar / bottom-left).
4. Click **Load unpacked** and select the extension folder (the directory containing `manifest.json`).
5. *(Optional)* Click the **Extensions** icon in the toolbar and pin **Fast Snap Tik** for 1-click access.

### Google Chrome (`chrome://extensions`)

1. Download or clone this repository to your computer.
2. Open **`chrome://extensions`** in Google Chrome.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the extension folder (the directory containing `manifest.json`).
5. *(Optional)* Click the **Extensions** (puzzle) icon in the toolbar and pin **Fast Snap Tik** for 1-click access.

---

## How to Use

### 1. Toolbar Popup (1-Click & Continuous Scroll Tracking)

1. Open any TikTok or Douyin video, feed, or photo post in your browser.
2. Click the **Fast Snap Tik** icon on the toolbar.
3. The popup automatically grabs the current video URL, keeps following new videos as you scroll, and extracts all available watermark-free options.
4. You can also paste any TikTok or Douyin link (or full share text) manually using **Paste** → **Remove watermark**.
5. Pick your preferred quality or photos and click **Download**. Closing and reopening the popup keeps your live download progress intact.

### 2. After Download: Open, Share / Copy, Open Folder

Once a download finishes, three quick actions appear:

- **Open:** Launches the saved file in your system's default viewer or media player.
- **Share / Copy:**
  - **For photos:** Converts the image to PNG and copies it directly to your clipboard so you can paste (`Ctrl+V` / `Cmd+V`) straight into chat apps or editors.
  - **For videos:** Uses the browser's native Web Share API (`navigator.share` with the MP4 file) where supported; on desktop browsers where file sharing is unavailable, it copies the link/filename to the clipboard and suggests using **Open folder** to drag and drop the MP4 file.
- **Open folder:** Reveals the downloaded file in File Explorer / Finder.

### 3. Save Location & Changing Downloads Off Drive `C:`

Files are saved inside your browser's default **Downloads** folder:

- **Videos & Audio:** `<Downloads>/TikTokSave/Videos/`
- **Photos:** `<Downloads>/TikTokSave/Pictures/`

Browser security rules restrict extensions to saving inside the browser's configured Downloads folder. If you prefer storing downloads on another drive (for example `D:\Downloads` or `F:\Downloads`) instead of drive `C:`:

- **Microsoft Edge:** Open `edge://settings/downloads` → **Location** → **Change**.
- **Google Chrome:** Open `chrome://settings/downloads` → **Location** → **Change**.

---

## Permissions & Privacy

All parsing, extraction, and downloading happen **100% locally** inside your browser. Fast Snap Tik does not collect analytics, does not inject ads, and never sends your data to any third-party server.

| Permission | Purpose |
| --- | --- |
| `activeTab` | Reads the current tab URL and page media data only when you interact with the extension. |
| `tabs` | Checks whether the active tab is a TikTok/Douyin page and opens a temporary background tab (closed automatically right after extraction) when resolving short or JS-rendered links. |
| `scripting` | Reads the embedded post JSON/media snapshot from the page's `MAIN` world on TikTok and Douyin tabs. |
| `downloads` | Downloads watermark-free videos, audio, and photos into `TikTokSave/Videos` or `TikTokSave/Pictures`, tracks progress, and enables Cancel and Open folder. |
| `downloads.open` | Allows the **Open** button to open a completed download in your default app. |
| `storage` | Saves your local preferences (theme, language, logging switch), download history, session download state, and redacted logs in `chrome.storage.local` / `chrome.storage.session`. |
| `offscreen` | Hosts a lightweight MV3 offscreen document (`src/offscreen/offscreen.html`) to assemble chunked video downloads into zero-copy `blob:` URLs without Base64 RAM spikes. |
| `declarativeNetRequestWithHostAccess` | Applies static rules (`rules/referer_rules.json`) that attach the required `Referer` header (`https://www.tiktok.com/` or `https://www.douyin.com/`) for official CDN downloads to avoid HTTP 403 errors. |
| Host permissions (TikTok, Douyin & official CDNs) | Allows reading TikTok/Douyin post pages (`tiktok.com`, `douyin.com`, `iesdouyin.com`) and fetching original media directly from their official CDNs (`tiktokcdn.com`, `douyinvod.com`, `douyinpic.com`, etc.). |

---

## Project Structure

```text
.
├── manifest.json              # Manifest V3 config for Edge & Chrome
├── rules/
│   └── referer_rules.json     # Static DNR Referer header rules for TikTok & Douyin CDNs
├── src/
│   ├── core/                  # Pure ES Modules (zero browser globals): link parser, TikTok/Douyin parsers, export options, image format detection, i18n, log redactor, changelog parser
│   ├── background/
│   │   └── service_worker.js  # MV3 service worker: extraction, downloads, progress, history, logs, settings
│   ├── content/
│   │   └── page_bridge.js     # MAIN-world passive JSON/stream snapshot & scroll URL bridge
│   └── popup/
│       ├── popup.html         # Toolbar popup markup
│       ├── popup.css          # White & Black minimalist theme styles
│       └── popup.js           # Popup controller (Home, Settings, History, Log, Updates, About)
├── assets/
│   ├── changelog.md           # Vietnamese version history
│   └── changelog.en.md        # English version history
├── icons/                     # MV3 PNG icons (16, 32, 48, 128 px)
└── tests/                     # Node.js unit tests (*.test.mjs) & Playwright Edge smoke test
```

---

## Running Tests

### Unit Tests (Node.js)

`src/core/` is written as 100% pure ES Modules with zero browser globals, so tests run directly with Node.js's built-in test runner (no dependencies required):

```bash
node --test tests/*.test.mjs
```

### Microsoft Edge MV3 Smoke Test (Playwright)

Verifies that the unpacked extension loads cleanly in Microsoft Edge, registers its MV3 service worker, opens `popup.html` with zero console/page errors, and exercises all Settings screens and toggles:

```bash
python tests/extension_load_smoke.py
```

---

## Legal & Copyright Disclaimer

Downloading videos, audio, or photos may violate TikTok's or Douyin's Terms of Service and applicable copyright laws. This extension is intended for **personal use only**. Please respect the intellectual property rights of content creators.

**Owner:** Stone.
