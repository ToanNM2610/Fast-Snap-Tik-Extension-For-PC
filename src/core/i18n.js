import { ErrorKind } from "./error_info.js";

export const AppLanguage = Object.freeze({
  VI: "vi",
  EN: "en",
});

export const LanguagePolicy = Object.freeze({
  resolve(storedCode, systemLang) {
    if (storedCode === AppLanguage.VI) return AppLanguage.VI;
    if (storedCode === AppLanguage.EN) return AppLanguage.EN;
    if (typeof systemLang === "string" && systemLang.toLowerCase().startsWith("vi")) {
      return AppLanguage.VI;
    }
    return AppLanguage.EN;
  },
});

export const VI_STRINGS = Object.freeze({
  app_name: "Fast Snap Tik",

  // Common actions
  action_cancel: "Hủy",
  action_close: "Đóng",
  action_save: "Lưu",
  action_delete: "Xóa",
  action_open: "Mở",
  action_open_folder: "Mở thư mục",
  action_share: "Chia sẻ",
  action_share_copy: "Chia sẻ / Sao chép",
  action_download: "Tải",
  action_back: "Quay lại",
  action_copy: "Sao chép",
  action_export: "Xuất tệp",
  action_paste: "Dán",
  action_clear: "Xóa",
  action_refresh: "Làm mới",

  // Extraction errors (ErrorKind)
  error_invalid_link: "Liên kết không hợp lệ hoặc không thuộc TikTok/Douyin.",
  error_unavailable: "Video riêng tư, đã bị xóa hoặc không khả dụng ở khu vực của bạn.",
  error_no_media: "Bài đăng này không có video hoặc ảnh để tải.",
  error_network: "Mất kết nối mạng hoặc kết nối bị gián đoạn.",
  error_blocked: "{site} đang chặn yêu cầu. Hãy thử lại sau ít phút hoặc đổi mạng.{detail}",
  error_verification: "{site} yêu cầu xác minh. Hãy mở trang {site} trên tab trình duyệt, hoàn tất xác minh rồi thử lại.",
  error_parse: "Không đọc được dữ liệu từ {site} ({detail}). Cấu trúc trang có thể đã đổi, cần cập nhật Extractor.",
  error_unknown: "Lỗi không xác định: {detail}",
  error_network_retry: "Mất kết nối mạng hoặc kết nối bị gián đoạn. Hãy thử lại.",

  // Download errors
  dl_error_no_data: "Máy chủ không trả về dữ liệu.",
  dl_error_link_expired: "Liên kết tải đã hết hạn hoặc bị chặn (máy chủ không trả về tệp).",
  dl_error_link_expired_http: "Liên kết tải đã hết hạn hoặc bị chặn (HTTP {arg}). Hãy thử lại.",
  dl_error_empty_file: "Tệp tải về rỗng.",
  dl_error_incomplete: "Tệp tải về bị thiếu dữ liệu. Hãy thử lại.",
  dl_error_cannot_create: "Không tạo được tệp trong thư mục {arg}.",
  dl_error_cannot_write: "Không mở được tệp để ghi.",
  dl_error_image_too_large: "Ảnh quá lớn.",
  dl_error_image_not_readable: "Định dạng ảnh này trình duyệt không đọc được.",
  dl_error_image_convert: "Không chuyển được định dạng ảnh.",
  dl_error_http: "Máy chủ tải trả về lỗi HTTP {arg}.",
  dl_error_connect: "Không kết nối được máy chủ tải.",
  dl_error_option_not_found: "Tùy chọn xuất không tồn tại.",
  dl_error_option_unavailable: "Tùy chọn xuất không khả dụng.",
  dl_error_image_not_found: "Không tìm thấy ảnh {arg}.",
  dl_error_no_image: "Không tải được ảnh nào.",
  dl_error_missing_link: "Thiếu liên kết nguồn.",
  dl_error_no_audio_track: "Video này không có luồng âm thanh.",
  dl_error_audio_unsupported: "Định dạng âm thanh của video này không hỗ trợ tải trực tiếp.",
  dl_error_audio_extract: "Không tách được âm thanh khỏi video.",
  dl_error_other: "Tải xuống thất bại: {arg}",

  // Export options & disabled reasons
  option_mp4_720: "MP4 720p",
  option_mp4_1080: "MP4 1080p",
  option_mp4_max: "MP4 độ phân giải tối đa",
  option_mp4_max_quality: "MP4 tối đa ({quality})",
  option_audio: "Âm thanh",
  option_images_all: "Tải tất cả ({count} ảnh)",
  option_image_n: "Ảnh {n}",
  option_live_n: "Ảnh động {n}",
  reason_no_720: "Video này không có bản 720p.",
  reason_no_1080: "Video này không có bản 1080p.",
  reason_no_stream: "Không tìm thấy luồng video khả dụng.",
  reason_no_audio: "Video này không có âm thanh riêng để tải.",

  // Status, theme, log levels, stages
  status_completed: "Hoàn tất",
  status_failed: "Thất bại",
  status_canceled: "Đã hủy",
  theme_white: "Trắng",
  theme_black: "Đen",
  log_level_info: "Thông tin",
  log_level_warn: "Cảnh báo",
  log_level_error: "Lỗi",
  stage_preparing: "Đang chuẩn bị…",
  stage_waiting: "Đang chờ bắt đầu…",
  stage_extracting: "Đang lấy thông tin…",
  stage_downloading: "Đang tải xuống…",
  stage_processing: "Đang xử lý…",

  // Media labels
  label_mp4: "MP4 {quality}",
  label_mp4_plain: "MP4",
  label_audio: "Âm thanh {ext}",
  label_audio_plain: "Âm thanh",
  label_photo: "Ảnh {ext}",
  label_photo_plain: "Ảnh",
  label_photos_all: "{count} ảnh",
  label_photos_partial: "{saved}/{total} ảnh",

  // Home & Floating UI
  download_failed_generic: "Tải xuống thất bại.",
  input_placeholder: "Dán liên kết TikTok hoặc Douyin",
  btn_remove_watermark: "Gỡ dấu chìm",
  export_options_title: "Tùy chọn xuất",
  btn_download: "Tải xuống",
  btn_retry: "Thử lại",
  btn_download_again: "Tải lại",
  download_canceled: "Đã hủy tải xuống.",
  saved_downloads: "Đã lưu vào Downloads/TikTokSave/Videos.",
  saved_downloads_label: "Đã lưu vào Downloads/TikTokSave/Videos ({label}).",
  saved_pictures: "Đã lưu vào Downloads/TikTokSave/Pictures.",
  saved_pictures_label: "Đã lưu vào Downloads/TikTokSave/Pictures ({label}).",
  photos_title: "Ảnh ({count})",
  photos_download_all: "Tải tất cả ({count} ảnh)",
  photo_n: "Ảnh {n}",
  photo_live_badge: "Ảnh động",
  photo_select_all: "Chọn tất cả",
  photo_select_none: "Bỏ chọn",
  photo_download_selected: "Tải các ảnh đã chọn ({count})",
  photo_download_live: "Tải ảnh động",
  photos_other_title: "Tải khác từ bài đăng này",
  verify_button: "Xác minh với {site}",
  open_page_button: "Mở trang {site} để xem",
  floating_btn_tooltip: "Fast Snap Tik — Tải không dấu chìm",
  floating_panel_title: "Fast Snap Tik",
  floating_no_video: "Không phát hiện video hoặc ảnh trên trang hiện tại.",

  // Share / Copy & general toasts
  toast_image_copied: "Đã sao chép ảnh vào clipboard.",
  toast_video_shared: "Đã mở hộp thoại chia sẻ video.",
  toast_video_link_copied: "Đã sao chép liên kết video. Hãy bấm Mở thư mục để kéo tệp MP4.",
  toast_share_failed: "Không chia sẻ hoặc sao chép được tệp này.",
  toast_open_failed: "Không mở được tệp. Tệp có thể đã bị xóa hoặc bị trình duyệt chặn.",
  toast_copied: "Đã sao chép vào clipboard.",
  toast_paste_failed: "Không đọc được clipboard.",

  // Settings
  settings_title: "Cài đặt",
  settings_floating_button: "Nút tải nổi trên trang",
  settings_floating_button_desc: "Hiện nút tròn nhỏ ở góc dưới bên phải trên trang TikTok và Douyin.",
  settings_about: "About",
  settings_theme: "Theme",
  settings_history: "History",
  settings_log: "Log",
  settings_updates: "Tổng quan cập nhật",
  settings_language: "Ngôn ngữ",

  // About
  about_version: "Phiên bản {version} (Extension)",
  about_description: "Tải video, ảnh và ảnh động TikTok, Douyin không dấu chìm trong một lần bấm bằng cách lấy trực tiếp tệp gốc. Không thu thập dữ liệu, không quảng cáo, không đăng nhập.",
  about_douyin: "Hỗ trợ tải video, bài ảnh và ảnh động Douyin.",
  about_note: "Chỉ dùng cho mục đích cá nhân. Hãy tôn trọng quyền tác giả của người tạo nội dung.",
  about_owner: "Dành cho mục đích cá nhân, chủ sở hữu: Stone.",

  // History
  history_empty: "Chưa có mục nào được tải.",
  history_clear: "Xóa lịch sử",
  history_clear_confirm: "Xóa toàn bộ lịch sử tải? Các tệp đã lưu trên máy sẽ không bị xóa.",

  // Log
  log_filter_all: "Tất cả",
  log_lines_count: "{count} dòng",
  log_empty: "Chưa có log.",
  log_disabled: "Ghi log đang tắt.",
  log_clear_title: "Xóa log?",
  log_clear_message: "Toàn bộ log sẽ bị xóa và không khôi phục được.",
  log_switch_label: "Ghi log",
  log_copied: "Đã sao chép log vào clipboard.",
  log_exported: "Đã xuất tệp log.",

  // Updates
  updates_current_version: "Phiên bản đang dùng",
  updates_version_build: "{version} (bản {build})",
  updates_entry_current: "{version} (bản {build}) - đang dùng",
  updates_load_failed: "Không đọc được lịch sử cập nhật.",
  updates_dialog_title: "Đã cập nhật lên {version}",
  updates_dialog_hint: "Xem chi tiết trong Cài đặt > Tổng quan cập nhật.",
  updates_dialog_all: "Xem tất cả",
});

export const EN_STRINGS = Object.freeze({
  app_name: "Fast Snap Tik",

  // Common actions
  action_cancel: "Cancel",
  action_close: "Close",
  action_save: "Save",
  action_delete: "Delete",
  action_open: "Open",
  action_open_folder: "Open folder",
  action_share: "Share",
  action_share_copy: "Share / Copy",
  action_download: "Download",
  action_back: "Back",
  action_copy: "Copy",
  action_export: "Export file",
  action_paste: "Paste",
  action_clear: "Clear",
  action_refresh: "Refresh",

  // Extraction errors (ErrorKind)
  error_invalid_link: "Invalid link or not a TikTok/Douyin link.",
  error_unavailable: "The video is private, deleted, or unavailable in your region.",
  error_no_media: "This post has no video or photos to download.",
  error_network: "Network connection lost or interrupted.",
  error_blocked: "{site} is blocking the request. Try again in a few minutes or change network.{detail}",
  error_verification: "{site} requires verification. Open the {site} page in a browser tab, complete the check, then try again.",
  error_parse: "Could not read data from {site} ({detail}). The page structure may have changed; the extractor needs an update.",
  error_unknown: "Unknown error: {detail}",
  error_network_retry: "Network connection lost or interrupted. Please try again.",

  // Download errors
  dl_error_no_data: "The server returned no data.",
  dl_error_link_expired: "The download link expired or was blocked (the server did not return a file).",
  dl_error_link_expired_http: "The download link expired or was blocked (HTTP {arg}). Please try again.",
  dl_error_empty_file: "The downloaded file is empty.",
  dl_error_incomplete: "The downloaded file is incomplete. Please try again.",
  dl_error_cannot_create: "Could not create the file in the {arg} folder.",
  dl_error_cannot_write: "Could not open the file for writing.",
  dl_error_image_too_large: "The image is too large.",
  dl_error_image_not_readable: "This browser cannot read this image format.",
  dl_error_image_convert: "Could not convert the image format.",
  dl_error_http: "The download server returned HTTP {arg}.",
  dl_error_connect: "Could not connect to the download server.",
  dl_error_option_not_found: "The export option does not exist.",
  dl_error_option_unavailable: "The export option is unavailable.",
  dl_error_image_not_found: "Photo {arg} was not found.",
  dl_error_no_image: "No photo could be downloaded.",
  dl_error_missing_link: "The source link is missing.",
  dl_error_no_audio_track: "This video has no audio track.",
  dl_error_audio_unsupported: "The audio format of this video does not support direct download.",
  dl_error_audio_extract: "Could not extract the audio from the video.",
  dl_error_other: "Download failed: {arg}",

  // Export options & disabled reasons
  option_mp4_720: "MP4 720p",
  option_mp4_1080: "MP4 1080p",
  option_mp4_max: "MP4 maximum resolution",
  option_mp4_max_quality: "MP4 maximum ({quality})",
  option_audio: "Audio",
  option_images_all: "Download all ({count} photos)",
  option_image_n: "Photo {n}",
  option_live_n: "Live photo {n}",
  reason_no_720: "This video has no 720p version.",
  reason_no_1080: "This video has no 1080p version.",
  reason_no_stream: "No usable video stream found.",
  reason_no_audio: "This video has no separate audio stream.",

  // Status, theme, log levels, stages
  status_completed: "Completed",
  status_failed: "Failed",
  status_canceled: "Canceled",
  theme_white: "White",
  theme_black: "Black",
  log_level_info: "Info",
  log_level_warn: "Warning",
  log_level_error: "Error",
  stage_preparing: "Preparing…",
  stage_waiting: "Waiting to start…",
  stage_extracting: "Getting post info…",
  stage_downloading: "Downloading…",
  stage_processing: "Processing…",

  // Media labels
  label_mp4: "MP4 {quality}",
  label_mp4_plain: "MP4",
  label_audio: "Audio {ext}",
  label_audio_plain: "Audio",
  label_photo: "Photo {ext}",
  label_photo_plain: "Photo",
  label_photos_all: "{count} photos",
  label_photos_partial: "{saved}/{total} photos",

  // Home & Floating UI
  download_failed_generic: "Download failed.",
  input_placeholder: "Paste a TikTok or Douyin link",
  btn_remove_watermark: "Remove watermark",
  export_options_title: "Export options",
  btn_download: "Download",
  btn_retry: "Try again",
  btn_download_again: "Download again",
  download_canceled: "Download canceled.",
  saved_downloads: "Saved to Downloads/TikTokSave/Videos.",
  saved_downloads_label: "Saved to Downloads/TikTokSave/Videos ({label}).",
  saved_pictures: "Saved to Downloads/TikTokSave/Pictures.",
  saved_pictures_label: "Saved to Downloads/TikTokSave/Pictures ({label}).",
  photos_title: "Photos ({count})",
  photos_download_all: "Download all ({count} photos)",
  photo_n: "Photo {n}",
  photo_live_badge: "Live",
  photo_select_all: "Select all",
  photo_select_none: "Clear selection",
  photo_download_selected: "Download selected ({count})",
  photo_download_live: "Download live photo",
  photos_other_title: "More from this post",
  verify_button: "Verify with {site}",
  open_page_button: "Open the {site} page to see",
  floating_btn_tooltip: "Fast Snap Tik — Download without watermark",
  floating_panel_title: "Fast Snap Tik",
  floating_no_video: "No video or photo detected on the current page.",

  // Share / Copy & general toasts
  toast_image_copied: "Image copied to clipboard.",
  toast_video_shared: "Opened video share dialog.",
  toast_video_link_copied: "Video link copied. Click Open folder to drag the MP4 file.",
  toast_share_failed: "Could not share or copy this file.",
  toast_open_failed: "Could not open the file. It may have been deleted or blocked by the browser.",
  toast_copied: "Copied to clipboard.",
  toast_paste_failed: "Could not read clipboard.",

  // Settings
  settings_title: "Settings",
  settings_floating_button: "Floating button on page",
  settings_floating_button_desc: "Show a compact circular button at the bottom-right on TikTok and Douyin pages.",
  settings_about: "About",
  settings_theme: "Theme",
  settings_history: "History",
  settings_log: "Log",
  settings_updates: "Update overview",
  settings_language: "Language",

  // About
  about_version: "Version {version} (Extension)",
  about_description: "Downloads TikTok and Douyin videos, photos and live photos without the watermark in one click by fetching the original file directly. No data collection, no ads, no sign-in.",
  about_douyin: "Supports Douyin videos, photo posts and live photos.",
  about_note: "For personal use only. Please respect the copyright of the content creators.",
  about_owner: "For personal use. Owner: Stone.",

  // History
  history_empty: "No downloads yet.",
  history_clear: "Clear history",
  history_clear_confirm: "Clear download history? Saved files on your device will not be deleted.",

  // Log
  log_filter_all: "All",
  log_lines_count: "{count} lines",
  log_empty: "No log yet.",
  log_disabled: "Logging is turned off.",
  log_clear_title: "Clear the log?",
  log_clear_message: "The whole log will be deleted and cannot be recovered.",
  log_switch_label: "Record log",
  log_copied: "Log copied to clipboard.",
  log_exported: "Log file exported.",

  // Updates
  updates_current_version: "Current version",
  updates_version_build: "{version} (build {build})",
  updates_entry_current: "{version} (build {build}) - current",
  updates_load_failed: "Could not read the update history.",
  updates_dialog_title: "Updated to {version}",
  updates_dialog_hint: "See the details in Settings > Update overview.",
  updates_dialog_all: "See all",
});

export const STRINGS = Object.freeze({
  [AppLanguage.VI]: VI_STRINGS,
  [AppLanguage.EN]: EN_STRINGS,
});

export function t(lang, key, params = {}) {
  const table = STRINGS[lang] ?? EN_STRINGS;
  const template = Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : Object.prototype.hasOwnProperty.call(EN_STRINGS, key)
      ? EN_STRINGS[key]
      : key;
  if (!params || typeof params !== "object") return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
  );
}

/** Localizes a structured ErrorInfo object for display in popup or floating UI. */
export function formatError(lang, errorInfo) {
  if (!errorInfo || !errorInfo.kind) {
    return t(lang, "error_unknown", { detail: "" });
  }
  const site = errorInfo.site || "TikTok";
  const detail = errorInfo.detail || "";
  switch (errorInfo.kind) {
    case ErrorKind.INVALID_LINK:
      return t(lang, "error_invalid_link");
    case ErrorKind.UNAVAILABLE:
      return t(lang, "error_unavailable");
    case ErrorKind.NO_MEDIA:
      return t(lang, "error_no_media");
    case ErrorKind.NETWORK:
      return t(lang, "error_network");
    case ErrorKind.BLOCKED:
      return t(lang, "error_blocked", { site, detail: detail ? ` [${detail}]` : "" });
    case ErrorKind.VERIFICATION:
      return t(lang, "error_verification", { site });
    case ErrorKind.PARSE:
      return t(lang, "error_parse", { site, detail });
    default:
      return t(lang, "error_unknown", { detail });
  }
}
