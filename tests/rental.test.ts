// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệm thu lõi LỊCH TÀI SẢN + đơn thuê trang phục, đặt tên theo mã quy tắc trong docs/02-dac-ta.md.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, DAY, HOUR, book, createCustomer, createPiece, createType, idem, inspection, makeEnv, openShift, type TestEnv } from './helpers.ts';

let env: TestEnv;
let admin: Client;
let T0: number;
let dressType: any;
let vestType: any;
let dressM: any;
let vestL: any;
let kh: any;

beforeEach(async () => {
  env = await makeEnv();
  admin = await Client.login(env);
  T0 = env.clock.now;
  dressType = await createType(admin);
  vestType = await createType(admin, { name: 'Vest test', kind: 'vest', rateDayMinor: 300_000, rateWeekMinor: null, depositMinor: 500_000, cleaningHours: 12, cleaningFeeMinor: 50_000, replacementMinor: 2_000_000, accessories: [{ name: 'Cà vạt', feeMinor: 100_000 }] });
  dressM = await createPiece(admin, dressType.id, 'M');
  vestL = await createPiece(admin, vestType.id, 'L');
  kh = await createCustomer(admin, 'Chị Test');
});
afterEach(async () => {
  await env.close();
});

/** Đặt váy M + vest L, thu đủ cọc (1.5tr), bàn giao. */
async function rented(start = T0, end = T0 + 2 * DAY, assetIds = [dressM.id, vestL.id]) {
  const r = (await book(admin, assetIds, kh.id, start, end)).json();
  await openShift(admin);
  await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: r.depositRequiredMinor, idempotencyKey: idem() });
  return admin.ok<any>('POST', `/rentals/${r.id}/handover`, { ...inspection(), itemCount: assetIds.length, docsVerified: true, clientKey: idem() });
}
const itemOf = (r: any, assetId: string) => r.items.find((i: any) => i.assetId === assetId && ['reserved', 'out'].includes(i.status));
const returnAll = (r: any, over: Record<string, unknown> = {}) =>
  admin.ok<any>('POST', `/rentals/${r.id}/return`, { ...inspection(), items: r.items.filter((i: any) => i.status === 'out').map((i: any) => ({ itemId: i.id, condition: 'ok' })), clientKey: idem(), ...over });

describe('BR-01 mỗi chiếc là một hiện vật có mã', () => {
  it('BR-01 mã tự sinh theo mẫu + size; mã trùng (khác hoa thường, khoảng trắng) bị từ chối', async () => {
    expect(dressM.code).toBe(`${dressType.code}-M-01`);
    const second = await createPiece(admin, dressType.id, 'M');
    expect(second.code).toBe(`${dressType.code}-M-02`);
    const dup = await admin.post('/assets', { typeId: dressType.id, branchId: dressM.branchId, size: 'S', code: ` ${dressM.code.toLowerCase()} ` });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('DUPLICATE_CODE');
  });

  it('BR-01 thêm nhanh nhiều chiếc nhiều size; tìm theo mã quét QR', async () => {
    const r = await admin.ok<any>('POST', '/assets/bulk', { typeId: dressType.id, branchId: dressM.branchId, lines: [{ size: 'S', quantity: 2 }, { size: 'L', color: 'Kem', quantity: 1 }] });
    expect(r.ids).toHaveLength(3);
    const list = await admin.ok<any[]>('GET', `/assets?typeId=${dressType.id}`);
    expect(new Set(list.map((a) => a.code)).size).toBe(list.length);
    expect(list.filter((a) => a.size === 'S')).toHaveLength(2);
    const found = await admin.ok<any>('GET', `/assets/by-code/${encodeURIComponent(dressM.code.toLowerCase())}`);
    expect(found.id).toBe(dressM.id);
    const t = (await admin.ok<any[]>('GET', '/asset-types')).find((x) => x.id === dressType.id);
    expect(t.sizes.sort()).toEqual(['L', 'M', 'S']);
  });
});

describe('BR-02/03 lịch từng hiện vật chống trùng', () => {
  it('BR-02 trùng khoảng bị từ chối; sau thời gian giặt của mẫu thì được', async () => {
    expect((await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 3 * DAY)).statusCode).toBe(200);
    const dup = await book(admin, [dressM.id], kh.id, T0 + 2 * DAY, T0 + 4 * DAY);
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe('SCHEDULE_CONFLICT');
    // Thời gian giặt của mẫu váy 24 giờ
    expect((await book(admin, [dressM.id], kh.id, T0 + 3 * DAY + 23 * HOUR, T0 + 5 * DAY)).statusCode).toBe(409);
    expect((await book(admin, [dressM.id], kh.id, T0 + 4 * DAY, T0 + 5 * DAY)).statusCode).toBe(200);
    // Đơn trước cũng phải chừa thời gian giặt trước đơn sau
    expect((await book(admin, [dressM.id], kh.id, T0 - 2 * DAY, T0 + 2 * HOUR)).statusCode).toBe(409);
  });

  it('BR-02 một món trùng thì cả đơn bị từ chối, không để lại lịch giữ dở', async () => {
    await book(admin, [vestL.id], kh.id, T0 + DAY, T0 + 2 * DAY);
    const r = await book(admin, [dressM.id, vestL.id], kh.id, T0 + DAY, T0 + 2 * DAY);
    expect(r.statusCode).toBe(409);
    expect((await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY)).statusCode).toBe(200);
  });

  it('BR-02 gửi song song nhiều đơn cùng khoảng: chỉ một đơn được giữ lịch', async () => {
    const rs = await Promise.all([1, 2, 3].map(() => book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY)));
    expect(rs.filter((r) => r.statusCode === 200)).toHaveLength(1);
  });

  it('BR-03 báo giá không giữ lịch; xác nhận mới giữ và kiểm tra trùng', async () => {
    const q = (await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY, { quoteOnly: true })).json();
    expect(q.status).toBe('quote');
    expect((await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY)).statusCode).toBe(200);
    expect((await admin.post(`/rentals/${q.id}/confirm`)).statusCode).toBe(409);
  });

  it('BR-02 tìm hiện vật trống theo size kèm báo giá; lịch hiển thị đơn', async () => {
    await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY);
    const dressM2 = await createPiece(admin, dressType.id, 'M');
    await createPiece(admin, dressType.id, 'S');
    const av = await admin.ok<any[]>('GET', `/availability?startAt=${T0 + DAY}&endAt=${T0 + 2 * DAY}&typeId=${dressType.id}&size=m`);
    expect(av).toHaveLength(2);
    expect(av.find((x) => x.asset.id === dressM.id).available).toBe(false);
    const free = av.find((x) => x.asset.id === dressM2.id);
    expect(free.available).toBe(true);
    expect(free.quote.totalMinor).toBe(500_000);
    const cal = await admin.ok<any>('GET', `/calendar?startAt=${T0}&endAt=${T0 + 7 * DAY}`);
    expect(cal.holds.filter((h: any) => h.assetId === dressM.id)).toHaveLength(1);
  });

  it('BR-02 hiện vật khách trả trễ vẫn chiếm lịch tới khi nhận lại', async () => {
    await rented(T0, T0 + DAY, [dressM.id]);
    env.clock.now = T0 + 3 * DAY;
    const r = await book(admin, [dressM.id], kh.id, T0 + 3 * DAY + HOUR, T0 + 5 * DAY);
    expect(r.statusCode).toBe(409);
  });
});

describe('BR-04 giá từng món chốt vào đơn', () => {
  it('BR-04 tiền thuê = tổng giá từng món; đổi bảng giá sau không ảnh hưởng đơn đã tạo', async () => {
    const r = (await book(admin, [dressM.id, vestL.id], kh.id, T0, T0 + DAY + 3 * HOUR)).json();
    // váy: 2 ngày (không giá giờ) = 1.000.000; vest: 2 ngày = 600.000
    expect(r.money.baseMinor).toBe(1_600_000);
    expect(r.depositRequiredMinor).toBe(1_500_000);
    await admin.ok('PUT', `/asset-types/${dressType.id}`, { ...dressType, rateDayMinor: 1, rateWeekMinor: null });
    const again = await admin.ok<any>('GET', `/rentals/${r.id}`);
    expect(again.money.baseMinor).toBe(1_600_000);
    expect(itemOf(again, dressM.id).rates.rateDayMinor).toBe(500_000);
  });

  it('BR-04 sửa đơn chưa giao: thêm / bớt món, tính lại tiền và lịch', async () => {
    const r = (await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY)).json();
    const u = await admin.ok<any>('PATCH', `/rentals/${r.id}`, { assetIds: [vestL.id], reason: 'Khách đổi sang vest' });
    expect(u.items.map((i: any) => i.assetId)).toEqual([vestL.id]);
    expect(u.money.baseMinor).toBe(300_000);
    // Váy được giải phóng lịch
    expect((await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY)).statusCode).toBe(200);
    const dressS = await createPiece(admin, dressType.id, 'S');
    expect((await admin.patch(`/rentals/${r.id}`, { assetIds: [dressS.id, vestL.id] })).statusCode).toBe(422); // thiếu lý do
  });
});

describe('BR-05 bộ trang phục', () => {
  it('BR-05 bộ gồm nhiều mẫu; thuê bộ = chọn một hiện vật cho từng mẫu', async () => {
    const s = await admin.ok<any>('POST', '/outfit-sets', { name: 'Bộ cưới', typeIds: [dressType.id, vestType.id] });
    const sets = await admin.ok<any[]>('GET', '/outfit-sets');
    const set = sets.find((x) => x.id === s.id);
    expect(set.typeNames).toHaveLength(2);
    const av = await admin.ok<any[]>('GET', `/availability?startAt=${T0}&endAt=${T0 + DAY}`);
    const pick = set.typeIds.map((t: string) => av.find((x) => x.asset.typeId === t && x.available).asset.id);
    const r = (await book(admin, pick, kh.id, T0, T0 + DAY)).json();
    expect(r.items).toHaveLength(2);
    expect(r.accessories.map((a: any) => a.name).sort()).toEqual(['Cà vạt', 'Voan']);
  });
});

describe('BR-08/09 bàn giao', () => {
  it('BR-08 thiếu cọc cần quản lý duyệt; chưa xác minh giấy tờ thì không giao; đủ thì giao được', async () => {
    const r = (await book(admin, [dressM.id], kh.id, T0, T0 + DAY)).json();
    await admin.ok('POST', '/admin/users', { username: 'nv1', fullName: 'Nhân viên', role: 'agent', password: 'nhanvien123', branchId: dressM.branchId });
    const nv = await Client.login(env, 'nv1', 'nhanvien123');
    const chk = await nv.ok<any>('GET', `/rentals/${r.id}/handover-checks`);
    expect(chk.problems.join(' ')).toContain('Chưa thu đủ cọc');
    const h = await nv.post(`/rentals/${r.id}/handover`, { ...inspection(), itemCount: 1, docsVerified: true, clientKey: idem() });
    expect(h.statusCode).toBe(428);
    expect(h.json().details.permission).toBe('rentals.waive');
    expect((await nv.post(`/rentals/${r.id}/handover`, { ...inspection(), itemCount: 1, docsVerified: false, clientKey: idem() })).statusCode).toBe(422);
    await openShift(nv);
    await nv.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 1_000_000, idempotencyKey: idem() });
    const ok = await nv.ok<any>('POST', `/rentals/${r.id}/handover`, { ...inspection(), itemCount: 1, docsVerified: true, clientKey: idem() });
    expect(ok.status).toBe('active');
    expect(itemOf(ok, dressM.id).assetState).toBe('on_rent');
  });

  it('BR-08 hiện vật đang giặt / sửa không bàn giao được', async () => {
    const m = await admin.ok<any>('POST', '/care', { assetId: dressM.id, kind: 'repair', title: 'Khâu ren', startAt: T0, endAt: T0 + 2 * HOUR });
    const r = (await book(admin, [dressM.id], kh.id, T0 + 3 * HOUR, T0 + DAY)).json();
    await admin.ok('POST', `/care/${m.id}/start`);
    env.clock.now = T0 + 3 * HOUR;
    const chk = await admin.ok<any>('GET', `/rentals/${r.id}/handover-checks`);
    expect(chk.blocking.join(' ')).toContain('đang sửa');
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 1_000_000, idempotencyKey: idem() });
    const h = await admin.post(`/rentals/${r.id}/handover`, { ...inspection(), itemCount: 1, docsVerified: true, clientKey: idem() });
    expect(h.json().code).toBe('ASSET_NOT_READY');
    await admin.ok('POST', `/care/${m.id}/complete`, { costMinor: 50_000 });
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/handover`, { ...inspection(), itemCount: 1, docsVerified: true, clientKey: idem() })).status).toBe('active');
  });

  it('BR-09 số món giao phải khớp; biên bản ghi món, phụ kiện, ảnh', async () => {
    const r = (await book(admin, [dressM.id, vestL.id], kh.id, T0, T0 + DAY)).json();
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 1_500_000, idempotencyKey: idem() });
    expect((await admin.post(`/rentals/${r.id}/handover`, { ...inspection(), itemCount: 1, docsVerified: true, clientKey: idem() })).statusCode).toBe(422);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const a = await admin.ok<any>('POST', `/rentals/${r.id}/handover`, { ...inspection({ accessories: ['Voan'], photos: [png] }), itemCount: 2, docsVerified: true, clientKey: idem() });
    const ho = a.inspections[0];
    expect(ho.kind).toBe('handover');
    expect(ho.itemCount).toBe(2);
    expect(ho.items.map((i: any) => i.assetCode).sort()).toEqual([dressM.code, vestL.code].sort());
    expect(ho.accessories).toEqual(['Voan']);
    const img = await admin.get(`/photos/${ho.photoIds[0]}`);
    expect(img.headers['content-type']).toBe('image/png');
  });

  it('BR-15 bàn giao gửi lại cùng khóa không tạo biên bản thứ hai', async () => {
    const r = (await book(admin, [dressM.id], kh.id, T0, T0 + DAY)).json();
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 1_000_000, idempotencyKey: idem() });
    const body = { ...inspection(), itemCount: 1, docsVerified: true, clientKey: idem() };
    await admin.ok('POST', `/rentals/${r.id}/handover`, body);
    const again = await admin.ok<any>('POST', `/rentals/${r.id}/handover`, body);
    expect(again.inspections).toHaveLength(1);
  });
});

describe('BR-06/07/12/13 trả từng phần, bồi thường, quyết toán', () => {
  it('BR-12 trả từng phần; BR-06 phí quá hạn từng món theo ngày; BR-13 quyết toán cấn trừ cọc', async () => {
    const r = await rented(T0, T0 + 2 * DAY); // váy 1.000.000 + vest 600.000; cọc 1.500.000
    env.clock.now = T0 + 2 * DAY - HOUR;
    const part = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { ...inspection(), items: [{ itemId: itemOf(r, dressM.id).id, condition: 'ok' }], clientKey: idem() });
    expect(part.status).toBe('active');
    expect(part.outCount).toBe(1);
    expect(part.charges).toHaveLength(0);
    // Hoàn cọc khi chưa trả đủ món bị chặn
    expect((await admin.post(`/rentals/${r.id}/payments`, { kind: 'deposit_refund', method: 'cash', amountMinor: 100, idempotencyKey: idem() })).statusCode).toBe(409);
    env.clock.now = T0 + 3 * DAY + 2 * HOUR; // vest trễ 26 giờ → 2 ngày × 300.000
    const all = await returnAll(part);
    expect(all.status).toBe('returned');
    const late = all.charges.filter((c: any) => c.kind === 'late');
    expect(late).toHaveLength(1);
    expect(late[0].amountMinor).toBe(600_000);
    expect(all.money.totalMinor).toBe(2_200_000);
    const s = await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { collectMethod: 'cash', idempotencyKey: idem() });
    expect(s.status).toBe('closed');
    expect(s.money.balanceMinor).toBe(0);
    expect(s.money.depositHeldMinor).toBe(0);
    expect(s.payments.find((p: any) => p.kind === 'payment').amountMinor).toBe(700_000);
  });

  it('BR-07 bẩn / hỏng / mất / thiếu phụ kiện cần khách xác nhận; mất thì hiện vật chuyển đã mất', async () => {
    const r = await rented(T0, T0 + DAY);
    env.clock.now = T0 + DAY;
    const items = [
      { itemId: itemOf(r, dressM.id).id, condition: 'damaged', feeMinor: 800_000, note: 'Rách tà' },
      { itemId: itemOf(r, vestL.id).id, condition: 'lost' },
    ];
    const body = { ...inspection(), items, missingAccessories: [{ name: 'Voan', feeMinor: 200_000 }], clientKey: idem() };
    const noConfirm = await admin.post(`/rentals/${r.id}/return`, body);
    expect(noConfirm.statusCode).toBe(422);
    const tooMuch = await admin.post(`/rentals/${r.id}/return`, { ...body, items: [{ ...items[0], feeMinor: 6_000_000 }], customerConfirmed: true, clientKey: idem() });
    expect(tooMuch.statusCode).toBe(422);
    const ok = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { ...body, customerConfirmed: true, signedBy: 'Chị Test', clientKey: idem() });
    const by = (k: string) => ok.charges.filter((c: any) => c.kind === k).reduce((a: number, c: any) => a + c.amountMinor, 0);
    expect(by('damage')).toBe(800_000);
    expect(by('loss')).toBe(2_000_000);
    expect(by('missing_accessory')).toBe(200_000);
    expect(ok.charges.every((c: any) => c.confirmedByCustomer)).toBe(true);
    expect(ok.inspections.at(-1).customerConfirmed).toBe(true);
    expect((await admin.ok<any>('GET', `/assets/${vestL.id}`)).state).toBe('lost');
    expect((await admin.ok<any>('GET', `/assets/${dressM.id}`)).state).toBe('repair');
  });

  it('BR-07 trả bẩn nặng: phí giặt mặc định theo mẫu', async () => {
    const r = await rented(T0, T0 + DAY, [dressM.id]);
    env.clock.now = T0 + DAY;
    const ok = await admin.ok<any>('POST', `/rentals/${r.id}/return`, { ...inspection(), items: [{ itemId: r.items[0].id, condition: 'dirty' }], customerConfirmed: true, clientKey: idem() });
    expect(ok.charges.find((c: any) => c.kind === 'cleaning').amountMinor).toBe(100_000);
  });

  it('BR-13 thiếu tiền sau cấn trừ cọc: ghi công nợ (cần quyền)', async () => {
    const r = await rented(T0, T0 + 7 * DAY); // váy 2.000.000 (giá tuần) + vest 2.100.000
    env.clock.now = T0 + 7 * DAY;
    await returnAll(r);
    const s = await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { collectMethod: 'debt', idempotencyKey: idem() });
    expect(s.status).toBe('closed');
    expect(s.payments.find((p: any) => p.kind === 'to_debt').amountMinor).toBe(4_100_000 - 1_500_000);
    expect((await admin.ok<any>('GET', `/customers/${kh.id}`)).debtBalanceMinor).toBe(2_600_000);
  });
});

describe('BR-10/11 gia hạn, đổi size', () => {
  it('BR-10 gia hạn khi mọi món trống; một món trùng lịch thì từ chối; giá tính lại', async () => {
    const r = await rented(T0, T0 + DAY);
    const other = await createCustomer(admin, 'Khách khác');
    await book(admin, [vestL.id], other.id, T0 + 3 * DAY, T0 + 4 * DAY);
    const e1 = await admin.ok<any>('POST', `/rentals/${r.id}/extend`, { endAt: T0 + 2 * DAY });
    expect(e1.money.baseMinor).toBe(1_600_000);
    const e2 = await admin.post(`/rentals/${r.id}/extend`, { endAt: T0 + 3 * DAY });
    expect(e2.statusCode).toBe(409); // vest cần 12 giờ giặt trước đơn sau
  });

  it('BR-11 đổi size cùng mẫu khi khách đang giữ: món cũ đi giặt, món mới giao ngay, giá giữ nguyên', async () => {
    const r = await rented(T0, T0 + DAY);
    const dressL = await createPiece(admin, dressType.id, 'L');
    const otherType = await createPiece(admin, vestType.id, 'M');
    expect((await admin.post(`/rentals/${r.id}/swap`, { itemId: itemOf(r, dressM.id).id, newAssetId: otherType.id, reason: 'Đổi size' })).statusCode).toBe(422);
    env.clock.now = T0 + 2 * HOUR;
    const sw = await admin.ok<any>('POST', `/rentals/${r.id}/swap`, { itemId: itemOf(r, dressM.id).id, newAssetId: dressL.id, reason: 'Khách mặc chật' });
    expect(itemOf(sw, dressL.id).status).toBe('out');
    expect(sw.items.find((i: any) => i.assetId === dressM.id).status).toBe('swapped');
    expect(sw.money.baseMinor).toBe(r.money.baseMinor);
    expect((await admin.ok<any>('GET', `/assets/${dressM.id}`)).state).toBe('cleaning');
    expect((await admin.ok<any>('GET', `/assets/${dressL.id}`)).state).toBe('on_rent');
    expect(sw.inspections.at(-1).kind).toBe('swap');
  });

  it('BR-11 đổi size khi chưa giao: chuyển lịch giữ sang hiện vật mới', async () => {
    const r = (await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY)).json();
    const dressS = await createPiece(admin, dressType.id, 'S');
    await admin.ok('POST', `/rentals/${r.id}/swap`, { itemId: r.items[0].id, newAssetId: dressS.id, reason: 'Khách thử thấy rộng' });
    expect((await book(admin, [dressM.id], kh.id, T0 + DAY, T0 + 2 * DAY)).statusCode).toBe(200);
    expect((await book(admin, [dressS.id], kh.id, T0 + DAY, T0 + 2 * DAY)).statusCode).toBe(409);
  });
});

describe('BR-14/16/17 kiểm soát', () => {
  it('BR-14 còn giấy tờ giữ thì chưa quyết toán được', async () => {
    const r = await rented(T0, T0 + DAY);
    const w = await admin.ok<any>('POST', `/rentals/${r.id}/collaterals`, { kind: 'id_card', description: 'CCCD bản gốc' });
    env.clock.now = T0 + DAY;
    await returnAll(r);
    expect((await admin.post(`/rentals/${r.id}/settle`, { idempotencyKey: idem() })).json().code).toBe('COLLATERAL_HELD');
    await admin.ok('POST', `/rentals/${r.id}/collaterals/${w.collaterals[0].id}/return`);
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { idempotencyKey: idem() })).status).toBe('closed');
  });

  it('BR-16 hủy đơn cần lý do; còn cọc thì phải hoàn trước; giảm giá vượt hạn mức cần duyệt', async () => {
    await admin.ok('POST', '/admin/users', { username: 'nv2', fullName: 'NV', role: 'agent', password: 'nhanvien123', branchId: dressM.branchId });
    const nv = await Client.login(env, 'nv2', 'nhanvien123');
    expect((await book(nv, [dressM.id], kh.id, T0, T0 + DAY, { discountMinor: 100_000, discountReason: 'Khách quen' })).statusCode).toBe(428); // > 5%
    expect((await book(nv, [dressM.id], kh.id, T0, T0 + DAY, { discountMinor: 20_000 })).statusCode).toBe(422);
    const r = (await book(nv, [dressM.id], kh.id, T0, T0 + DAY, { discountMinor: 20_000, discountReason: 'Khách quen' })).json();
    expect(r.money.totalMinor).toBe(480_000);
    await openShift(admin);
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit', method: 'cash', amountMinor: 1_000_000, idempotencyKey: idem() });
    expect((await admin.post(`/rentals/${r.id}/cancel`, { reason: 'x' })).statusCode).toBe(422);
    expect((await admin.post(`/rentals/${r.id}/cancel`, { reason: 'Khách đổi ý' })).json().code).toBe('MONEY_HELD');
    await admin.ok('POST', `/rentals/${r.id}/payments`, { kind: 'deposit_refund', method: 'cash', amountMinor: 1_000_000, idempotencyKey: idem() });
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/cancel`, { reason: 'Khách đổi ý' })).status).toBe('cancelled');
    expect((await book(admin, [dressM.id], kh.id, T0, T0 + DAY)).statusCode).toBe(200);
    const audit = env.ctx.db.get<any>("SELECT metadata_json FROM audit_logs WHERE action = 'rental.cancel'");
    expect(JSON.parse(audit.metadata_json).reason).toBe('Khách đổi ý');
  });

  it('BR-17 đơn đã quyết toán chỉ điều chỉnh bằng chứng từ liên kết, mở lại để quyết toán', async () => {
    const r = await rented(T0, T0 + DAY);
    env.clock.now = T0 + DAY;
    await returnAll(r);
    await admin.ok('POST', `/rentals/${r.id}/settle`, { idempotencyKey: idem() });
    expect((await admin.post(`/rentals/${r.id}/charges`, { kind: 'damage', description: 'Phát hiện vết bẩn', amountMinor: 100_000 })).json().code).toBe('CLOSED');
    const adj = await admin.ok<any>('POST', `/rentals/${r.id}/charges`, { kind: 'adjust', description: 'Vết rượu phát hiện khi giặt', amountMinor: 150_000, reason: 'Khách đồng ý qua điện thoại' });
    expect(adj.status).toBe('returned');
    expect(adj.money.balanceMinor).toBe(150_000);
    expect((await admin.ok<any>('POST', `/rentals/${r.id}/settle`, { collectMethod: 'cash', idempotencyKey: idem() })).status).toBe('closed');
  });
});

describe('BR-18 giặt / sửa giữa hai lượt thuê', () => {
  it('BR-18 món trả về tự chuyển giặt, giữ lịch trong thời gian giặt; quá giờ chưa xong thì cảnh báo, chặn giao; hoàn tất thì sẵn sàng', async () => {
    const r = await rented(T0, T0 + DAY, [dressM.id]);
    env.clock.now = T0 + DAY;
    await returnAll(r);
    const care = await admin.ok<any[]>('GET', `/care?assetId=${dressM.id}`);
    expect(care).toHaveLength(1);
    expect(care[0]).toMatchObject({ kind: 'laundry', status: 'in_progress', rentalId: r.id });
    expect((await admin.ok<any>('GET', `/assets/${dressM.id}`)).state).toBe('cleaning');
    expect((await book(admin, [dressM.id], kh.id, T0 + DAY + 12 * HOUR, T0 + 2 * DAY)).statusCode).toBe(409);
    env.clock.now = T0 + 3 * DAY; // quá 24 giờ giặt mà chưa hoàn tất
    expect((await book(admin, [dressM.id], kh.id, T0 + 3 * DAY - HOUR, T0 + 4 * DAY)).statusCode).toBe(409); // vẫn chiếm lịch tới hiện tại
    const next = (await book(admin, [dressM.id], kh.id, T0 + 3 * DAY + HOUR, T0 + 4 * DAY)).json();
    const dash = await admin.ok<any>('GET', '/reports/dashboard');
    expect(dash.careLate.map((c: any) => c.id)).toContain(care[0].id);
    expect(dash.blocked.map((x: any) => x.id)).toContain(next.id);
    expect((await admin.ok<any>('GET', `/rentals/${next.id}/handover-checks`)).blocking.join(' ')).toContain('đang giặt');
    const done = await admin.ok<any>('POST', `/care/${care[0].id}/complete`, { costMinor: 80_000, condition: 'good' });
    expect(done.status).toBe('done');
    expect((await admin.ok<any>('GET', `/assets/${dressM.id}`)).state).toBe('ready');
    expect((await admin.ok<any>('GET', `/rentals/${next.id}/handover-checks`)).blocking).toHaveLength(0);
  });

  it('BR-18 phiếu giặt / sửa lên lịch trước giữ lịch, không cho đặt chồng', async () => {
    await admin.ok<any>('POST', '/care', { assetId: dressM.id, kind: 'alteration', title: 'Bóp eo', startAt: T0 + DAY, endAt: T0 + DAY + 4 * HOUR });
    expect((await book(admin, [dressM.id], kh.id, T0 + DAY + HOUR, T0 + 2 * DAY)).statusCode).toBe(409);
  });
});

describe('BR-19 chi nhánh', () => {
  it('BR-19 nhân viên chi nhánh khác không thấy / không thao tác hiện vật và đơn', async () => {
    const b2 = (await admin.ok<any>('POST', '/branches', { name: 'CN2' })).id;
    await admin.ok('POST', '/admin/users', { username: 'nvb2', fullName: 'NV CN2', role: 'agent', password: 'nhanvien123', branchId: b2 });
    const nv = await Client.login(env, 'nvb2', 'nhanvien123');
    expect(await nv.ok<any[]>('GET', '/assets')).toHaveLength(0);
    expect((await nv.get(`/assets/${dressM.id}`)).statusCode).toBe(403);
    expect((await book(nv, [dressM.id], kh.id, T0, T0 + DAY)).statusCode).toBe(403);
    const r = (await book(admin, [dressM.id], kh.id, T0, T0 + DAY)).json();
    expect((await nv.get(`/rentals/${r.id}`)).statusCode).toBe(403);
    expect((await nv.ok<any>('GET', '/rentals')).total).toBe(0);
  });
});

describe('BR-20/22/23 ca, báo cáo, thanh lý', () => {
  it('BR-23 bán thanh lý: còn lịch đặt thì chặn; bán xong hiện vật đã thanh lý; BR-20 tiền vào ca', async () => {
    const r = (await book(admin, [vestL.id], kh.id, T0 + DAY, T0 + 2 * DAY)).json();
    await openShift(admin, 0);
    const sell = (key = idem()) => admin.post(`/assets/${vestL.id}/sell`, { priceMinor: 700_000, method: 'cash', buyer: 'Khách lẻ', reason: 'Vest cũ, thanh lý', idempotencyKey: key });
    expect((await sell()).json().code).toBe('ASSET_BOOKED');
    await admin.ok('POST', `/rentals/${r.id}/cancel`, { reason: 'Khách hủy' });
    const key = idem();
    const s1 = (await sell(key)).json();
    expect(s1.asset.state).toBe('sold');
    expect((await sell(key)).json().docNo).toBe(s1.docNo); // BR-15 gửi lại không bán hai lần
    const cur = await admin.ok<any>('GET', '/shifts/current');
    expect(cur.salesCashMinor).toBe(700_000);
    expect(cur.expectedCashMinor).toBe(700_000);
    expect((await book(admin, [vestL.id], kh.id, T0 + 3 * DAY, T0 + 4 * DAY)).json().code).toBe('ASSET_GONE');
    const sales = await admin.ok<any[]>('GET', '/reports/sales?from=2026-12-14&to=2026-12-14');
    expect(sales).toHaveLength(1);
    const sum = await admin.ok<any>('GET', '/reports/summary?from=2026-12-14&to=2026-12-14');
    expect(sum.salesMinor).toBe(700_000);
  });

  it('BR-20 đối soát ca: tiền mặt dự kiến gồm cọc, tiền thuê, trừ hoàn cọc', async () => {
    const r = await rented(T0, T0 + DAY); // mở ca 500.000, thu cọc 1.500.000 tiền mặt; tiền thuê 800.000
    env.clock.now = T0 + DAY;
    await returnAll(r);
    await admin.ok('POST', `/rentals/${r.id}/settle`, { refundMethod: 'cash', idempotencyKey: idem() });
    const cur = await admin.ok<any>('GET', '/shifts/current');
    expect(cur.depositCashMinor).toBe(1_500_000);
    expect(cur.depositRefundCashMinor).toBe(700_000);
    expect(cur.expectedCashMinor).toBe(500_000 + 1_500_000 - 700_000);
    expect((await admin.post(`/shifts/${cur.id}/close`, { countedCashMinor: 1_000_000 })).statusCode).toBe(422);
    expect((await admin.ok<any>('POST', `/shifts/${cur.id}/close`, { countedCashMinor: 1_300_000 })).diffMinor).toBe(0);
  });

  it('BR-22 doanh thu theo mẫu và từng hiện vật (chia theo tiền thuê, phụ phí gắn món), tỷ lệ sử dụng, lợi nhuận; xuất Excel', async () => {
    const r = await rented(T0, T0 + DAY); // váy 500.000 + vest 300.000
    await admin.ok('PATCH', `/rentals/${r.id}`, { discountMinor: 80_000, discountReason: 'Khách quen', reason: 'Giảm giá' });
    env.clock.now = T0 + DAY;
    await admin.ok('POST', `/rentals/${r.id}/return`, {
      ...inspection(),
      items: [
        { itemId: itemOf(r, dressM.id).id, condition: 'dirty', feeMinor: 100_000 },
        { itemId: itemOf(r, vestL.id).id, condition: 'ok' },
      ],
      customerConfirmed: true,
      clientKey: idem(),
    });
    const care = await admin.ok<any[]>('GET', `/care?assetId=${dressM.id}`);
    env.clock.now = T0 + DAY + 3 * HOUR;
    await admin.ok('POST', `/care/${care[0].id}/complete`, { costMinor: 40_000 });
    const rows = await admin.ok<any[]>('GET', '/reports/assets?from=2026-12-14&to=2026-12-15');
    const d = rows.find((a) => a.assetId === dressM.id);
    const v = rows.find((a) => a.assetId === vestL.id);
    // Giảm 80.000 chia theo 500:300 → 50.000 / 30.000
    expect(d.revenueMinor).toBe(500_000 - 50_000 + 100_000);
    expect(v.revenueMinor).toBe(300_000 - 30_000);
    expect(d.profitMinor).toBe(550_000 - 40_000);
    expect(d.rentedHours).toBe(24);
    expect(d.utilizationBp).toBeGreaterThan(0);
    const types = await admin.ok<any[]>('GET', '/reports/types?from=2026-12-14&to=2026-12-15');
    expect(types.find((t) => t.typeId === dressType.id)).toMatchObject({ pieces: 1, rentals: 1, revenueMinor: 550_000, careCostMinor: 40_000 });
    const xl = await admin.get('/reports/types?from=2026-12-14&to=2026-12-15&format=xlsx');
    expect(xl.statusCode).toBe(200);
    expect(String(xl.headers['content-type'])).toContain('spreadsheet');
    expect((await admin.get('/rentals?format=xlsx')).statusCode).toBe(200);
    expect((await admin.get('/assets?format=csv')).statusCode).toBe(200);
  });
});

describe('Dữ liệu mẫu', () => {
  it('thiết lập kèm dữ liệu mẫu chạy được và có đủ các trạng thái', async () => {
    const e2 = await makeEnv({ sample: true });
    try {
      const c = await Client.login(e2);
      const list = await c.ok<any>('GET', '/rentals');
      const st = new Set(list.items.map((i: any) => i.status));
      for (const s of ['closed', 'active', 'reserved', 'quote']) expect(st.has(s)).toBe(true);
      const dash = await c.ok<any>('GET', '/reports/dashboard');
      expect(dash.overdue.length).toBe(1);
      expect(dash.fittings.length).toBe(1);
      expect((await c.ok<any[]>('GET', '/outfit-sets')).length).toBe(2);
    } finally {
      await e2.close();
    }
  });
});
