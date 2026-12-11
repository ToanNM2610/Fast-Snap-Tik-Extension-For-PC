<div align="right">
  <a href="README.md">English</a> | <strong>Tiếng Việt</strong>
</div>

# Fast Snap Tik — Tiện ích mở rộng trình duyệt

Tiện ích mở rộng Manifest V3 gọn nhẹ cho **Microsoft Edge** và **Google Chrome**, giúp tải video, âm thanh, bài đăng ảnh và ảnh động (Live Photo) từ **TikTok** và **Douyin** không dính logo chỉ với **1 lần nhấn**.

> Chỉ dành cho mục đích sử dụng cá nhân. **Chủ sở hữu:** Stone.

---

## Tổng quan & Tính năng

Fast Snap Tik đọc trực tiếp dữ liệu phương tiện được nhúng trên trang TikTok hoặc Douyin và tải luồng gốc không logo từ máy chủ CDN về máy tính của bạn—không mã hóa lại video, không qua máy chủ trung gian và không phụ thuộc thư viện bên ngoài.

- **Quy trình 1-Click & Theo dõi lướt liên tục:** Nhấn biểu tượng trên thanh công cụ để tự động lấy đúng video TikTok/Douyin đang lướt tới, chọn định dạng, tải phân mảnh 2 luồng qua Blob URL tiết kiệm RAM kèm thanh tiến trình (giữ nguyên khi đóng và mở lại popup) có nút **Hủy**, và thực hiện ngay **Mở**, **Chia sẻ / Sao chép**, hoặc **Mở thư mục**.
- **Hỗ trợ TikTok & Douyin:**
  - **Video:** Tải MP4 không logo (`720p`, `1080p`, `Tối đa`), ưu tiên H.264 trước HEVC để tương thích tốt nhất.
  - **Âm thanh:** Tải trực tiếp bản nhạc/âm thanh khi bài đăng có sẵn.
  - **Bài đăng nhiều ảnh:** Tải toàn bộ ảnh cùng lúc, chọn từng ảnh bằng ô đánh dấu hoặc tải lẻ từng ảnh, giữ nguyên định dạng gốc (`JPEG`, `PNG`, `WebP`, `GIF`, `BMP`, `AVIF`, `HEIC`).
  - **Ảnh động Douyin (Live Photo):** Tự nhận diện ảnh động và cho phép tải đoạn clip ngắn dưới dạng MP4.
- **Giao diện tối giản & Song ngữ tức thì:** Hai giao diện **Trắng** và **Đen** (mặc định tự theo giao diện hệ thống) cùng chuyển đổi tức thì giữa **Tiếng Việt** và **English**.
- **Lịch sử & Nhật ký an toàn quyền riêng tư:** Lưu lịch sử tải xuống cục bộ (xóa mục trong Lịch sử không bao giờ xóa tệp đã tải) và ghi nhật ký chẩn đoán đã tự động ẩn thông tin nhạy cảm (cookie, token, tham số truy vấn), hỗ trợ lọc theo mức độ và xuất tệp `.txt`.
- **Không rườm rà, tôn trọng quyền riêng tư:** Không theo dõi, không quảng cáo, không cần đăng nhập, không phụ thuộc thư viện chạy ngoài và không cần bước build—nạp trực tiếp từ mã nguồn.

---

## Trình duyệt tương thích

| Trình duyệt | Chuẩn | Trạng thái |
| --- | --- | --- |
| **Microsoft Edge** (Chromium) | Manifest V3 | Hỗ trợ đầy đủ |
| **Google Chrome** | Manifest V3 | Hỗ trợ đầy đủ |

**Nền tảng & Liên kết hỗ trợ:**
- **TikTok:** `tiktok.com`, `vt.tiktok.com`, `vm.tiktok.com` (video, bài đăng ảnh và văn bản chia sẻ)
- **Douyin:** `douyin.com`, `v.douyin.com`, `iesdouyin.com` (video, bài đăng ảnh, ảnh động, liên kết tìm kiếm & bảng tin `modal_id` như `/jingxuan/search/...`, và văn bản chia sẻ tiếng Trung)

---

## Cài đặt (Nạp tiện ích chưa đóng gói)

Không cần công cụ build hay chạy `npm install`.

### Microsoft Edge (`edge://extensions`)

1. Tải về hoặc clone kho mã nguồn này vào máy tính của bạn.
2. Mở địa chỉ **`edge://extensions`** trên Microsoft Edge.
3. Bật **Chế độ nhà phát triển (Developer mode)** (công tắc ở thanh bên trái / góc dưới bên trái).
4. Nhấn **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục tiện ích mở rộng (thư mục chứa tệp `manifest.json`).
5. *(Tùy chọn)* Nhấn biểu tượng **Tiện ích mở rộng** trên thanh công cụ và ghim **Fast Snap Tik** để mở nhanh chỉ với 1 lần nhấn.

### Google Chrome (`chrome://extensions`)

1. Tải về hoặc clone kho mã nguồn này vào máy tính của bạn.
2. Mở địa chỉ **`chrome://extensions`** trên Google Chrome.
3. Bật **Chế độ dành cho nhà phát triển (Developer mode)** (công tắc ở góc trên bên phải).
4. Nhấn **Tải tiện ích đã giải nén (Load unpacked)** và chọn thư mục tiện ích mở rộng (thư mục chứa tệp `manifest.json`).
5. *(Tùy chọn)* Nhấn biểu tượng mảnh ghép **Tiện ích mở rộng** trên thanh công cụ và ghim **Fast Snap Tik** để dùng 1-click.

---

## Hướng dẫn sử dụng

### 1. Biểu tượng trên thanh công cụ (1-Click & Tự theo dõi khi lướt)

1. Mở bất kỳ video, bảng tin lướt hoặc bài đăng ảnh nào trên TikTok hoặc Douyin.
2. Nhấn biểu tượng **Fast Snap Tik** trên thanh công cụ trình duyệt.
3. Cửa sổ popup tự động lấy liên kết video đang xem, tiếp tục cập nhật khi bạn lướt sang video mới và trích xuất ngay các tùy chọn tải không logo.
4. Bạn cũng có thể dán thủ công bất kỳ liên kết TikTok/Douyin (hoặc nguyên đoạn văn bản chia sẻ) qua nút **Dán** → **Gỡ dấu chìm**.
5. Chọn chất lượng hoặc ảnh mong muốn rồi nhấn **Tải xuống**. Đóng rồi mở lại popup vẫn giữ nguyên tiến trình đang tải.

### 2. Sau khi tải xong: Mở, Chia sẻ / Sao chép, Mở thư mục

Ngay khi hoàn tất, 3 nút thao tác nhanh sẽ xuất hiện:

- **Mở:** Mở tệp vừa tải bằng trình xem ảnh hoặc trình phát video mặc định của máy tính.
- **Chia sẻ / Sao chép:**
  - **Với ảnh:** Chuyển ảnh sang PNG và sao chép thẳng vào bộ nhớ tạm (clipboard) để bạn dán ngay (`Ctrl+V` / `Cmd+V`) vào ứng dụng nhắn tin hoặc trình chỉnh sửa.
  - **Với video:** Dùng Web Share API của trình duyệt (`navigator.share` kèm tệp MP4) nếu được hỗ trợ; trên trình duyệt máy tính không hỗ trợ chia sẻ tệp trực tiếp, tiện ích sao chép liên kết/tên tệp vào clipboard và gợi ý dùng **Mở thư mục** để kéo thả tệp MP4.
- **Mở thư mục:** Mở trực tiếp vị trí chứa tệp trong File Explorer / Finder.

### 3. Nơi lưu tệp & Đổi thư mục Tải xuống khỏi ổ `C:`

Tệp được lưu trong thư mục **Downloads (Tải xuống)** mặc định của trình duyệt:

- **Video & Âm thanh:** `<Downloads>/TikTokSave/Videos/`
- **Ảnh:** `<Downloads>/TikTokSave/Pictures/`

Cơ chế bảo mật của trình duyệt chỉ cho phép tiện ích lưu tệp trong thư mục Tải xuống đã cấu hình của trình duyệt. Nếu bạn muốn lưu tệp sang ổ đĩa khác (ví dụ `D:\Downloads` hoặc `F:\Downloads`) thay vì ổ `C:`:

- **Microsoft Edge:** Mở `edge://settings/downloads` → **Vị trí (Location)** → **Thay đổi (Change)**.
- **Google Chrome:** Mở `chrome://settings/downloads` → **Vị trí (Location)** → **Thay đổi (Change)**.

---

## Quyền truy cập & Quyền riêng tư

Mọi thao tác phân tích, trích xuất và tải xuống đều diễn ra **100% cục bộ** ngay trên trình duyệt của bạn. Fast Snap Tik không thu thập dữ liệu phân tích, không chèn quảng cáo và không gửi dữ liệu tới bất kỳ máy chủ bên thứ ba nào.

| Quyền (`manifest.json`) | Mục đích sử dụng |
| --- | --- |
| `activeTab` | Đọc URL và dữ liệu phương tiện của tab đang mở chỉ khi bạn tương tác với tiện ích. |
| `tabs` | Kiểm tra xem tab hiện tại có phải trang TikTok/Douyin không và mở một tab nền tạm thời (tự động đóng ngay sau khi trích xuất) khi cần giải mã liên kết rút gọn hoặc trang cần chạy JS. |
| `scripting` | Đọc ảnh chụp dữ liệu JSON/phương tiện nhúng trong ngữ cảnh `MAIN` của trang TikTok và Douyin. |
| `downloads` | Tải video, âm thanh và ảnh không logo vào `TikTokSave/Videos` hoặc `TikTokSave/Pictures`, theo dõi tiến trình trực tiếp, hỗ trợ Hủy và Mở thư mục. |
| `downloads.open` | Cho phép nút **Mở** mở tệp vừa tải bằng ứng dụng mặc định trên máy. |
| `storage` | Lưu tùy chọn cá nhân (giao diện, ngôn ngữ, công tắc nhật ký), lịch sử tải xuống, trạng thái phiên tải và nhật ký đã ẩn thông tin nhạy cảm vào `chrome.storage.local` / `chrome.storage.session`. |
| `offscreen` | Mở tài liệu offscreen MV3 gọn nhẹ (`src/offscreen/offscreen.html`) để ghép video phân mảnh thành `blob:` URL trực tiếp, tránh phình RAM và crash do chuỗi Base64. |
| `declarativeNetRequestWithHostAccess` | Áp dụng quy tắc tĩnh (`rules/referer_rules.json`) tự động gắn tiêu đề `Referer` (`https://www.tiktok.com/` hoặc `https://www.douyin.com/`) khi tải từ CDN chính thức để tránh lỗi HTTP 403. |
| Quyền tên miền (TikTok, Douyin & CDN chính thức) | Cho phép đọc trang bài đăng TikTok/Douyin (`tiktok.com`, `douyin.com`, `iesdouyin.com`) và tải tệp gốc trực tiếp từ các CDN chính thức (`tiktokcdn.com`, `douyinvod.com`, `douyinpic.com`, v.v.). |

---

## Cấu trúc dự án

```text
.
├── manifest.json              # Cấu hình Manifest V3 cho Edge & Chrome
├── rules/
│   └── referer_rules.json     # Quy tắc DNR tĩnh gắn Referer cho CDN TikTok & Douyin
├── src/
│   ├── core/                  # ES Module thuần (không dùng biến trình duyệt): phân tích liên kết, bộ đọc TikTok/Douyin, tùy chọn xuất, nhận diện định dạng ảnh, đa ngôn ngữ VI/EN, ẩn dữ liệu nhật ký, đọc lịch sử cập nhật
│   ├── background/
│   │   └── service_worker.js  # Service worker MV3: trích xuất, tải xuống, tiến trình, lịch sử, nhật ký, cài đặt
│   ├── content/
│   │   └── page_bridge.js     # Cầu nối ngữ cảnh MAIN chụp thụ động JSON/luồng video và theo dõi URL khi lướt
│   └── popup/
│       ├── popup.html         # Cấu trúc giao diện popup thanh công cụ
│       ├── popup.css          # Giao diện tối giản Trắng & Đen
│       └── popup.js           # Điều khiển popup (Trang chủ, Cài đặt, Lịch sử, Nhật ký, Cập nhật, Giới thiệu)
├── assets/
│   ├── changelog.md           # Lịch sử phiên bản tiếng Việt
│   └── changelog.en.md        # Lịch sử phiên bản tiếng Anh
├── icons/                     # Biểu tượng PNG chuẩn MV3 (16, 32, 48, 128 px)
└── tests/                     # Kiểm thử đơn vị Node.js (*.test.mjs) & kiểm thử khói Playwright trên Edge
```

---

## Chạy kiểm thử

### Kiểm thử đơn vị (Node.js)

Toàn bộ `src/core/` là ES Module thuần không phụ thuộc biến toàn cục của trình duyệt, nên có thể chạy trực tiếp bằng trình kiểm thử tích hợp sẵn của Node.js (không cần cài gói ngoài):

```bash
node --test tests/*.test.mjs
```

### Kiểm thử khói MV3 trên Microsoft Edge (Playwright)

Kiểm tra việc nạp trực tiếp tiện ích chưa đóng gói vào Microsoft Edge, xác nhận service worker MV3 đăng ký thành công, mở `popup.html` không có lỗi console/page và bấm thử toàn bộ các màn hình/công tắc trong Cài đặt:

```bash
python tests/extension_load_smoke.py
```

---

## Miễn trừ trách nhiệm pháp lý & Bản quyền

Việc tải video, âm thanh hoặc ảnh có thể vi phạm Điều khoản dịch vụ của TikTok hoặc Douyin cũng như luật bản quyền hiện hành. Tiện ích này chỉ dành cho **mục đích sử dụng cá nhân**. Vui lòng tôn trọng quyền sở hữu trí tuệ của các nhà sáng tạo nội dung.

**Chủ sở hữu:** Stone.
