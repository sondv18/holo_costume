// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Costume. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.en.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." vào JSX của màn tương ứng,
// thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector có trong mã nguồn.
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Costume',
  screen: 'Tổng quan',
  summary: 'Làm quen menu, nút tạo đơn thuê và danh sách việc cần làm.',
  routes: ['/'],
  steps: [
    {
      route: '/',
      title: 'Chào mừng đến HOLO Costume',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn chính, từ chuẩn bị cửa hàng, kho đồ tới cho thuê, giặt sửa và báo cáo. Bấm "Tiếp" để xem, "Bỏ qua" để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Các màn được chia theo nhóm: Cho thuê, Kho đồ, Quản trị. Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'bottom',
    },
    {
      target: 'nav-new-rental',
      device: 'desktop',
      optional: true,
      title: 'Tạo đơn thuê (F1)',
      body: 'Bấm đây hoặc phím F1 ở bất kỳ đâu để báo giá, đặt đồ cho khách.',
      side: 'bottom',
    },
    {
      target: 'dashboard-stats',
      optional: true,
      title: 'Hôm nay có gì',
      body: 'Số hiện vật đang ở chỗ khách, sẵn sàng cho thuê, đơn quá hạn trả và doanh thu hôm nay. Bên dưới là đồ cần bàn giao, khách trả đồ, lịch thử đồ hôm nay.',
      side: 'bottom',
    },
    {
      target: 'onb-checklist',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu cửa hàng). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const storeInfo: TourDef = {
  id: 'store-info',
  title: 'Thông tin cửa hàng và hợp đồng',
  screen: 'Cài đặt cửa hàng',
  summary: 'Tên, số điện thoại, địa chỉ, điều khoản in trên hợp đồng.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-store',
      route: '/settings',
      title: 'Thông tin cửa hàng',
      body: 'Điền số điện thoại, địa chỉ, mã số thuế. Các thông tin này được in trên hợp đồng và biên bản giao, nhận đồ.',
      side: 'bottom',
    },
    {
      target: 'settings-contract',
      title: 'Điều khoản hợp đồng',
      body: 'Mỗi dòng một điều khoản, in trong hợp đồng thuê đồ (giữ gìn, giặt, bồi thường...). Để trống sẽ dùng điều khoản mẫu; hãy tự rà soát cho phù hợp với cửa hàng.',
      side: 'top',
    },
    {
      target: 'settings-bank',
      optional: true,
      title: 'Nhận chuyển khoản VietQR',
      body: 'Nhập ngân hàng và số tài khoản để hiện mã VietQR khi thu tiền và trên hợp đồng.',
      side: 'top',
    },
    {
      target: 'settings-save',
      title: 'Lưu cài đặt',
      body: 'Bấm "Lưu cài đặt" sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi đã có số điện thoại hoặc địa chỉ.',
      side: 'bottom',
    },
  ],
};

const assetTypes: TourDef = {
  id: 'asset-types',
  title: 'Mẫu trang phục và bảng giá',
  screen: 'Mẫu & bảng giá',
  summary: 'Giá theo giờ, ngày, tuần; tiền cọc, phí quá hạn, giờ giặt, bồi thường, phụ kiện; bộ trang phục.',
  routes: ['/asset-types'],
  perms: ['assets.write'],
  steps: [
    {
      target: 'asset-types-list',
      route: '/asset-types',
      title: 'Bảng giá theo mẫu',
      body: 'Mỗi mẫu (váy cưới đuôi cá, áo dài đỏ, vest xanh than...) có một bảng giá: giờ, ngày, tuần, tiền cọc, phí quá hạn mỗi ngày. Giá tính theo tuần → ngày → giờ.',
      side: 'top',
    },
    {
      target: 'asset-types-add',
      optional: true,
      title: 'Thêm mẫu',
      body: 'Bấm "Thêm mẫu" để mở form. Hướng dẫn sẽ tự đi tiếp khi form hiện ra.',
      side: 'bottom',
      advanceWhen: { appear: 'asset-type-form' },
    },
    {
      target: 'asset-type-form',
      optional: true,
      title: 'Giá thuê, giặt và bồi thường',
      body: 'Nhập giá giờ / ngày / tuần, tiền cọc, phí quá hạn, số giờ và phí giặt (lịch tự giữ thêm khoảng này sau mỗi lượt thuê), giá bồi thường khi hỏng / mất và phụ kiện đi kèm như khăn voan, mấn. Bấm Lưu khi xong.',
      side: 'top',
    },
    {
      target: 'asset-types-tabs',
      title: 'Bộ trang phục',
      body: 'Thẻ "Bộ trang phục" gom nhiều mẫu thành một bộ (cô dâu chú rể, áo dài ăn hỏi) để chọn nhanh khi tạo đơn.',
      side: 'bottom',
    },
  ],
};

const assets: TourDef = {
  id: 'assets',
  title: 'Hiện vật và mã QR',
  screen: 'Hiện vật',
  summary: 'Mỗi chiếc một mã riêng theo size, màu; thêm nhiều chiếc một lần, in nhãn QR.',
  routes: ['/assets'],
  perms: ['assets.write'],
  steps: [
    {
      target: 'assets-add',
      route: '/assets',
      title: 'Thêm hiện vật',
      body: 'Mỗi hiện vật là một chiếc cụ thể: chọn mẫu, size, màu, chi nhánh. Bấm "Thêm hiện vật" để mở form; hướng dẫn sẽ tự đi tiếp khi form hiện ra.',
      side: 'bottom',
      advanceWhen: { appear: 'asset-form' },
    },
    {
      target: 'asset-form',
      optional: true,
      title: 'Thông tin hiện vật',
      body: 'Mã tự sinh theo mẫu và size (VC01-M-01). Nhập màu, tình trạng, giá mua. Bấm Lưu khi xong.',
      side: 'top',
    },
    {
      target: 'assets-bulk',
      optional: true,
      title: 'Thêm nhiều một lần',
      body: 'Nhập số lượng theo từng size để tạo nhanh nhiều chiếc cùng mẫu.',
      side: 'bottom',
    },
    {
      target: 'assets-filter',
      title: 'Tìm và lọc',
      body: 'Tìm theo mã, tên mẫu, màu; lọc theo mẫu, size, trạng thái (sẵn sàng, đang thuê, đang giặt, đang sửa...), chi nhánh.',
      side: 'bottom',
    },
    {
      target: 'assets-list',
      title: 'Nhãn QR và lịch sử',
      body: 'Đánh dấu các dòng rồi bấm "In nhãn QR" để dán vào mác áo. Bấm một hiện vật để xem mã QR, lịch sử thuê, giặt, sửa và bán thanh lý.',
      side: 'top',
    },
  ],
};

const customers: TourDef = {
  id: 'customers',
  title: 'Khách hàng và công nợ',
  screen: 'Khách hàng',
  summary: 'Thêm khách, giấy tờ, số đo, xem công nợ, thu nợ.',
  routes: ['/customers'],
  perms: ['customers.write'],
  steps: [
    {
      target: 'customers-add',
      route: '/customers',
      title: 'Thêm khách',
      body: 'Bấm "Thêm khách" để mở form. Có thể thêm khách ngay khi tạo đơn thuê. Hướng dẫn sẽ tự đi tiếp khi form hiện ra.',
      side: 'bottom',
      advanceWhen: { appear: 'customer-form' },
    },
    {
      target: 'customer-form',
      optional: true,
      title: 'Giấy tờ và số đo',
      body: 'Nhập họ tên, số điện thoại, CCCD; chiều cao, cân nặng, số đo để chọn đúng size khi tạo đơn.',
      side: 'top',
    },
    {
      target: 'customers-search',
      title: 'Tìm khách và công nợ',
      body: 'Tìm theo tên, SĐT, CCCD. Đánh dấu "Chỉ khách đang nợ" để xem ai đang nợ; bấm một khách để xem lịch sử thuê và thu nợ.',
      side: 'bottom',
    },
  ],
};

const calendar: TourDef = {
  id: 'calendar',
  title: 'Lịch đồ',
  screen: 'Lịch đồ',
  summary: 'Xem chiếc nào trống, chiếc nào đang ở chỗ khách, đang giặt; bấm ô trống để đặt đồ.',
  routes: ['/calendar'],
  perms: ['rentals.read'],
  steps: [
    {
      target: 'calendar-filter',
      route: '/calendar',
      title: 'Chọn khoảng ngày',
      body: 'Lùi / tới, về hôm nay; xem 7, 14 hoặc 31 ngày; lọc theo loại, mẫu, size và chi nhánh.',
      side: 'bottom',
    },
    {
      target: 'calendar-legend',
      device: 'desktop',
      optional: true,
      title: 'Màu theo trạng thái',
      body: 'Đã đặt, đang thuê, quá hạn trả, đã nhận lại và giặt / sửa. Phần xám sau mỗi lượt là thời gian giặt; vạch đỏ là giờ hiện tại.',
      side: 'left',
    },
    {
      target: 'calendar-grid',
      title: 'Mỗi hiện vật một dòng',
      body: 'Bấm ô trống để tạo đơn với chiếc đó và ngày đó; bấm một thanh để mở đơn. Hệ thống không cho đặt trùng lịch, kể cả khi hai người đặt cùng lúc.',
      side: 'top',
    },
  ],
};

const rentalNew: TourDef = {
  id: 'rental-new',
  title: 'Báo giá và đặt đồ',
  screen: 'Tạo đơn thuê',
  summary: 'Chọn thời gian, nhiều món còn trống theo size, khách hàng, tiền cọc; lưu báo giá hoặc đặt đồ.',
  routes: ['/rentals/new'],
  perms: ['rentals.create'],
  steps: [
    {
      target: 'rental-new-time',
      route: '/rentals/new',
      title: '1. Thời gian thuê',
      body: 'Chọn giờ nhận và giờ trả đồ, hẹn thử đồ nếu có, chi nhánh.',
      side: 'bottom',
    },
    {
      target: 'rental-new-assets',
      title: '2. Chọn đồ',
      body: 'Chọn theo bộ hoặc từng mẫu, lọc theo size. Chỉ chiếc còn trống (đã tính thời gian giặt) mới chọn được; một đơn có thể gồm váy, vest, phụ kiện.',
      side: 'top',
    },
    {
      target: 'rental-new-customer',
      title: '3. Khách hàng',
      body: 'Tìm khách theo tên, SĐT, CCCD hoặc thêm khách mới ngay tại đây.',
      side: 'top',
    },
    {
      target: 'rental-new-terms',
      title: '4. Tiền cọc, giảm giá, dịp sử dụng',
      body: 'Tiền cọc gợi ý theo mẫu, sửa được. Giảm giá phải ghi lý do; vượt hạn mức cần PIN quản lý.',
      side: 'top',
    },
    {
      target: 'rental-new-submit',
      title: 'Lưu báo giá hoặc đặt đồ',
      body: '"Lưu báo giá" không giữ lịch. "Đặt đồ (giữ lịch)" giữ lịch ngay và mở đơn để in hợp đồng, thu cọc, bàn giao.',
      side: 'top',
    },
  ],
};

const handover: TourDef = {
  id: 'handover',
  title: 'Bàn giao, nhận lại đồ, thu tiền',
  screen: 'Giao / nhận đồ',
  summary: 'Mở đơn thuê để in hợp đồng, thu cọc, bàn giao, nhận lại từng món, tính phí và quyết toán.',
  routes: ['/rentals'],
  perms: ['rentals.read'],
  steps: [
    {
      target: 'rentals-filter',
      // Không dùng '/rentals': bộ chạy khớp theo tiền tố nên ở /rentals/new (màn trước) sẽ không chuyển trang.
      // '?status=' = danh sách mọi trạng thái, giống bấm menu Đơn thuê.
      route: '/rentals?status=',
      title: 'Tìm đơn thuê',
      body: 'Tìm theo số hợp đồng, tên khách, SĐT, mã hiện vật; lọc theo trạng thái (có cả Quá hạn trả), chi nhánh, ngày.',
      side: 'bottom',
    },
    {
      target: 'rentals-list',
      title: 'Mở một đơn',
      body: 'Bấm vào một đơn để mở. Mọi việc với khách (in hợp đồng, thu tiền, bàn giao, nhận lại đồ) làm trong đơn. Hướng dẫn sẽ tự đi tiếp khi đơn mở ra.',
      side: 'top',
      advanceWhen: { appear: 'rental-actions' },
    },
    {
      target: 'rental-actions',
      optional: true,
      title: 'Bàn giao, nhận lại đồ',
      body: 'Nút đổi theo trạng thái đơn: Bàn giao đồ (đếm món, phụ kiện, giấy tờ giữ) → Nhận lại đồ (từng phần được; chọn tình trạng bình thường, bẩn nặng, hư hỏng, mất; phí giặt, bồi thường khách xác nhận) → Quyết toán & đóng đơn. Có cả Gia hạn, Sửa đơn và In hợp đồng.',
      side: 'bottom',
    },
    {
      target: 'rental-items',
      optional: true,
      title: 'Các món trong đơn',
      body: 'Trạng thái từng món: đã đặt, đang thuê, đã trả, mất. Đổi size giữa chừng được khi còn chiếc trống.',
      side: 'top',
    },
    {
      target: 'rental-payments',
      optional: true,
      title: 'Thu tiền và cọc',
      body: 'Thu cọc, thu tiền thuê bằng tiền mặt, chuyển khoản VietQR hoặc thẻ. Khi quyết toán, phụ phí được cấn trừ vào cọc, phần dư hoàn lại hoặc ghi công nợ.',
      side: 'top',
    },
  ],
};

const care: TourDef = {
  id: 'care',
  title: 'Giặt / sửa',
  screen: 'Giặt / sửa',
  summary: 'Đồ khách trả tự vào hàng giặt / sửa; hoàn tất phiếu thì đồ sẵn sàng cho thuê tiếp.',
  routes: ['/care'],
  perms: ['care.read'],
  steps: [
    {
      target: 'care-filter',
      route: '/care',
      title: 'Hàng giặt / sửa',
      body: 'Đồ nhận lại tự tạo phiếu: bẩn hoặc bình thường → giặt, hư hỏng → sửa. Lọc theo trạng thái và loại việc.',
      side: 'bottom',
    },
    {
      target: 'care-list',
      title: 'Hoàn tất phiếu',
      body: 'Bấm một phiếu để bắt đầu, ghi chi phí và hoàn tất. Hiện vật chưa hoàn tất phiếu thì không giao được cho khách khác.',
      side: 'top',
    },
    {
      target: 'care-add',
      optional: true,
      title: 'Tạo phiếu thủ công',
      body: 'Tạo phiếu giặt ủi, sửa chữa, chỉnh size cho chiếc đồ bất kỳ, kể cả đồ chưa cho thuê.',
      side: 'bottom',
    },
  ],
};

const shifts: TourDef = {
  id: 'shifts',
  title: 'Ca làm việc và tiền mặt',
  screen: 'Ca & tiền mặt',
  summary: 'Mở ca, kết ca, đối soát tiền mặt thu trong ca.',
  routes: ['/shifts'],
  perms: ['shifts.open_close'],
  steps: [
    {
      target: 'shifts-current',
      route: '/shifts',
      title: 'Ca hiện tại',
      body: 'Mở ca với số tiền mặt đầu ca. Mọi khoản thu, chi tiền mặt của đơn thuê được tính vào ca đang mở.',
      side: 'bottom',
    },
    {
      target: 'shifts-history',
      optional: true,
      title: 'Lịch sử ca',
      body: 'Cuối ca đếm tiền và bấm Kết ca: lệch so với dự kiến thì phải ghi chú. Bấm một ca để xem, in phiếu ca.',
      side: 'top',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Doanh thu, lợi nhuận, hiệu quả từng mẫu, từng hiện vật, công nợ; xuất Excel.',
  routes: ['/reports'],
  perms: ['reports.view'],
  steps: [
    {
      target: 'reports-filter',
      route: '/reports',
      title: 'Khoảng ngày và chi nhánh',
      body: 'Chọn hôm nay, 7 ngày, tháng này hoặc khoảng tùy ý; lọc theo chi nhánh.',
      side: 'bottom',
    },
    {
      target: 'reports-stats',
      optional: true,
      title: 'Số liệu tổng',
      body: 'Doanh thu ghi nhận khi nhận lại đồ (tiền thuê + phụ phí − giảm giá), chi phí giặt sửa và lợi nhuận.',
      side: 'bottom',
    },
    {
      target: 'reports-tabs',
      title: 'Các loại báo cáo',
      body: 'Doanh thu theo mẫu, hiệu quả từng hiện vật (số lượt, tỷ lệ sử dụng, lợi nhuận), doanh thu theo ngày, bán thanh lý, công nợ khách hàng.',
      side: 'bottom',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel / CSV',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

const printing: TourDef = {
  id: 'printing',
  title: 'In hợp đồng',
  summary: 'Điều khoản, in hợp đồng và biên bản giao, nhận đồ từ đơn thuê.',
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-contract',
      route: '/settings',
      title: 'Điều khoản và khổ giấy',
      body: 'Sửa điều khoản in trong hợp đồng, khổ A4. Bật "In im lặng" để in thẳng ra máy in mặc định.',
      side: 'top',
    },
    {
      target: 'rentals-list',
      route: '/rentals',
      title: 'In từ đơn thuê',
      body: 'Mở một đơn rồi bấm "In hợp đồng" (hoặc "In báo giá"). Biên bản bàn giao, nhận lại đồ in từ cùng nút đó sau khi giao / nhận.',
      side: 'top',
    },
  ],
};

export const TOURS: TourDef[] = [welcome, storeInfo, assetTypes, assets, customers, calendar, rentalNew, handover, care, shifts, reports, printing];

/**
 * Hành trình đầy đủ: đi liền mạch qua các màn theo thứ tự nghiệp vụ cho thuê trang phục
 * (cài đặt → mẫu / bảng giá → hiện vật → khách → lịch đồ → tạo đơn thuê, cọc → giao / nhận đồ → giặt / sửa → ca → báo cáo).
 * Màn người dùng không có quyền thì tự bỏ qua (nhân viên cho thuê: Tổng quan → Khách hàng → Lịch đồ → Tạo đơn thuê →
 * Giao / nhận đồ → Giặt / sửa → Ca & tiền mặt; nhân viên giặt sửa: Tổng quan → Lịch đồ → Giao / nhận đồ → Giặt / sửa).
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn chính, từ chuẩn bị cửa hàng, kho đồ tới cho thuê, giao nhận đồ, giặt sửa và xem báo cáo.',
  tourIds: ['welcome', 'store-info', 'asset-types', 'assets', 'customers', 'calendar', 'rental-new', 'handover', 'care', 'shifts', 'reports'],
  autoStartRoles: ['admin'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ cửa hàng, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'store-info', title: 'Điền thông tin cửa hàng', tourId: 'store-info', fact: 'storeInfo' },
  { id: 'first-asset', title: 'Thêm hiện vật đầu tiên', tourId: 'assets', fact: 'hasAsset' },
  { id: 'first-rental', title: 'Tạo đơn thuê đầu tiên', tourId: 'rental-new', fact: 'hasRental' },
  { id: 'handover', title: 'Bàn giao đồ cho khách', tourId: 'handover', fact: 'hasHandover' },
  { id: 'print', title: 'In hợp đồng', tourId: 'printing', events: ['print:rental'] },
  { id: 'reports', title: 'Xem báo cáo', tourId: 'reports', events: ['visit:/reports'] },
];

/** Quyền cần có để thấy checklist người mới (chủ cửa hàng). */
export const CHECKLIST_PERM = 'settings.manage';
