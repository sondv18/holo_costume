// SPDX-License-Identifier: GPL-3.0-or-later
import { formatMoney } from '@costume/shared';

/** Ô Chi phí của phiếu giặt / sửa: xong thì chi phí thật; chưa xong thì ~ước tính, ước tính 0 (phiếu tự tạo khi nhận đồ) thì —. */
export function careCostText(r: { status: string; costMinor: number | null; estimatedCostMinor: number | null }): string {
  if (r.status === 'done') return r.costMinor === null || r.costMinor === undefined ? '—' : formatMoney(r.costMinor);
  return r.estimatedCostMinor ? `~${formatMoney(r.estimatedCostMinor)}` : '—';
}
