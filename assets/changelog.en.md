# Version history

Rule: every update to the extension increments `VERSION_CODE` by 1 and updates `VERSION_NAME` in `src/core/constants.js` along with `version` in `manifest.json`, then adds a new entry here (the Vietnamese copy lives in `assets/changelog.md` and must stay in sync).

## 1.2.0 (versionCode 3)

- Replaced `data:base64` video assembly with an **Offscreen Document + Blob URL** (`URL.createObjectURL` with automatic `revokeObjectURL` cleanup), eliminating the memory spike and browser crash when downloading large 2K videos.
- Tuned HTTP `Range` downloading to **2 parallel threads** with **2 MB chunks**, throttled progress updates to `300 ms`, and raised the safe chunked ceiling to **180 MB** (larger files fall back seamlessly to direct disk download).
- Displays an **H.265** label on HEVC-encoded video options (such as 2K/4K Douyin streams) and automatically filters out silent DASH video-only streams (`/media-video-*`) whenever muxed audio+video streams are available.

## 1.1.0 (versionCode 2)

- Added full support for **Douyin** search links (`/jingxuan/search/...?modal_id=...` and `/search/...?modal_id=...`), including both percent-encoded (`%20`) and unencoded Unicode search keywords.
- Expanded passive search API interception (`/aweme/v1/web/.../search/`) and search result card detection (`data-aweme-id`, `waterfall_item_<id>`) when browsing or opening videos from Douyin search.

## 1.0.0 (versionCode 1)

- Initial release of the **Fast Snap Tik** Manifest V3 browser extension for **Microsoft Edge** and **Google Chrome**, with zero build step and zero external runtime dependencies.
- Added **1-click** downloading from the toolbar popup: automatically detects and continuously tracks active video links while scrolling TikTok/Douyin, and preserves live download progress across popup close/reopen.
- Extracts watermark-free videos (720p, 1080p, Max — prioritizing H.264), audio, photo posts (download all, selected photos, or individual photos in their original format), and Douyin live photos from **TikTok** and **Douyin**.
- Added 4-thread 1 MB HTTP Range chunked downloads to avoid CDN throttling, with live progress bar, Cancel support, and post-download **Open**, **Share / Copy**, and **Open folder** actions.
- Built-in `declarativeNetRequest` (DNR) static rules automatically attach the required `Referer` headers for TikTok and Douyin CDNs to prevent 403 download errors.
- Full **Settings** view: download History (removing entries never deletes saved files), privacy-redacted Log (strips cookies, tokens, and query strings) with level filters and `.txt` export, Update overview, and About.
- Two clean themes (**White** and **Black**, following the system theme by default) and instant **Tiếng Việt** / **English** language switching.
