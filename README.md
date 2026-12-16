# HOLO Costume

Phần mềm quản lý cửa hàng **cho thuê trang phục** (váy cưới, áo dài, vest, đầm dạ hội, đồ biểu diễn, hóa trang, phụ kiện) — studio, tiệm áo cưới, cửa hàng đồ hóa trang. Dùng theo một trong hai cách:

- **Cài trên một máy Windows** tại quầy: không cần Internet, dữ liệu nằm trên máy của bạn.
- **Cài lên máy chủ (VPS)**: chủ và nhân viên vào bằng trình duyệt từ bất cứ đâu, kể cả điện thoại.

Phần mềm tự do, giấy phép **GPL-3.0-or-later**, dùng miễn phí, phi thương mại.

## Tính năng chính (bản 0.1)

- **Mẫu trang phục & hiện vật**: mỗi mẫu có nhiều chiếc theo size, màu; mỗi chiếc một mã riêng, in **tem QR**, quét / gõ mã để tìm. **Bộ trang phục** gồm nhiều mẫu.
- **Lịch đồ** dạng dòng thời gian theo từng hiện vật; bấm ô trống để đặt. Chống trùng lịch ngay khi lưu (kể cả hai người đặt cùng lúc), tự giữ thêm **thời gian giặt** sau mỗi lượt thuê; đồ trả trễ vẫn giữ lịch và cảnh báo đơn sau.
- **Đơn nhiều món**: hẹn thử, báo giá / đặt đồ, chọn theo bộ và size, giá tính sẵn (tuần → ngày → giờ), cọc gợi ý theo mẫu.
- **Bàn giao / nhận lại** có biên bản: đếm món, phụ kiện, tình trạng, ảnh. Nhận lại **từng phần**; phí quá hạn theo ngày, phí giặt bẩn, hư hỏng, mất đồ, thiếu phụ kiện — khách xác nhận.
- **Gia hạn, đổi size** giữa chừng; sửa / thêm / bớt món khi chưa giao.
- **Giặt / sửa**: đồ khách trả tự vào hàng giặt, hiện vật chưa xong không giao được; cảnh báo quá giờ.
- **Tiền cọc + giấy tờ giữ**, cấn trừ cọc khi quyết toán, hoàn cọc, ghi công nợ; điều chỉnh sau quyết toán bằng chứng từ.
- **In A4**: hợp đồng / báo giá, biên bản giao, biên bản nhận lại (điều khoản sửa được trong Cài đặt); tem QR.
- **Bán thanh lý** đồ cũ.
- **Báo cáo** theo mẫu và từng hiện vật: lượt thuê, tỷ lệ sử dụng, doanh thu, chi phí giặt / sửa, lợi nhuận; doanh thu theo ngày; bán thanh lý; công nợ. Xuất Excel / CSV.
- Nhiều **chi nhánh**; vai trò Chủ / Quản lý / Nhân viên cho thuê / Nhân viên giặt, sửa; hạn mức giảm giá; duyệt bằng PIN quản lý; nhật ký ai làm gì, lúc nào, lý do.
- Khách hàng có số đo (chiều cao, cân nặng, ghi chú size); ca làm việc và đối soát tiền mặt; sao lưu tự động, ra USB, mã hóa tùy chọn.
- Tiếng Việt / English, giao diện sáng / tối.

## Cài đặt (người dùng)

Tải tại [trang Releases](https://github.com/sondv18/holo_costume/releases): `CostumeHoloAI-<phiên bản>-Setup.exe` (cài cho người dùng hiện tại, không cần quyền Administrator) hoặc bản `portable.zip` (giải nén và chạy `CostumeHoloAI.exe`). Yêu cầu Windows 10/11 64-bit có Microsoft Edge. Xem [hướng dẫn nhanh](docs/user-guide/HUONG-DAN-NHANH.txt).

## Cài lên máy chủ (VPS)

Một lệnh trên VPS Ubuntu/Debian (Docker + HTTPS tự động):

```bash
curl -fsSL https://raw.githubusercontent.com/sondv18/holo_costume/main/deploy/install.sh -o install.sh
sudo bash install.sh
```

Chi tiết: [Cài HOLO Costume lên máy chủ](docs/user-guide/cai-dat-may-chu-vps.md). Image: `ghcr.io/sondv18/holo_costume`.

## Phát triển

Mã nguồn: https://github.com/sondv18/holo_costume


Yêu cầu: Node.js ≥ 26 (dùng `node:sqlite`), pnpm 10, Windows để build launcher.

```powershell
pnpm install
pnpm test            # kiểm thử (vitest), đặt tên theo mã quy tắc BR-xx
pnpm typecheck
pnpm build           # build web (Vite) + bundle server (esbuild)
pnpm package         # đóng gói release/ (launcher C#, runtime Node, portable zip, Setup.exe nếu có NSIS)
```

Chạy thử khi phát triển: `pnpm --filter @costume/server dev` (cổng 48080, dữ liệu theo `CO_DATA_DIR`) và `pnpm --filter @costume/web dev` (Vite proxy `/api`).

Cấu trúc:

| Thư mục | Nội dung |
|---|---|
| `apps/server` | Fastify + node:sqlite, nghiệp vụ trong `src/application`, HTTP trong `src/http` |
| `apps/web` | React + Vite + Tailwind; lịch đồ `src/pages/Calendar.tsx`, đơn thuê `src/pages/Rental*.tsx` |
| `packages/shared` | Tiền tệ số nguyên, tính giá thuê, VietQR, phân quyền, i18n, schema zod dùng chung |
| `launcher` | Launcher C# .NET Framework 4.8 (khay hệ thống, chạy server ẩn, mở Edge `--app`) |
| `installer` | Script NSIS |
| `docs` | Mô tả sản phẩm, đặc tả (BR-xx), kế hoạch, kiến trúc, ADR, hướng dẫn |

## Giấy phép

Copyright © HOLO Costume contributors. Phát hành theo [GNU GPL v3 hoặc mới hơn](LICENSE). Phần mềm cung cấp "nguyên trạng", không bảo hành. Các thành phần bên thứ ba giữ giấy phép riêng (xem `THIRD_PARTY_LICENSES.txt` trong bản phát hành).

## Miễn trừ trách nhiệm, điều khoản bổ sung, bảo mật

HOLO Costume được cung cấp **nguyên trạng, không có bảo hành**. Tác giả chỉ chịu trách nhiệm về bản phát hành chính thức tại kho mã này; **bản do người khác sửa đổi, đóng gói lại hoặc tải từ nguồn khác thuộc trách nhiệm của người sửa đổi, phân phối**, kể cả lỗi bảo mật do họ gây ra.

- [MIEN-TRU-TRACH-NHIEM.md](MIEN-TRU-TRACH-NHIEM.md): miễn trừ trách nhiệm (tiếng Việt, có tóm tắt tiếng Anh).
- [DIEU-KHOAN-BO-SUNG.md](DIEU-KHOAN-BO-SUNG.md): điều khoản bổ sung theo Điều 7 GPL-3 (bản sửa đổi phải ghi rõ, không dùng tên và thương hiệu HOLO, bồi hoàn).
- [SECURITY.md](SECURITY.md): cơ chế bảo mật và cách báo lỗ hổng (báo riêng, không mở issue công khai).

The additional terms under GPLv3 section 7 in `DIEU-KHOAN-BO-SUNG.md` apply to this program and all modified versions.
