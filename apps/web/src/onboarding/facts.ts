// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ kiện cho checklist người mới, đọc từ API có sẵn (chỉ GET, không sửa server).
// Mỗi dữ kiện đọc riêng: lỗi/thiếu quyền => undefined (coi như chưa biết, việc đó chưa đánh dấu).
import { apiGet } from './adapter.ts';
import type { Facts, Viewer } from './types.ts';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export async function loadFacts(v: Viewer): Promise<Facts> {
  const has = (p: string) => v.permissions.includes(p);
  const canRentals = has('rentals.read');
  const [settings, assets, rentals, handed] = await Promise.all([
    safe(() => apiGet<{ phone?: string | null; address?: string | null }>('/settings')),
    has('assets.read') ? safe(() => apiGet<unknown[]>('/assets')) : undefined,
    canRentals ? safe(() => apiGet<{ total: number }>('/rentals?limit=1')) : undefined,
    // Đã bàn giao đồ ít nhất một lần: có đơn đang thuê, đã nhận lại hoặc đã đóng.
    canRentals ? safe(() => apiGet<{ total: number }>('/rentals?status=active,returned,closed&limit=1')) : undefined,
  ]);
  return {
    storeInfo: settings ? !!(settings.phone?.trim() || settings.address?.trim()) : undefined,
    hasAsset: Array.isArray(assets) ? assets.length > 0 : undefined,
    hasRental: rentals ? rentals.total > 0 : undefined,
    hasHandover: handed ? handed.total > 0 : undefined,
  };
}
