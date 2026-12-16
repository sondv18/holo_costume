# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Costume

Tiền lưu **số nguyên đồng**. Thời gian lưu **mili-giây UTC**; hiển thị và nhập theo múi giờ cửa hàng.
Khoảng thời gian là **nửa mở** `[bắt đầu, kết thúc)`: trả 10:00 và nhận 10:00 không trùng (chưa tính
thời gian giặt). Máy chủ luôn tự tính lại tiền; giá từng món được **chốt vào đơn** khi tạo.

Mã quy tắc `BR-xx` dùng trong tên test (`tests/rental.test.ts`, `packages/shared/src/rental.test.ts`).

---

## 1. Dữ liệu chính
| Bảng | Nội dung |
|---|---|
| `branches` | Chi nhánh. `users.branch_id` null = mọi chi nhánh |
| `asset_types` | **Mẫu trang phục** + bảng giá: mã, phân loại (váy cưới, áo dài, vest, dạ hội, biểu diễn / hóa trang, trẻ em, phụ kiện, khác), giá giờ / ngày / tuần, cọc, phí quá hạn mỗi ngày, giờ giặt, phí giặt bẩn, giá bồi thường mất, phụ kiện kèm `{name, feeMinor}` |
| `assets` | **Hiện vật**: mã (`<mã mẫu>-<SIZE>-NN`, chuẩn hóa không trùng), size, màu, tình trạng (mới, tốt, khá, cũ), chi nhánh, giá nhập, trạng thái `ready` / `on_rent` / `cleaning` / `repair` / `retired` / `sold` / `lost` |
| `outfit_sets` | **Bộ trang phục**: danh sách mẫu, giảm giá gợi ý |
| `asset_holds` | Khoảng giữ lịch của hiện vật (nguồn: món trong đơn / phiếu giặt sửa), `buffer_ms` = giờ giặt của mẫu, `open_ended` khi món đang ở chỗ khách |
| `rentals` | Đơn thuê: trạng thái, khách, chi nhánh, giờ nhận / trả hợp đồng & thực tế, giờ hẹn thử, dịp sử dụng, giảm giá (lý do, người duyệt), cọc yêu cầu, `client_key` |
| `rental_items` | Từng món của đơn: hiện vật, giá chốt (`rate_json`), tiền thuê, cọc, giờ giao / trả, tình trạng trả, trạng thái `reserved` / `out` / `returned` / `lost` / `swapped` / `removed` |
| `rental_inspections` + `photos` | Biên bản giao / nhận: danh sách món, phụ kiện, tình trạng, người ký, khách đã xác nhận bồi thường, ảnh (JPEG thu nhỏ, lưu trong CSDL) |
| `rental_charges` | Phụ phí: quá hạn, giặt bẩn, hư hỏng, mất đồ, thiếu phụ kiện, giao nhận, khác, điều chỉnh; gắn món (`item_id`); hủy có lý do |
| `rental_payments` | Phiếu thu / chi: thu cọc, hoàn cọc, thu tiền, hoàn tiền, cấn trừ cọc, ghi công nợ; số phiếu PT / PC / CT |
| `rental_collaterals` | Giấy tờ / tài sản giữ của khách, lúc nhận, lúc trả |
| `rental_events` | Nhật ký đơn: ai, lúc nào, làm gì, lý do |
| `care_orders` | Phiếu giặt / sửa / chỉnh size: lịch, nơi làm (tại tiệm / tiệm ngoài), chi phí dự kiến / thực tế, gắn đơn nguồn |
| `asset_sales` | Bán thanh lý hiện vật: giá, khách, phiếu thu, ca |
| `customers` (+ sổ công nợ) | CCCD / hộ chiếu, chiều cao, cân nặng, ghi chú số đo, danh sách hạn chế |
| `shifts` | Ca tiền mặt (một ca mở cho cả cửa hàng ở bản 0.1) |
| `audit_logs`, `idempotency_keys` | Nhật ký hệ thống, khóa chống gửi trùng |

## 2. Trạng thái
- **Đơn**: `quote` báo giá → `reserved` đã đặt → `active` đang thuê → `returned` đã nhận lại (đủ mọi món)
  → `closed` đã quyết toán. `cancelled` từ báo giá hoặc đã đặt. Đơn `closed` có điều chỉnh mở lại
  `returned` (BR-17). Quá hạn trả = `active` và quá giờ trả hợp đồng.
- **Hiện vật**: `ready` sẵn sàng ⇄ `on_rent` ở chỗ khách → `cleaning` / `repair` (phiếu giặt / sửa) →
  `ready`. `lost` khi khách làm mất; `sold` khi bán thanh lý; `retired` ngừng cho thuê.

## 3. Quy tắc nghiệp vụ

| Mã | Quy tắc |
|---|---|
| **BR-01** | Mỗi chiếc là **một hiện vật có mã riêng** (in tem QR). Mã chuẩn hóa (in hoa, bỏ khoảng trắng) **không trùng**; bỏ trống thì tự sinh `<mã mẫu>-<SIZE>-NN`. Thêm nhanh nhiều chiếc nhiều size một lần; quét QR / gõ mã để tìm. |
| **BR-02** | **Chống trùng lịch** từng hiện vật: bận trong `[start, max(end, now nếu đang ở chỗ khách)) + giờ giặt của mẫu`. Kiểm tra và ghi giữ lịch **trong cùng giao dịch ghi** (`BEGIN IMMEDIATE`): hai người đặt cùng lúc chỉ một người được. Một món trùng thì **cả đơn** bị từ chối, không để lịch giữ dở. Món trả trễ vẫn chiếm lịch tới khi nhận lại; đơn sau bị ảnh hưởng hiện ở Tổng quan. |
| **BR-03** | **Báo giá không giữ lịch.** Xác nhận báo giá mới giữ lịch và kiểm tra trùng tại thời điểm xác nhận. |
| **BR-04** | **Giá từng món** = tuần → ngày → giờ, làm tròn lên theo giờ, tối thiểu 1 giờ; giờ lẻ không vượt giá 1 ngày; ngày + giờ lẻ không vượt giá tuần; không có giá giờ thì giờ lẻ tính tròn ngày. Tiền thuê đơn = tổng các món. Giá **chốt vào từng món**: đổi bảng giá sau không ảnh hưởng. Sửa đơn chưa giao (thêm / bớt món, đổi giờ) tính lại tiền và lịch. |
| **BR-05** | **Bộ trang phục** gồm nhiều mẫu; thuê theo bộ = chọn một hiện vật (đúng size) cho từng mẫu; giao diện báo mẫu còn thiếu. |
| **BR-06** | **Phí quá hạn theo ngày**, tính từng món: trễ trong thời gian ân hạn (Cài đặt) không tính; quá ân hạn tính tròn ngày × phí quá hạn / ngày của mẫu. |
| **BR-07** | **Bồi thường khi nhận lại**: bẩn nặng (gợi ý phí giặt của mẫu), hư hỏng (nhập phí, hiện vật đi sửa), mất (gợi ý giá bồi thường, hiện vật chuyển `lost`, hủy lịch phía sau), thiếu phụ kiện (phí từng phụ kiện). Có khoản bồi thường thì **khách phải xác nhận** trên biên bản. |
| **BR-08** | **Điều kiện bàn giao**: đã kiểm tra bản gốc giấy tờ khách; đủ cọc (thiếu cần `rentals.waive` hoặc PIN quản lý); hiện vật **không đang giặt / sửa** và không bị khóa (chặn cứng). |
| **BR-09** | **Biên bản giao / nhận**: số món đếm giao phải khớp số món trong đơn; ghi danh sách món, phụ kiện, tình trạng, người ký, ảnh (tối đa 8). |
| **BR-10** | **Gia hạn** chỉ khi **mọi món** còn trống phía sau (cả giờ giặt); tiền thuê từng món tính lại theo giá chốt. |
| **BR-11** | **Đổi size** cùng mẫu: chưa giao thì chuyển lịch giữ sang hiện vật mới; đang ở chỗ khách thì nhận món cũ (đi giặt) và giao ngay món mới, giá giữ nguyên. Hiện vật mới phải trống tới hết hạn đơn. |
| **BR-12** | **Trả từng phần**: mỗi lần nhận lại chọn các món khách trả; món trả sớm giải phóng lịch từ lúc trả (+ giờ giặt); đơn chỉ sang `returned` khi mọi món đã trả hoặc mất. |
| **BR-13** | **Quyết toán**: tổng = tiền thuê + phụ phí − giảm giá. Cấn trừ cọc vào phần còn thiếu, hoàn cọc dư; thiếu thì thu thêm hoặc **ghi công nợ** (quyền `debt.sell`). Sau quyết toán còn phải thu = 0 và cọc đang giữ = 0. |
| **BR-14** | **Giấy tờ giữ** của khách phải trả hết trước khi quyết toán. |
| **BR-15** | **Chống gửi trùng**: tạo đơn (`client_key`), bàn giao, nhận lại, thu chi, quyết toán, bán thanh lý (khóa idempotency) — gửi lại cùng khóa trả kết quả cũ. |
| **BR-16** | **Lý do & hạn mức**: sửa đơn đã đặt, hủy đơn, hủy phụ phí, điều chỉnh bắt buộc lý do. Giảm giá luôn cần lý do; vượt hạn mức theo vai trò cần PIN. Hủy đơn đã đặt cần `rentals.cancel`; còn cọc phải hoàn trước. |
| **BR-17** | Đơn **đã quyết toán không sửa trực tiếp**: chỉ thêm chứng từ điều chỉnh (quyền `rentals.adjust`, có lý do); đơn mở lại `returned` để thu / hoàn phần chênh rồi quyết toán lại. |
| **BR-18** | **Giặt / sửa giữa hai lượt thuê**: món trả về tự tạo phiếu giặt (hư hỏng → phiếu sửa), hiện vật `cleaning` / `repair`, giữ lịch trong giờ giặt. Phiếu lên lịch trước cũng giữ lịch, không cho đặt chồng. Quá giờ chưa xong thì cảnh báo ở Tổng quan và chặn giao; hoàn tất ghi chi phí, hiện vật `ready`. |
| **BR-19** | **Chi nhánh**: người dùng gắn chi nhánh chỉ thấy và thao tác hiện vật, đơn, lịch, phiếu giặt, báo cáo của chi nhánh đó. |
| **BR-20** | **Đối soát ca**: tiền mặt dự kiến = đầu ca + thu cọc + thu tiền thuê + thu nợ + bán thanh lý (tiền mặt) − hoàn cọc − hoàn tiền (tiền mặt). Thu chi tiền phải có ca đang mở. |
| **BR-21** | Tiền số nguyên đồng; thời gian ms UTC; nhập / hiển thị theo múi giờ cửa hàng. |
| **BR-22** | **Báo cáo** theo mẫu và từng hiện vật: số lượt thuê, tỷ lệ sử dụng = giờ ở chỗ khách / giờ của kỳ; doanh thu ghi nhận khi nhận lại, chia theo tiền thuê từng món (phụ phí gắn món tính cho món đó); lợi nhuận = doanh thu − chi phí giặt / sửa trong kỳ. Xuất Excel / CSV. |
| **BR-23** | **Bán thanh lý**: hiện vật còn lịch đặt thì không bán được; bán xong chuyển `sold`, tiền vào ca, có trong báo cáo bán thanh lý. |

## 4. Vai trò & quyền
| Quyền | Chủ | Quản lý | Nhân viên cho thuê | Nhân viên giặt, sửa |
|---|---|---|---|---|
| Xem hiện vật, lịch, đơn | ✓ | ✓ | ✓ | ✓ |
| Sửa mẫu, bảng giá, bộ, hiện vật, bán thanh lý | ✓ | ✓ | | |
| Tạo / sửa đơn, gia hạn, đổi size, bàn giao | ✓ | ✓ | ✓ | |
| Nhận lại đồ | ✓ | ✓ | ✓ | ✓ |
| Thu / hoàn tiền, thu nợ | ✓ | ✓ | ✓ | |
| Giảm giá vượt hạn mức, hủy đơn đã đặt, giao khi thiếu cọc, điều chỉnh sau quyết toán | ✓ | ✓ | PIN | |
| Ghi công nợ | ✓ | ✓ | | |
| Giặt / sửa | ✓ | ✓ | xem | ✓ |
| Báo cáo, xem mọi ca | ✓ | ✓ | | |
| Người dùng, cài đặt, khôi phục | ✓ | | | |

Hạn mức giảm giá mặc định: nhân viên cho thuê 5%; nhân viên giặt, sửa 0; quản lý, chủ không giới hạn.

## 5. Màn hình (bản 0.1)
Tổng quan · Lịch đồ · Đơn thuê · Tạo đơn thuê · Chi tiết đơn (bàn giao, nhận lại từng phần, gia hạn, đổi
size, sửa món, phụ phí, thu chi, giấy tờ giữ, quyết toán, in) · Hiện vật (QR, thêm nhiều, bán thanh lý) ·
Mẫu & bảng giá · Bộ trang phục · Giặt / sửa · Khách hàng & công nợ · Ca làm việc · Báo cáo · Chi nhánh ·
Người dùng · Cài đặt · Sao lưu · Giới thiệu. In A4: hợp đồng / báo giá, biên bản giao, biên bản nhận
lại, tem QR; phiếu kết ca, phiếu thu nợ.

## 6. API chính (`/api/v1`)
`/branches`, `/asset-types`, `/outfit-sets`, `/assets` (+ `/bulk`, `/by-code/:code`, `/:id/state`,
`/:id/sell`), `/availability?startAt&endAt`, `/calendar?startAt&endAt`, `/rentals` (+ `/confirm`,
`/cancel`, `/handover-checks`, `/handover`, `/extend`, `/swap`, `/return`, `/charges`,
`/charges/:id/void`, `/collaterals`, `/payments`, `/settle`, `/vietqr`), `/care` (+ `/start`,
`/complete`, `/cancel`), `/photos/:id`, `/customers`, `/shifts`,
`/reports/dashboard|summary|types|assets|revenue|sales|debts` (`format=xlsx|csv`).
Lỗi dạng `{code, message, details}`; 428 `APPROVAL_REQUIRED` ⇒ client hỏi PIN rồi gửi lại kèm
`X-Approval-Token`.
