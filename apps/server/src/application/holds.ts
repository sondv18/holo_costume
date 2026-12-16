// SPDX-License-Identifier: GPL-3.0-or-later
// LỊCH TÀI SẢN — lõi dùng chung cho nhóm cho thuê (trang phục, thiết bị, sách...).
// Ở HOLO Costume mỗi MÓN của đơn (rental_items) giữ lịch riêng: source_type 'rental', source_id = id món.
// Mọi khoảng giữ tài sản nằm trong bảng asset_holds. Khoảng chiếm thực tế:
//   [start_at, MAX(end_at, now nếu open_ended) + buffer_ms)
// open_ended = tài sản đang ở chỗ khách (đã bàn giao, chưa nhận lại): trả trễ thì tiếp tục chiếm lịch.
// BR-02: kiểm tra trùng và ghi giữ chỗ phải nằm trong cùng một transaction ghi (BEGIN IMMEDIATE của Db.tx),
// nên hai yêu cầu song song không thể cùng giữ một khoảng.
import type { Row } from '../db/database.ts';
import type { AppContext } from '../core/context.ts';
import { conflict } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';

export type HoldSource = 'rental' | 'care';

export interface HoldConflict {
  holdId: string;
  sourceType: HoldSource;
  sourceId: string;
  startAt: number;
  endAt: number;
  label: string;
}

/** Thời gian giặt / chuẩn bị mặc định của mẫu (giờ → ms). */
export function cleaningMs(hours: number): number {
  return Math.max(0, hours) * 3_600_000;
}

/** Danh sách khoảng giữ đang hiệu lực của tài sản giao với [startAt, endAt + buffer). */
export function findConflicts(
  ctx: AppContext,
  assetId: string,
  startAt: number,
  endAt: number,
  opts: { bufferMs?: number; exclude?: { sourceType: HoldSource; sourceId: string } } = {},
): HoldConflict[] {
  const now = ctx.now();
  const buffer = opts.bufferMs ?? 0;
  const rows = ctx.db.all<Row>(
    `SELECT h.*,
       CASE h.source_type
         WHEN 'rental' THEN (SELECT r.code || ' · ' || c.name FROM rental_items i JOIN rentals r ON r.id = i.rental_id JOIN customers c ON c.id = r.customer_id WHERE i.id = h.source_id)
         WHEN 'care' THEN (SELECT m.code || ' · ' || m.title FROM care_orders m WHERE m.id = h.source_id)
       END AS label
     FROM asset_holds h
     WHERE h.asset_id = ? AND h.status = 'active'
       AND h.start_at < ?
       AND (CASE WHEN h.open_ended = 1 AND ? > h.end_at THEN ? ELSE h.end_at END) + h.buffer_ms > ?`,
    assetId,
    endAt + buffer,
    now,
    now,
    startAt,
  );
  return rows
    .filter((r) => !(opts.exclude && r.source_type === opts.exclude.sourceType && r.source_id === opts.exclude.sourceId))
    .map((r) => ({
      holdId: r.id,
      sourceType: r.source_type,
      sourceId: r.source_id,
      startAt: r.start_at,
      endAt: r.open_ended && now > r.end_at ? now : r.end_at,
      label: r.label ?? 'Thời gian giặt, chuẩn bị',
    }));
}

export function assertFree(ctx: AppContext, assetId: string, startAt: number, endAt: number, buffer: number, exclude?: { sourceType: HoldSource; sourceId: string }): void {
  const c = findConflicts(ctx, assetId, startAt, endAt, { bufferMs: buffer, exclude });
  if (c.length) {
    const code = ctx.db.get<Row>('SELECT code FROM assets WHERE id = ?', assetId)?.code ?? '';
    throw conflict('SCHEDULE_CONFLICT', `Hiện vật ${code} đã có lịch trùng: ${c.map((x) => x.label).join(', ')}`, { assetId, conflicts: c });
  }
}

/** Giữ lịch tài sản (BR-02). Phải gọi trong transaction. */
export function placeHold(ctx: AppContext, assetId: string, source: HoldSource, sourceId: string, startAt: number, endAt: number, bufferMs: number): string {
  if (!ctx.db.inTransaction) throw new Error('placeHold phải chạy trong transaction');
  assertFree(ctx, assetId, startAt, endAt, bufferMs);
  const id = uuidv7();
  ctx.db.run(
    "INSERT INTO asset_holds(id, store_id, asset_id, source_type, source_id, start_at, end_at, buffer_ms, open_ended, status, created_at) VALUES (?,?,?,?,?,?,?,?,0,'active',?)",
    id,
    ctx.storeId(),
    assetId,
    source,
    sourceId,
    startAt,
    endAt,
    bufferMs,
    ctx.now(),
  );
  return id;
}

/** Đổi khoảng giữ của một nguồn (gia hạn, đổi giờ, BR-10). Kiểm tra trùng, bỏ qua chính nó. */
export function moveHold(ctx: AppContext, source: HoldSource, sourceId: string, assetId: string, startAt: number, endAt: number): void {
  if (!ctx.db.inTransaction) throw new Error('moveHold phải chạy trong transaction');
  const h = activeHold(ctx, source, sourceId);
  const buffer = h?.buffer_ms ?? 0;
  assertFree(ctx, assetId, startAt, endAt, buffer, { sourceType: source, sourceId });
  if (h && h.asset_id === assetId) {
    ctx.db.run('UPDATE asset_holds SET start_at = ?, end_at = ? WHERE id = ?', startAt, endAt, h.id);
  } else {
    if (h) releaseHold(ctx, source, sourceId);
    const id = uuidv7();
    ctx.db.run(
      "INSERT INTO asset_holds(id, store_id, asset_id, source_type, source_id, start_at, end_at, buffer_ms, open_ended, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,'active',?)",
      id,
      ctx.storeId(),
      assetId,
      source,
      sourceId,
      startAt,
      endAt,
      buffer,
      h?.open_ended ?? 0,
      ctx.now(),
    );
  }
}

export function activeHold(ctx: AppContext, source: HoldSource, sourceId: string): Row | undefined {
  return ctx.db.get<Row>("SELECT * FROM asset_holds WHERE source_type = ? AND source_id = ? AND status = 'active'", source, sourceId);
}

/** Đánh dấu tài sản đang ở chỗ khách: trả trễ vẫn chiếm lịch tới khi nhận lại. */
export function setOpenEnded(ctx: AppContext, source: HoldSource, sourceId: string, openEnded: boolean): void {
  ctx.db.run("UPDATE asset_holds SET open_ended = ? WHERE source_type = ? AND source_id = ? AND status = 'active'", openEnded ? 1 : 0, source, sourceId);
}

/**
 * Kết thúc giữ lịch tại thời điểm `at` (trả sớm giải phóng lịch, BR-12); không truyền at = hủy giữ.
 * keepBuffer = false khi phiếu giặt / sửa tiếp quản thời gian sau khi trả (BR-18).
 */
export function releaseHold(ctx: AppContext, source: HoldSource, sourceId: string, at?: number, keepBuffer = true): void {
  const h = activeHold(ctx, source, sourceId);
  if (!h) return;
  if (at !== undefined && at > h.start_at) {
    // Giữ lại lịch sử khoảng đã dùng thật, cộng thời gian chuẩn bị.
    ctx.db.run("UPDATE asset_holds SET end_at = ?, open_ended = 0, status = 'released', released_at = ? WHERE id = ?", at, ctx.now(), h.id);
    // Thời gian chuẩn bị sau khi trả vẫn khóa hiện vật: tạo khoảng đệm riêng không còn tác dụng sau khi hết hạn.
    if (keepBuffer && h.buffer_ms > 0) {
      ctx.db.run(
        "INSERT INTO asset_holds(id, store_id, asset_id, source_type, source_id, start_at, end_at, buffer_ms, open_ended, status, created_at) VALUES (?,?,?,?,?,?,?,0,0,'active',?)",
        uuidv7(),
        ctx.storeId(),
        h.asset_id,
        source,
        sourceId + ':buffer',
        at,
        at + h.buffer_ms,
        ctx.now(),
      );
    }
  } else {
    ctx.db.run("UPDATE asset_holds SET open_ended = 0, status = 'released', released_at = ? WHERE id = ?", ctx.now(), h.id);
  }
}

/** Lịch các hiện vật trong khoảng [from, to) để vẽ bảng lịch. */
export function calendar(ctx: AppContext, from: number, to: number, opts: { branchId?: string | null; typeId?: string | null; kind?: string | null; size?: string | null }) {
  const now = ctx.now();
  const where = ['a.store_id = ?', "a.state NOT IN ('retired','sold','lost')"];
  const params: any[] = [ctx.storeId()];
  if (opts.branchId) {
    where.push('a.branch_id = ?');
    params.push(opts.branchId);
  }
  if (opts.typeId) {
    where.push('a.type_id = ?');
    params.push(opts.typeId);
  }
  if (opts.kind) {
    where.push('t.kind = ?');
    params.push(opts.kind);
  }
  if (opts.size) {
    where.push('a.size = ? COLLATE NOCASE');
    params.push(opts.size);
  }
  const assets = ctx.db.all<Row>(
    `SELECT a.id, a.code, a.size, a.color, a.state, a.branch_id, t.name AS type_name, t.kind FROM assets a JOIN asset_types t ON t.id = a.type_id
     WHERE ${where.join(' AND ')} ORDER BY t.kind, t.name, a.size, a.code LIMIT 500`,
    ...params,
  );
  const ids = assets.map((a) => a.id as string);
  const holds = ids.length
    ? ctx.db.all<Row>(
        `SELECT h.*, r.id AS rental_id, r.code AS rental_code, r.status AS rental_status, c.name AS customer_name, i.status AS item_status,
           m.code AS care_code, m.title AS care_title, m.status AS care_status
         FROM asset_holds h
         LEFT JOIN rental_items i ON h.source_type = 'rental' AND i.id = h.source_id
         LEFT JOIN rentals r ON r.id = i.rental_id
         LEFT JOIN customers c ON c.id = r.customer_id
         LEFT JOIN care_orders m ON h.source_type = 'care' AND m.id = h.source_id
         WHERE h.asset_id IN (${ids.map(() => '?').join(',')})
           AND (h.status = 'active' OR (h.status = 'released' AND h.source_type = 'rental' AND i.handed_at IS NOT NULL))
           AND h.start_at < ? AND (CASE WHEN h.open_ended = 1 AND ? > h.end_at THEN ? ELSE h.end_at END) + h.buffer_ms > ?
         ORDER BY h.start_at`,
        ...ids,
        to,
        now,
        now,
        from,
      )
    : [];
  return {
    from,
    to,
    now,
    assets: assets.map((a) => ({ id: a.id, code: a.code, size: a.size, color: a.color, state: a.state, branchId: a.branch_id, typeName: a.type_name, kind: a.kind })),
    holds: holds
      .filter((h) => !String(h.source_id).endsWith(':buffer'))
      .map((h) => ({
        id: h.id,
        assetId: h.asset_id,
        sourceType: h.source_type as HoldSource,
        /** Đơn thuê (để mở chi tiết) hoặc phiếu giặt / sửa. */
        sourceId: h.source_type === 'rental' ? h.rental_id : h.source_id,
        startAt: h.start_at,
        endAt: h.end_at,
        effectiveEndAt: h.open_ended && now > h.end_at ? now : h.end_at,
        bufferMs: h.buffer_ms,
        overdue: !!h.open_ended && now > h.end_at,
        status: h.source_type === 'rental' ? h.rental_status : h.care_status,
        label: h.source_type === 'rental' ? `${h.rental_code} · ${h.customer_name}` : `${h.care_code} · ${h.care_title}`,
      })),
  };
}

/** Kiểm tra định kỳ: trạng thái hiện vật khớp với món đang ở chỗ khách. */
export function reconcileAssets(ctx: AppContext): { assetId: string; problem: string }[] {
  const out: { assetId: string; problem: string }[] = [];
  for (const r of ctx.db.all<Row>(
    `SELECT a.id, a.state, (SELECT COUNT(*) FROM rental_items i WHERE i.asset_id = a.id AND i.status = 'out') AS open_items
     FROM assets a`,
  )) {
    if (r.state === 'on_rent' && r.open_items !== 1) out.push({ assetId: r.id, problem: 'on_rent_without_rental' });
    if (r.state !== 'on_rent' && r.open_items > 0) out.push({ assetId: r.id, problem: 'rental_open_but_not_on_rent' });
  }
  return out;
}
