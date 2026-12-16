# HOLO Costume — ghi chú cho Claude

- Phần mềm quản lý cửa hàng / studio **cho thuê trang phục** (váy cưới, áo dài, vest, dạ hội, hóa trang,
  phụ kiện). **Bản 0.1 = Giai đoạn 1** (`docs/release-notes/v0.1.0.md`); đặc tả ở
  `docs/01-mo-ta-san-pham.md`, `docs/02-dac-ta.md` (quy tắc `BR-01…BR-23`), `docs/03-ke-hoach.md`.
- Dựng từ khuôn HOLO Car Rental (`D:/ai_code/holo_carrental`, **chỉ đọc**, không sửa khuôn gốc).
- Lõi = **lịch tài sản cho thuê**: `asset_types` (= **mẫu**: bảng giá, cọc, phí quá hạn / ngày, giờ & phí
  giặt, giá bồi thường, phụ kiện `{name, feeMinor}`), `assets` (= **hiện vật**: mã `<mẫu>-<SIZE>-NN`, size,
  màu, tình trạng; trạng thái ready / on_rent / cleaning / repair / retired / sold / lost), `outfit_sets`
  (bộ), `asset_holds` (giữ lịch), `rentals` + `rental_items` (**mỗi món một hold**, trạng thái reserved /
  out / returned / lost / swapped / removed), `rental_inspections`, `rental_charges` (gắn `item_id`),
  `rental_payments`, `rental_collaterals`, `care_orders` (giặt / sửa), `asset_sales` (thanh lý).
  Mã: `apps/server/src/application/{holds,assets,rentals,care,reports,seed}.ts`; tính giá thuần ở
  `packages/shared/src/rental.ts`.
- **Chống trùng lịch (BR-02)**: kiểm tra + ghi `asset_holds` trong **cùng** `db.tx` (`BEGIN IMMEDIATE`);
  khoảng nửa mở `[start, MAX(end, now nếu open_ended)) + buffer_ms` (buffer = giờ giặt của mẫu). Một món
  trùng thì cả đơn bị từ chối. Đừng tách hai bước ra hai giao dịch.
- Nhận lại có thể từng phần; món trả về tự tạo `care_orders` (bẩn / bình thường → giặt, hỏng → sửa), mất
  → hiện vật `lost`. Bồi thường cần `customerConfirmed`.
- Giá chốt vào từng món (`rental_items.rate_json`); máy chủ tự tính lại tiền. Thao tác ghi có idempotency
  (`client_key` / `Idempotency-Key`). Sửa / hủy / giảm giá / điều chỉnh bắt buộc lý do; đơn `closed`
  chỉ điều chỉnh bằng chứng từ (BR-17).
- Monorepo pnpm: `apps/server` (Fastify 5 + node:sqlite), `apps/web` (React 19 + Vite + Tailwind 4 +
  TanStack Query, `qrcode`), `packages/shared` (`@costume/shared`: zod, quyền, i18n, tính giá),
  `launcher` (C#), `installer` (NSIS).
- Tên kỹ thuật `CostumeHoloAI`; tiền tố biến `CO_`; cổng 48080; localStorage `co.`; cookie phiên `cosid`;
  repo `sondv18/holo_costume`. Không đổi các tên này sau khi phát hành.
- Node portable: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"` (npx không chạy, dùng `pnpm exec`).
- Trước khi commit: `pnpm typecheck && pnpm lint && pnpm test && pnpm build`. Test đặt tên theo mã BR
  (`tests/rental.test.ts`, `packages/shared/src/rental.test.ts`).
- i18n: khóa là câu tiếng Việt trong `t('...')`; `node scripts/i18n.mjs missing` liệt kê câu thiếu,
  `merge <file.json> <nhóm>` thêm bản dịch vào `packages/shared/src/i18n/en/rental.ts`. `tests/i18n-coverage.test.ts`
  chặn câu thiếu (cả nhãn gián tiếp: menu, trạng thái, tình trạng, loại giặt / sửa).
- Tiền số nguyên đồng; thời gian ms UTC, nhập / hiển thị theo múi giờ cửa hàng (`DateTimeInput`).
  Migration chỉ thêm mới. Lỗi API `{code,message,details}`; 428 ⇒ client hỏi PIN, gửi lại `X-Approval-Token`.
- Giao diện: không `font-weight` 800 (dùng 700); tiếng Việt không bọc dấu nháy; màu nhận diện hồng `#be185d`.
- Giấy phép & miễn trừ bắt buộc: `MIEN-TRU-TRACH-NHIEM.md`, `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`, ô đồng ý
  ở Thiết lập lần đầu. Không nhúng khóa / mật khẩu mặc định. Dữ liệu thử ở `.devdata/` (gitignore).
