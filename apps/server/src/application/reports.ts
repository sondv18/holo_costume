// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo: tổng quan, doanh thu theo mẫu / hiện vật, tỷ lệ sử dụng, lợi nhuận (BR-22), dòng tiền, thanh lý.
import { allocate, businessDate, formatDate, formatDateTime } from '@costume/shared';
import type { Row } from '../db/database.ts';
import type { Actor, AppContext } from '../core/context.ts';

export interface Range {
  from: number;
  to: number;
}

function branchFilter(actor: Actor, branchId: string | undefined, col: string): { sql: string; params: any[] } {
  const b = actor.branchId ?? branchId;
  return b ? { sql: ` AND ${col} = ?`, params: [b] } : { sql: '', params: [] };
}

/** Doanh thu ghi nhận khi nhận lại đủ món: tiền thuê + phụ phí − giảm giá của đơn đã nhận lại trong kỳ. */
function recognized(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const bf = branchFilter(actor, branchId, 'r.branch_id');
  return ctx.db.all<Row>(
    `SELECT r.id, r.code, r.actual_end_at, r.base_minor, r.discount_minor, r.branch_id,
       (SELECT COALESCE(SUM(amount_minor),0) FROM rental_charges WHERE rental_id = r.id AND voided_at IS NULL) AS charges
     FROM rentals r WHERE r.store_id = ? AND r.status IN ('returned','closed') AND r.actual_end_at >= ? AND r.actual_end_at < ?${bf.sql}`,
    ctx.storeId(),
    r.from,
    r.to,
    ...bf.params,
  );
}

export function revenueSummary(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const rows = recognized(ctx, actor, r, branchId);
  const base = rows.reduce((a, x) => a + x.base_minor, 0);
  const charges = rows.reduce((a, x) => a + x.charges, 0);
  const discount = rows.reduce((a, x) => a + x.discount_minor, 0);
  const bf = branchFilter(actor, branchId, 'r.branch_id');
  const pays = ctx.db.all<Row>(
    `SELECT p.kind, p.method, SUM(p.amount_minor) AS amount FROM rental_payments p JOIN rentals r ON r.id = p.rental_id
     WHERE p.store_id = ? AND p.created_at >= ? AND p.created_at < ?${bf.sql} GROUP BY p.kind, p.method`,
    ctx.storeId(),
    r.from,
    r.to,
    ...bf.params,
  );
  const bf2 = branchFilter(actor, branchId, 'a.branch_id');
  const care = ctx.db.get<Row>(
    `SELECT COALESCE(SUM(m.cost_minor),0) AS c FROM care_orders m JOIN assets a ON a.id = m.asset_id WHERE m.store_id = ? AND m.status = 'done' AND m.done_at >= ? AND m.done_at < ?${bf2.sql}`,
    ctx.storeId(),
    r.from,
    r.to,
    ...bf2.params,
  )!.c as number;
  const sales = ctx.db.get<Row>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(s.price_minor),0) AS c FROM asset_sales s JOIN assets a ON a.id = s.asset_id WHERE s.store_id = ? AND s.created_at >= ? AND s.created_at < ?${bf2.sql}`,
    ctx.storeId(),
    r.from,
    r.to,
    ...bf2.params,
  )!;
  return {
    rentals: rows.length,
    baseMinor: base,
    chargesMinor: charges,
    discountMinor: discount,
    revenueMinor: base + charges - discount,
    careCostMinor: care,
    salesCount: sales.n as number,
    salesMinor: sales.c as number,
    profitMinor: base + charges - discount - care + (sales.c as number),
    cashflow: pays.map((p) => ({ kind: p.kind as string, method: p.method as string, amountMinor: p.amount as number })),
  };
}

/** Doanh thu theo ngày nhận lại đủ món. */
export function revenueByDay(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const tz = ctx.tz();
  const map = new Map<string, { day: string; rentals: number; revenueMinor: number; chargesMinor: number }>();
  for (const x of recognized(ctx, actor, r, branchId)) {
    const day = businessDate(x.actual_end_at, tz);
    const e = map.get(day) ?? { day, rentals: 0, revenueMinor: 0, chargesMinor: 0 };
    e.rentals += 1;
    e.revenueMinor += x.base_minor + x.charges - x.discount_minor;
    e.chargesMinor += x.charges;
    map.set(day, e);
  }
  return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * BR-22 theo từng hiện vật: tỷ lệ sử dụng = giờ ở chỗ khách trong kỳ / giờ của kỳ; doanh thu của đơn chia cho
 * các món theo tiền thuê từng món, phụ phí gắn món nào tính cho món đó; lợi nhuận = doanh thu − chi phí giặt / sửa.
 */
export function assetReport(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const now = ctx.now();
  const periodMs = Math.max(1, Math.min(r.to, Math.max(now, r.from + 1)) - r.from);
  const bf = branchFilter(actor, branchId, 'a.branch_id');
  const assets = ctx.db.all<Row>(
    `SELECT a.id, a.code, a.size, a.color, a.state, a.type_id, a.purchase_cost_minor, t.name AS type_name, t.code AS type_code, b.name AS branch_name FROM assets a
     JOIN asset_types t ON t.id = a.type_id JOIN branches b ON b.id = a.branch_id WHERE a.store_id = ?${bf.sql} ORDER BY t.name, a.size, a.code`,
    ctx.storeId(),
    ...bf.params,
  );
  const out = new Map(
    assets.map((a) => [
      a.id as string,
      {
        assetId: a.id as string,
        code: a.code as string,
        typeId: a.type_id as string,
        typeCode: a.type_code as string,
        typeName: a.type_name as string,
        size: a.size as string,
        color: a.color as string | null,
        branchName: a.branch_name as string,
        state: a.state as string,
        rentals: 0,
        rentedHours: 0,
        utilizationBp: 0,
        revenueMinor: 0,
        careCostMinor: 0,
        profitMinor: 0,
      },
    ]),
  );
  // Giờ ở chỗ khách (cắt theo kỳ)
  const used = ctx.db.all<Row>(
    `SELECT i.asset_id, i.handed_at, COALESCE(i.returned_at, ?) AS back_at FROM rental_items i JOIN rentals r ON r.id = i.rental_id
     WHERE r.store_id = ? AND i.handed_at IS NOT NULL AND i.handed_at < ? AND COALESCE(i.returned_at, ?) > ?`,
    now,
    ctx.storeId(),
    r.to,
    now,
    r.from,
  );
  for (const s of used) {
    const e = out.get(s.asset_id);
    if (!e) continue;
    e.rentedHours += (Math.min(s.back_at, r.to) - Math.max(s.handed_at, r.from)) / 3_600_000;
  }
  // Doanh thu ghi nhận: chia theo tiền thuê từng món
  for (const x of recognized(ctx, actor, r, branchId)) {
    const items = ctx.db.all<Row>("SELECT id, asset_id, base_minor FROM rental_items WHERE rental_id = ? AND status IN ('returned','lost','swapped') ORDER BY sort, created_at", x.id);
    if (!items.length) continue;
    const itemCharges = new Map(
      ctx.db.all<Row>('SELECT item_id, SUM(amount_minor) AS s FROM rental_charges WHERE rental_id = ? AND voided_at IS NULL AND item_id IS NOT NULL GROUP BY item_id', x.id).map((c) => [c.item_id as string, c.s as number]),
    );
    const assigned = [...itemCharges.values()].reduce((a, b) => a + b, 0);
    const shared = x.base_minor + x.charges - assigned - x.discount_minor;
    const parts = allocate(shared, items.map((i) => i.base_minor as number));
    items.forEach((i, k) => {
      const e = out.get(i.asset_id);
      if (!e) return;
      e.revenueMinor += parts[k]! + (itemCharges.get(i.id) ?? 0);
      if (i.base_minor > 0) e.rentals += 1;
    });
  }
  const care = ctx.db.all<Row>(
    "SELECT asset_id, SUM(cost_minor) AS c FROM care_orders WHERE store_id = ? AND status = 'done' AND done_at >= ? AND done_at < ? GROUP BY asset_id",
    ctx.storeId(),
    r.from,
    r.to,
  );
  for (const m of care) {
    const e = out.get(m.asset_id);
    if (e) e.careCostMinor = m.c;
  }
  return [...out.values()].map((e) => ({
    ...e,
    rentedHours: Math.round(e.rentedHours * 10) / 10,
    utilizationBp: Math.min(10000, Math.round((e.rentedHours * 3_600_000 * 10000) / periodMs)),
    profitMinor: e.revenueMinor - e.careCostMinor,
  }));
}

/** BR-22 theo mẫu: gộp các hiện vật cùng mẫu; tỷ lệ sử dụng = tổng giờ cho thuê / (số hiện vật × giờ của kỳ). */
export function typeReport(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const now = ctx.now();
  const periodMs = Math.max(1, Math.min(r.to, Math.max(now, r.from + 1)) - r.from);
  const map = new Map<string, { typeId: string; typeCode: string; typeName: string; pieces: number; sizes: string[]; rentals: number; rentedHours: number; utilizationBp: number; revenueMinor: number; careCostMinor: number; profitMinor: number }>();
  for (const a of assetReport(ctx, actor, r, branchId)) {
    const e = map.get(a.typeId) ?? { typeId: a.typeId, typeCode: a.typeCode, typeName: a.typeName, pieces: 0, sizes: [], rentals: 0, rentedHours: 0, utilizationBp: 0, revenueMinor: 0, careCostMinor: 0, profitMinor: 0 };
    if (!['sold', 'lost', 'retired'].includes(a.state)) {
      e.pieces += 1;
      if (!e.sizes.includes(a.size)) e.sizes.push(a.size);
    }
    e.rentals += a.rentals;
    e.rentedHours += a.rentedHours;
    e.revenueMinor += a.revenueMinor;
    e.careCostMinor += a.careCostMinor;
    e.profitMinor += a.profitMinor;
    map.set(a.typeId, e);
  }
  return [...map.values()]
    .map((e) => ({
      ...e,
      sizesText: e.sizes.join(', '),
      rentedHours: Math.round(e.rentedHours * 10) / 10,
      utilizationBp: e.pieces ? Math.min(10000, Math.round((e.rentedHours * 3_600_000 * 10000) / (periodMs * e.pieces))) : 0,
    }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor);
}

/** Danh sách bán thanh lý trong kỳ (BR-23). */
export function salesReport(ctx: AppContext, actor: Actor, r: Range, branchId?: string) {
  const bf = branchFilter(actor, branchId, 'a.branch_id');
  return ctx.db
    .all<Row>(
      `SELECT s.*, a.code, a.size, t.name AS type_name, u.full_name AS by_name FROM asset_sales s JOIN assets a ON a.id = s.asset_id JOIN asset_types t ON t.id = a.type_id
       JOIN users u ON u.id = s.created_by WHERE s.store_id = ? AND s.created_at >= ? AND s.created_at < ?${bf.sql} ORDER BY s.created_at`,
      ctx.storeId(),
      r.from,
      r.to,
      ...bf.params,
    )
    .map((s) => ({
      docNo: s.doc_no as string,
      at: s.created_at as number,
      code: s.code as string,
      typeName: s.type_name as string,
      size: s.size as string,
      buyer: s.buyer as string | null,
      method: s.method as string,
      priceMinor: s.price_minor as number,
      reason: s.reason as string,
      createdBy: s.by_name as string,
    }));
}

export function debtReport(ctx: AppContext) {
  return ctx.db
    .all<Row>('SELECT id, code, name, phone, debt_balance_minor FROM customers WHERE store_id = ? AND debt_balance_minor <> 0 ORDER BY debt_balance_minor DESC', ctx.storeId())
    .map((c) => ({ id: c.id, code: c.code, name: c.name, phone: c.phone, debtBalanceMinor: c.debt_balance_minor }));
}

/** Màn tổng quan: việc cần làm hôm nay và cảnh báo. */
export function dashboard(ctx: AppContext, actor: Actor, todayFrom: number, todayTo: number) {
  const now = ctx.now();
  const sid = ctx.storeId();
  const bf = branchFilter(actor, undefined, 'r.branch_id');
  const rentalRows = (sql: string, ...p: any[]) =>
    ctx.db
      .all<Row>(
        `SELECT r.id, r.code, r.status, r.start_at, r.end_at, r.fitting_at, c.name AS customer_name, c.phone,
           (SELECT GROUP_CONCAT(a.code, ', ') FROM rental_items i JOIN assets a ON a.id = i.asset_id WHERE i.rental_id = r.id AND i.status IN ('reserved','out')) AS codes,
           (SELECT COUNT(*) FROM rental_items i WHERE i.rental_id = r.id AND i.status IN ('reserved','out')) AS items
         FROM rentals r JOIN customers c ON c.id = r.customer_id
         WHERE r.store_id = ?${bf.sql} AND ${sql} ORDER BY r.start_at LIMIT 50`,
        sid,
        ...bf.params,
        ...p,
      )
      .map((r) => ({ id: r.id, code: r.code, status: r.status, startAt: r.start_at, endAt: r.end_at, fittingAt: r.fitting_at, customerName: r.customer_name, phone: r.phone, codes: r.codes ?? '', items: r.items }));
  const pickups = rentalRows("r.status = 'reserved' AND r.start_at < ?", todayTo);
  const returns = rentalRows("r.status = 'active' AND r.end_at >= ? AND r.end_at < ?", now, todayTo);
  const overdue = rentalRows("r.status = 'active' AND r.end_at < ?", now);
  const toSettle = rentalRows("r.status = 'returned'");
  const fittings = rentalRows("r.status IN ('quote','reserved') AND r.fitting_at >= ? AND r.fitting_at < ?", todayFrom, todayTo);
  // Đơn sắp nhận bị ảnh hưởng: có món đang ở chỗ khách khác, đang giặt / sửa quá hạn
  const blocked = rentalRows(
    `r.status = 'reserved' AND r.start_at < ? AND EXISTS (SELECT 1 FROM rental_items i JOIN assets x ON x.id = i.asset_id WHERE i.rental_id = r.id AND i.status = 'reserved' AND x.state IN ('on_rent','cleaning','repair','lost','sold','retired'))`,
    now + 2 * 86_400_000,
  );
  const abf = branchFilter(actor, undefined, 'a.branch_id');
  const states = ctx.db.all<Row>(`SELECT a.state, COUNT(*) AS n FROM assets a WHERE a.store_id = ?${abf.sql} GROUP BY a.state`, sid, ...abf.params);
  // Phiếu giặt / sửa quá giờ dự kiến
  const careLate = ctx.db
    .all<Row>(
      `SELECT m.id, m.code, m.kind, m.end_at, a.id AS asset_id, a.code AS asset_code, a.size FROM care_orders m JOIN assets a ON a.id = m.asset_id
       WHERE m.store_id = ?${abf.sql} AND m.status IN ('planned','in_progress') AND m.end_at < ? ORDER BY m.end_at LIMIT 50`,
      sid,
      ...abf.params,
      now,
    )
    .map((m) => ({ id: m.id, code: m.code, kind: m.kind, endAt: m.end_at, assetId: m.asset_id, assetCode: m.asset_code, size: m.size }));
  const careOpen = (ctx.db.get<Row>(`SELECT COUNT(*) AS n FROM care_orders m JOIN assets a ON a.id = m.asset_id WHERE m.store_id = ?${abf.sql} AND m.status IN ('planned','in_progress')`, sid, ...abf.params)!.n ??
    0) as number;
  const today = actor.permissions.has('reports.view') ? revenueSummary(ctx, actor, { from: todayFrom, to: todayTo }) : null;
  const gone = ['retired', 'sold', 'lost'];
  const total = states.filter((s) => !gone.includes(s.state)).reduce((a, s) => a + (s.n as number), 0);
  const onRent = (states.find((s) => s.state === 'on_rent')?.n ?? 0) as number;
  return {
    now,
    pickups,
    returns,
    overdue,
    toSettle,
    fittings,
    blocked,
    assetStates: Object.fromEntries(states.map((s) => [s.state, s.n])) as Record<string, number>,
    utilizationNowBp: total > 0 ? Math.round((onRent * 10000) / total) : 0,
    careLate,
    careOpen,
    today,
  };
}

/** Chuyển dữ liệu báo cáo thành bảng (tiêu đề + dòng) để xuất Excel/CSV. */
export interface Sheet {
  title: string;
  columns: { key: string; header: string; type?: 'money' | 'qty' | 'date' | 'datetime' | 'text' | 'number' }[];
  rows: Record<string, unknown>[];
}

export function fmtCell(ctx: AppContext, v: unknown, type?: string): string | number | null {
  if (v === null || v === undefined) return null;
  if (type === 'qty') return (v as number) / 1000;
  if (type === 'date') return formatDate(v as number, ctx.tz());
  if (type === 'datetime') return formatDateTime(v as number, ctx.tz());
  return v as any;
}
