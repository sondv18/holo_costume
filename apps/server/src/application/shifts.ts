// SPDX-License-Identifier: GPL-3.0-or-later
import type { Row } from '../db/database.ts';
import type { Actor, AppContext } from '../core/context.ts';
import { AppError, badRequest, conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';

export interface ShiftRow {
  id: string;
  cashier_id: string;
  status: 'open' | 'closed';
  opened_at: number;
}

export function currentShift(ctx: AppContext): ShiftRow | null {
  return ctx.db.get<ShiftRow>("SELECT * FROM shifts WHERE store_id = ? AND status = 'open'", ctx.storeId()) ?? null;
}

/** Bắt buộc có ca đang mở trước khi thanh toán / thu nợ (chốt v1.2). */
export function requireOpenShift(ctx: AppContext): ShiftRow {
  const s = currentShift(ctx);
  if (!s) throw new AppError(409, 'SHIFT_REQUIRED', 'Chưa mở ca. Vui lòng mở ca trước khi thu chi tiền.');
  return s;
}

export function openShift(ctx: AppContext, actor: Actor, openingCashMinor: number): string {
  return ctx.db.tx(() => {
    const cur = currentShift(ctx);
    if (cur) throw conflict('SHIFT_ALREADY_OPEN', 'Đang có ca mở. Hãy kết ca trước khi mở ca mới.');
    const id = uuidv7();
    ctx.db.run(
      "INSERT INTO shifts(id, store_id, cashier_id, status, opened_at, opening_cash_minor) VALUES (?, ?, ?, 'open', ?, ?)",
      id,
      ctx.storeId(),
      actor.userId,
      ctx.now(),
      openingCashMinor,
    );
    ctx.audit(actor, 'shift.open', 'shift', id, { openingCashMinor });
    ctx.outbox('shift', id, 'shift.opened', { shiftId: id });
    return id;
  });
}

export function shiftSummary(ctx: AppContext, shiftId: string) {
  const s = ctx.db.get<Row>(
    'SELECT s.*, u.full_name AS cashier_name FROM shifts s JOIN users u ON u.id = s.cashier_id WHERE s.id = ? AND s.store_id = ?',
    shiftId,
    ctx.storeId(),
  );
  if (!s) throw notFound('Ca làm việc');
  // BR-20: tiền mặt dự kiến = đầu ca + thu cọc + thu tiền thuê + thu nợ + bán thanh lý − hoàn cọc − hoàn tiền (chỉ tiền mặt)
  const pay = ctx.db.all<Row>('SELECT kind, method, SUM(amount_minor) AS amount, COUNT(*) AS n FROM rental_payments WHERE shift_id = ? GROUP BY kind, method', shiftId);
  const sum = (kind: string, method?: string) => pay.filter((p) => p.kind === kind && (!method || p.method === method)).reduce((a, p) => a + (p.amount as number), 0);
  const debtPays = ctx.db.all<Row>('SELECT method, SUM(amount_minor) AS amount, COUNT(*) AS n FROM debt_payments WHERE shift_id = ? GROUP BY method', shiftId);
  const debtCash = debtPays.find((d) => d.method === 'cash')?.amount ?? 0;
  const debtTransfer = debtPays.find((d) => d.method === 'bank_transfer')?.amount ?? 0;
  const sales = ctx.db.all<Row>('SELECT method, SUM(price_minor) AS amount, COUNT(*) AS n FROM asset_sales WHERE shift_id = ? GROUP BY method', shiftId);
  const salesCash = (sales.find((x) => x.method === 'cash')?.amount ?? 0) as number;
  const salesOther = sales.filter((x) => x.method !== 'cash').reduce((a, x) => a + (x.amount as number), 0);
  const cashIn = sum('deposit', 'cash') + sum('payment', 'cash') + debtCash + salesCash;
  const cashOut = sum('deposit_refund', 'cash') + sum('refund', 'cash');
  const expected = s.opening_cash_minor + cashIn - cashOut;
  const txCount = pay.reduce((a, p) => a + (p.n as number), 0) + sales.reduce((a, x) => a + (x.n as number), 0);
  return {
    id: s.id,
    status: s.status as 'open' | 'closed',
    cashierId: s.cashier_id,
    cashierName: s.cashier_name,
    openedAt: s.opened_at,
    closedAt: s.closed_at,
    openingCashMinor: s.opening_cash_minor,
    depositCashMinor: sum('deposit', 'cash'),
    depositOtherMinor: sum('deposit') - sum('deposit', 'cash'),
    paymentCashMinor: sum('payment', 'cash'),
    paymentOtherMinor: sum('payment') - sum('payment', 'cash'),
    depositRefundCashMinor: sum('deposit_refund', 'cash'),
    depositRefundOtherMinor: sum('deposit_refund') - sum('deposit_refund', 'cash'),
    refundCashMinor: sum('refund', 'cash'),
    refundOtherMinor: sum('refund') - sum('refund', 'cash'),
    debtCollectedCashMinor: debtCash,
    debtCollectedTransferMinor: debtTransfer,
    salesCashMinor: salesCash,
    salesOtherMinor: salesOther,
    transactionCount: txCount,
    expectedCashMinor: s.status === 'closed' ? s.expected_cash_minor : expected,
    countedCashMinor: s.counted_cash_minor as number | null,
    diffMinor: s.diff_minor as number | null,
    note: s.note as string | null,
  };
}

export function closeShift(ctx: AppContext, actor: Actor, shiftId: string, countedCashMinor: number, note: string | null | undefined) {
  return ctx.db.tx(() => {
    const s = ctx.db.get<Row>('SELECT * FROM shifts WHERE id = ? AND store_id = ?', shiftId, ctx.storeId());
    if (!s) throw notFound('Ca làm việc');
    if (s.status !== 'open') throw conflict('SHIFT_CLOSED', 'Ca đã kết');
    if (s.cashier_id !== actor.userId && !actor.permissions.has('shifts.view_all')) throw forbidden('Chỉ người mở ca hoặc quản lý mới được kết ca');
    const sum = shiftSummary(ctx, shiftId);
    const diff = countedCashMinor - sum.expectedCashMinor;
    if (diff !== 0 && !note?.trim()) throw badRequest('Tiền mặt bị lệch so với dự kiến, vui lòng nhập ghi chú giải thích');
    ctx.db.run(
      "UPDATE shifts SET status = 'closed', closed_at = ?, expected_cash_minor = ?, counted_cash_minor = ?, diff_minor = ?, note = ? WHERE id = ?",
      ctx.now(),
      sum.expectedCashMinor,
      countedCashMinor,
      diff,
      note ?? null,
      shiftId,
    );
    ctx.audit(actor, 'shift.close', 'shift', shiftId, { expected: sum.expectedCashMinor, counted: countedCashMinor, diff });
    ctx.outbox('shift', shiftId, 'shift.closed', { shiftId, diff });
    return shiftSummary(ctx, shiftId);
  });
}

export function listShifts(ctx: AppContext, actor: Actor, from: number, to: number) {
  const all = actor.permissions.has('shifts.view_all');
  return ctx.db
    .all<Row>(
      `SELECT s.id, s.status, s.opened_at, s.closed_at, s.opening_cash_minor, s.expected_cash_minor, s.counted_cash_minor, s.diff_minor, u.full_name AS cashier_name,
         (SELECT COALESCE(SUM(CASE WHEN kind IN ('deposit','payment') THEN amount_minor ELSE -amount_minor END),0) FROM rental_payments WHERE shift_id = s.id)
           + (SELECT COALESCE(SUM(price_minor),0) FROM asset_sales WHERE shift_id = s.id) AS revenue
       FROM shifts s JOIN users u ON u.id = s.cashier_id
       WHERE s.store_id = ? AND s.opened_at >= ? AND s.opened_at < ? ${all ? '' : 'AND s.cashier_id = ?'} ORDER BY s.opened_at DESC`,
      ctx.storeId(),
      from,
      to,
      ...(all ? [] : [actor.userId]),
    )
    .map((r) => ({
      id: r.id,
      status: r.status,
      openedAt: r.opened_at,
      closedAt: r.closed_at,
      cashierName: r.cashier_name,
      openingCashMinor: r.opening_cash_minor,
      expectedCashMinor: r.expected_cash_minor,
      countedCashMinor: r.counted_cash_minor,
      diffMinor: r.diff_minor,
      revenueMinor: r.revenue,
    }));
}
