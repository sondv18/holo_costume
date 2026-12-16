// SPDX-License-Identifier: GPL-3.0-or-later

export const PERMISSIONS = [
  'assets.read',
  'assets.write',
  'rentals.read',
  'rentals.create',
  'rentals.handover',
  'rentals.return',
  'rentals.discount',
  'rentals.cancel',
  'rentals.waive',
  'rentals.adjust',
  'payments.collect',
  'payments.refund',
  'customers.read',
  'customers.write',
  'debt.sell',
  'debt.collect',
  'care.read',
  'care.write',
  'shifts.open_close',
  'shifts.view_all',
  'reports.view',
  'users.manage',
  'settings.manage',
  'backup.create',
  'backup.restore',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type RoleCode = 'admin' | 'manager' | 'agent' | 'technician';
export const ROLE_CODES: RoleCode[] = ['admin', 'manager', 'agent', 'technician'];

export const ROLE_NAMES: Record<RoleCode, string> = {
  admin: 'Chủ cửa hàng',
  manager: 'Quản lý',
  agent: 'Nhân viên cho thuê',
  technician: 'Nhân viên giặt, sửa',
};

const MANAGER_DENY: Permission[] = ['users.manage', 'backup.restore', 'settings.manage'];

export const ROLE_PERMISSIONS: Record<RoleCode, Permission[]> = {
  admin: [...PERMISSIONS],
  manager: PERMISSIONS.filter((p) => !MANAGER_DENY.includes(p)),
  agent: [
    'assets.read',
    'rentals.read',
    'rentals.create',
    'rentals.handover',
    'rentals.return',
    'payments.collect',
    'payments.refund',
    'customers.read',
    'customers.write',
    'debt.collect',
    'care.read',
    'shifts.open_close',
  ],
  technician: ['assets.read', 'rentals.read', 'rentals.return', 'care.read', 'care.write'],
};

export const PERMISSION_LABELS: Partial<Record<Permission, string>> = {
  'rentals.discount': 'Giảm giá đơn thuê',
  'rentals.cancel': 'Hủy đơn thuê',
  'rentals.waive': 'Bỏ qua điều kiện bàn giao',
  'rentals.adjust': 'Điều chỉnh đơn đã đóng',
  'debt.sell': 'Ghi công nợ',
  'users.manage': 'Quản lý tài khoản',
};

/** Hạn mức giảm giá theo vai trò (phần vạn trên tiền thuê). null = không giới hạn. */
export interface DiscountLimit {
  lineBp: number | null;
  orderBp: number | null;
  maxOrderMinor: number | null;
}
export type DiscountLimits = Record<RoleCode, DiscountLimit>;

export const DEFAULT_DISCOUNT_LIMITS: DiscountLimits = {
  technician: { lineBp: 0, orderBp: 0, maxOrderMinor: 0 },
  agent: { lineBp: 500, orderBp: 500, maxOrderMinor: null },
  manager: { lineBp: null, orderBp: null, maxOrderMinor: null },
  admin: { lineBp: null, orderBp: null, maxOrderMinor: null },
};
