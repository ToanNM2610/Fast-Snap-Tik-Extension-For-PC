# Version history

Rule: every update to the extension increments `VERSION_CODE` by 1 and updates `VERSION_NAME` in `src/core/constants.js` along with `version` in `manifest.json`, then adds a new entry here (the Vietnamese copy lives in `assets/changelog.md` and must stay in sync).

## 1.0.0 (versionCode 1)

- Initial release of the **Fast Snap Tik** Manifest V3 browser extension for **Microsoft Edge** and **Google Chrome**, with zero build step and zero external runtime dependencies.
- Added **1-click** downloading from the toolbar popup: automatically detects and continuously tracks active video links while scrolling TikTok/Douyin, and preserves live download progress across popup close/reopen.
- Extracts watermark-free videos (720p, 1080p, Max — prioritizing H.264), audio, photo posts (download all, selected photos, or individual photos in their original format), and Douyin live photos from **TikTok** and **Douyin**.
- Added 4-thread 1 MB HTTP Range chunked downloads to avoid CDN throttling, with live progress bar, Cancel support, and post-download **Open**, **Share / Copy**, and **Open folder** actions.
- Built-in `declarativeNetRequest` (DNR) static rules automatically attach the required `Referer` headers for TikTok and Douyin CDNs to prevent 403 download errors.
- Full **Settings** view: download History (removing entries never deletes saved files), privacy-redacted Log (strips cookies, tokens, and query strings) with level filters and `.txt` export, Update overview, and About.
- Two clean themes (**White** and **Black**, following the system theme by default) and instant **Tiếng Việt** / **English** language switching.
