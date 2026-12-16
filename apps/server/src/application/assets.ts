// SPDX-License-Identifier: GPL-3.0-or-later
// Chi nhánh, mẫu trang phục (bảng giá), từng hiện vật (tài sản), bộ trang phục, bán thanh lý.
import {
  normalizeCode,
  normalizeSearch,
  rentalPrice,
  type AssetBulkInput,
  type AssetInput,
  type AssetSaleInput,
  type AssetStateInput,
  type AssetTypeInput,
  type BranchInput,
  type OutfitSetInput,
} from '@costume/shared';
import type { z } from 'zod';
import type { Row } from '../db/database.ts';
import { canSeeBranch, requireBranch, type Actor, type AppContext } from '../core/context.ts';
import { badRequest, conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { cleaningMs, findConflicts } from './holds.ts';
import { requireOpenShift } from './shifts.ts';

// ---------------- Chi nhánh
export function listBranches(ctx: AppContext) {
  return ctx.db
    .all<Row>('SELECT * FROM branches WHERE store_id = ? ORDER BY code', ctx.storeId())
    .map((r) => ({ id: r.id as string, code: r.code as string, name: r.name as string, address: r.address as string | null, phone: r.phone as string | null, active: !!r.active }));
}

export function saveBranch(ctx: AppContext, actor: Actor, id: string | null, input: z.infer<typeof BranchInput>): string {
  return ctx.db.tx(() => {
    if (!id) {
      id = uuidv7();
      const code = `CN${String(ctx.db.get<Row>('SELECT COUNT(*) AS n FROM branches WHERE store_id = ?', ctx.storeId())!.n + 1).padStart(2, '0')}`;
      ctx.db.run('INSERT INTO branches(id, store_id, code, name, address, phone, active, created_at) VALUES (?,?,?,?,?,?,?,?)', id, ctx.storeId(), code, input.name, input.address ?? null, input.phone ?? null, input.active, ctx.now());
    } else {
      const r = ctx.db.run('UPDATE branches SET name = ?, address = ?, phone = ?, active = ? WHERE id = ? AND store_id = ?', input.name, input.address ?? null, input.phone ?? null, input.active, id, ctx.storeId());
      if (!r.changes) throw notFound('Chi nhánh');
    }
    ctx.audit(actor, 'branch.save', 'branch', id, input);
    return id;
  });
}

// ---------------- Mẫu trang phục
function typeDto(r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    name: r.name as string,
    kind: r.kind as string,
    description: r.description as string | null,
    rateHourMinor: r.rate_hour_minor as number | null,
    rateDayMinor: r.rate_day_minor as number,
    rateWeekMinor: r.rate_week_minor as number | null,
    depositMinor: r.deposit_minor as number,
    lateDayFeeMinor: r.late_day_fee_minor as number | null,
    cleaningHours: r.cleaning_hours as number,
    cleaningFeeMinor: r.cleaning_fee_minor as number,
    replacementMinor: r.replacement_minor as number,
    accessories: JSON.parse(r.accessories_json) as { name: string; feeMinor: number }[],
    active: !!r.active,
    assetCount: (r.asset_count ?? 0) as number,
    readyCount: (r.ready_count ?? 0) as number,
    sizes: r.sizes ? (String(r.sizes).split(',') as string[]) : [],
  };
}
export type AssetTypeDto = ReturnType<typeof typeDto>;

const TYPE_SELECT = `SELECT t.*,
   (SELECT COUNT(*) FROM assets a WHERE a.type_id = t.id AND a.state NOT IN ('retired','sold','lost')) AS asset_count,
   (SELECT COUNT(*) FROM assets a WHERE a.type_id = t.id AND a.state = 'ready') AS ready_count,
   (SELECT GROUP_CONCAT(DISTINCT a.size) FROM assets a WHERE a.type_id = t.id AND a.state NOT IN ('retired','sold','lost')) AS sizes
 FROM asset_types t`;

export function listTypes(ctx: AppContext) {
  return ctx.db.all<Row>(`${TYPE_SELECT} WHERE t.store_id = ? ORDER BY t.active DESC, t.kind, t.name`, ctx.storeId()).map(typeDto);
}

export function getType(ctx: AppContext, id: string): AssetTypeDto {
  const r = ctx.db.get<Row>(`${TYPE_SELECT} WHERE t.id = ? AND t.store_id = ?`, id, ctx.storeId());
  if (!r) throw notFound('Mẫu trang phục');
  return typeDto(r);
}

export function saveType(ctx: AppContext, actor: Actor, id: string | null, input: AssetTypeInput): string {
  const now = ctx.now();
  const vals = [
    input.name,
    input.kind,
    input.description ?? null,
    input.rateHourMinor,
    input.rateDayMinor,
    input.rateWeekMinor,
    input.depositMinor,
    input.lateDayFeeMinor,
    input.cleaningHours,
    input.cleaningFeeMinor,
    input.replacementMinor,
    JSON.stringify(input.accessories),
    input.active,
  ];
  return ctx.db.tx(() => {
    let code = input.code?.trim().toUpperCase() || null;
    if (code && ctx.db.get('SELECT 1 FROM asset_types WHERE store_id = ? AND code = ? AND id <> ?', ctx.storeId(), code, id ?? '')) throw conflict('DUPLICATE_CODE', `Mã mẫu ${code} đã tồn tại`);
    if (!id) {
      id = uuidv7();
      code ??= `M${String(ctx.nextCounter('MAU')).padStart(3, '0')}`;
      ctx.db.run(
        `INSERT INTO asset_types(id, store_id, code, name, kind, description, rate_hour_minor, rate_day_minor, rate_week_minor, deposit_minor, late_day_fee_minor,
           cleaning_hours, cleaning_fee_minor, replacement_minor, accessories_json, active, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id,
        ctx.storeId(),
        code,
        ...vals,
        now,
        now,
      );
    } else {
      const cur = ctx.db.get<Row>('SELECT code FROM asset_types WHERE id = ? AND store_id = ?', id, ctx.storeId());
      if (!cur) throw notFound('Mẫu trang phục');
      ctx.db.run(
        `UPDATE asset_types SET code = ?, name = ?, kind = ?, description = ?, rate_hour_minor = ?, rate_day_minor = ?, rate_week_minor = ?, deposit_minor = ?, late_day_fee_minor = ?,
           cleaning_hours = ?, cleaning_fee_minor = ?, replacement_minor = ?, accessories_json = ?, active = ?, updated_at = ?
         WHERE id = ? AND store_id = ?`,
        code ?? cur.code,
        ...vals,
        now,
        id,
        ctx.storeId(),
      );
    }
    // Đổi bảng giá không ảnh hưởng đơn đã tạo: giá đã chốt vào từng món (BR-04).
    ctx.audit(actor, 'asset_type.save', 'asset_type', id, { name: input.name, rateDayMinor: input.rateDayMinor });
    return id;
  });
}

// ---------------- Bộ trang phục (BR-05)
function setDto(ctx: AppContext, r: Row) {
  const typeIds = JSON.parse(r.type_ids_json) as string[];
  const names = new Map(
    ctx.db.all<Row>(`SELECT id, name, code FROM asset_types WHERE id IN (${typeIds.map(() => '?').join(',') || "''"})`, ...typeIds).map((t) => [t.id as string, `${t.code} · ${t.name}`]),
  );
  return {
    id: r.id as string,
    code: r.code as string,
    name: r.name as string,
    typeIds,
    typeNames: typeIds.map((t) => names.get(t) ?? '?'),
    note: r.note as string | null,
    active: !!r.active,
  };
}

export function listSets(ctx: AppContext) {
  return ctx.db.all<Row>('SELECT * FROM outfit_sets WHERE store_id = ? ORDER BY active DESC, name', ctx.storeId()).map((r) => setDto(ctx, r));
}

export function saveSet(ctx: AppContext, actor: Actor, id: string | null, input: z.infer<typeof OutfitSetInput>): string {
  for (const t of input.typeIds) getType(ctx, t);
  const now = ctx.now();
  return ctx.db.tx(() => {
    if (!id) {
      id = uuidv7();
      ctx.db.run(
        'INSERT INTO outfit_sets(id, store_id, code, name, type_ids_json, note, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        id,
        ctx.storeId(),
        `BO${String(ctx.nextCounter('BO')).padStart(3, '0')}`,
        input.name,
        JSON.stringify(input.typeIds),
        input.note ?? null,
        input.active,
        now,
        now,
      );
    } else {
      const r = ctx.db.run('UPDATE outfit_sets SET name = ?, type_ids_json = ?, note = ?, active = ?, updated_at = ? WHERE id = ? AND store_id = ?', input.name, JSON.stringify(input.typeIds), input.note ?? null, input.active, now, id, ctx.storeId());
      if (!r.changes) throw notFound('Bộ trang phục');
    }
    ctx.audit(actor, 'outfit_set.save', 'outfit_set', id, input);
    return id;
  });
}

// ---------------- Hiện vật
const ASSET_SELECT = `SELECT a.*, t.name AS type_name, t.code AS type_code, t.kind, b.name AS branch_name,
   (SELECT MIN(h.start_at) FROM asset_holds h WHERE h.asset_id = a.id AND h.status = 'active' AND h.source_type = 'rental' AND h.start_at > ?) AS next_booking_at
 FROM assets a JOIN asset_types t ON t.id = a.type_id JOIN branches b ON b.id = a.branch_id`;

function assetDto(r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    typeId: r.type_id as string,
    typeCode: r.type_code as string,
    typeName: r.type_name as string,
    kind: r.kind as string,
    size: r.size as string,
    color: r.color as string | null,
    condition: r.condition as 'new' | 'good' | 'fair' | 'worn',
    branchId: r.branch_id as string,
    branchName: r.branch_name as string,
    state: r.state as 'ready' | 'on_rent' | 'cleaning' | 'repair' | 'retired' | 'sold' | 'lost',
    purchaseCostMinor: r.purchase_cost_minor as number | null,
    rentCount: r.rent_count as number,
    nextBookingAt: r.next_booking_at as number | null,
    note: r.note as string | null,
  };
}
export type AssetDto = ReturnType<typeof assetDto>;

export function listAssets(ctx: AppContext, actor: Actor, f: { q?: string; branchId?: string; typeId?: string; state?: string; kind?: string; size?: string }) {
  const where = ['a.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  const branch = actor.branchId ?? f.branchId;
  if (branch) {
    where.push('a.branch_id = ?');
    params.push(branch);
  }
  if (f.typeId) {
    where.push('a.type_id = ?');
    params.push(f.typeId);
  }
  if (f.state) {
    const st = f.state.split(',').filter(Boolean);
    where.push(`a.state IN (${st.map(() => '?').join(',')})`);
    params.push(...st);
  }
  if (f.kind) {
    where.push('t.kind = ?');
    params.push(f.kind);
  }
  if (f.size) {
    where.push('a.size = ? COLLATE NOCASE');
    params.push(f.size);
  }
  if (f.q?.trim()) {
    where.push('(a.search_text LIKE ? OR a.code_normalized LIKE ?)');
    params.push(`%${normalizeSearch(f.q)}%`, `%${normalizeCode(f.q)}%`);
  }
  return ctx.db
    .all<Row>(`${ASSET_SELECT} WHERE ${where.join(' AND ')} ORDER BY a.state IN ('retired','sold','lost'), t.kind, t.name, a.size, a.code LIMIT 2000`, ctx.now(), ...params)
    .map(assetDto);
}

export function getAsset(ctx: AppContext, actor: Actor | null, id: string) {
  const r = ctx.db.get<Row>(`${ASSET_SELECT} WHERE a.id = ? AND a.store_id = ?`, ctx.now(), id, ctx.storeId());
  if (!r) throw notFound('Hiện vật');
  if (actor) requireBranch(actor, r.branch_id);
  const sale = ctx.db.get<Row>('SELECT doc_no, price_minor, buyer, reason, created_at FROM asset_sales WHERE asset_id = ?', id);
  return {
    ...assetDto(r),
    sale: sale ? { docNo: sale.doc_no as string, priceMinor: sale.price_minor as number, buyer: sale.buyer as string | null, reason: sale.reason as string, at: sale.created_at as number } : null,
  };
}

/** Tìm hiện vật theo mã (quét QR / mã vạch trên nhãn). */
export function findAssetByCode(ctx: AppContext, actor: Actor, code: string) {
  const r = ctx.db.get<Row>(`${ASSET_SELECT} WHERE a.store_id = ? AND a.code_normalized = ?`, ctx.now(), ctx.storeId(), normalizeCode(code));
  if (!r || !canSeeBranch(actor, r.branch_id)) throw notFound('Hiện vật');
  return assetDto(r);
}

function nextAssetCode(ctx: AppContext, typeCode: string, size: string): string {
  // Mã gợi nhớ: <mã mẫu>-<size>-<số thứ tự> (BR-01), ví dụ M001-M-03
  const sz = normalizeCode(size).replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'F';
  for (;;) {
    const code = `${typeCode}-${sz}-${String(ctx.nextCounter(`HV:${typeCode}:${sz}`)).padStart(2, '0')}`;
    if (!ctx.db.get('SELECT 1 FROM assets WHERE store_id = ? AND code_normalized = ?', ctx.storeId(), normalizeCode(code))) return code;
  }
}

export function saveAsset(ctx: AppContext, actor: Actor, id: string | null, input: AssetInput): string {
  requireBranch(actor, input.branchId);
  const t = getType(ctx, input.typeId);
  if (!ctx.db.get('SELECT 1 FROM branches WHERE id = ? AND store_id = ?', input.branchId, ctx.storeId())) throw notFound('Chi nhánh');
  const now = ctx.now();
  return ctx.db.tx(() => {
    let code = input.code?.trim() || null;
    // BR-01: mã hiện vật duy nhất trong cửa hàng (so sánh không phân biệt hoa thường, bỏ khoảng trắng)
    if (code) {
      const dup = ctx.db.get<Row>('SELECT code FROM assets WHERE store_id = ? AND code_normalized = ? AND id <> ?', ctx.storeId(), normalizeCode(code), id ?? '');
      if (dup) throw conflict('DUPLICATE_CODE', `Mã hiện vật ${dup.code} đã tồn tại`);
    }
    const searchOf = (c: string) => normalizeSearch(`${c} ${t.code} ${t.name} ${input.size} ${input.color ?? ''}`);
    if (!id) {
      id = uuidv7();
      code ??= nextAssetCode(ctx, t.code, input.size);
      ctx.db.run(
        `INSERT INTO assets(id, store_id, branch_id, type_id, code, code_normalized, size, color, search_text, condition, state, purchase_cost_minor, note, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,'ready',?,?,?,?)`,
        id,
        ctx.storeId(),
        input.branchId,
        input.typeId,
        code,
        normalizeCode(code),
        input.size.trim(),
        input.color ?? null,
        searchOf(code),
        input.condition,
        input.purchaseCostMinor ?? null,
        input.note ?? null,
        now,
        now,
      );
      ctx.audit(actor, 'asset.create', 'asset', id, { code, size: input.size });
    } else {
      const cur = ctx.db.get<Row>('SELECT * FROM assets WHERE id = ? AND store_id = ?', id, ctx.storeId());
      if (!cur) throw notFound('Hiện vật');
      requireBranch(actor, cur.branch_id);
      if (cur.branch_id !== input.branchId && ctx.db.get("SELECT 1 FROM asset_holds WHERE asset_id = ? AND status = 'active' AND source_type = 'rental' AND end_at > ?", id, now)) {
        throw conflict('ASSET_BOOKED', 'Hiện vật còn đơn đặt sắp tới, chưa chuyển chi nhánh được');
      }
      if (cur.type_id !== input.typeId && cur.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Hiện vật đang cho thuê');
      code ??= cur.code as string;
      ctx.db.run(
        `UPDATE assets SET branch_id = ?, type_id = ?, code = ?, code_normalized = ?, size = ?, color = ?, search_text = ?, condition = ?, purchase_cost_minor = ?, note = ?, updated_at = ? WHERE id = ?`,
        input.branchId,
        input.typeId,
        code,
        normalizeCode(code),
        input.size.trim(),
        input.color ?? null,
        searchOf(code),
        input.condition,
        input.purchaseCostMinor ?? null,
        input.note ?? null,
        now,
        id,
      );
      ctx.audit(actor, 'asset.update', 'asset', id, { code, sizeBefore: cur.size, sizeAfter: input.size });
    }
    return id;
  });
}

/** Thêm nhanh nhiều hiện vật cùng mẫu (mỗi chiếc một mã, BR-01). */
export function bulkCreateAssets(ctx: AppContext, actor: Actor, input: z.infer<typeof AssetBulkInput>): string[] {
  const total = input.lines.reduce((a, l) => a + l.quantity, 0);
  if (total > 500) throw badRequest('Mỗi lần thêm tối đa 500 hiện vật');
  return ctx.db.tx(() => {
    const ids: string[] = [];
    for (const l of input.lines) {
      for (let i = 0; i < l.quantity; i++) {
        ids.push(saveAsset(ctx, actor, null, { typeId: input.typeId, branchId: input.branchId, size: l.size, color: l.color ?? null, condition: input.condition, purchaseCostMinor: input.purchaseCostMinor ?? null }));
      }
    }
    return ids;
  });
}

/** Ngừng cho thuê / cho thuê lại (có lý do). */
export function setAssetState(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof AssetStateInput>): void {
  ctx.db.tx(() => {
    const a = getAsset(ctx, actor, id);
    if (a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Hiện vật đang cho thuê');
    if (a.state === 'sold' || a.state === 'lost') throw conflict('ASSET_GONE', 'Hiện vật đã thanh lý hoặc đã mất');
    if (input.state === 'retired' && ctx.db.get("SELECT 1 FROM asset_holds WHERE asset_id = ? AND status = 'active' AND end_at > ? AND source_type = 'rental'", id, ctx.now())) {
      throw conflict('ASSET_BOOKED', 'Hiện vật còn lịch đặt, hãy đổi hiện vật khác cho đơn trước');
    }
    if (input.state === 'ready' && ctx.db.get("SELECT 1 FROM care_orders WHERE asset_id = ? AND status IN ('planned','in_progress')", id)) {
      throw conflict('CARE_OPEN', 'Hiện vật đang có phiếu giặt / sửa chưa xong');
    }
    ctx.db.run('UPDATE assets SET state = ?, updated_at = ? WHERE id = ?', input.state, ctx.now(), id);
    ctx.audit(actor, 'asset.state', 'asset', id, { from: a.state, to: input.state, reason: input.reason });
  });
}

/**
 * BR-23: bán thanh lý. Hiện vật không ở chỗ khách, không còn lịch đặt sắp tới; phiếu thu vào ca đang mở;
 * hiện vật chuyển "đã thanh lý" và không cho thuê nữa.
 */
export function sellAsset(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof AssetSaleInput>) {
  return ctx.db.tx(() => {
    const prev = ctx.db.get<Row>('SELECT result_json FROM idempotency_keys WHERE key = ? AND scope = ?', input.idempotencyKey, 'asset.sell');
    if (prev) return JSON.parse(prev.result_json) as { saleId: string; docNo: string };
    const a = getAsset(ctx, actor, id);
    if (a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Hiện vật đang cho thuê');
    if (a.state === 'sold' || a.state === 'lost') throw conflict('ASSET_GONE', 'Hiện vật đã thanh lý hoặc đã mất');
    if (ctx.db.get("SELECT 1 FROM asset_holds WHERE asset_id = ? AND status = 'active' AND source_type = 'rental' AND end_at > ?", id, ctx.now())) {
      throw conflict('ASSET_BOOKED', 'Hiện vật còn lịch đặt, hãy đổi hiện vật khác cho đơn trước');
    }
    if (ctx.db.get("SELECT 1 FROM care_orders WHERE asset_id = ? AND status IN ('planned','in_progress')", id)) throw conflict('CARE_OPEN', 'Hiện vật đang có phiếu giặt / sửa chưa xong');
    const shift = requireOpenShift(ctx);
    const saleId = uuidv7();
    const docNo = ctx.nextDocNo('TL');
    ctx.db.run(
      'INSERT INTO asset_sales(id, store_id, asset_id, doc_no, shift_id, method, price_minor, buyer, reason, created_by, created_at, idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      saleId,
      ctx.storeId(),
      id,
      docNo,
      shift.id,
      input.method,
      input.priceMinor,
      input.buyer ?? null,
      input.reason,
      actor.userId,
      ctx.now(),
      input.idempotencyKey,
    );
    ctx.db.run("UPDATE asset_holds SET status = 'released', released_at = ? WHERE asset_id = ? AND status = 'active'", ctx.now(), id);
    ctx.db.run("UPDATE assets SET state = 'sold', updated_at = ? WHERE id = ?", ctx.now(), id);
    ctx.touchTxnTime(ctx.now());
    ctx.audit(actor, 'asset.sell', 'asset', id, { docNo, priceMinor: input.priceMinor, method: input.method, reason: input.reason });
    const result = { saleId, docNo };
    ctx.db.run('INSERT INTO idempotency_keys(key, scope, result_json, created_at) VALUES (?,?,?,?)', input.idempotencyKey, 'asset.sell', JSON.stringify(result), ctx.now());
    return result;
  });
}

/** Hiện vật trống trong khoảng thời gian, kèm báo giá (BR-02, BR-03, BR-04). */
export function availability(ctx: AppContext, actor: Actor, f: { startAt: number; endAt: number; branchId?: string; typeId?: string; kind?: string; size?: string; q?: string }) {
  if (!(f.endAt > f.startAt)) throw badRequest('Thời gian trả phải sau thời gian nhận');
  const list = listAssets(ctx, actor, { branchId: f.branchId, typeId: f.typeId, kind: f.kind, size: f.size, q: f.q, state: 'ready,on_rent,cleaning,repair' });
  const types = new Map(listTypes(ctx).map((t) => [t.id, t]));
  return list
    .filter((a) => canSeeBranch(actor, a.branchId))
    .map((a) => {
      const t = types.get(a.typeId)!;
      const conflicts = findConflicts(ctx, a.id, f.startAt, f.endAt, { bufferMs: cleaningMs(t.cleaningHours) });
      const price = rentalPrice(f.endAt - f.startAt, t);
      return {
        asset: a,
        available: conflicts.length === 0 && t.active && a.state !== 'repair',
        conflicts,
        quote: { ...price, depositMinor: t.depositMinor },
      };
    })
    .sort((x, y) => Number(y.available) - Number(x.available));
}

export function getPhoto(ctx: AppContext, id: string): { mime: string; bytes: Uint8Array } {
  const r = ctx.db.get<Row>('SELECT mime, bytes FROM photos WHERE id = ? AND store_id = ?', id, ctx.storeId());
  if (!r) throw notFound('Ảnh');
  return { mime: r.mime, bytes: r.bytes };
}
