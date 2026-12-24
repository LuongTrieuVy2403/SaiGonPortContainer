# ⚓ Hệ Thống Kiểm Soát Xe Ra Vào Nhận Hàng Tại Cảng Bằng Mã QR

Ứng dụng web (Responsive, High-Contrast tối ưu ngoài trời nắng & mạng 4G chập chờn) phục vụ 3 vị trí tại cảng:
1. **Bảo vệ cổng vào**: Đăng ký xe mới, cấp/tải/in mã QR (chỉ chứa `ID_XE`), và quét QR cho xe vào các lượt tiếp theo.
2. **Tally cầu cảng**: Quét QR, nhập trọng lượng hàng đã nhận, chống gửi trùng.
3. **Bảo vệ cổng ra**: Quét QR, đối chiếu trọng lượng Tally, chặn ra nếu chưa qua Tally, xác nhận ra cổng.

---

## 1. Cấu trúc Google Sheets

### Sheet 1: `DANH_SACH_XE` (Lưu hồ sơ đăng ký lần đầu)
| Cột | Tên cột | Mô tả | Ví dụ |
|---|---|---|---|
| A | `ID_XE` | Mã định danh duy nhất | `XE-2026-0001` |
| B | `BienSoDauKeo` | Biển số đầu kéo | `15C-123.45` |
| C | `BienSoRomooc` | Biển số sơ-mi rơ-moóc | `15R-045.67` |
| D | `TenTaiXe` | Họ tên tài xế | `Nguyễn Văn An` |
| E | `SoGPLX` | Số giấy phép lái xe | `310192004567` |
| F | `TenPhuXe` | Họ tên phụ xe | `Trần Văn Bình` |
| G | `CCCDPhuXe` | CCCD phụ xe | `031095001122` |
| H | `TenDoanXe` | Tên đoàn xe / Đơn vị vận tải | `Vận tải Biển Đông` |
| I | `LoaiHang` | Loại hàng nhận / chở vào | `Thép cuộn` |
| J | `NgayVao` | Ngày vào lần đầu (`yyyy-MM-dd`) | `2026-12-24` |
| K | `NgayHetHan` | Ngày hết hạn vào cảng (`yyyy-MM-dd`) | `2027-01-23` |
| L | `TrangThaiHoso` | `Hợp lệ` / `Hết hạn` / `Khóa` | `Hợp lệ` |

### Sheet 2: `NHAT_KY_RA_VAO` (Lưu từng chuyến hàng thực tế)
| Cột | Tên cột | Mô tả | Ví dụ |
|---|---|---|---|
| A | `MaChuyen` | Mã chuyến duy nhất | `CH-20261224-153216-4821` |
| B | `ID_XE` | Mã định danh xe | `XE-2026-0001` |
| C | `BienSoDauKeo` | Biển số đầu kéo (snapshot) | `15C-123.45` |
| D | `BienSoRomooc` | Biển số rơ-moóc (snapshot) | `15R-045.67` |
| E | `TenTaiXe` | Tên tài xế (snapshot) | `Nguyễn Văn An` |
| F | `LoaiHang` | Loại hàng thực tế chuyến này | `Thép cuộn` |
| G | `ThoiGianVao` | Giờ vào cổng (`yyyy-MM-dd HH:mm:ss`) | `2026-12-24 08:15:00` |
| H | `ThoiGianTally` | Giờ Tally cập nhật | `2026-12-24 09:30:12` |
| I | `TrongLuongHang` | Trọng lượng hàng đã nhận | `32.5 Tấn` |
| J | `GhiChuTally` | Ghi chú của Tally | `Hầm 2 - Đã phủ bạt` |
| K | `ThoiGianRa` | Giờ ra cổng | `2026-12-24 10:05:40` |
| L | `TrangThai` | `DANG_TRONG_CANG` -> `DA_CAN_CHO_RA` -> `DA_RA_CONG` | `DA_RA_CONG` |

---

## 2. Hướng dẫn triển khai Google Apps Script (`Code.gs`)

1. Tạo một file **Google Sheets** mới trên Google Drive.
2. Chọn **Tiện ích mở rộng (Extensions)** → **Apps Script**.
3. Xóa code mẫu trong `Code.gs`, dán toàn bộ nội dung file `Code.gs` của dự án vào và bấm **Lưu (Ctrl + S)**.
4. Ở thanh công cụ Apps Script, chọn hàm `setupSheets` và bấm **Run (Chạy)** 1 lần (cấp quyền cho script khi Google hỏi). Script sẽ tự tạo 2 sheet `DANH_SACH_XE` và `NHAT_KY_RA_VAO` đúng chuẩn.
5. Bấm **Deploy (Triển khai)** → **New deployment (Tùy chọn triển khai mới)**:
   - Select type: **Web app (Ứng dụng web)**
   - Execute as: **Me (Tôi)**
   - Who has access: **Anyone (Bất kỳ ai)**
6. Sao chép **Web app URL** (`https://script.google.com/macros/s/.../exec`).

---

## 3. Hướng dẫn triển khai Frontend lên Vercel

1. Đưa các file `index.html`, `style.css`, `app.js`, `vercel.json` lên GitHub hoặc chạy trực tiếp `npx vercel --prod` tại thư mục dự án.
   > **Lưu ý camera QR:** Trình duyệt điện thoại yêu cầu **HTTPS** để mở camera quét QR. Deploy lên Vercel sẽ tự động có HTTPS.
2. Mở trang web trên Vercel, bấm biểu tượng **⚙️ (Cài đặt)** ở góc trên bên phải:
   - Dán **Web app URL** vừa copy từ Google Apps Script vào ô cấu hình.
   - Bấm **Kiểm tra kết nối** → **Lưu cài đặt**.
   - *(Mẹo triển khai nhanh cho toàn cảng)*: Bạn có thể dán trực tiếp URL này vào biến `DEFAULT_API_URL` ở đầu file `app.js` trước khi push lên Vercel để các máy cổng & điện thoại Tally mở lên là chạy ngay không cần nhập URL.
