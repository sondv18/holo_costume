// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Sao lưu, mặc định bật).
// File Excel đọc được bằng Excel/Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO: phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, chép ra thư mục ngoài, tải về) giữ nguyên.
import fs from 'node:fs';
import path from 'node:path';
import {
  businessDate,
  ITEM_STATUS_LABELS,
  METHOD_LABELS,
  PAYMENT_KIND_LABELS,
  RENTAL_STATUS_LABELS,
  RETURN_CONDITION_LABELS,
  rentalMoney,
  zonedDateToEpoch,
  type ItemStatus,
  type PaymentKind,
  type RentalStatus,
  type ReturnCondition,
} from '@costume/shared';
import type { AppContext } from '../core/context.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { backupDir, externalBackupDir } from './backup.ts';
import { sheetToXlsx } from './io.ts';
import type { Sheet } from './reports.ts';

/** Số file Excel giữ lại (mỗi nơi lưu). */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const PREFIX = 'DonHang_';
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>('backupOrdersExcel', true);
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupDir(ctx), 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const dashed = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
const fileName = (day: string) => `${PREFIX}${dashed(day)}.xlsx`;

/** Ngày kinh doanh (YYYYMMDD) cách hôm nay `back` ngày, theo múi giờ cửa hàng. */
function dayBefore(ctx: AppContext, back: number): string {
  const tz = ctx.tz();
  const today = zonedDateToEpoch(businessDate(ctx.now(), tz), tz);
  // Lùi từng ngày theo giờ cửa hàng (an toàn với giờ mùa hè): lấy giữa trưa ngày trước rồi tính lại ngày.
  return businessDate(today - back * 86400_000 + 12 * 3600_000, tz);
}

/** Khoảng giờ [từ, đến) của một ngày kinh doanh theo múi giờ cửa hàng. */
function dayRange(ctx: AppContext, day: string): [number, number] {
  const tz = ctx.tz();
  const from = zonedDateToEpoch(day, tz);
  return [from, zonedDateToEpoch(businessDate(from + 36 * 3600_000, tz), tz)];
}

/** Dòng thu/chi tiền thật: thu cọc, thu tiền (+); hoàn cọc, hoàn tiền (-); cấn trừ cọc, ghi nợ không phải tiền mặt (0). */
const CASH_SIGN: Record<string, number> = { deposit: 1, payment: 1, deposit_refund: -1, refund: -1, deposit_apply: 0, to_debt: 0 };
const CASH_SQL = `CASE kind WHEN 'deposit' THEN amount_minor WHEN 'payment' THEN amount_minor WHEN 'deposit_refund' THEN -amount_minor WHEN 'refund' THEN -amount_minor ELSE 0 END`;

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho đơn của một ngày kinh doanh.
 * HOLO Costume: trang Hợp đồng thuê (đơn tạo, giao đồ, nhận lại, quyết toán, hủy hoặc có thu/chi tiền trong ngày)
 * + Món thuê của các đơn đó + Phiếu thu chi (cọc, tiền thuê, hoàn, cấn trừ, ghi nợ, bán thanh lý trong ngày).
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const sid = ctx.storeId();
  const [from, to] = dayRange(ctx, day);
  const inDay = (col: string) => `(${col} >= ${from} AND ${col} < ${to})`;
  const rentals = ctx.db.all<Row>(
    `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone, b.name AS branch_name,
            (SELECT COUNT(*) FROM rental_items i WHERE i.rental_id = r.id AND i.status NOT IN ('swapped','removed')) AS item_count,
            (SELECT COALESCE(SUM(${CASH_SQL}), 0) FROM rental_payments x WHERE x.rental_id = r.id AND ${inDay('x.created_at')}) AS day_cash
     FROM rentals r JOIN customers c ON c.id = r.customer_id JOIN branches b ON b.id = r.branch_id
     WHERE r.store_id = ? AND (${inDay('r.created_at')} OR ${inDay('r.actual_start_at')} OR ${inDay('r.actual_end_at')}
       OR ${inDay('r.closed_at')} OR ${inDay('r.cancelled_at')}
       OR EXISTS (SELECT 1 FROM rental_payments x WHERE x.rental_id = r.id AND ${inDay('x.created_at')}))
     ORDER BY r.created_at, r.code`,
    sid,
  );
  const charges = ctx.db.all<Row>(`SELECT rental_id, amount_minor FROM rental_charges WHERE voided_at IS NULL AND rental_id IN (SELECT id FROM rentals WHERE store_id = ?)`, sid);
  const pays = ctx.db.all<Row>(`SELECT rental_id, kind, amount_minor FROM rental_payments WHERE store_id = ?`, sid);
  const ids = rentals.map((r) => r.id as string);
  const items = ids.length
    ? ctx.db.all<Row>(
        `SELECT i.*, r.code AS rental_code, a.code AS asset_code, a.size, a.color, t.name AS type_name
         FROM rental_items i JOIN rentals r ON r.id = i.rental_id JOIN assets a ON a.id = i.asset_id JOIN asset_types t ON t.id = i.type_id
         WHERE i.rental_id IN (${ids.map(() => '?').join(',')}) ORDER BY r.created_at, r.code, i.sort, i.created_at`,
        ...ids,
      )
    : [];
  const docs = ctx.db.all<Row>(
    `SELECT x.doc_no, x.created_at, r.code AS ref, c.name AS who, x.kind, x.method, x.amount_minor, x.note, u.full_name AS by_name
     FROM rental_payments x JOIN rentals r ON r.id = x.rental_id JOIN customers c ON c.id = r.customer_id JOIN users u ON u.id = x.created_by
     WHERE x.store_id = ? AND ${inDay('x.created_at')}
     UNION ALL
     SELECT s.doc_no, s.created_at, a.code, COALESCE(s.buyer, ''), 'asset_sale', s.method, s.price_minor, s.reason, u.full_name
     FROM asset_sales s JOIN assets a ON a.id = s.asset_id JOIN users u ON u.id = s.created_by
     WHERE s.store_id = ? AND ${inDay('s.created_at')}
     ORDER BY 2`,
    sid,
    sid,
  );
  return [
    {
      title: 'Hợp đồng thuê',
      columns: [
        { key: 'code', header: 'Số hợp đồng' },
        { key: 'createdAt', header: 'Giờ tạo', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'phone', header: 'Điện thoại' },
        { key: 'branch', header: 'Chi nhánh' },
        { key: 'occasion', header: 'Dịp' },
        { key: 'startAt', header: 'Nhận đồ', type: 'datetime' },
        { key: 'endAt', header: 'Hẹn trả', type: 'datetime' },
        { key: 'items', header: 'Số món', type: 'number' },
        { key: 'base', header: 'Tiền thuê', type: 'money' },
        { key: 'charges', header: 'Phụ phí, bồi thường', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'paid', header: 'Đã thanh toán', type: 'money' },
        { key: 'balance', header: 'Còn phải thu', type: 'money' },
        { key: 'deposit', header: 'Cọc đang giữ', type: 'money' },
        { key: 'dayCash', header: 'Thu chi trong ngày', type: 'money' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: rentals.map((r) => {
        const m = rentalMoney(
          r.base_minor as number,
          r.discount_minor as number,
          charges.filter((c) => c.rental_id === r.id).map((c) => c.amount_minor as number),
          pays.filter((p) => p.rental_id === r.id).map((p) => ({ kind: p.kind as PaymentKind, amountMinor: p.amount_minor as number })),
        );
        return {
          code: r.code,
          createdAt: r.created_at,
          status: RENTAL_STATUS_LABELS[r.status as RentalStatus] ?? r.status,
          customer: r.customer_name,
          phone: r.customer_phone ?? '',
          branch: r.branch_name,
          occasion: r.occasion ?? '',
          startAt: r.actual_start_at ?? r.start_at,
          endAt: r.end_at,
          items: r.item_count,
          base: m.baseMinor,
          charges: m.chargesMinor,
          discount: m.discountMinor,
          total: m.totalMinor,
          paid: m.paidMinor,
          balance: r.status === 'cancelled' ? 0 : m.balanceMinor,
          deposit: m.depositHeldMinor,
          dayCash: r.day_cash,
          note: r.status === 'cancelled' ? r.cancel_reason ?? '' : r.note ?? '',
        };
      }),
    },
    {
      title: 'Món thuê',
      columns: [
        { key: 'rental', header: 'Số hợp đồng' },
        { key: 'asset', header: 'Mã đồ' },
        { key: 'type', header: 'Mẫu' },
        { key: 'size', header: 'Size' },
        { key: 'color', header: 'Màu' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'base', header: 'Tiền thuê', type: 'money' },
        { key: 'deposit', header: 'Cọc', type: 'money' },
        { key: 'handedAt', header: 'Giờ giao', type: 'datetime' },
        { key: 'returnedAt', header: 'Giờ trả', type: 'datetime' },
        { key: 'condition', header: 'Tình trạng khi trả' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: items.map((i) => ({
        rental: i.rental_code,
        asset: i.asset_code,
        type: i.type_name,
        size: i.size,
        color: i.color ?? '',
        status: ITEM_STATUS_LABELS[i.status as ItemStatus] ?? i.status,
        base: i.base_minor,
        deposit: i.deposit_minor,
        handedAt: i.handed_at ?? null,
        returnedAt: i.returned_at ?? null,
        condition: i.return_condition ? RETURN_CONDITION_LABELS[i.return_condition as ReturnCondition] ?? i.return_condition : '',
        note: i.return_note ?? '',
      })),
    },
    {
      title: 'Phiếu thu chi',
      columns: [
        { key: 'docNo', header: 'Số phiếu' },
        { key: 'at', header: 'Giờ', type: 'datetime' },
        { key: 'ref', header: 'Hợp đồng, mã đồ' },
        { key: 'who', header: 'Khách hàng' },
        { key: 'kind', header: 'Loại' },
        { key: 'method', header: 'Hình thức' },
        { key: 'amount', header: 'Số tiền', type: 'money' },
        { key: 'cash', header: 'Tiền vào (+), ra (-)', type: 'money' },
        { key: 'by', header: 'Người lập' },
        { key: 'note', header: 'Ghi chú' },
      ],
      rows: docs.map((d) => ({
        docNo: d.doc_no,
        at: d.created_at,
        ref: d.ref,
        who: d.who,
        kind: d.kind === 'asset_sale' ? 'Bán thanh lý' : PAYMENT_KIND_LABELS[d.kind as PaymentKind] ?? d.kind,
        method: METHOD_LABELS[d.method as string] ?? d.method,
        amount: d.amount_minor,
        cash: (d.kind === 'asset_sale' ? 1 : (CASH_SIGN[d.kind as string] ?? 0)) * (d.amount_minor as number),
        by: d.by_name,
        note: d.note ?? '',
      })),
    },
  ];
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày (ghi đè nếu đã có). Ngày không có đơn thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = fileName(day);
  const buf = await sheetToXlsx(ctx, sheets);
  const dir = ordersExcelDir(ctx);
  fs.writeFileSync(path.join(dir, name), buf);
  prune(dir);
  const ext = externalBackupDir(ctx);
  if (ext) {
    try {
      const extDir = path.join(ext, 'excel');
      fs.mkdirSync(extDir, { recursive: true });
      fs.copyFileSync(path.join(dir, name), path.join(extDir, name));
      prune(extDir);
    } catch (e) {
      ctx.setMeta('last_orders_excel_error', (e as Error).message);
    }
  }
  return name;
}

/**
 * Gọi định kỳ (cùng nhịp sao lưu hằng ngày). Xuất các ngày đã kết thúc chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì còn đang bán.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const yesterday = dayBefore(ctx, 1);
  const last = ctx.getMeta('orders_excel_last_day') ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = dayBefore(ctx, back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta('orders_excel_last_day', yesterday);
  return done;
}

export function listOrdersExcel(ctx: AppContext) {
  const dir = ordersExcelDir(ctx);
  return fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    });
}

export function readOrdersExcel(ctx: AppContext, name: string): Buffer {
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
