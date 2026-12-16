# 03 · Kế hoạch xây dựng — HOLO Costume

Nguyên tắc:
- **Dựng từ khuôn HOLO Car Rental** (`D:/ai_code/holo_carrental`, chỉ đọc): giữ đăng nhập, phân quyền +
  PIN duyệt, i18n, giao diện sáng / tối & màu, khách hàng & công nợ, ca, thanh toán / VietQR, sao lưu,
  launcher Windows, bộ cài, Docker, CI và **lõi lịch tài sản** (`assets`, `asset_holds`, kiểm tra trùng,
  cọc, bàn giao / nhận lại, quyết toán). Bỏ phần riêng của xe (biển số, km, xăng, giấy tờ xe, sự cố, bảo
  dưỡng theo km).
- Thêm phần riêng ngành trang phục: mẫu nhiều size / màu, hiện vật có mã QR, bộ trang phục, đơn nhiều món
  (`rental_items`, mỗi món một lịch giữ), giặt / sửa giữa hai lượt thuê, bồi thường bẩn / hỏng / mất /
  thiếu phụ kiện, trả từng phần, đổi size, bán thanh lý.
- Mỗi giai đoạn kết thúc bằng một bản dùng được. Quy tắc theo mã `BR-xx` ở `02-dac-ta.md`; test đặt tên
  theo mã.
- Giấy phép & miễn trừ bắt buộc: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`,
  ô đồng ý ở màn Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Costume |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `CostumeHoloAI` |
| Repo | GitHub `sondv18/holo_costume` (thư mục máy `D:/ai_code/holo_costume`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\CostumeHoloAI\data` |
| Tiền tố biến môi trường | `CO_` (`CO_DATA_DIR`, `CO_WEB_DIR`, `CO_PORT`, `CO_MODE`, `CO_ALLOW_LAN`, `CO_PUBLIC_HOSTS`) |
| Khóa localStorage | `co.` (`co.lang`, `co.theme`, `co.accent`, `co.menu`, `co.nav`) |
| Gói | `@costume/shared`, `@costume/web`, `@costume/server` |
| Cổng mặc định | 48080 |
| Cookie phiên | `cosid`; tệp sao lưu `.cobak`; CSDL `costume.db` |

> Đã phát hành thì **không đổi tên kỹ thuật** — máy đã cài sẽ mất dữ liệu. Chỉ đổi tên hiển thị.

## Giai đoạn 0 — Dựng khung ✅
- Sao chép khung HOLO Car Rental, đổi tên theo bảng trên, bỏ phần riêng của xe.
- Vai trò chủ / quản lý / nhân viên cho thuê / nhân viên giặt, sửa; chi nhánh gắn người dùng.
- Migration 0001 mới: mẫu, hiện vật, bộ, đơn nhiều món, giặt / sửa, bán thanh lý.
- Biểu tượng (favicon, icon cài đặt, launcher) theo ngành; phiên bản 0.1.0 ở 4 `package.json`.

**Xong khi:** typecheck, lint, test, build qua; đăng nhập được.

## Giai đoạn 1 — Lõi lịch trang phục → bản 0.1 ✅

| STT | Màn hình | Quy tắc |
|---|---|---|
| 1 | Tổng quan: cần bàn giao, khách trả hôm nay, quá hạn, hẹn thử, chờ quyết toán, đơn bị ảnh hưởng, giặt / sửa quá giờ | BR-02, BR-18 |
| 2 | Lịch đồ (dòng thời gian theo hiện vật, lọc mẫu / size / phân loại, bấm ô trống để đặt) | BR-02 |
| 3 | Tạo đơn: chọn giờ → chọn nhiều món (theo bộ, size) trống kèm giá → khách → báo giá / đặt đồ | BR-02…BR-05, BR-15, BR-16 |
| 4 | Chi tiết đơn: xác nhận, sửa món, hủy, thu cọc, giấy tờ giữ, bàn giao, gia hạn, đổi size, nhận lại từng phần, phụ phí, quyết toán, điều chỉnh | BR-06…BR-17 |
| 5 | In hợp đồng / báo giá, biên bản giao, biên bản nhận (A4); tem QR | BR-01, BR-09 |
| 6 | Mẫu & bảng giá, bộ trang phục; hiện vật (thêm nhiều, QR, bán thanh lý) | BR-01, BR-04, BR-05, BR-23 |
| 7 | Giặt / sửa | BR-18 |
| 8 | Khách hàng (CCCD, số đo, danh sách hạn chế) & công nợ | BR-13 |
| 9 | Ca làm việc & đối soát | BR-20 |
| 10 | Báo cáo theo mẫu, từng hiện vật, doanh thu theo ngày, bán thanh lý, công nợ; Excel / CSV | BR-22, BR-23 |
| 11 | Chi nhánh, người dùng, cài đặt (ân hạn, điều khoản hợp đồng, hạn mức giảm giá) | BR-16, BR-19 |
| 12 | Dữ liệu mẫu khi thiết lập lần đầu | — |

**Xong khi:** một ngày làm việc chạy trọn: hẹn thử → đặt bộ nhiều món → thu cọc → bàn giao → nhận lại
từng phần (bẩn / thiếu phụ kiện / mất) → quyết toán cấn cọc → đồ vào giặt rồi sẵn sàng; hai người đặt
cùng hiện vật cùng lúc chỉ một người được; số liệu ca và báo cáo khớp. Có test theo mã BR.

## Giai đoạn 2 → bản 0.2
1. Ca theo chi nhánh.
2. Chữ ký khách trên điện thoại / máy tính bảng; gửi hợp đồng PDF qua Zalo / email.
3. Link báo giá / hẹn thử cho khách; nhắc giờ thử, nhận, trả đồ.
4. Ảnh mẫu trong danh mục; gợi ý size theo số đo khách.
5. Phiếu giặt theo lô gửi tiệm ngoài, đối soát chi phí giặt.
6. Hộp thoại riêng thay cho hộp nhập lý do của trình duyệt (hủy phụ phí, ngừng cho thuê).

## Giai đoạn 3 → bản 1.0
- Danh mục online cho khách xem và giữ đồ; gói chụp ảnh / trang điểm kèm.
- Cổng thanh toán.
- Kiểm thử ở cửa hàng thật ≥ 1 tuần; phát hành Setup.exe, portable.zip, Docker.
