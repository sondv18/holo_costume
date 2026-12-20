// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { careCostText } from './careCost.ts';

describe('Chi phí phiếu giặt / sửa', () => {
  it('chưa có ước tính thì hiện —, không hiện ~0 ₫', () => {
    expect(careCostText({ status: 'open', costMinor: null, estimatedCostMinor: 0 })).toBe('—');
  });
  it('có ước tính thì hiện ~số tiền', () => {
    expect(careCostText({ status: 'in_progress', costMinor: null, estimatedCostMinor: 200_000 })).toBe('~200.000 ₫');
  });
  it('xong thì hiện chi phí thật', () => {
    expect(careCostText({ status: 'done', costMinor: 0, estimatedCostMinor: 50_000 })).toBe('0 ₫');
    expect(careCostText({ status: 'done', costMinor: 150_000, estimatedCostMinor: 0 })).toBe('150.000 ₫');
  });
});
