// SPDX-License-Identifier: GPL-3.0-or-later
// Phiếu GIẶT / SỬA: giữ lịch hiện vật như một đơn thuê (BR-18). Hiện vật nhận lại tự sinh phiếu giặt (hỏng → sửa);
// phiếu đang làm giữ lịch kiểu open_ended: quá giờ dự kiến mà chưa xong thì vẫn chiếm lịch tới khi hoàn tất.
import type { CareDoneInput, CareInput } from '@costume/shared';
import type { z } from 'zod';
import type { Row } from '../db/database.ts';
import { requireBranch, type Actor, type AppContext } from '../core/context.ts';
import { conflict, notFound } from '../core/errors.ts';
import { uuidv7 } from '../core/ids.ts';
import { getAsset } from './assets.ts';
import { moveHold, placeHold, releaseHold, setOpenEnded } from './holds.ts';

function dto(r: Row) {
  return {
    id: r.id as string,
    code: r.code as string,
    assetId: r.asset_id as string,
    assetCode: r.asset_code as string,
    size: r.size as string,
    typeName: r.type_name as string,
    branchId: r.branch_id as string,
    rentalId: r.rental_id as string | null,
    rentalCode: r.rental_code as string | null,
    kind: r.kind as string,
    title: r.title as string,
    status: r.status as 'planned' | 'in_progress' | 'done' | 'cancelled',
    startAt: r.start_at as number,
    endAt: r.end_at as number,
    startedAt: r.started_at as number | null,
    doneAt: r.done_at as number | null,
    vendor: r.vendor as string | null,
    estimatedCostMinor: r.estimated_cost_minor as number,
    costMinor: r.cost_minor as number,
    note: r.note as string | null,
    cancelReason: r.cancel_reason as string | null,
    createdAt: r.created_at as number,
  };
}
export type CareDto = ReturnType<typeof dto>;
const SELECT = `SELECT m.*, a.code AS asset_code, a.size, a.branch_id, t.name AS type_name, r.code AS rental_code FROM care_orders m
  JOIN assets a ON a.id = m.asset_id JOIN asset_types t ON t.id = a.type_id LEFT JOIN rentals r ON r.id = m.rental_id`;

export function listCare(ctx: AppContext, actor: Actor, f: { status?: string; assetId?: string; branchId?: string; kind?: string }) {
  const where = ['m.store_id = ?'];
  const params: any[] = [ctx.storeId()];
  const branch = actor.branchId ?? f.branchId;
  if (branch) {
    where.push('a.branch_id = ?');
    params.push(branch);
  }
  if (f.status) {
    const st = f.status.split(',');
    where.push(`m.status IN (${st.map(() => '?').join(',')})`);
    params.push(...st);
  }
  if (f.kind) {
    where.push('m.kind = ?');
    params.push(f.kind);
  }
  if (f.assetId) {
    where.push('m.asset_id = ?');
    params.push(f.assetId);
  }
  return ctx.db
    .all<Row>(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY CASE m.status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 ELSE 2 END, m.end_at, m.start_at DESC LIMIT 500`, ...params)
    .map(dto);
}

function load(ctx: AppContext, actor: Actor | null, id: string): Row {
  const r = ctx.db.get<Row>(`${SELECT} WHERE m.id = ? AND m.store_id = ?`, id, ctx.storeId());
  if (!r) throw notFound('Phiếu giặt / sửa');
  if (actor) requireBranch(actor, r.branch_id);
  return r;
}

const stateOf = (kind: string) => (kind === 'laundry' ? 'cleaning' : 'repair');

export function createCare(ctx: AppContext, actor: Actor, input: z.infer<typeof CareInput>) {
  return ctx.db.tx(() => {
    const a = getAsset(ctx, actor, input.assetId);
    if (['retired', 'sold', 'lost'].includes(a.state)) throw conflict('ASSET_GONE', 'Hiện vật không còn khai thác');
    const id = uuidv7();
    const code = ctx.nextDocNo('GS');
    const now = ctx.now();
    ctx.db.run(
      `INSERT INTO care_orders(id, store_id, asset_id, code, kind, title, status, start_at, end_at, vendor, estimated_cost_minor, note, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,'planned',?,?,?,?,?,?,?,?)`,
      id,
      ctx.storeId(),
      a.id,
      code,
      input.kind,
      input.title,
      input.startAt,
      input.endAt,
      input.vendor ?? null,
      input.estimatedCostMinor,
      input.note ?? null,
      actor.userId,
      now,
      now,
    );
    // BR-18: giữ lịch hiện vật, không cho đặt chồng.
    placeHold(ctx, a.id, 'care', id, input.startAt, input.endAt, 0);
    ctx.audit(actor, 'care.create', 'care', id, { code, assetId: a.id, title: input.title });
    return dto(load(ctx, actor, id));
  });
}

/**
 * Tự sinh khi nhận lại một món (BR-18): giặt (hoặc sửa nếu hỏng) bắt đầu ngay, dự kiến xong sau thời gian giặt của mẫu.
 * Không kiểm tra trùng: thời gian giặt đã nằm trong khoảng đệm của đơn khi đặt.
 */
export function careFromReturn(ctx: AppContext, actor: Actor, assetId: string, rentalId: string, kind: 'laundry' | 'repair', durationMs: number, note: string | null): string {
  const id = uuidv7();
  const now = ctx.now();
  const end = now + Math.max(durationMs, 60_000);
  ctx.db.run(
    `INSERT INTO care_orders(id, store_id, asset_id, rental_id, code, kind, title, status, start_at, end_at, started_at, note, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,'in_progress',?,?,?,?,?,?,?)`,
    id,
    ctx.storeId(),
    assetId,
    rentalId,
    ctx.nextDocNo('GS'),
    kind,
    kind === 'laundry' ? 'Giặt sau khi khách trả' : 'Sửa hư hỏng sau khi khách trả',
    now,
    end,
    now,
    note,
    actor.userId,
    now,
    now,
  );
  ctx.db.run(
    "INSERT INTO asset_holds(id, store_id, asset_id, source_type, source_id, start_at, end_at, buffer_ms, open_ended, status, created_at) VALUES (?,?,?,'care',?,?,?,0,1,'active',?)",
    uuidv7(),
    ctx.storeId(),
    assetId,
    id,
    now,
    end,
    now,
  );
  ctx.db.run('UPDATE assets SET state = ?, updated_at = ? WHERE id = ?', stateOf(kind), now, assetId);
  return id;
}

/** Bắt đầu làm: khóa hiện vật (đang giặt / đang sửa). Hiện vật đang cho thuê thì chưa bắt đầu được. */
export function startCare(ctx: AppContext, actor: Actor, id: string) {
  return ctx.db.tx(() => {
    const m = load(ctx, actor, id);
    if (m.status !== 'planned') throw conflict('BAD_STATUS', 'Phiếu không ở trạng thái chờ');
    const a = getAsset(ctx, actor, m.asset_id);
    if (a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Hiện vật đang cho thuê, chưa giặt / sửa được');
    const now = ctx.now();
    if (now < m.start_at) moveHold(ctx, 'care', id, m.asset_id, now, Math.max(m.end_at, now + 60_000));
    setOpenEnded(ctx, 'care', id, true);
    ctx.db.run("UPDATE care_orders SET status = 'in_progress', started_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    ctx.db.run('UPDATE assets SET state = ?, updated_at = ? WHERE id = ?', stateOf(m.kind), now, m.asset_id);
    ctx.audit(actor, 'care.start', 'care', id);
    return dto(load(ctx, actor, id));
  });
}

/** Hoàn tất: ghi chi phí, tình trạng; hiện vật sẵn sàng và giải phóng lịch. */
export function completeCare(ctx: AppContext, actor: Actor, id: string, input: z.infer<typeof CareDoneInput>) {
  return ctx.db.tx(() => {
    const m = load(ctx, actor, id);
    if (m.status !== 'in_progress' && m.status !== 'planned') throw conflict('BAD_STATUS', 'Phiếu đã kết thúc');
    const a = getAsset(ctx, actor, m.asset_id);
    if (a.state === 'on_rent') throw conflict('ASSET_ON_RENT', 'Hiện vật đang cho thuê');
    const now = ctx.now();
    ctx.db.run(
      "UPDATE care_orders SET status = 'done', started_at = COALESCE(started_at, ?), done_at = ?, cost_minor = ?, note = COALESCE(?, note), updated_at = ? WHERE id = ?",
      now,
      now,
      input.costMinor,
      input.note ?? null,
      now,
      id,
    );
    // Còn phiếu khác đang làm thì giữ trạng thái của phiếu đó.
    const other = ctx.db.get<Row>("SELECT kind FROM care_orders WHERE asset_id = ? AND status = 'in_progress' AND id <> ?", m.asset_id, id);
    if (!['retired', 'sold', 'lost'].includes(a.state)) {
      ctx.db.run('UPDATE assets SET state = ?, condition = COALESCE(?, condition), updated_at = ? WHERE id = ?', other ? stateOf(other.kind) : 'ready', input.condition ?? null, now, m.asset_id);
    }
    releaseHold(ctx, 'care', id, now > m.start_at ? now : undefined);
    ctx.audit(actor, 'care.done', 'care', id, { costMinor: input.costMinor });
    return dto(load(ctx, actor, id));
  });
}

export function cancelCare(ctx: AppContext, actor: Actor, id: string, reason: string) {
  return ctx.db.tx(() => {
    const m = load(ctx, actor, id);
    if (m.status !== 'planned' && m.status !== 'in_progress') throw conflict('BAD_STATUS', 'Phiếu đã kết thúc');
    const now = ctx.now();
    ctx.db.run("UPDATE care_orders SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?", reason, now, id);
    if (m.status === 'in_progress' && !ctx.db.get("SELECT 1 FROM care_orders WHERE asset_id = ? AND status = 'in_progress'", m.asset_id)) {
      ctx.db.run("UPDATE assets SET state = 'ready', updated_at = ? WHERE id = ? AND state IN ('cleaning','repair')", now, m.asset_id);
    }
    releaseHold(ctx, 'care', id);
    ctx.audit(actor, 'care.cancel', 'care', id, { reason });
    return dto(load(ctx, actor, id));
  });
}
