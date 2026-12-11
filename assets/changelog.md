# Lịch sử phiên bản

Quy ước: mỗi lần cập nhật tiện ích mở rộng, tăng `VERSION_CODE` thêm 1 và cập nhật `VERSION_NAME` trong `src/core/constants.js` cùng `version` trong `manifest.json`, sau đó thêm một mục mới tại đây (bản tiếng Anh nằm ở `assets/changelog.en.md` và luôn được giữ đồng bộ).

## 1.2.0 (versionCode 3)

- Chuyển cơ chế ghép và lưu video phân mảnh từ `data:base64` sang **Offscreen Document + Blob URL** (`URL.createObjectURL` và tự động giải phóng `revokeObjectURL`), loại bỏ hiện tượng phình RAM và crash trình duyệt khi tải video 2K dung lượng lớn.
- Tối ưu lại luồng tải `Range` về mức hợp lý: **2 luồng song song**, mỗi mảnh **2 MB**, giới hạn nhịp cập nhật tiến trình mỗi `300 ms` và nâng trần dung lượng hỗ trợ an toàn lên **180 MB** (vượt ngưỡng tự chuyển sang tải thẳng ra đĩa).
- Hiển thị nhãn **H.265** cạnh các tùy chọn video mã hóa HEVC (như 2K/4K trên Douyin) và tự động lọc bỏ luồng DASH chỉ có hình không tiếng (`/media-video-*`) khi có bản gộp đầy đủ hình + tiếng.

## 1.1.0 (versionCode 2)

- Hỗ trợ đầy đủ liên kết tìm kiếm của **Douyin** dạng `/jingxuan/search/...?modal_id=...` và `/search/...?modal_id=...`, bao gồm từ khóa đã mã hóa phần trăm (`%20`) lẫn từ khóa Unicode chưa mã hóa.
- Mở rộng bộ bắt API tìm kiếm (`/aweme/v1/web/.../search/`) và nhận diện thẻ kết quả tìm kiếm Douyin (`data-aweme-id`, `waterfall_item_<id>`) khi lướt hoặc mở video từ trang tìm kiếm.

## 1.0.0 (versionCode 1)

- Phiên bản đầu tiên của tiện ích mở rộng **Fast Snap Tik** theo chuẩn Manifest V3, tương thích **Microsoft Edge** và **Google Chrome**, không cần bước build và không phụ thuộc thư viện bên ngoài.
- Hỗ trợ tải **1-click** trực tiếp từ biểu tượng trên thanh công cụ: tự động nhận diện, theo dõi liên tục liên kết video khi lướt TikTok/Douyin và giữ nguyên tiến trình tải khi đóng/mở lại cửa sổ popup.
- Trích xuất trực tiếp video không dính logo (720p, 1080p, tối đa — ưu tiên H.264), âm thanh, bài đăng nhiều ảnh (tải tất cả, tải theo chọn lọc hoặc từng ảnh, giữ định dạng gốc) và ảnh động (Live Photo) trên **TikTok** và **Douyin**.
- Tải video/âm thanh phân mảnh `Range` 4 luồng (1 MB/mảnh) để tránh bị CDN bóp tốc độ, kèm thanh tiến trình trực tiếp, nút Hủy và 3 thao tác sau khi xong: **Mở**, **Chia sẻ / Sao chép**, và **Mở thư mục**.
- Tích hợp sẵn quy tắc `declarativeNetRequest` (DNR) tự động gắn tiêu đề `Referer` cho các máy chủ CDN của TikTok và Douyin để đảm bảo tải mượt mà không lỗi 403.
- Trang **Cài đặt** đầy đủ: Lịch sử tải xuống (xóa mục không xóa tệp), Nhật ký tự động ẩn thông tin nhạy cảm (cookie, token, tham số truy vấn) có lọc theo mức độ và xuất `.txt`, Tổng quan cập nhật và Giới thiệu.
- Hai giao diện **Trắng** và **Đen** (mặc định theo hệ thống) cùng chuyển đổi tức thì giữa **Tiếng Việt** và **English**.
