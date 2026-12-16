// SPDX-License-Identifier: GPL-3.0-or-later
// Lõi tính tiền cho thuê trang phục theo thời gian (dùng chung máy chủ + giao diện báo giá).
// Mọi số tiền là số nguyên đồng; thời gian là mili-giây.

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

export interface RateCard {
  /** Giá giờ; null = không cho thuê theo giờ (giờ lẻ tính tròn 1 ngày). */
  rateHourMinor: number | null;
  rateDayMinor: number;
  /** Giá tuần; null = không có giá tuần. */
  rateWeekMinor: number | null;
}

export interface PriceBreakdown {
  totalMinor: number;
  /** Số giờ tính tiền (làm tròn lên, tối thiểu 1). */
  hours: number;
  weeks: number;
  days: number;
  extraHours: number;
  /** Số ngày tính tiền (làm tròn lên). */
  billedDays: number;
}

/**
 * BR-04: Giá thuê một hiện vật = tuần → ngày → giờ. Thời gian làm tròn lên theo giờ, tối thiểu 1 giờ.
 * Giờ lẻ không vượt giá 1 ngày (vượt thì tính 1 ngày); phần ngày + giờ lẻ không vượt giá 1 tuần.
 */
export function rentalPrice(durationMs: number, rate: RateCard): PriceBreakdown {
  if (!(durationMs > 0)) return { totalMinor: 0, hours: 0, weeks: 0, days: 0, extraHours: 0, billedDays: 0 };
  const hours = Math.max(1, Math.ceil(durationMs / HOUR_MS));
  const billedDays = Math.max(1, Math.ceil(hours / 24));
  let weeks = rate.rateWeekMinor !== null ? Math.floor(hours / 168) : 0;
  const rem = hours - weeks * 168;
  let days = Math.floor(rem / 24);
  let extraHours = rem % 24;
  let hourCost = 0;
  if (extraHours > 0) {
    if (rate.rateHourMinor === null || extraHours * rate.rateHourMinor >= rate.rateDayMinor) {
      days += 1;
      extraHours = 0;
    } else {
      hourCost = extraHours * rate.rateHourMinor;
    }
  }
  let tail = days * rate.rateDayMinor + hourCost;
  if (rate.rateWeekMinor !== null && tail >= rate.rateWeekMinor) {
    weeks += 1;
    days = 0;
    extraHours = 0;
    tail = 0;
  }
  const totalMinor = weeks * (rate.rateWeekMinor ?? 0) + tail;
  return { totalMinor, hours, weeks, days, extraHours, billedDays };
}

/**
 * BR-06: Phí quá hạn của một hiện vật. Trễ trong thời gian ân hạn thì 0; quá ân hạn tính theo NGÀY
 * (làm tròn lên) × phí quá hạn mỗi ngày (mặc định = giá ngày của mẫu).
 */
export function lateFee(dueAt: number, returnedAt: number, lateDayFeeMinor: number, graceMinutes: number): { lateMs: number; lateDays: number; feeMinor: number } {
  const lateMs = Math.max(0, returnedAt - dueAt);
  if (lateMs <= graceMinutes * 60_000) return { lateMs, lateDays: 0, feeMinor: 0 };
  const lateDays = Math.max(1, Math.ceil(lateMs / DAY_MS));
  return { lateMs, lateDays, feeMinor: lateDays * Math.max(0, lateDayFeeMinor) };
}

/** BR-01: Chuẩn hóa mã hiện vật để so trùng: bỏ khoảng trắng; in hoa. */
export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/\s+/g, '');
}

/** BR-02: Hai khoảng [s1, e1) và [s2, e2) có giao nhau không. */
export function overlaps(s1: number, e1: number, s2: number, e2: number): boolean {
  return s1 < e2 && s2 < e1;
}

export const RENTAL_STATUSES = ['quote', 'reserved', 'active', 'returned', 'closed', 'cancelled'] as const;
export type RentalStatus = (typeof RENTAL_STATUSES)[number];
export const RENTAL_STATUS_LABELS: Record<RentalStatus, string> = {
  quote: 'Báo giá',
  reserved: 'Đã đặt',
  active: 'Đang thuê',
  returned: 'Đã nhận lại',
  closed: 'Đã quyết toán',
  cancelled: 'Đã hủy',
};

/** Trạng thái từng món trong đơn (BR-11, BR-12). */
export const ITEM_STATUSES = ['reserved', 'out', 'returned', 'lost', 'swapped', 'removed'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  reserved: 'Chờ giao',
  out: 'Khách đang giữ',
  returned: 'Đã trả',
  lost: 'Báo mất',
  swapped: 'Đã đổi',
  removed: 'Đã bỏ',
};

/** Tình trạng khi nhận lại (BR-07). */
export const RETURN_CONDITIONS = ['ok', 'dirty', 'damaged', 'lost'] as const;
export type ReturnCondition = (typeof RETURN_CONDITIONS)[number];
export const RETURN_CONDITION_LABELS: Record<ReturnCondition, string> = {
  ok: 'Bình thường',
  dirty: 'Bẩn nặng',
  damaged: 'Hư hỏng',
  lost: 'Mất',
};

export const ASSET_STATES = ['ready', 'on_rent', 'cleaning', 'repair', 'retired', 'sold', 'lost'] as const;
export type AssetState = (typeof ASSET_STATES)[number];
export const ASSET_STATE_LABELS: Record<AssetState, string> = {
  ready: 'Sẵn sàng',
  on_rent: 'Đang cho thuê',
  cleaning: 'Đang giặt',
  repair: 'Đang sửa',
  retired: 'Ngừng cho thuê',
  sold: 'Đã thanh lý',
  lost: 'Đã mất',
};
/** Hiện vật không còn khai thác: không hiện ở lịch, không đặt được. */
export const ASSET_GONE_STATES: AssetState[] = ['retired', 'sold', 'lost'];

/** Tình trạng hiện vật (độ mới). */
export const ASSET_CONDITIONS = ['new', 'good', 'fair', 'worn'] as const;
export type AssetCondition = (typeof ASSET_CONDITIONS)[number];
export const ASSET_CONDITION_LABELS: Record<AssetCondition, string> = {
  new: 'Mới',
  good: 'Tốt',
  fair: 'Khá',
  worn: 'Cũ',
};

export const ASSET_KINDS = ['wedding', 'aodai', 'vest', 'party', 'costume', 'kids', 'accessory', 'other'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export const ASSET_KIND_LABELS: Record<AssetKind, string> = {
  wedding: 'Váy cưới',
  aodai: 'Áo dài',
  vest: 'Vest',
  party: 'Đầm dạ hội',
  costume: 'Biểu diễn, hóa trang',
  kids: 'Trẻ em',
  accessory: 'Phụ kiện',
  other: 'Khác',
};

export const CARE_KINDS = ['laundry', 'repair', 'alteration', 'other'] as const;
export type CareKind = (typeof CARE_KINDS)[number];
export const CARE_KIND_LABELS: Record<CareKind, string> = {
  laundry: 'Giặt, ủi',
  repair: 'Sửa chữa',
  alteration: 'Chỉnh size',
  other: 'Khác',
};

export const CHARGE_KINDS = ['late', 'cleaning', 'damage', 'loss', 'missing_accessory', 'delivery', 'other', 'adjust'] as const;
export type ChargeKind = (typeof CHARGE_KINDS)[number];
export const CHARGE_KIND_LABELS: Record<ChargeKind, string> = {
  late: 'Phí quá hạn',
  cleaning: 'Phí giặt bẩn',
  damage: 'Bồi thường hư hỏng',
  loss: 'Bồi thường mất',
  missing_accessory: 'Thiếu phụ kiện',
  delivery: 'Phí giao nhận',
  other: 'Phí khác',
  adjust: 'Điều chỉnh',
};

export const PAYMENT_KINDS = ['deposit', 'deposit_refund', 'payment', 'refund', 'deposit_apply', 'to_debt'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];
export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  deposit: 'Thu cọc',
  deposit_refund: 'Hoàn cọc',
  payment: 'Thu tiền thuê',
  refund: 'Hoàn tiền',
  deposit_apply: 'Cấn trừ cọc',
  to_debt: 'Ghi công nợ',
};

export const COLLATERAL_KINDS = ['id_card', 'passport', 'driver_license', 'student_card', 'other'] as const;
export type CollateralKind = (typeof COLLATERAL_KINDS)[number];
export const COLLATERAL_KIND_LABELS: Record<CollateralKind, string> = {
  id_card: 'CCCD',
  passport: 'Hộ chiếu',
  driver_license: 'Bằng lái',
  student_card: 'Thẻ sinh viên',
  other: 'Khác',
};

export interface RentalMoney {
  baseMinor: number;
  chargesMinor: number;
  discountMinor: number;
  totalMinor: number;
  paidMinor: number;
  depositHeldMinor: number;
  balanceMinor: number;
}

/** BR-13: tổng hợp tiền của một đơn từ các dòng phụ phí và thu/chi. */
export function rentalMoney(baseMinor: number, discountMinor: number, charges: number[], payments: { kind: PaymentKind; amountMinor: number }[]): RentalMoney {
  const chargesMinor = charges.reduce((a, b) => a + b, 0);
  const sum = (k: PaymentKind) => payments.filter((p) => p.kind === k).reduce((a, p) => a + p.amountMinor, 0);
  const depositHeldMinor = sum('deposit') - sum('deposit_refund') - sum('deposit_apply');
  const paidMinor = sum('payment') + sum('deposit_apply') + sum('to_debt') - sum('refund');
  const totalMinor = baseMinor + chargesMinor - discountMinor;
  return { baseMinor, chargesMinor, discountMinor, totalMinor, paidMinor, depositHeldMinor, balanceMinor: totalMinor - paidMinor };
}

/**
 * BR-22: chia một số tiền theo trọng số (tiền thuê từng món) để báo cáo doanh thu theo mẫu.
 * Tổng các phần luôn bằng số tiền gốc (phần dư dồn vào phần cuối).
 */
export function allocate(totalMinor: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const sumW = weights.reduce((a, b) => a + Math.max(0, b), 0);
  let left = totalMinor;
  return weights.map((w, i) => {
    if (i === weights.length - 1) return left;
    const part = sumW > 0 ? Math.round((totalMinor * Math.max(0, w)) / sumW) : Math.round(totalMinor / weights.length);
    left -= part;
    return part;
  });
}

export const METHOD_LABELS: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ', debt: 'Ghi nợ', internal: 'Nội bộ' };
