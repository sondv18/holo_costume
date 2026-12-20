// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  computeOrder,
  divRoundHalfUp,
  lineGross,
  movingAverage,
  parseMoney,
  parseQty,
  formatQty,
  formatMoney,
  formatNumber,
  ratioBp,
  toBaseQty,
  normalizeSearch,
  normalizePhone,
  buildVietQr,
  crc16,
  businessDate,
  zonedDateToEpoch,
  MoneyOverflowError,
} from './index.ts';

describe('money & qty', () => {
  it('không hiện -0 ₫ khi số tiền là -0', () => {
    expect(formatMoney(-0)).toBe('0 ₫');
    expect(formatMoney(-1 * 0)).toBe('0 ₫');
    expect(formatNumber(-0)).toBe('0');
    expect(formatMoney(-5000)).toMatch(/^-5\.000 ₫$/);
  });
  it('làm tròn half-up', () => {
    expect(divRoundHalfUp(5n, 2n)).toBe(3n);
    expect(divRoundHalfUp(4n, 2n)).toBe(2n);
    expect(divRoundHalfUp(-5n, 2n)).toBe(-3n);
    expect(divRoundHalfUp(1n, 3n)).toBe(0n);
  });
  it('T14: 1,5 m x 12.345 = 18.518 đ', () => {
    expect(lineGross(1500, 12345)).toBe(18518);
  });
  it('thành tiền số nguyên', () => {
    expect(lineGross(3000, 10000)).toBe(30000);
    expect(lineGross(1, 1)).toBe(0);
    expect(lineGross(500, 1)).toBe(1);
  });
  it('chặn tràn số', () => {
    expect(() => lineGross(1e12, 1e10)).toThrow(MoneyOverflowError);
  });
  it('quy đổi đơn vị', () => {
    expect(toBaseQty(1000, 24)).toBe(24000);
    expect(() => toBaseQty(1000, 0)).toThrow();
  });
  it('parse/format số lượng', () => {
    expect(parseQty('1,5')).toBe(1500);
    expect(parseQty('2')).toBe(2000);
    expect(parseQty('0.125')).toBe(125);
    expect(parseQty('1.2345')).toBeNull();
    expect(parseQty('abc')).toBeNull();
    expect(formatQty(1500)).toBe('1,5');
  });
  it('parse tiền', () => {
    expect(parseMoney('1.234.567')).toBe(1234567);
    expect(parseMoney('98000 đ')).toBe(98000);
    expect(parseMoney('')).toBeNull();
    expect(parseMoney('12a')).toBeNull();
  });
  it('tỷ lệ bp làm tròn lên', () => {
    expect(ratioBp(5, 100)).toBe(500);
    expect(ratioBp(501, 10000)).toBe(501);
    expect(ratioBp(1, 3)).toBe(3334);
  });
  it('giá vốn bình quân di động', () => {
    expect(movingAverage(0, 0, 10000, 75000)).toBe(7500);
    expect(movingAverage(10000, 7500, 10000, 85000)).toBe(8000);
    expect(movingAverage(-2000, 7000, 10000, 80000)).toBe(8000); // tồn âm: lấy giá nhập
    expect(movingAverage(10000, 7500, 0, 0)).toBe(7500);
    expect(movingAverage(10000, 7500, 10000, 0)).toBe(3750); // nhập giá 0
  });
  it('phân bổ chiết khấu đơn, tổng khớp', () => {
    const r = computeOrder(
      [
        { qtyMilli: 1000, unitPriceMinor: 10000, discountMinor: 0 },
        { qtyMilli: 3000, unitPriceMinor: 3333, discountMinor: 0 },
        { qtyMilli: 1000, unitPriceMinor: 1, discountMinor: 0 },
      ],
      1000,
    );
    expect(r.totalMinor).toBe(r.subtotalMinor - 1000);
    expect(r.lines.reduce((s, l) => s + l.allocatedOrderDiscountMinor, 0)).toBe(1000);
    expect(r.lines.reduce((s, l) => s + l.lineTotalMinor, 0)).toBe(r.totalMinor);
    expect(r.lines.every((l) => l.lineTotalMinor >= 0)).toBe(true);
  });
  it('không cho tổng âm', () => {
    expect(() => computeOrder([{ qtyMilli: 1000, unitPriceMinor: 100, discountMinor: 0 }], 101)).toThrow();
    expect(() => computeOrder([{ qtyMilli: 1000, unitPriceMinor: 100, discountMinor: 101 }], 0)).toThrow();
  });
});

describe('text', () => {
  it('bỏ dấu tiếng Việt', () => {
    expect(normalizeSearch('Nước Ngọt  ĐÀO')).toBe('nuoc ngot dao');
    expect(normalizeSearch('Đường cát')).toBe('duong cat');
  });
  it('chuẩn hóa SĐT', () => {
    expect(normalizePhone('+84 912 345 678')).toBe('0912345678');
    expect(normalizePhone('0912.345.678')).toBe('0912345678');
    expect(normalizePhone('12345')).toBeNull();
  });
});

describe('VietQR', () => {
  it('CRC16 chuẩn CCITT-FALSE', () => {
    expect(crc16('123456789')).toBe('29B1');
  });
  it('T21: chuỗi có đủ BIN, số TK, số tiền, nội dung và CRC hợp lệ', () => {
    const s = buildVietQr({ bankBin: '970436', accountNo: '0123456789', amountMinor: 98000, content: 'TT ABCD1234' });
    expect(s.startsWith('000201010212')).toBe(true);
    expect(s).toContain('0006970436');
    expect(s).toContain('01100123456789');
    expect(s).toContain('540598000');
    expect(s).toContain('5303704');
    expect(s).toContain('5802VN');
    expect(s).toContain('0811TT ABCD1234');
    expect(crc16(s.slice(0, -4))).toBe(s.slice(-4));
  });
  it('từ chối BIN sai', () => {
    expect(() => buildVietQr({ bankBin: '12', accountNo: '1' })).toThrow();
  });
});

describe('time', () => {
  it('ngày kinh doanh theo múi giờ cửa hàng', () => {
    const t = Date.UTC(2026, 11, 14, 18, 30); // 01:30 ngày 15 giờ VN
    expect(businessDate(t, 'Asia/Ho_Chi_Minh')).toBe('20261215');
    expect(businessDate(t, 'UTC')).toBe('20261214');
    expect(zonedDateToEpoch('2026-12-15', 'Asia/Ho_Chi_Minh')).toBe(Date.UTC(2026, 11, 14, 17, 0));
  });
});

