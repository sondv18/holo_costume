// SPDX-License-Identifier: GPL-3.0-or-later
import { normalizePhone, normalizeSearch, type CustomerInput } from '@costume/shared';
import type { z } from 'zod';
import type { Row } from '../db/database.ts';
import type { Actor, AppContext } from '../core/context.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { requireOpenShift } from './shifts.ts';

function customerDto(r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    name: r.name as string,
    phone: r.phone as string | null,
    idNo: r.id_no as string | null,
    idIssuedAt: r.id_issued_at as number | null,
    heightCm: r.height_cm as number | null,
    weightKg: r.weight_kg as number | null,
    sizeNote: r.size_note as string | null,
    birthYear: r.birth_year as number | null,
    blacklisted: !!r.blacklisted,
    blacklistReason: r.blacklist_reason as string | null,
    creditLimitMinor: r.credit_limit_minor as number | null,
    debtBalanceMinor: r.debt_balance_minor as number,
    taxCode: r.tax_code as string | null,
    address: r.address as string | null,
    note: r.note as string | null,
    active: !!r.active,
    createdAt: r.created_at as number,
  };
}
export type CustomerDto = ReturnType<typeof customerDto>;

const CUSTOMER_SELECT = `SELECT c.* FROM customers c`;

export function searchCustomers(ctx: AppContext, q: string, opts: { onlyDebt?: boolean; limit?: number; offset?: number } = {}) {
  const where = ['c.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  if (q.trim()) {
    const phone = q.replace(/\D/g, '');
    where.push('(c.search_text LIKE ? OR c.phone_normalized LIKE ? OR c.code = ? OR c.id_no = ?)');
    params.push(`%${normalizeSearch(q)}%`, phone.length >= 3 ? `%${phone}%` : '__none__', q.trim(), q.trim());
  }
  if (opts.onlyDebt) where.push('c.debt_balance_minor <> 0');
  const total = ctx.db.get<Row>(`SELECT COUNT(*) AS c FROM customers c WHERE ${where.join(' AND ')}`, ...params)!.c as number;
  const rows = ctx.db.all<Row>(`${CUSTOMER_SELECT} WHERE ${where.join(' AND ')} ORDER BY c.active DESC, c.name LIMIT ? OFFSET ?`, ...params, Math.min(opts.limit ?? 50, 500), opts.offset ?? 0);
  return { items: rows.map(customerDto), total };
}

export function getCustomer(ctx: AppContext, id: string): CustomerDto {
  const r = ctx.db.get<Row>(`${CUSTOMER_SELECT} WHERE c.id = ? AND c.store_id = ?`, id, ctx.storeId());
  if (!r) throw notFound('Khách hàng');
  return customerDto(r);
}

export function saveCustomer(ctx: AppContext, actor: Actor, id: string | null, input: z.infer<typeof CustomerInput>): string {
  const phoneNorm = normalizePhone(input.phone);
  if (input.phone && !phoneNorm) throw badRequest('Số điện thoại không hợp lệ');
  const now = ctx.now();
  return ctx.db.tx(() => {
    if (input.idNo) {
      const dupId = ctx.db.get<Row>('SELECT name FROM customers WHERE store_id = ? AND id_no = ? AND id <> ?', ctx.storeId(), input.idNo, id ?? '');
      if (dupId) throw conflict('DUPLICATE_ID_NO', `Số giấy tờ đã dùng cho khách "${dupId.name}"`);
    }
    if (phoneNorm) {
      const dup = ctx.db.get<Row>('SELECT name FROM customers WHERE store_id = ? AND phone_normalized = ? AND id <> ?', ctx.storeId(), phoneNorm, id ?? '');
      if (dup) throw conflict('DUPLICATE_PHONE', `Số điện thoại đã dùng cho khách "${dup.name}"`);
    }
    const search = normalizeSearch(`${input.name} ${phoneNorm ?? ''} ${input.idNo ?? ''}`);
    if (!id) {
      id = uuidv7();
      const code = `KH${String(ctx.nextCounter('KH')).padStart(5, '0')}`;
      ctx.db.run(
        `INSERT INTO customers(id, store_id, code, name, search_text, phone, phone_normalized, id_no, id_issued_at, height_cm, weight_kg, size_note, birth_year,
           credit_limit_minor, debt_balance_minor, tax_code, address, note, blacklisted, blacklist_reason, active, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,?)`,
        id,
        ctx.storeId(),
        code,
        input.name,
        search,
        input.phone ?? null,
        phoneNorm,
        input.idNo ?? null,
        input.idIssuedAt ?? null,
        input.heightCm ?? null,
        input.weightKg ?? null,
        input.sizeNote ?? null,
        input.birthYear ?? null,
        input.creditLimitMinor ?? null,
        input.taxCode ?? null,
        input.address ?? null,
        input.note ?? null,
        input.blacklisted,
        input.blacklisted ? (input.blacklistReason ?? null) : null,
        input.active,
        now,
        now,
      );
      if (input.openingDebtMinor && input.openingDebtMinor > 0) {
        addLedger(ctx, actor, id, 'opening', 'customer', id, input.openingDebtMinor, null, 'Nợ đầu kỳ');
      }
      ctx.audit(actor, 'customer.create', 'customer', id, { name: input.name });
    } else {
      const r = ctx.db.run(
        `UPDATE customers SET name = ?, search_text = ?, phone = ?, phone_normalized = ?, id_no = ?, id_issued_at = ?, height_cm = ?, weight_kg = ?, size_note = ?,
           birth_year = ?, credit_limit_minor = ?, tax_code = ?, address = ?, note = ?, blacklisted = ?, blacklist_reason = ?, active = ?, updated_at = ?
         WHERE id = ? AND store_id = ?`,
        input.name,
        search,
        input.phone ?? null,
        phoneNorm,
        input.idNo ?? null,
        input.idIssuedAt ?? null,
        input.heightCm ?? null,
        input.weightKg ?? null,
        input.sizeNote ?? null,
        input.birthYear ?? null,
        input.creditLimitMinor ?? null,
        input.taxCode ?? null,
        input.address ?? null,
        input.note ?? null,
        input.blacklisted,
        input.blacklisted ? (input.blacklistReason ?? null) : null,
        input.active,
        now,
        id,
        ctx.storeId(),
      );
      if (!r.changes) throw notFound('Khách hàng');
      ctx.audit(actor, 'customer.update', 'customer', id, { name: input.name, blacklisted: input.blacklisted });
    }
    ctx.outbox('customer', id, 'customer.saved', { customerId: id });
    return id;
  });
}

/** Ghi sổ nợ + cập nhật số dư cache trong cùng transaction. amount > 0 tăng nợ, < 0 giảm nợ. */
export function addLedger(
  ctx: AppContext,
  actor: Actor,
  customerId: string,
  type: 'opening' | 'rental_debt' | 'debt_payment' | 'adjust',
  sourceType: string,
  sourceId: string,
  amountMinor: number,
  shiftId: string | null,
  note: string | null,
): number {
  if (!ctx.db.inTransaction) throw new Error('addLedger phải chạy trong transaction');
  ctx.db.run(
    'INSERT INTO customer_ledger_entries(id, store_id, customer_id, entry_type, source_type, source_id, amount_minor, shift_id, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    ctx.storeId(),
    customerId,
    type,
    sourceType,
    sourceId,
    amountMinor,
    shiftId,
    note,
    actor.userId,
    ctx.now(),
  );
  ctx.db.run('UPDATE customers SET debt_balance_minor = debt_balance_minor + ?, updated_at = ? WHERE id = ?', amountMinor, ctx.now(), customerId);
  return ctx.db.get<Row>('SELECT debt_balance_minor FROM customers WHERE id = ?', customerId)!.debt_balance_minor as number;
}

export function customerLedger(ctx: AppContext, customerId: string) {
  getCustomer(ctx, customerId);
  const rows = ctx.db.all<Row>(
    `SELECT e.*, u.full_name AS created_by_name,
       CASE e.source_type WHEN 'rental' THEN (SELECT code FROM rentals WHERE id = e.source_id)
                          WHEN 'debt_payment' THEN (SELECT doc_no FROM debt_payments WHERE id = e.source_id) END AS doc_no
     FROM customer_ledger_entries e JOIN users u ON u.id = e.created_by WHERE e.customer_id = ? ORDER BY e.created_at, e.id`,
    customerId,
  );
  let bal = 0;
  return rows.map((r) => {
    bal += r.amount_minor;
    return {
      id: r.id,
      type: r.entry_type,
      sourceType: r.source_type,
      sourceId: r.source_id,
      docNo: r.doc_no,
      amountMinor: r.amount_minor,
      balanceMinor: bal,
      note: r.note,
      createdBy: r.created_by_name,
      createdAt: r.created_at,
    };
  });
}

export function collectDebt(
  ctx: AppContext,
  actor: Actor,
  customerId: string,
  input: { amountMinor: number; method: 'cash' | 'bank_transfer'; note?: string | null },
  idempotencyKey: string,
): { id: string; docNo: string; balanceMinor: number } {
  return ctx.db.tx(() => {
    const prev = ctx.db.get<Row>('SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = ?', idempotencyKey, 'debt_payment');
    if (prev) return JSON.parse(prev.result_json);
    const shift = requireOpenShift(ctx);
    const c = getCustomer(ctx, customerId);
    if (input.amountMinor > c.debtBalanceMinor) throw badRequest(`Số tiền thu lớn hơn số nợ hiện tại (${c.debtBalanceMinor})`);
    const id = uuidv7();
    const docNo = ctx.nextDocNo('TN');
    ctx.db.run(
      'INSERT INTO debt_payments(id, store_id, customer_id, doc_no, shift_id, method, amount_minor, note, paid_at, created_by, idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id,
      ctx.storeId(),
      customerId,
      docNo,
      shift.id,
      input.method,
      input.amountMinor,
      input.note ?? null,
      ctx.now(),
      actor.userId,
      idempotencyKey,
    );
    const balance = addLedger(ctx, actor, customerId, 'debt_payment', 'debt_payment', id, -input.amountMinor, shift.id, input.note ?? null);
    ctx.audit(actor, 'debt.collect', 'customer', customerId, { amount: input.amountMinor, method: input.method, docNo });
    ctx.outbox('debt_payment', id, 'debt.collected', { customerId, amountMinor: input.amountMinor });
    ctx.touchTxnTime(ctx.now());
    const result = { id, docNo, balanceMinor: balance };
    ctx.db.run('INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?,?,?,?)', idempotencyKey, 'debt_payment', JSON.stringify(result), ctx.now());
    return result;
  });
}

export function getDebtPayment(ctx: AppContext, id: string) {
  const r = ctx.db.get<Row>(
    `SELECT d.*, c.name AS customer_name, c.debt_balance_minor, u.full_name AS cashier_name FROM debt_payments d
     JOIN customers c ON c.id = d.customer_id JOIN users u ON u.id = d.created_by WHERE d.id = ? AND d.store_id = ?`,
    id,
    ctx.storeId(),
  );
  if (!r) throw notFound('Phiếu thu');
  return {
    id: r.id,
    docNo: r.doc_no,
    customerName: r.customer_name,
    amountMinor: r.amount_minor,
    method: r.method,
    note: r.note,
    paidAt: r.paid_at,
    cashierName: r.cashier_name,
    balanceAfterMinor: r.debt_balance_minor,
  };
}

