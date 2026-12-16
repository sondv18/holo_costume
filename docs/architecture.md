# Kiến trúc HOLO Costume

```
CostumeHoloAI.exe (C# launcher, khay hệ thống)
   │ chạy ẩn                       │ mở
   ▼                               ▼
runtime\node.exe server\main.cjs   msedge --app=http://127.0.0.1:<port>/ --kiosk-printing
   │  Fastify 127.0.0.1 only  ◄────┘  (React SPA từ web\)
   ▼
%LOCALAPPDATA%\CostumeHoloAI\data\costume.db (SQLite WAL) + backups\*.cobak + logs\
```

## Nguyên tắc dữ liệu
- Tiền: số nguyên đồng (`*_minor`); thời gian: ms UTC, ngày làm việc theo múi giờ cửa hàng. Làm tròn half-up (`packages/shared/src/money.ts`).
- **Lịch tài sản**: mỗi món (`rental_items`) của đơn đặt / đang thuê và mỗi phiếu giặt / sửa có một dòng `asset_holds` (`start_at`, `end_at`, `buffer_ms`, `open_ended`). Kiểm tra giao nhau và ghi hold trong cùng `BEGIN IMMEDIATE` (`apps/server/src/application/holds.ts`), nên không có hai đơn trùng hiện vật kể cả khi đặt đồng thời. `buffer_ms` = giờ giặt của mẫu.
- **Đơn thuê** (`rentals.ts`): mỗi món chốt bảng giá vào `rental_items.rate_json`; tiền thuê tính lại từ giá chốt (`packages/shared/src/rental.ts`: `quoteRent`, `lateFee`). Đổi size = món cũ `swapped` + món mới. Nhận lại từng phần; món trả về tự tạo phiếu giặt / sửa (`care.ts`).
- **Sổ tiền** `rental_payments` (thu cọc, cấn trừ, hoàn cọc, thu, hoàn, ghi nợ); số dư cọc, còn phải thu tính từ sổ, không lưu trùng.
- Mọi lệnh ghi: `BEGIN IMMEDIATE` (lồng nhau dùng SAVEPOINT), audit log + nhật ký đơn trong cùng transaction.
- Số chứng từ theo ngày (múi giờ cửa hàng): `HD-YYYYMMDD-0001`, `PT-`, `PC-`, `CT-`, `GS-` (giặt / sửa); không tái sử dụng.
- Tạo đơn idempotent bằng `client_key`; giao / nhận / thu chi / quyết toán bằng `Idempotency-Key`.
- Phạm vi chi nhánh lọc ở máy chủ theo `users.branch_id`.

## Bảo mật cục bộ
- Server chỉ nghe 127.0.0.1; kiểm tra Host/Origin (chống DNS rebinding / CSRF từ trang khác).
- Cookie phiên HttpOnly SameSite=Strict + header `X-CSRF-Token`; CSP chặn script ngoài.
- Mật khẩu/PIN băm scrypt; giới hạn đăng nhập sai.
- Thao tác vượt quyền trả `428 APPROVAL_REQUIRED`; quản lý nhập PIN ⇒ token duyệt dùng 1 lần, hết hạn 2 phút, ghi `approver_id` vào audit.
- Endpoint launcher dùng token ngẫu nhiên trong file `data/launcher.token`.

## Sao lưu
`.cobak` = zip(manifest.json, costume.db) tạo bằng `DatabaseSync.backup()` (an toàn khi đang chạy); tùy chọn mã hóa AES-256-GCM (header `PHBAKENC1`, khóa dẫn xuất scrypt). Khôi phục: kiểm tra checksum, schema, `integrity_check` trên bản tạm, tự sao lưu bản hiện tại trước khi thay.

## In
- Hợp đồng / báo giá / biên bản: iframe ẩn tải `/print/rental/:id?kind=contract|handover|return&auto=1` ⇒ `window.print()` (A4); phiếu kết ca, phiếu thu nợ khổ 80/58 mm.
