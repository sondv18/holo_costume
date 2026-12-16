// SPDX-License-Identifier: GPL-3.0-or-later
import {
  ASSET_KIND_LABELS,
  ASSET_STATE_LABELS,
  CHARGE_KIND_LABELS,
  COLLATERAL_KIND_LABELS,
  ASSET_CONDITION_LABELS,
  CARE_KIND_LABELS,
  ITEM_STATUS_LABELS,
  RETURN_CONDITION_LABELS,
  PAYMENT_KIND_LABELS,
  PERMISSION_LABELS,
  RENTAL_STATUS_LABELS,
  ROLE_NAMES,
  formatMoney,
  formatQty,
  formatDateTime,
  formatDate,
} from '@costume/shared';
import { useApp } from './store.ts';
import { t } from './i18n.ts';

export const tz = () => useApp.getState().me?.store.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
export const money = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatMoney(v));
export const qty = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatQty(v));
export const dt = (v: number | null | undefined) => (v ? formatDateTime(v, tz()) : '—');
export const d = (v: number | null | undefined) => (v ? formatDate(v, tz()) : '—');

/** 'YYYY-MM-DD' theo múi giờ cửa hàng. */
export function isoDate(epoch: number): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(epoch);
  return p;
}
export const todayIso = () => isoDate(Date.now());
export const daysAgoIso = (n: number) => isoDate(Date.now() - n * 86400_000);
export const monthStartIso = () => todayIso().slice(0, 8) + '01';

export const ROLE_LABEL: Record<string, string> = ROLE_NAMES;
export const METHOD_LABEL: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản', card: 'Thẻ', debt: 'Ghi nợ', internal: 'Nội bộ' };
export const PERMISSION_LABEL: Record<string, string> = PERMISSION_LABELS as Record<string, string>;

/** Nhãn đã dịch theo ngôn ngữ giao diện (gọi lúc render). */
export const roleLabel = (r: string): string => t(ROLE_LABEL[r] ?? r);
export const methodLabel = (m: string): string => t(METHOD_LABEL[m] ?? m);
export const permissionLabel = (p: string): string => t(PERMISSION_LABEL[p] ?? p);
export const statusLabel = (s: string): string => t((RENTAL_STATUS_LABELS as Record<string, string>)[s] ?? s);
export const assetStateLabel = (s: string): string => t((ASSET_STATE_LABELS as Record<string, string>)[s] ?? s);
export const kindLabel = (s: string): string => t((ASSET_KIND_LABELS as Record<string, string>)[s] ?? s);
export const conditionLabel = (s: string): string => t((ASSET_CONDITION_LABELS as Record<string, string>)[s] ?? s);
export const careKindLabel = (s: string): string => t((CARE_KIND_LABELS as Record<string, string>)[s] ?? s);
export const itemStatusLabel = (s: string): string => t((ITEM_STATUS_LABELS as Record<string, string>)[s] ?? s);
export const returnConditionLabel = (s: string): string => t((RETURN_CONDITION_LABELS as Record<string, string>)[s] ?? s);
export const chargeLabel = (s: string): string => t((CHARGE_KIND_LABELS as Record<string, string>)[s] ?? s);
export const paymentKindLabel = (s: string): string => t((PAYMENT_KIND_LABELS as Record<string, string>)[s] ?? s);
export const collateralLabel = (s: string): string => t((COLLATERAL_KIND_LABELS as Record<string, string>)[s] ?? s);
export const pct = (bp: number) => `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
/** Thời lượng ngắn gọn: 2 ngày 3 giờ. */
export function duration(ms: number): string {
  const h = Math.max(0, Math.round(ms / 3_600_000));
  const dd = Math.floor(h / 24);
  const hh = h % 24;
  if (dd && hh) return t('{d} ngày {h} giờ', { d: dd, h: hh });
  if (dd) return t('{n} ngày', { n: dd });
  return t('{n} giờ', { n: hh });
}
