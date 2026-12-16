// SPDX-License-Identifier: GPL-3.0-or-later
// Đơn thuê trang phục: báo giá → đặt (giữ lịch từng món) → bàn giao → (gia hạn / đổi size / trả từng phần) → nhận lại → quyết toán.
// Mỗi món (rental_items) là một hiện vật, có bảng giá chốt và giữ lịch riêng. Mã quy tắc BR-xx: docs/02-dac-ta.md.
import {
  lateFee,
  normalizeCode,
  normalizeSearch,
  rentalMoney,
  rentalPrice,
  type ChargeInput,
  type CollateralInput,
  type HandoverInput,
  type InspectionInput,
  type PaymentKind,
  type RentalCreateInput,
  type RentalPatchInput,
  type RentalPaymentInput,
  type RentalStatus,
  type ReturnInput,
  type SettleInput,
  type SwapInput,
} from '@costume/shared';
import type { z } from 'zod';
import type { Row } from '../db/database.ts';
import { permOrApproval, requireBranch, requirePerm, type Actor, type AppContext } from '../core/context.ts';
import { AppError, badRequest, conflict, forbidden, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { getType } from './assets.ts';
import { careFromReturn } from './care.ts';
import { activeHold, assertFree, cleaningMs, moveHold, placeHold, releaseHold, setOpenEnded } from './holds.ts';
import { addLedger, getCustomer } from './partners.ts';
import { getDiscountLimits } from './settings.ts';
import { requireOpenShift } from './shifts.ts';

type Approval = string | null;

// ---------------- tiện ích
function idem<T>(ctx: AppContext, scope: string, key: string | undefined, fn: () => T): T {
  if (!key) return ctx.db.tx(fn);
  return ctx.db.tx(() => {
    const prev = ctx.db.get<Row>('SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = ?', key, scope);
    if (prev) return JSON.parse(prev.result_json) as T;
    const r = fn();
    ctx.db.run('INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?,?,?,?)', key, scope, JSON.stringify(r ?? null), ctx.now());
    return r;
  });
}

function event(ctx: AppContext, actor: Actor | null, rentalId: string, kind: string, message: string, data?: unknown): void {
  ctx.db.run(
    'INSERT INTO rental_events(id, rental_id, kind, message, data_json, created_by, created_at) VALUES (?,?,?,?,?,?,?)',
    uuidv7(),
    rentalId,
    kind,
    message,
    data === undefined ? null : JSON.stringify(data),
    actor?.userId ?? null,
    ctx.now(),
  );
}

function loadRow(ctx: AppContext, actor: Actor | null, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM rentals WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!r) throw notFound('Đơn thuê');
  if (actor) requireBranch(actor, r.branch_id);
  return r;
}

function requireStatus(r: Row, ...allowed: RentalStatus[]): void {
  if (!allowed.includes(r.status)) {
    throw conflict('BAD_STATUS', `Đơn ${r.code} đang ở trạng thái không cho phép thao tác này`, { status: r.status, allowed });
  }
}

function rateOf(r: Row) {
  return { rateHourMinor: r.rate_hour_minor as number | null, rateDayMinor: r.rate_day_minor as number, rateWeekMinor: r.rate_week_minor as number | null };
}

/** Các món của đơn theo trạng thái (mặc định: còn hiệu lực). */
function liveItems(ctx: AppContext, rentalId: string, ...statuses: string[]): Row[] {
  const st = statuses.length ? statuses : ['reserved', 'out', 'returned', 'lost'];
  return ctx.db.all<Row>(
    `SELECT i.*, a.code AS asset_code, a.size, a.color, a.state AS asset_state, t.name AS type_name, t.code AS type_code
     FROM rental_items i JOIN assets a ON a.id = i.asset_id JOIN asset_types t ON t.id = i.type_id
     WHERE i.rental_id = ? AND i.status IN (${st.map(() => '?').join(',')}) ORDER BY i.sort, i.created_at`,
    rentalId,
    ...st,
  );
}

/** Tiền thuê của đơn = tổng tiền thuê từng món (BR-04). */
function recomputeBase(ctx: AppContext, rentalId: string): number {
  const base = ctx.db.get<Row>("SELECT COALESCE(SUM(base_minor),0) AS s FROM rental_items WHERE rental_id = ? AND status IN ('reserved','out','returned','lost','swapped')", rentalId)!.s as number;
  ctx.db.run('UPDATE rentals SET base_minor = ?, updated_at = ? WHERE id = ?', base, ctx.now(), rentalId);
  return base;
}

function moneyOf(ctx: AppContext, r: Row) {
  const charges = ctx.db.all<Row>('SELECT amount_minor FROM rental_charges WHERE rental_id = ? AND voided_at IS NULL', r.id).map((c) => c.amount_minor as number);
  const pays = ctx.db.all<Row>('SELECT kind, amount_minor FROM rental_payments WHERE rental_id = ?', r.id).map((p) => ({ kind: p.kind as PaymentKind, amountMinor: p.amount_minor as number }));
  return rentalMoney(r.base_minor, r.discount_minor, charges, pays);
}

/** BR-16: giảm giá vượt hạn mức vai trò cần duyệt; luôn cần lý do. */
function checkDiscount(ctx: AppContext, actor: Actor, baseMinor: number, discountMinor: number, reason: string | null | undefined, approval: Approval): string | null {
  if (discountMinor <= 0) return null;
  if (discountMinor > baseMinor) throw badRequest('Giảm giá lớn hơn tiền thuê');
  if (!reason?.trim()) throw badRequest('Cần nhập lý do giảm giá');
  const lim = getDiscountLimits(ctx)[actor.role];
  const overBp = lim.orderBp !== null && discountMinor * 10000 > baseMinor * lim.orderBp;
  const overMax = lim.maxOrderMinor !== null && discountMinor > lim.maxOrderMinor;
  if (overBp || overMax) return permOrApproval(ctx, actor, 'rentals.discount', approval, 'Giảm giá vượt hạn mức, cần quản lý duyệt') ?? actor.userId;
  return actor.userId;
}

function savePhotos(ctx: AppContext, actor: Actor, ownerType: string, ownerId: string, photos: string[]): string[] {
  const ids: string[] = [];
  for (const p of photos) {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(p);
    if (!m) throw badRequest('Ảnh không hợp lệ');
    const bytes = Buffer.from(m[2]!, 'base64');
    if (bytes.length > 3 * 1024 * 1024) throw badRequest('Ảnh quá lớn (tối đa 3 MB)');
    const id = uuidv7();
    ctx.db.run(
      'INSERT INTO photos(id, store_id, owner_type, owner_id, mime, size, bytes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id,
      ctx.storeId(),
      ownerType,
      ownerId,
      m[1]!,
      bytes.length,
      bytes,
      actor.userId,
      ctx.now(),
    );
    ids.push(id);
  }
  return ids;
}

interface InspItem {
  itemId: string;
  assetCode: string;
  typeName: string;
  size: string;
  condition?: string;
  feeMinor?: number;
  note?: string | null;
}

function addInspection(
  ctx: AppContext,
  actor: Actor,
  rentalId: string,
  kind: 'handover' | 'return' | 'swap',
  items: InspItem[],
  input: z.infer<typeof InspectionInput>,
  customerConfirmed = false,
): string {
  const id = uuidv7();
  ctx.db.run(
    'INSERT INTO rental_inspections(id, rental_id, kind, at, item_count, items_json, accessories_json, condition_note, note, signed_by, customer_confirmed, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    rentalId,
    kind,
    ctx.now(),
    items.length,
    JSON.stringify(items),
    JSON.stringify(input.accessories ?? []),
    input.conditionNote ?? null,
    input.note ?? null,
    input.signedBy ?? null,
    customerConfirmed ? 1 : 0,
    actor.userId,
  );
  savePhotos(ctx, actor, 'inspection', id, input.photos ?? []);
  return id;
}

function addChargeRow(
  ctx: AppContext,
  actor: Actor,
  rentalId: string,
  kind: string,
  description: string,
  amount: number,
  auto: boolean,
  reason: string | null,
  opts: { itemId?: string | null; confirmed?: boolean } = {},
): string {
  const id = uuidv7();
  ctx.db.run(
    'INSERT INTO rental_charges(id, rental_id, item_id, kind, description, amount_minor, auto, reason, confirmed_by_customer, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    id,
    rentalId,
    opts.itemId ?? null,
    kind,
    description,
    amount,
    auto,
    reason,
    opts.confirmed ? 1 : 0,
    actor.userId,
    ctx.now(),
  );
  return id;
}

function addPaymentRow(ctx: AppContext, actor: Actor, rentalId: string, kind: PaymentKind, method: string, amount: number, shiftId: string | null, note: string | null, key: string): string {
  const id = uuidv7();
  const docNo = ctx.nextDocNo(kind === 'deposit' || kind === 'payment' ? 'PT' : kind === 'deposit_refund' || kind === 'refund' ? 'PC' : 'CT');
  ctx.db.run(
    'INSERT INTO rental_payments(id, store_id, rental_id, doc_no, shift_id, kind, method, amount_minor, note, created_by, created_at, idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    ctx.storeId(),
    rentalId,
    docNo,
    shiftId,
    kind,
    method,
    amount,
    note,
    actor.userId,
    ctx.now(),
    key,
  );
  ctx.touchTxnTime(ctx.now());
  return id;
}

// ---------------- đọc
function itemDto(i: Row) {
  return {
    id: i.id as string,
    assetId: i.asset_id as string,
    assetCode: i.asset_code as string,
    typeId: i.type_id as string,
    typeCode: i.type_code as string,
    typeName: i.type_name as string,
    size: i.size as string,
    color: i.color as string | null,
    assetState: i.asset_state as string,
    status: i.status as 'reserved' | 'out' | 'returned' | 'lost' | 'swapped' | 'removed',
    rates: { ...rateOf(i), lateDayFeeMinor: i.late_day_fee_minor as number, cleaningFeeMinor: i.cleaning_fee_minor as number, replacementMinor: i.replacement_minor as number },
    depositMinor: i.deposit_minor as number,
    bufferMs: i.buffer_ms as number,
    baseMinor: i.base_minor as number,
    handedAt: i.handed_at as number | null,
    returnedAt: i.returned_at as number | null,
    returnCondition: i.return_condition as string | null,
    returnNote: i.return_note as string | null,
    replacesItemId: i.replaces_item_id as string | null,
  };
}

export function getRental(ctx: AppContext, actor: Actor | null, id: string) {
  const r = loadRow(ctx, actor, id);
  const c = getCustomer(ctx, r.customer_id);
  const branch = ctx.db.get<Row>('SELECT name, address, phone FROM branches WHERE id = ?', r.branch_id)!;
  const users = (uid: string | null) => (uid ? (ctx.db.get<Row>('SELECT full_name FROM users WHERE id = ?', uid)?.full_name ?? null) : null);
  const items = liveItems(ctx, id, 'reserved', 'out', 'returned', 'lost', 'swapped').map(itemDto);
  // Phụ kiện kèm theo mẫu của các món còn hiệu lực (để kiểm khi giao / nhận).
  const typeIds = [...new Set(items.filter((i) => i.status !== 'swapped').map((i) => i.typeId))];
  const accessories = typeIds.flatMap((tid) => {
    const t = getType(ctx, tid);
    return t.accessories.map((a) => ({ ...a, typeId: tid, typeName: t.name }));
  });
  const inspections = ctx.db.all<Row>('SELECT * FROM rental_inspections WHERE rental_id = ? ORDER BY at', id).map((i) => ({
    id: i.id as string,
    kind: i.kind as 'handover' | 'return' | 'swap',
    at: i.at as number,
    itemCount: i.item_count as number,
    items: JSON.parse(i.items_json) as InspItem[],
    accessories: JSON.parse(i.accessories_json) as string[],
    conditionNote: i.condition_note as string | null,
    note: i.note as string | null,
    signedBy: i.signed_by as string | null,
    customerConfirmed: !!i.customer_confirmed,
    createdBy: users(i.created_by),
    photoIds: ctx.db.all<Row>("SELECT id FROM photos WHERE owner_type = 'inspection' AND owner_id = ? ORDER BY created_at", i.id).map((p) => p.id as string),
  }));
  const charges = ctx.db.all<Row>('SELECT ch.*, u.full_name AS by_name FROM rental_charges ch JOIN users u ON u.id = ch.created_by WHERE ch.rental_id = ? ORDER BY ch.created_at', id).map((ch) => ({
    id: ch.id as string,
    itemId: ch.item_id as string | null,
    kind: ch.kind as string,
    description: ch.description as string,
    amountMinor: ch.amount_minor as number,
    auto: !!ch.auto,
    reason: ch.reason as string | null,
    confirmedByCustomer: !!ch.confirmed_by_customer,
    createdBy: ch.by_name as string,
    createdAt: ch.created_at as number,
    voidedAt: ch.voided_at as number | null,
    voidReason: ch.void_reason as string | null,
  }));
  const payments = ctx.db.all<Row>('SELECT p.*, u.full_name AS by_name FROM rental_payments p JOIN users u ON u.id = p.created_by WHERE p.rental_id = ? ORDER BY p.created_at', id).map((p) => ({
    id: p.id as string,
    docNo: p.doc_no as string,
    kind: p.kind as PaymentKind,
    method: p.method as string,
    amountMinor: p.amount_minor as number,
    note: p.note as string | null,
    createdBy: p.by_name as string,
    createdAt: p.created_at as number,
  }));
  const collaterals = ctx.db.all<Row>('SELECT * FROM rental_collaterals WHERE rental_id = ? ORDER BY received_at', id).map((x) => ({
    id: x.id as string,
    kind: x.kind as string,
    description: x.description as string,
    receivedAt: x.received_at as number,
    returnedAt: x.returned_at as number | null,
  }));
  const events = ctx.db.all<Row>('SELECT e.*, u.full_name AS by_name FROM rental_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.rental_id = ? ORDER BY e.created_at, e.id', id).map((e) => ({
    id: e.id as string,
    kind: e.kind as string,
    message: e.message as string,
    data: e.data_json ? JSON.parse(e.data_json) : null,
    createdBy: e.by_name as string | null,
    createdAt: e.created_at as number,
  }));
  const now = ctx.now();
  const m = moneyOf(ctx, r);
  return {
    id: r.id as string,
    code: r.code as string,
    status: r.status as RentalStatus,
    branchId: r.branch_id as string,
    branch: { name: branch.name as string, address: branch.address as string | null, phone: branch.phone as string | null },
    customer: c,
    items,
    accessories,
    outCount: items.filter((i) => i.status === 'out').length,
    startAt: r.start_at as number,
    endAt: r.end_at as number,
    fittingAt: r.fitting_at as number | null,
    actualStartAt: r.actual_start_at as number | null,
    actualEndAt: r.actual_end_at as number | null,
    overdue: r.status === 'active' && now > r.end_at,
    graceMinutes: r.grace_minutes as number,
    discountReason: r.discount_reason as string | null,
    depositRequiredMinor: r.deposit_required_minor as number,
    money: m,
    occasion: r.occasion as string | null,
    note: r.note as string | null,
    docsVerifiedAt: r.docs_verified_at as number | null,
    docsVerifiedBy: users(r.docs_verified_by),
    cancelReason: r.cancel_reason as string | null,
    closedAt: r.closed_at as number | null,
    createdBy: users(r.created_by),
    createdAt: r.created_at as number,
    inspections,
    charges,
    payments,
    collaterals,
    events,
  };
}
export type RentalDto = ReturnType<typeof getRental>;

export interface RentalFilter {
  q?: string;
  status?: string;
  branchId?: string;
  assetId?: string;
  customerId?: string;
  from?: number;
  to?: number;
  /** 'overdue' */
  view?: string;
  limit?: number;
  offset?: number;
}

export function listRentals(ctx: AppContext, actor: Actor, f: RentalFilter) {
  const where = ['r.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  const branch = actor.branchId ?? f.branchId;
  if (branch) {
    where.push('r.branch_id = ?');
    params.push(branch);
  }
  if (f.status) {
    const st = f.status.split(',').filter(Boolean);
    where.push(`r.status IN (${st.map(() => '?').join(',')})`);
    params.push(...st);
  }
  if (f.assetId) {
    where.push('r.id IN (SELECT rental_id FROM rental_items WHERE asset_id = ?)');
    params.push(f.assetId);
  }
  if (f.customerId) {
    where.push('r.customer_id = ?');
    params.push(f.customerId);
  }
  if (f.from !== undefined && f.to !== undefined) {
    where.push('r.start_at < ? AND COALESCE(r.actual_end_at, r.end_at) >= ?');
    params.push(f.to, f.from);
  }
  const now = ctx.now();
  if (f.view === 'overdue') {
    where.push("r.status = 'active' AND r.end_at < ?");
    params.push(now);
  }
  if (f.q?.trim()) {
    const s = `%${normalizeSearch(f.q)}%`;
    where.push('(r.code LIKE ? OR c.search_text LIKE ? OR r.id IN (SELECT i.rental_id FROM rental_items i JOIN assets a ON a.id = i.asset_id WHERE a.code_normalized LIKE ? OR a.search_text LIKE ?))');
    params.push(`%${f.q.trim().toUpperCase()}%`, s, `%${normalizeCode(f.q)}%`, s);
  }
  const from = `FROM rentals r JOIN customers c ON c.id = r.customer_id JOIN branches b ON b.id = r.branch_id WHERE ${where.join(' AND ')}`;
  const total = ctx.db.get<Row>(`SELECT COUNT(*) AS n ${from}`, ...params)!.n as number;
  const rows = ctx.db.all<Row>(
    `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone, b.name AS branch_name,
       (SELECT GROUP_CONCAT(a.code, ', ') FROM rental_items i JOIN assets a ON a.id = i.asset_id WHERE i.rental_id = r.id AND i.status IN ('reserved','out','returned','lost')) AS asset_codes,
       (SELECT COUNT(*) FROM rental_items i WHERE i.rental_id = r.id AND i.status IN ('reserved','out','returned','lost')) AS item_count,
       (SELECT COUNT(*) FROM rental_items i WHERE i.rental_id = r.id AND i.status = 'out') AS out_count,
       (SELECT COALESCE(SUM(amount_minor),0) FROM rental_charges WHERE rental_id = r.id AND voided_at IS NULL) AS charges_minor,
       (SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount_minor WHEN 'deposit_apply' THEN amount_minor WHEN 'to_debt' THEN amount_minor WHEN 'refund' THEN -amount_minor ELSE 0 END),0) FROM rental_payments WHERE rental_id = r.id) AS paid_minor,
       (SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount_minor WHEN 'deposit_refund' THEN -amount_minor WHEN 'deposit_apply' THEN -amount_minor ELSE 0 END),0) FROM rental_payments WHERE rental_id = r.id) AS deposit_held
     ${from} ORDER BY CASE r.status WHEN 'active' THEN 0 WHEN 'reserved' THEN 1 WHEN 'returned' THEN 2 WHEN 'quote' THEN 3 ELSE 4 END, r.start_at DESC LIMIT ? OFFSET ?`,
    ...params,
    Math.min(f.limit ?? 100, 5000),
    f.offset ?? 0,
  );
  return {
    total,
    items: rows.map((r) => {
      const totalMinor = r.base_minor + r.charges_minor - r.discount_minor;
      return {
        id: r.id as string,
        code: r.code as string,
        status: r.status as RentalStatus,
        branchName: r.branch_name as string,
        customerId: r.customer_id as string,
        customerName: r.customer_name as string,
        customerPhone: r.customer_phone as string | null,
        assetCodes: (r.asset_codes ?? '') as string,
        itemCount: r.item_count as number,
        outCount: r.out_count as number,
        startAt: r.start_at as number,
        endAt: r.end_at as number,
        fittingAt: r.fitting_at as number | null,
        actualStartAt: r.actual_start_at as number | null,
        actualEndAt: r.actual_end_at as number | null,
        overdue: r.status === 'active' && now > r.end_at,
        totalMinor,
        paidMinor: r.paid_minor as number,
        balanceMinor: totalMinor - r.paid_minor,
        depositHeldMinor: r.deposit_held as number,
        createdAt: r.created_at as number,
      };
    }),
  };
}

// ---------------- tạo / sửa / hủy
/** Kiểm tra hiện vật cho đơn: tồn tại, cùng chi nhánh, còn khai thác, mẫu đang cho thuê. */
function loadAssetsForRental(ctx: AppContext, actor: Actor, assetIds: string[], branchId: string | null): { branchId: string; assets: Row[] } {
  const assets: Row[] = [];
  let branch = branchId;
  for (const aid of assetIds) {
    const a = ctx.db.get<Row>('SELECT a.*, t.active AS type_active, t.name AS type_name FROM assets a JOIN asset_types t ON t.id = a.type_id WHERE a.id = ? AND a.store_id = ?', aid, ctx.storeId());
    if (!a) throw notFound('Hiện vật');
    requireBranch(actor, a.branch_id);
    branch ??= a.branch_id as string;
    if (a.branch_id !== branch) throw badRequest(`Hiện vật ${a.code} thuộc chi nhánh khác`);
    if (['retired', 'sold', 'lost'].includes(a.state)) throw conflict('ASSET_GONE', `Hiện vật ${a.code} không còn cho thuê`);
    if (!a.type_active) throw conflict('TYPE_INACTIVE', `Mẫu ${a.type_name} đang ngừng cho thuê`);
    assets.push(a);
  }
  return { branchId: branch!, assets };
}

/** Thêm một món vào đơn với bảng giá chốt từ mẫu (BR-04). */
function insertItem(ctx: AppContext, rentalId: string, a: Row, startAt: number, endAt: number, sort: number, replaces: string | null = null): string {
  const t = getType(ctx, a.type_id);
  const id = uuidv7();
  ctx.db.run(
    `INSERT INTO rental_items(id, rental_id, asset_id, type_id, status, rate_hour_minor, rate_day_minor, rate_week_minor, late_day_fee_minor, cleaning_fee_minor, replacement_minor,
       deposit_minor, buffer_ms, base_minor, replaces_item_id, sort, created_at) VALUES (?,?,?,?,'reserved',?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    rentalId,
    a.id,
    t.id,
    t.rateHourMinor,
    t.rateDayMinor,
    t.rateWeekMinor,
    t.lateDayFeeMinor ?? t.rateDayMinor,
    t.cleaningFeeMinor,
    t.replacementMinor,
    t.depositMinor,
    cleaningMs(t.cleaningHours),
    rentalPrice(endAt - startAt, t).totalMinor,
    replaces,
    sort,
    ctx.now(),
  );
  return id;
}

function holdItems(ctx: AppContext, rentalId: string, startAt: number, endAt: number): void {
  for (const i of liveItems(ctx, rentalId, 'reserved')) placeHold(ctx, i.asset_id, 'rental', i.id, startAt, endAt, i.buffer_ms);
}

export function createRental(ctx: AppContext, actor: Actor, input: RentalCreateInput, approval: Approval) {
  return idem(ctx, 'rental.create', input.clientKey, () => {
    const prev = ctx.db.get<Row>('SELECT id, code FROM rentals WHERE client_key = ?', input.clientKey);
    if (prev) return { id: prev.id as string, code: prev.code as string };
    const { branchId, assets } = loadAssetsForRental(ctx, actor, input.assetIds, null);
    const c = getCustomer(ctx, input.customerId);
    if (!c.active) throw conflict('CUSTOMER_INACTIVE', 'Khách hàng đã ngừng giao dịch');
    let waivedBy: string | null = null;
    if (c.blacklisted) waivedBy = permOrApproval(ctx, actor, 'rentals.waive', approval, `Khách trong danh sách hạn chế: ${c.blacklistReason ?? ''}`.trim()) ?? actor.userId;
    const id = uuidv7();
    const code = ctx.nextDocNo('HD');
    const now = ctx.now();
    const status: RentalStatus = input.quoteOnly ? 'quote' : 'reserved';
    ctx.db.run(
      `INSERT INTO rentals(id, store_id, branch_id, code, status, customer_id, start_at, end_at, fitting_at, grace_minutes, base_minor, discount_minor, deposit_required_minor,
         occasion, note, client_key, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,0,0,0,?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      branchId,
      code,
      status,
      c.id,
      input.startAt,
      input.endAt,
      input.fittingAt ?? null,
      ctx.getSetting<number>('graceMinutes', 60),
      input.occasion ?? null,
      input.note ?? null,
      input.clientKey,
      actor.userId,
      now,
      now,
    );
    assets.forEach((a, i) => insertItem(ctx, id, a, input.startAt, input.endAt, i));
    const base = recomputeBase(ctx, id);
    const discountBy = checkDiscount(ctx, actor, base, input.discountMinor, input.discountReason, waivedBy ? null : approval);
    const depositDefault = ctx.db.get<Row>("SELECT COALESCE(SUM(deposit_minor),0) AS s FROM rental_items WHERE rental_id = ? AND status = 'reserved'", id)!.s as number;
    ctx.db.run(
      'UPDATE rentals SET discount_minor = ?, discount_reason = ?, discount_by = ?, deposit_required_minor = ? WHERE id = ?',
      input.discountMinor,
      input.discountMinor > 0 ? (input.discountReason ?? null) : null,
      discountBy,
      input.depositRequiredMinor ?? depositDefault,
      id,
    );
    // BR-03: báo giá không giữ lịch; đặt thì giữ lịch từng món, một món trùng thì từ chối cả đơn (BR-02).
    if (status === 'reserved') holdItems(ctx, id, input.startAt, input.endAt);
    event(ctx, actor, id, 'create', status === 'quote' ? 'Tạo báo giá' : 'Tạo đơn đặt trang phục', { baseMinor: base, discountMinor: input.discountMinor, items: assets.map((a) => a.code) });
    if (waivedBy) event(ctx, actor, id, 'waive', 'Duyệt cho khách trong danh sách hạn chế', { approvedBy: waivedBy });
    ctx.audit(actor, 'rental.create', 'rental', id, { code, status, discountMinor: input.discountMinor, discountReason: input.discountReason ?? null }, discountBy !== actor.userId ? discountBy : null);
    ctx.outbox('rental', id, 'rental.created', { rentalId: id, code });
    return { id, code };
  });
}

/** Báo giá → đặt: giữ lịch mọi món (BR-02, BR-03). */
export function confirmRental(ctx: AppContext, actor: Actor, id: string) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'quote');
    if (r.end_at <= ctx.now()) throw badRequest('Báo giá đã quá thời gian, hãy đổi thời gian thuê');
    holdItems(ctx, id, r.start_at, r.end_at);
    ctx.db.run("UPDATE rentals SET status = 'reserved', updated_at = ? WHERE id = ?", ctx.now(), id);
    event(ctx, actor, id, 'confirm', 'Xác nhận đặt, giữ lịch');
    ctx.audit(actor, 'rental.confirm', 'rental', id);
  });
  return getRental(ctx, actor, id);
}

/** Sửa đơn chưa bàn giao (đổi giờ, đổi danh sách món, cọc, giảm giá, lịch thử). Ghi lý do + người + thời điểm (BR-16). */
export function updateRental(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof RentalPatchInput>, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'quote', 'reserved', 'active');
    const changed: Record<string, [unknown, unknown]> = {};
    const now = ctx.now();
    if (r.status === 'active' && (input.startAt !== undefined || input.endAt !== undefined || input.assetIds !== undefined)) {
      throw conflict('BAD_STATUS', 'Đơn đang thuê: dùng Gia hạn hoặc Đổi size');
    }
    const startAt = input.startAt ?? r.start_at;
    const endAt = input.endAt ?? r.end_at;
    if (endAt <= startAt) throw badRequest('Thời gian trả phải sau thời gian nhận');
    if (startAt !== r.start_at) changed.startAt = [r.start_at, startAt];
    if (endAt !== r.end_at) changed.endAt = [r.end_at, endAt];
    if (r.status !== 'active') {
      const cur = liveItems(ctx, id, 'reserved');
      const curIds = cur.map((i) => i.asset_id as string);
      const want = input.assetIds ?? curIds;
      if (input.assetIds && (want.length !== curIds.length || want.some((a) => !curIds.includes(a)))) changed.items = [cur.map((i) => i.asset_code), want];
      // Bỏ món không còn trong danh sách
      for (const i of cur.filter((x) => !want.includes(x.asset_id))) {
        ctx.db.run("UPDATE rental_items SET status = 'removed' WHERE id = ?", i.id);
        releaseHold(ctx, 'rental', i.id);
      }
      // Món giữ lại: tính lại giá theo giá đã chốt, dời lịch
      for (const i of cur.filter((x) => want.includes(x.asset_id))) {
        ctx.db.run('UPDATE rental_items SET base_minor = ? WHERE id = ?', rentalPrice(endAt - startAt, rateOf(i)).totalMinor, i.id);
        if (r.status === 'reserved' && (changed.startAt || changed.endAt)) moveHold(ctx, 'rental', i.id, i.asset_id, startAt, endAt);
      }
      // Món mới
      const added = want.filter((a) => !curIds.includes(a));
      if (added.length) {
        const { assets } = loadAssetsForRental(ctx, actor, added, r.branch_id);
        assets.forEach((a, k) => {
          const iid = insertItem(ctx, id, a, startAt, endAt, cur.length + k);
          if (r.status === 'reserved') placeHold(ctx, a.id, 'rental', iid, startAt, endAt, cleaningMs(getType(ctx, a.type_id).cleaningHours));
        });
      }
      ctx.db.run('UPDATE rentals SET start_at = ?, end_at = ? WHERE id = ?', startAt, endAt, id);
    }
    const base = r.status === 'active' ? (r.base_minor as number) : recomputeBase(ctx, id);
    let discount = r.discount_minor as number;
    let discountReason = r.discount_reason as string | null;
    let discountBy = r.discount_by as string | null;
    if (input.discountMinor !== undefined && input.discountMinor !== r.discount_minor) {
      discountBy = checkDiscount(ctx, actor, base, input.discountMinor, input.discountReason, approval);
      changed.discount = [r.discount_minor, input.discountMinor];
      discount = input.discountMinor;
      discountReason = input.discountMinor > 0 ? (input.discountReason ?? null) : null;
    } else if (discount > base) {
      throw badRequest('Giảm giá lớn hơn tiền thuê');
    }
    if (input.depositRequiredMinor !== undefined && input.depositRequiredMinor !== r.deposit_required_minor) changed.deposit = [r.deposit_required_minor, input.depositRequiredMinor];
    if (input.fittingAt !== undefined && input.fittingAt !== r.fitting_at) changed.fittingAt = [r.fitting_at, input.fittingAt];
    if (Object.keys(changed).some((k) => k !== 'fittingAt') && r.status !== 'quote' && !input.reason?.trim()) throw badRequest('Cần nhập lý do sửa đơn');
    ctx.db.run(
      `UPDATE rentals SET discount_minor = ?, discount_reason = ?, discount_by = ?, deposit_required_minor = ?, fitting_at = ?, occasion = ?, note = ?, updated_at = ? WHERE id = ?`,
      discount,
      discountReason,
      discountBy,
      input.depositRequiredMinor ?? r.deposit_required_minor,
      input.fittingAt !== undefined ? input.fittingAt : r.fitting_at,
      input.occasion !== undefined ? input.occasion : r.occasion,
      input.note !== undefined ? input.note : r.note,
      now,
      id,
    );
    if (Object.keys(changed).length) {
      event(ctx, actor, id, 'update', `Sửa đơn: ${input.reason ?? ''}`.trim(), changed);
      ctx.audit(actor, 'rental.update', 'rental', id, { changed, reason: input.reason ?? null }, discountBy && discountBy !== actor.userId ? discountBy : null);
    }
  });
  return getRental(ctx, actor, id);
}

/** Hủy đơn chưa bàn giao. Bắt buộc lý do; đã thu cọc thì phải hoàn cọc trước (BR-16). */
export function cancelRental(ctx: AppContext, actor: Actor, id: string, reason: string, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'quote', 'reserved');
    const approver = r.status === 'reserved' ? permOrApproval(ctx, actor, 'rentals.cancel', approval, 'Hủy đơn đã đặt cần quản lý duyệt') : null;
    const m = moneyOf(ctx, r);
    if (m.depositHeldMinor > 0 || m.paidMinor !== 0) throw conflict('MONEY_HELD', 'Đơn còn tiền cọc / tiền đã thu, hãy hoàn trước khi hủy');
    if (ctx.db.get('SELECT 1 FROM rental_collaterals WHERE rental_id = ? AND returned_at IS NULL', id)) throw conflict('COLLATERAL_HELD', 'Còn giấy tờ giữ của khách chưa trả');
    for (const i of liveItems(ctx, id, 'reserved')) releaseHold(ctx, 'rental', i.id);
    ctx.db.run("UPDATE rentals SET status = 'cancelled', cancel_reason = ?, cancelled_at = ?, cancelled_by = ?, updated_at = ? WHERE id = ?", reason, ctx.now(), actor.userId, ctx.now(), id);
    event(ctx, actor, id, 'cancel', `Hủy đơn: ${reason}`);
    ctx.audit(actor, 'rental.cancel', 'rental', id, { reason }, approver);
    ctx.outbox('rental', id, 'rental.cancelled', { rentalId: id });
  });
  return getRental(ctx, actor, id);
}

// ---------------- bàn giao
const BLOCK = '!';
/** Kiểm tra điều kiện bàn giao (BR-08). Vấn đề chặn cứng bắt đầu bằng '!'. */
function checks(ctx: AppContext, r: Row): string[] {
  const problems: string[] = [];
  for (const i of liveItems(ctx, r.id, 'reserved')) {
    if (i.asset_state === 'on_rent') problems.push(`${BLOCK}Hiện vật ${i.asset_code} đang cho thuê ở đơn khác`);
    else if (i.asset_state === 'cleaning') problems.push(`${BLOCK}Hiện vật ${i.asset_code} đang giặt, hãy hoàn tất phiếu giặt trước`);
    else if (i.asset_state === 'repair') problems.push(`${BLOCK}Hiện vật ${i.asset_code} đang sửa`);
    else if (i.asset_state !== 'ready') problems.push(`${BLOCK}Hiện vật ${i.asset_code} không còn cho thuê`);
  }
  const c = getCustomer(ctx, r.customer_id);
  if (c.blacklisted) problems.push('Khách trong danh sách hạn chế');
  if (!c.idNo) problems.push('Khách chưa có số CCCD / hộ chiếu');
  const m = moneyOf(ctx, r);
  if (m.depositHeldMinor < r.deposit_required_minor) problems.push(`Chưa thu đủ cọc (còn thiếu ${r.deposit_required_minor - m.depositHeldMinor})`);
  return problems;
}

export function handoverChecks(ctx: AppContext, actor: Actor, id: string) {
  const r = loadRow(ctx, actor, id);
  const problems = checks(ctx, r);
  const m = moneyOf(ctx, r);
  return {
    problems: problems.map((p) => (p.startsWith(BLOCK) ? p.slice(1) : p)),
    blocking: problems.filter((p) => p.startsWith(BLOCK)).map((p) => p.slice(1)),
    depositShortMinor: Math.max(0, r.deposit_required_minor - m.depositHeldMinor),
    itemCount: liveItems(ctx, id, 'reserved').length,
  };
}

export function handover(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof HandoverInput>, approval: Approval) {
  idem(ctx, 'rental.handover', input.clientKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved');
    if (!input.docsVerified) throw badRequest('Cần xác minh bản gốc giấy tờ của khách trước khi bàn giao');
    const now = ctx.now();
    const problems = checks(ctx, r);
    const blocking = problems.filter((p) => p.startsWith(BLOCK)).map((p) => p.slice(1));
    if (blocking.length) throw conflict('ASSET_NOT_READY', blocking.join('; '));
    const items = liveItems(ctx, id, 'reserved');
    // BR-09: số món giao phải khớp số món của đơn.
    if (input.itemCount !== items.length) throw badRequest(`Số món bàn giao (${input.itemCount}) khác số món của đơn (${items.length})`);
    let approver: string | null = null;
    if (problems.length) approver = permOrApproval(ctx, actor, 'rentals.waive', approval, `Chưa đủ điều kiện bàn giao: ${problems.join('; ')}`) ?? actor.userId;
    if (now >= r.end_at) throw conflict('PAST_END', 'Đã quá thời gian trả của đơn, hãy sửa thời gian trước khi bàn giao');
    // Nhận sớm: dời giờ bắt đầu về hiện tại nếu lịch trống (BR-02). Nhận muộn: giữ giờ đã hẹn để tính tiền.
    let startAt = r.start_at as number;
    if (now < startAt) {
      for (const i of items) moveHold(ctx, 'rental', i.id, i.asset_id, now, r.end_at);
      startAt = now;
    }
    for (const i of items) {
      ctx.db.run("UPDATE rental_items SET status = 'out', handed_at = ?, base_minor = ? WHERE id = ?", now, rentalPrice(r.end_at - startAt, rateOf(i)).totalMinor, i.id);
      setOpenEnded(ctx, 'rental', i.id, true);
      ctx.db.run("UPDATE assets SET state = 'on_rent', rent_count = rent_count + 1, updated_at = ? WHERE id = ?", now, i.asset_id);
    }
    const inspId = addInspection(
      ctx,
      actor,
      id,
      'handover',
      items.map((i) => ({ itemId: i.id, assetCode: i.asset_code, typeName: i.type_name, size: i.size })),
      input,
    );
    ctx.db.run("UPDATE rentals SET status = 'active', start_at = ?, actual_start_at = ?, docs_verified_at = ?, docs_verified_by = ?, updated_at = ? WHERE id = ?", startAt, now, now, actor.userId, now, id);
    recomputeBase(ctx, id);
    event(ctx, actor, id, 'handover', `Bàn giao ${items.length} món`, { inspectionId: inspId, waived: problems, approvedBy: approver });
    ctx.audit(actor, 'rental.handover', 'rental', id, { items: items.length, waived: problems }, approver !== actor.userId ? approver : null);
    ctx.outbox('rental', id, 'rental.handed_over', { rentalId: id });
    return { ok: true };
  });
  return getRental(ctx, actor, id);
}

// ---------------- gia hạn / đổi size
/** BR-10: gia hạn (hoặc rút ngắn) khi mọi món còn giữ không trùng lịch; giá từng món tính lại theo giá chốt. */
export function extendRental(ctx: AppContext, actor: Actor, id: string, endAt: number, reason: string | null | undefined) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active');
    if (endAt <= r.start_at) throw badRequest('Thời gian trả phải sau thời gian nhận');
    if (r.status === 'active' && endAt <= ctx.now()) throw badRequest('Thời gian trả mới phải sau hiện tại');
    for (const i of liveItems(ctx, id, 'reserved', 'out')) {
      const h = activeHold(ctx, 'rental', i.id);
      moveHold(ctx, 'rental', i.id, i.asset_id, h?.start_at ?? r.start_at, endAt);
      ctx.db.run('UPDATE rental_items SET base_minor = ? WHERE id = ? AND base_minor > 0', rentalPrice(endAt - r.start_at, rateOf(i)).totalMinor, i.id);
    }
    ctx.db.run('UPDATE rentals SET end_at = ? WHERE id = ?', endAt, id);
    const base = recomputeBase(ctx, id);
    if (r.discount_minor > base) throw badRequest('Giảm giá lớn hơn tiền thuê');
    event(ctx, actor, id, 'extend', `Đổi hạn trả${reason ? `: ${reason}` : ''}`, { from: r.end_at, to: endAt, baseFrom: r.base_minor, baseTo: base });
    ctx.audit(actor, 'rental.extend', 'rental', id, { from: r.end_at, to: endAt, reason: reason ?? null });
  });
  return getRental(ctx, actor, id);
}

/**
 * BR-11: đổi size / màu: chỉ đổi sang hiện vật CÙNG MẪU; hiện vật mới phải trống tới hết hạn (cả thời gian giặt).
 * Món chưa giao: đổi hiện vật giữ lịch. Món khách đang giữ: món cũ nhận lại (chuyển giặt), món mới giao ngay; giá giữ theo hợp đồng.
 */
export function swapItem(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof SwapInput>) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'quote', 'reserved', 'active');
    const item = liveItems(ctx, id, 'reserved', 'out').find((i) => i.id === input.itemId);
    if (!item) throw notFound('Món trong đơn');
    if (input.newAssetId === item.asset_id) throw badRequest('Hiện vật mới trùng hiện vật đang chọn');
    const na = ctx.db.get<Row>('SELECT * FROM assets WHERE id = ? AND store_id = ?', input.newAssetId, ctx.storeId());
    if (!na) throw notFound('Hiện vật');
    requireBranch(actor, na.branch_id);
    if (na.type_id !== item.type_id) throw badRequest('Chỉ đổi sang hiện vật cùng mẫu (đổi size / màu)');
    if (['retired', 'sold', 'lost'].includes(na.state)) throw conflict('ASSET_GONE', `Hiện vật ${na.code} không còn cho thuê`);
    const now = ctx.now();
    if (item.status === 'reserved') {
      if (r.status === 'reserved') moveHold(ctx, 'rental', item.id, na.id, r.start_at, r.end_at);
      ctx.db.run('UPDATE rental_items SET asset_id = ? WHERE id = ?', na.id, item.id);
    } else {
      if (na.state !== 'ready') throw conflict('ASSET_NOT_READY', `Hiện vật ${na.code} chưa sẵn sàng`);
      const end = Math.max(r.end_at, now + 60_000);
      assertFree(ctx, na.id, now, end, item.buffer_ms);
      // Món cũ: nhận lại, chuyển giặt
      ctx.db.run("UPDATE rental_items SET status = 'swapped', returned_at = ?, return_condition = 'ok', base_minor = 0 WHERE id = ?", now, item.id);
      releaseHold(ctx, 'rental', item.id, now, false);
      careFromReturn(ctx, actor, item.asset_id, id, 'laundry', item.buffer_ms, `Đổi size đơn ${r.code}`);
      // Món mới: giao ngay, giữ giá của món cũ
      const nid = insertItem(ctx, id, na, r.start_at, r.end_at, item.sort, item.id);
      ctx.db.run("UPDATE rental_items SET status = 'out', handed_at = ?, base_minor = ? WHERE id = ?", now, item.base_minor, nid);
      placeHold(ctx, na.id, 'rental', nid, now, end, item.buffer_ms);
      setOpenEnded(ctx, 'rental', nid, true);
      ctx.db.run("UPDATE assets SET state = 'on_rent', rent_count = rent_count + 1, updated_at = ? WHERE id = ?", now, na.id);
      addInspection(
        ctx,
        actor,
        id,
        'swap',
        [
          { itemId: item.id, assetCode: item.asset_code, typeName: item.type_name, size: item.size, condition: 'ok', note: 'Nhận lại' },
          { itemId: nid, assetCode: na.code, typeName: item.type_name, size: na.size, note: 'Giao mới' },
        ],
        { accessories: [], photos: [], conditionNote: null, note: input.reason, signedBy: null },
      );
    }
    recomputeBase(ctx, id);
    event(ctx, actor, id, 'swap', `Đổi ${item.asset_code} (${item.size}) → ${na.code} (${na.size}): ${input.reason}`, { from: item.asset_id, to: na.id });
    ctx.audit(actor, 'rental.swap', 'rental', id, { from: item.asset_id, to: na.id, reason: input.reason });
  });
  return getRental(ctx, actor, id);
}

// ---------------- nhận lại (từng phần)
/**
 * BR-12, BR-06, BR-07, BR-18: nhận lại một phần hoặc toàn bộ món. Mỗi món: phí quá hạn theo ngày, tình trạng
 * (bẩn → phí giặt, hỏng → bồi thường, mất → giá trị bồi thường); bồi thường cần khách xác nhận. Món trả về tự
 * chuyển giặt (hỏng → sửa) giữ lịch trong thời gian giặt. Hết món ở chỗ khách thì đơn chuyển "đã nhận lại".
 */
export function returnItems(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof ReturnInput>) {
  idem(ctx, 'rental.return', input.clientKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'active');
    const now = ctx.now();
    const out = new Map(liveItems(ctx, id, 'out').map((i) => [i.id as string, i]));
    const seen = new Set<string>();
    const plans: { item: Row; condition: string; fee: number; note: string | null }[] = [];
    for (const x of input.items) {
      const item = out.get(x.itemId);
      if (!item || seen.has(x.itemId)) throw badRequest('Món không ở chỗ khách hoặc bị chọn hai lần');
      seen.add(x.itemId);
      let fee = 0;
      if (x.condition === 'dirty') fee = x.feeMinor ?? item.cleaning_fee_minor;
      if (x.condition === 'damaged') {
        fee = x.feeMinor ?? 0;
        if (item.replacement_minor > 0 && fee > item.replacement_minor) throw badRequest(`Phí hư hỏng ${item.asset_code} lớn hơn giá trị bồi thường của mẫu`);
      }
      if (x.condition === 'lost') fee = x.feeMinor ?? item.replacement_minor;
      plans.push({ item, condition: x.condition, fee, note: x.note ?? null });
    }
    const compensation = plans.reduce((a, p) => a + p.fee, 0) + input.missingAccessories.reduce((a, m) => a + m.feeMinor, 0);
    // BR-07: mọi khoản bồi thường / phí giặt bẩn phải có khách xác nhận.
    if (compensation > 0 && !input.customerConfirmed) throw badRequest('Cần khách xác nhận các khoản bồi thường trước khi ghi');
    const kinds: Record<string, string> = { dirty: 'cleaning', damaged: 'damage', lost: 'loss' };
    const labels: Record<string, string> = { dirty: 'Giặt bẩn nặng', damaged: 'Hư hỏng', lost: 'Mất' };
    for (const p of plans) {
      const i = p.item;
      // BR-06: phí quá hạn từng món tính tới lúc món đó được trả.
      const late = lateFee(r.end_at, now, i.late_day_fee_minor, r.grace_minutes);
      if (late.feeMinor > 0) addChargeRow(ctx, actor, id, 'late', `Quá hạn ${late.lateDays} ngày: ${i.asset_code}`, late.feeMinor, true, null, { itemId: i.id });
      if (p.fee > 0) {
        addChargeRow(ctx, actor, id, kinds[p.condition]!, `${labels[p.condition]}: ${i.asset_code}${p.note ? ` (${p.note})` : ''}`.slice(0, 255), p.fee, false, null, { itemId: i.id, confirmed: true });
      }
      ctx.db.run(
        'UPDATE rental_items SET status = ?, returned_at = ?, return_condition = ?, return_note = ? WHERE id = ?',
        p.condition === 'lost' ? 'lost' : 'returned',
        now,
        p.condition,
        p.note,
        i.id,
      );
      // BR-12: trả sớm giải phóng lịch từ lúc trả; thời gian giặt do phiếu giặt tiếp quản (BR-18).
      releaseHold(ctx, 'rental', i.id, now, false);
      if (p.condition === 'lost') {
        ctx.db.run("UPDATE assets SET state = 'lost', updated_at = ? WHERE id = ?", now, i.asset_id);
      } else {
        careFromReturn(ctx, actor, i.asset_id, id, p.condition === 'damaged' ? 'repair' : 'laundry', i.buffer_ms, p.note);
      }
    }
    for (const m of input.missingAccessories) {
      if (m.feeMinor > 0) addChargeRow(ctx, actor, id, 'missing_accessory', `Thiếu phụ kiện: ${m.name}`.slice(0, 255), m.feeMinor, false, null, { confirmed: true });
    }
    addInspection(
      ctx,
      actor,
      id,
      'return',
      plans.map((p) => ({ itemId: p.item.id, assetCode: p.item.asset_code, typeName: p.item.type_name, size: p.item.size, condition: p.condition, feeMinor: p.fee, note: p.note })),
      input,
      input.customerConfirmed,
    );
    const left = liveItems(ctx, id, 'out').length;
    if (left === 0) ctx.db.run("UPDATE rentals SET status = 'returned', actual_end_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    const codes = plans.map((p) => p.item.asset_code).join(', ');
    event(ctx, actor, id, 'return', left ? `Nhận lại một phần: ${codes} (còn ${left} món ở chỗ khách)` : `Nhận lại đủ món: ${codes}`, {
      items: plans.map((p) => ({ code: p.item.asset_code, condition: p.condition, fee: p.fee })),
      missingAccessories: input.missingAccessories,
    });
    ctx.audit(actor, 'rental.return', 'rental', id, { items: plans.length, left, compensation });
    ctx.outbox('rental', id, left ? 'rental.partially_returned' : 'rental.returned', { rentalId: id });
    return { ok: true };
  });
  return getRental(ctx, actor, id);
}

// ---------------- phụ phí
/** Thêm phụ phí / điều chỉnh. Đơn đã đóng chỉ nhận dòng điều chỉnh có lý do, mở lại để quyết toán (BR-17). */
export function addCharge(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof ChargeInput>, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active', 'returned', 'closed');
    let approver: string | null = null;
    if (input.amountMinor < 0 && input.kind !== 'adjust') throw badRequest('Chỉ dòng điều chỉnh mới được âm');
    if (input.kind === 'adjust' && !input.reason?.trim()) throw badRequest('Cần nhập lý do điều chỉnh');
    if (input.amountMinor < 0) approver = permOrApproval(ctx, actor, 'rentals.discount', approval, 'Giảm trừ cần quản lý duyệt');
    if (r.status === 'closed') {
      if (input.kind !== 'adjust') throw conflict('CLOSED', 'Đơn đã quyết toán: chỉ thêm chứng từ điều chỉnh');
      approver = permOrApproval(ctx, actor, 'rentals.adjust', approval, 'Điều chỉnh đơn đã quyết toán cần quản lý duyệt') ?? approver;
      ctx.db.run("UPDATE rentals SET status = 'returned', closed_at = NULL, updated_at = ? WHERE id = ?", ctx.now(), id);
      event(ctx, actor, id, 'reopen', `Mở lại đơn để điều chỉnh: ${input.reason}`);
    }
    const m = moneyOf(ctx, r);
    if (m.totalMinor + input.amountMinor < 0) throw badRequest('Tổng tiền đơn không được âm');
    const cid = addChargeRow(ctx, actor, id, input.kind, input.description, input.amountMinor, false, input.reason ?? null);
    event(ctx, actor, id, 'charge', `${input.description}: ${input.amountMinor}`, { chargeId: cid, reason: input.reason ?? null });
    ctx.audit(actor, 'rental.charge', 'rental', id, { ...input, chargeId: cid }, approver);
  });
  return getRental(ctx, actor, id);
}

export function voidCharge(ctx: AppContext, actor: Actor, id: string, chargeId: string, reason: string, approval: Approval) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active', 'returned');
    const ch = ctx.db.get<Row>('SELECT * FROM rental_charges WHERE id = ? AND rental_id = ?', chargeId, id);
    if (!ch) throw notFound('Phụ phí');
    if (ch.voided_at) throw conflict('ALREADY_VOIDED', 'Phụ phí đã hủy');
    const approver = permOrApproval(ctx, actor, 'rentals.discount', approval, 'Hủy phụ phí cần quản lý duyệt');
    const m = moneyOf(ctx, r);
    if (m.totalMinor - ch.amount_minor < 0) throw badRequest('Tổng tiền đơn không được âm');
    ctx.db.run('UPDATE rental_charges SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?', ctx.now(), actor.userId, reason, chargeId);
    event(ctx, actor, id, 'charge_void', `Hủy phụ phí ${ch.description}: ${reason}`, { chargeId });
    ctx.audit(actor, 'rental.charge_void', 'rental', id, { chargeId, amount: ch.amount_minor, reason }, approver);
  });
  return getRental(ctx, actor, id);
}

// ---------------- cọc giấy tờ
export function addCollateral(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof CollateralInput>) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active');
    const cid = uuidv7();
    ctx.db.run('INSERT INTO rental_collaterals(id, rental_id, kind, description, received_at, received_by) VALUES (?,?,?,?,?,?)', cid, id, input.kind, input.description, ctx.now(), actor.userId);
    event(ctx, actor, id, 'collateral', `Nhận giữ: ${input.description}`, { collateralId: cid });
    ctx.audit(actor, 'rental.collateral_in', 'rental', id, input);
  });
  return getRental(ctx, actor, id);
}

export function returnCollateral(ctx: AppContext, actor: Actor, id: string, collateralId: string) {
  ctx.db.tx(() => {
    const r = loadRow(ctx, actor, id);
    if (r.status === 'active') throw conflict('BAD_STATUS', 'Khách chưa trả đủ món, chưa trả giấy tờ giữ');
    const x = ctx.db.get<Row>('SELECT * FROM rental_collaterals WHERE id = ? AND rental_id = ?', collateralId, id);
    if (!x) throw notFound('Giấy tờ giữ');
    if (x.returned_at) throw conflict('ALREADY_RETURNED', 'Giấy tờ đã trả');
    ctx.db.run('UPDATE rental_collaterals SET returned_at = ?, returned_by = ? WHERE id = ?', ctx.now(), actor.userId, collateralId);
    event(ctx, actor, id, 'collateral', `Trả lại khách: ${x.description}`, { collateralId });
    ctx.audit(actor, 'rental.collateral_out', 'rental', id, { collateralId });
  });
  return getRental(ctx, actor, id);
}

// ---------------- thu chi
export function addPayment(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof RentalPaymentInput>) {
  idem(ctx, 'rental.payment', input.idempotencyKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'reserved', 'active', 'returned');
    requirePerm(actor, input.kind === 'deposit' || input.kind === 'payment' ? 'payments.collect' : 'payments.refund');
    const shift = requireOpenShift(ctx);
    const m = moneyOf(ctx, r);
    if (input.kind === 'deposit_refund') {
      if (r.status === 'active') throw conflict('BAD_STATUS', 'Khách chưa trả đủ món, chưa hoàn cọc được');
      if (input.amountMinor > m.depositHeldMinor) throw badRequest(`Số hoàn lớn hơn tiền cọc đang giữ (${m.depositHeldMinor})`);
    }
    if (input.kind === 'payment' && input.amountMinor > Math.max(0, m.balanceMinor)) throw badRequest(`Số thu lớn hơn số còn phải thu (${Math.max(0, m.balanceMinor)})`);
    if (input.kind === 'refund' && input.amountMinor > Math.max(0, -m.balanceMinor)) throw badRequest(`Số hoàn lớn hơn số khách trả thừa (${Math.max(0, -m.balanceMinor)})`);
    const pid = addPaymentRow(ctx, actor, id, input.kind, input.method, input.amountMinor, shift.id, input.note ?? null, input.idempotencyKey);
    event(ctx, actor, id, 'payment', `${input.kind}: ${input.amountMinor}`, { paymentId: pid, method: input.method });
    ctx.audit(actor, 'rental.payment', 'rental', id, { kind: input.kind, method: input.method, amount: input.amountMinor });
    ctx.outbox('rental', id, 'rental.payment', { rentalId: id, paymentId: pid });
    return { paymentId: pid };
  });
  return getRental(ctx, actor, id);
}

/**
 * BR-13/BR-14: quyết toán — cấn trừ cọc vào số còn nợ, hoàn phần cọc thừa, thu phần còn thiếu (hoặc ghi công nợ),
 * hoàn tiền khách trả thừa. Giấy tờ giữ phải trả hết. Xong thì đóng đơn.
 */
export function settleRental(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof SettleInput>) {
  idem(ctx, 'rental.settle', input.idempotencyKey, () => {
    const r = loadRow(ctx, actor, id);
    requireStatus(r, 'returned');
    if (ctx.db.get('SELECT 1 FROM rental_collaterals WHERE rental_id = ? AND returned_at IS NULL', id)) throw conflict('COLLATERAL_HELD', 'Còn giấy tờ giữ của khách chưa trả');
    let m = moneyOf(ctx, r);
    const key = input.idempotencyKey;
    let shiftId: string | null = null;
    const shift = () => (shiftId ??= requireOpenShift(ctx).id);
    let n = 0;
    const k = () => `${key}:${++n}`;
    const apply = Math.min(m.depositHeldMinor, Math.max(0, m.balanceMinor));
    if (apply > 0) addPaymentRow(ctx, actor, id, 'deposit_apply', 'internal', apply, null, 'Cấn trừ cọc', k());
    m = moneyOf(ctx, r);
    if (m.depositHeldMinor > 0) {
      requirePerm(actor, 'payments.refund');
      addPaymentRow(ctx, actor, id, 'deposit_refund', input.refundMethod, m.depositHeldMinor, shift(), 'Hoàn cọc', k());
    }
    if (m.balanceMinor > 0) {
      if (input.collectMethod === 'debt') {
        requirePerm(actor, 'debt.sell');
        addPaymentRow(ctx, actor, id, 'to_debt', 'internal', m.balanceMinor, null, 'Ghi công nợ', k());
        addLedger(ctx, actor, r.customer_id, 'rental_debt', 'rental', id, m.balanceMinor, null, `Đơn thuê ${r.code}`);
      } else {
        requirePerm(actor, 'payments.collect');
        addPaymentRow(ctx, actor, id, 'payment', input.collectMethod, m.balanceMinor, shift(), 'Thu tiền thuê', k());
      }
    } else if (m.balanceMinor < 0) {
      requirePerm(actor, 'payments.refund');
      addPaymentRow(ctx, actor, id, 'refund', input.refundMethod, -m.balanceMinor, shift(), 'Hoàn tiền thừa', k());
    }
    const fin = moneyOf(ctx, r);
    if (fin.balanceMinor !== 0 || fin.depositHeldMinor !== 0) throw new AppError(500, 'SETTLE_MISMATCH', 'Quyết toán không cân');
    ctx.db.run("UPDATE rentals SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?", ctx.now(), ctx.now(), id);
    event(ctx, actor, id, 'settle', 'Quyết toán, đóng đơn', { totalMinor: fin.totalMinor });
    ctx.audit(actor, 'rental.settle', 'rental', id, { totalMinor: fin.totalMinor, collectMethod: input.collectMethod, refundMethod: input.refundMethod });
    ctx.outbox('rental', id, 'rental.closed', { rentalId: id });
    return { ok: true };
  });
  return getRental(ctx, actor, id);
}

export function assertCanRead(actor: Actor): void {
  if (!actor.permissions.has('rentals.read')) throw forbidden();
}
