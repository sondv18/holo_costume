// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { DAY_MS, HOUR_MS, allocate, lateFee, normalizeCode, overlaps, rentalMoney, rentalPrice, type RateCard } from './index.ts';

const DRESS: RateCard = { rateHourMinor: 100_000, rateDayMinor: 800_000, rateWeekMinor: 5_000_000 };
const VEST: RateCard = { rateHourMinor: null, rateDayMinor: 150_000, rateWeekMinor: null };

describe('BR-04 giá thuê tuần → ngày → giờ', () => {
  it('BR-04 tối thiểu 1 giờ, làm tròn lên theo giờ', () => {
    expect(rentalPrice(10 * 60_000, DRESS).totalMinor).toBe(100_000);
    expect(rentalPrice(HOUR_MS + 1, DRESS).totalMinor).toBe(200_000);
  });
  it('BR-04 giờ lẻ không vượt giá 1 ngày', () => {
    expect(rentalPrice(7 * HOUR_MS, DRESS).totalMinor).toBe(700_000);
    expect(rentalPrice(8 * HOUR_MS, DRESS).totalMinor).toBe(800_000);
    expect(rentalPrice(12 * HOUR_MS, DRESS).totalMinor).toBe(800_000);
    expect(rentalPrice(DAY_MS + 3 * HOUR_MS, DRESS).totalMinor).toBe(1_100_000);
  });
  it('BR-04 ngày + giờ lẻ không vượt giá tuần', () => {
    expect(rentalPrice(6 * DAY_MS, DRESS).totalMinor).toBe(4_800_000);
    expect(rentalPrice(6 * DAY_MS + 3 * HOUR_MS, DRESS).totalMinor).toBe(5_000_000);
    expect(rentalPrice(9 * DAY_MS, DRESS).totalMinor).toBe(5_000_000 + 1_600_000);
  });
  it('BR-04 không có giá giờ thì giờ lẻ tính tròn 1 ngày; không có giá tuần thì cộng ngày', () => {
    expect(rentalPrice(2 * HOUR_MS, VEST).totalMinor).toBe(150_000);
    expect(rentalPrice(DAY_MS + HOUR_MS, VEST).totalMinor).toBe(300_000);
    expect(rentalPrice(10 * DAY_MS, VEST).totalMinor).toBe(1_500_000);
  });
  it('BR-04 số ngày tính tiền làm tròn lên', () => {
    expect(rentalPrice(DAY_MS + HOUR_MS, DRESS).billedDays).toBe(2);
    expect(rentalPrice(0, DRESS).totalMinor).toBe(0);
  });
});

describe('BR-06 phí quá hạn theo ngày', () => {
  it('BR-06 trễ trong ân hạn không tính, quá ân hạn tính tròn ngày × phí quá hạn/ngày', () => {
    const due = Date.UTC(2026, 0, 1, 10);
    expect(lateFee(due, due + 30 * 60_000, 300_000, 60).feeMinor).toBe(0);
    expect(lateFee(due, due + 90 * 60_000, 300_000, 60)).toMatchObject({ lateDays: 1, feeMinor: 300_000 });
    expect(lateFee(due, due + DAY_MS + HOUR_MS, 300_000, 60)).toMatchObject({ lateDays: 2, feeMinor: 600_000 });
    expect(lateFee(due, due - HOUR_MS, 300_000, 0).feeMinor).toBe(0);
  });
});

describe('BR-01/02 mã hiện vật, chống trùng lịch', () => {
  it('BR-01 chuẩn hóa mã hiện vật', () => {
    expect(normalizeCode('m001-m-01')).toBe('M001-M-01');
    expect(normalizeCode(' M001 - M - 01 ')).toBe('M001-M-01');
  });
  it('BR-02 khoảng nửa mở: liền kề không trùng', () => {
    expect(overlaps(0, 10, 10, 20)).toBe(false);
    expect(overlaps(0, 11, 10, 20)).toBe(true);
    expect(overlaps(5, 6, 0, 20)).toBe(true);
  });
});

describe('BR-22 chia doanh thu theo món', () => {
  it('BR-22 chia theo tiền thuê từng món, tổng không đổi', () => {
    expect(allocate(1_000, [300, 100])).toEqual([750, 250]);
    expect(allocate(100, [1, 1, 1])).toEqual([33, 33, 34]);
    expect(allocate(90, [0, 0])).toEqual([45, 45]);
    expect(allocate(5, [])).toEqual([]);
  });
});

describe('BR-13 tổng hợp tiền đơn thuê', () => {
  it('BR-13 cấn trừ cọc, hoàn cọc, số còn phải thu', () => {
    const m = rentalMoney(1_000_000, 100_000, [200_000], [
      { kind: 'deposit', amountMinor: 3_000_000 },
      { kind: 'payment', amountMinor: 500_000 },
      { kind: 'deposit_apply', amountMinor: 600_000 },
      { kind: 'deposit_refund', amountMinor: 2_400_000 },
    ]);
    expect(m.totalMinor).toBe(1_100_000);
    expect(m.paidMinor).toBe(1_100_000);
    expect(m.balanceMinor).toBe(0);
    expect(m.depositHeldMinor).toBe(0);
  });
});

describe('BR-21: giờ cửa hàng <-> epoch ms UTC', () => {
  it('đổi qua lại datetime-local theo múi giờ', async () => {
    const { zonedDateTimeToEpoch, epochToZonedInput } = await import('./time.ts');
    const e = zonedDateTimeToEpoch('2026-03-05T08:30', 'Asia/Ho_Chi_Minh');
    expect(e).toBe(Date.UTC(2026, 2, 5, 1, 30));
    expect(epochToZonedInput(e, 'Asia/Ho_Chi_Minh')).toBe('2026-03-05T08:30');
  });
});
