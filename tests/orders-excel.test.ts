// SPDX-License-Identifier: GPL-3.0-or-later
// Excel đơn hàng hằng ngày: tùy chọn trong Sao lưu, mặc định bật, giữ 5 bản gần nhất.
// Costume: đơn hàng của ngày = hợp đồng thuê phát sinh trong ngày + món thuê + phiếu thu chi trong ngày.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Client, DAY, book, createCustomer, createPiece, createType, idem, inspection, makeEnv, openShift, type TestEnv } from './helpers.ts';
import { exportOrdersExcel, ordersExcelDir, runDailyOrdersExcel } from '../apps/server/src/application/ordersExcel.ts';

let env: TestEnv;
let admin: Client;
// exceljs là phụ thuộc của apps/server, nạp từ đó để đọc lại file đã xuất.
const ExcelJS = createRequire(new URL('../apps/server/package.json', import.meta.url))('exceljs') as typeof import('exceljs');

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
});
afterEach(async () => {
  await env.close();
});

/** Thuê 1 váy 1 ngày (500.000), thu cọc 1.000.000 tiền mặt, giao đồ. */
async function rentOne() {
  const type = await createType(admin);
  const piece = await createPiece(admin, type.id, 'M');
  const kh = await createCustomer(admin, 'Chị Lan', { phone: '0901234567' });
  const r = (await book(admin, [piece.id], kh.id, env.clock.now, env.clock.now + DAY)).json();
  await openShift(admin);
  await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: r.depositRequiredMinor, idempotencyKey: idem() });
  await admin.ok('POST', `/rentals/${r.id}/handover`, { ...inspection(), itemCount: 1, docsVerified: true, clientKey: idem() });
  return { r, piece };
}

describe('Excel đơn hàng hằng ngày', () => {
  it('mặc định bật; hôm nay chưa xuất, qua ngày thì xuất đúng 1 file có hợp đồng, món và phiếu thu; chạy lại không xuất trùng', async () => {
    const settings = await admin.ok<any>('GET', '/settings');
    expect(settings.backupOrdersExcel).toBe(true);
    const { piece } = await rentOne();
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]); // ngày đang cho thuê chưa xuất
    env.clock.now += DAY;
    expect(await runDailyOrdersExcel(env.ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(env.ctx), 'DonHang_2026-12-14.xlsx'));
    const hd = wb.getWorksheet('Hợp đồng thuê')!;
    expect(hd.rowCount).toBe(2);
    const row = hd.getRow(2);
    expect(row.getCell(3).value).toBe('Đang thuê');
    expect(row.getCell(4).value).toBe('Chị Lan');
    expect(row.getCell(10).value).toBe(1); // Số món
    expect(row.getCell(14).value).toBe(500_000); // Tổng tiền
    expect(row.getCell(16).value).toBe(500_000); // Còn phải thu
    expect(row.getCell(17).value).toBe(1_000_000); // Cọc đang giữ
    expect(row.getCell(18).value).toBe(1_000_000); // Thu chi trong ngày
    const items = wb.getWorksheet('Món thuê')!;
    expect(items.rowCount).toBe(2);
    expect(items.getRow(2).getCell(2).value).toBe(piece.code);
    expect(items.getRow(2).getCell(6).value).toBe('Khách đang giữ');
    const docs = wb.getWorksheet('Phiếu thu chi')!;
    expect(docs.rowCount).toBe(2);
    expect(docs.getRow(2).getCell(5).value).toBe('Thu cọc');
    expect(docs.getRow(2).getCell(6).value).toBe('Tiền mặt');
    expect(docs.getRow(2).getCell(8).value).toBe(1_000_000);
  });

  it('API liệt kê và tải về; nhân viên không có quyền; tên file lạ bị chặn', async () => {
    const { piece } = await rentOne();
    env.clock.now += DAY;
    await runDailyOrdersExcel(env.ctx);
    admin = await Client.login(env); // phiên cũ hết hạn sau khi đồng hồ qua ngày
    const list = await admin.ok<any>('GET', '/admin/orders-excel');
    expect(list.enabled).toBe(true);
    expect(list.keep).toBe(5);
    expect(list.items.map((f: any) => f.name)).toEqual(['DonHang_2026-12-14.xlsx']);
    const dl = await admin.get('/admin/orders-excel/DonHang_2026-12-14.xlsx/download');
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toContain('spreadsheetml');
    expect((await admin.get('/admin/orders-excel/..%2Fcostume.db/download')).statusCode).toBe(422);
    await admin.ok('POST', '/admin/users', { username: 'nv1', fullName: 'Nhân viên', role: 'agent', password: 'nhanvien123', branchId: piece.branchId });
    const staff = await Client.login(env, 'nv1', 'nhanvien123');
    expect((await staff.get('/admin/orders-excel')).statusCode).toBe(403);
  });

  it('giữ 5 bản gần nhất, cả ở thư mục sao lưu ngoài', async () => {
    const ext = path.join(env.dir, 'usb');
    env.ctx.setSetting('backupExternalDir', ext);
    await rentOne();
    const dir = ordersExcelDir(env.ctx);
    fs.mkdirSync(path.join(ext, 'excel'), { recursive: true });
    for (let d = 1; d <= 6; d++) {
      const n = `DonHang_2026-12-0${d}.xlsx`;
      fs.writeFileSync(path.join(dir, n), 'x');
      fs.writeFileSync(path.join(ext, 'excel', n), 'x');
    }
    fs.writeFileSync(path.join(dir, 'ghi-chu.txt'), 'không phải file Excel đơn, không được xóa');
    expect(await exportOrdersExcel(env.ctx, '20261214')).toBe('DonHang_2026-12-14.xlsx');
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith('DonHang_')).sort();
    expect(kept).toEqual(['DonHang_2026-12-03.xlsx', 'DonHang_2026-12-04.xlsx', 'DonHang_2026-12-05.xlsx', 'DonHang_2026-12-06.xlsx', 'DonHang_2026-12-14.xlsx']);
    expect(fs.readdirSync(path.join(ext, 'excel')).sort()).toEqual(kept);
    expect(fs.existsSync(path.join(dir, 'ghi-chu.txt'))).toBe(true);
  });

  it('ngày không có đơn không tạo file; tắt tùy chọn thì không xuất', async () => {
    expect(await exportOrdersExcel(env.ctx, '20261214')).toBeNull();
    const s = await admin.ok<any>('GET', '/settings');
    await admin.ok('PUT', '/settings', { ...s, sessionIdleHours: 72, backupOrdersExcel: false, timezone: undefined });
    expect((await admin.ok<any>('GET', '/settings')).backupOrdersExcel).toBe(false);
    await rentOne();
    env.clock.now += DAY;
    expect(await runDailyOrdersExcel(env.ctx)).toEqual([]);
    expect(fs.readdirSync(ordersExcelDir(env.ctx))).toEqual([]);
  });
});
