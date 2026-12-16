# 01 · Mô tả sản phẩm — HOLO Costume

**HOLO Costume** — phần mềm quản lý cửa hàng / studio **cho thuê trang phục**: váy cưới, áo dài, vest, đầm
dạ hội, đồ biểu diễn, hóa trang, đồ trẻ em và phụ kiện. Từ báo giá, hẹn thử đồ, đặt đồ giữ lịch, nhận cọc
và giấy tờ, bàn giao có biên bản, gia hạn / đổi size, nhận lại từng món, tính phí quá hạn, phí giặt bẩn,
hư hỏng, mất đồ, thiếu phụ kiện, cấn trừ cọc, tới giặt / sửa giữa hai lượt thuê và báo cáo hiệu quả từng
mẫu, từng chiếc.

Thuộc bộ sản phẩm HOLO (dựng từ khuôn HOLO Car Rental): chạy **offline trên một máy Windows** hoặc **trên
VPS** (nhiều máy / điện thoại qua mạng), giao diện Việt / Anh, sáng / tối, mã nguồn mở GPL-3.0-or-later.

## Khái niệm chính

| Khái niệm | Ý nghĩa | Bảng |
|---|---|---|
| **Mẫu trang phục** | Một thiết kế: mã, phân loại, bảng giá giờ / ngày / tuần, cọc, phí quá hạn mỗi ngày, thời gian & phí giặt, giá bồi thường mất, phụ kiện kèm (mỗi phụ kiện có phí thiếu) | `asset_types` |
| **Hiện vật** | Từng chiếc cụ thể của một mẫu: mã riêng in QR (`M001-M-01`), size, màu, tình trạng, chi nhánh, trạng thái | `assets` |
| **Bộ trang phục** | Nhóm nhiều mẫu thuê cùng nhau (ví dụ váy cưới + vest + vương miện); khi thuê chọn một hiện vật cho từng mẫu | `outfit_sets` |
| **Lịch giữ** | Khoảng thời gian hiện vật bận (đơn thuê hoặc giặt / sửa), cộng thời gian giặt của mẫu sau khi trả | `asset_holds` |
| **Đơn thuê** | Một khách, nhiều món; mỗi món có lịch giữ, giá chốt, trạng thái riêng | `rentals`, `rental_items` |
| **Phiếu giặt / sửa** | Giặt, sửa, chỉnh size; khách trả đồ thì tự tạo phiếu giặt (hoặc sửa nếu hỏng) | `care_orders` |
| **Bán thanh lý** | Bán hiện vật cũ, tiền vào ca | `asset_sales` |

## Quy trình một đơn thuê
1. **Hẹn thử đồ** (tùy chọn) và **báo giá** (không giữ lịch) → hoặc **đặt đồ** (giữ lịch từng món, kiểm
   tra trùng ngay khi lưu). Có thể chọn theo bộ, lọc theo size, mẫu, phân loại.
2. **Thu cọc** (mặc định = tổng cọc các mẫu), nhận **giấy tờ giữ**, in **hợp đồng**.
3. **Bàn giao**: đếm số món phải khớp, đã kiểm tra giấy tờ khách, đủ cọc, không món nào đang giặt / sửa;
   lập **biên bản giao** (món, phụ kiện, tình trạng, ảnh). Thiếu cọc cần quản lý duyệt bằng PIN.
4. Trong lúc thuê: **gia hạn** (khi mọi món còn trống), **đổi size** cùng mẫu (món cũ đi giặt, món mới
   giao ngay).
5. **Nhận lại** — có thể **từng phần**: mỗi món chọn tình trạng (bình thường, bẩn nặng, hư hỏng, mất), bỏ
   chọn phụ kiện khách trả thiếu; hệ thống gợi ý phí theo mẫu, khách xác nhận khoản bồi thường. Món trả
   về **tự vào hàng giặt**, giữ lịch thêm thời gian giặt.
6. **Quyết toán**: cấn trừ cọc, hoàn phần dư hoặc thu thêm / ghi công nợ, trả giấy tờ, đóng đơn.
7. Sau khi đóng đơn chỉ **điều chỉnh bằng chứng từ liên kết** (có lý do, có quyền).

## Kiểm soát chung
- Phân quyền theo **vai trò** (chủ, quản lý, nhân viên cho thuê, nhân viên giặt / sửa) và **chi nhánh**.
- Sửa / hủy / giảm giá / điều chỉnh đều ghi **ai, lúc nào, lý do** (nhật ký đơn + nhật ký hệ thống).
- Chống bấm trùng (mạng chập chờn, bấm hai lần): khóa idempotency cho tạo đơn, giao, nhận, thu chi,
  quyết toán, bán thanh lý.
- Tìm kiếm (quét QR / gõ mã), lọc, **xuất Excel / CSV**; **sao lưu** tự động + ra USB; **đối soát cuối ca**.

## Phạm vi theo giai đoạn
- **0.1 (bản này):** mẫu & bảng giá, hiện vật theo size / màu có QR, bộ trang phục, lịch đồ chống trùng có
  thời gian giặt, hẹn thử, báo giá / đặt / bàn giao / nhận lại từng phần / gia hạn / đổi size, phí quá
  hạn, giặt bẩn, hư hỏng, mất, thiếu phụ kiện, cọc + giấy tờ giữ + quyết toán, hợp đồng & biên bản in A4,
  tem QR, giặt / sửa, bán thanh lý, khách hàng (số đo) & công nợ, ca & đối soát, báo cáo theo mẫu / từng
  hiện vật, chi nhánh, người dùng, sao lưu, Việt / Anh, sáng / tối.
- **0.2:** link báo giá / đặt lịch thử cho khách, chữ ký điện tử, nhắc lịch qua Zalo / SMS, ca theo chi
  nhánh, gợi ý size theo số đo, ảnh mẫu trong danh mục, chi phí giặt theo lô (gửi tiệm ngoài).
- **1.0:** danh mục online cho khách xem / giữ đồ, gói chụp ảnh / trang điểm kèm, cổng thanh toán, phát
  hành bộ cài / Docker.

Chi tiết đặc tả ở [02-dac-ta.md](02-dac-ta.md); kế hoạch & màn hình ở [03-ke-hoach.md](03-ke-hoach.md).
