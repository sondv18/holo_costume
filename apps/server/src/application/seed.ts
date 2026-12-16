// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ liệu mẫu để dùng thử (chọn trong màn Thiết lập lần đầu). Tên khách / giấy tờ đều là dữ liệu giả, có chữ "(mẫu)".
import type { Row } from '../db/database.ts';
import type { AppContext } from '../core/context.ts';
import { DAY_MS, HOUR_MS, type AssetTypeInput } from '@costume/shared';
import { loadActor } from './auth.ts';
import { bulkCreateAssets, saveBranch, saveSet, saveType } from './assets.ts';
import { completeCare, createCare } from './care.ts';
import { saveCustomer } from './partners.ts';
import { addCollateral, addPayment, createRental, handover, returnItems, settleRental } from './rentals.ts';
import { openShift } from './shifts.ts';

/** Chạy fn như thể đồng hồ đang ở thời điểm `at` (để dựng lịch sử mẫu). */
function at<T>(ctx: AppContext, t: number, fn: () => T): T {
  const old = ctx.opts.now;
  (ctx.opts as { now?: () => number }).now = () => t;
  try {
    return fn();
  } finally {
    (ctx.opts as { now?: () => number }).now = old;
  }
}

export function seedSampleData(ctx: AppContext, adminId: string): void {
  const actor = loadActor(ctx, adminId, 'seed')!;
  const now = ctx.now();
  const hourStart = now - (now % HOUR_MS);
  const main = ctx.db.get<Row>('SELECT id FROM branches WHERE store_id = ? ORDER BY code LIMIT 1', ctx.storeId())!.id as string;
  const b2 = saveBranch(ctx, actor, null, { name: 'Chi nhánh studio (mẫu)', address: null, phone: null, active: true });

  const T = (name: string, kind: AssetTypeInput['kind'], o: Partial<AssetTypeInput>) =>
    saveType(ctx, actor, null, {
      name,
      kind,
      description: null,
      rateHourMinor: null,
      rateDayMinor: 100_000,
      rateWeekMinor: null,
      depositMinor: 0,
      lateDayFeeMinor: null,
      cleaningHours: 24,
      cleaningFeeMinor: 0,
      replacementMinor: 0,
      accessories: [],
      active: true,
      ...o,
    });
  const wedding = T('Váy cưới đuôi cá ren Pháp (mẫu)', 'wedding', {
    rateDayMinor: 1_500_000,
    rateWeekMinor: 6_000_000,
    depositMinor: 3_000_000,
    cleaningHours: 48,
    cleaningFeeMinor: 300_000,
    replacementMinor: 15_000_000,
    accessories: [
      { name: 'Voan cưới', feeMinor: 200_000 },
      { name: 'Găng tay ren', feeMinor: 100_000 },
      { name: 'Váy lót phồng', feeMinor: 300_000 },
    ],
  });
  const aodai = T('Áo dài cưới gấm đỏ (mẫu)', 'aodai', {
    rateDayMinor: 400_000,
    depositMinor: 1_000_000,
    cleaningFeeMinor: 100_000,
    replacementMinor: 3_000_000,
    accessories: [{ name: 'Mấn / khăn đóng', feeMinor: 150_000 }],
  });
  const vest = T('Vest nam xanh than (mẫu)', 'vest', {
    rateDayMinor: 300_000,
    rateWeekMinor: 1_500_000,
    depositMinor: 1_000_000,
    cleaningFeeMinor: 80_000,
    replacementMinor: 4_000_000,
    accessories: [
      { name: 'Cà vạt', feeMinor: 100_000 },
      { name: 'Nơ cổ', feeMinor: 80_000 },
    ],
  });
  const party = T('Đầm dạ hội kim sa (mẫu)', 'party', { rateHourMinor: 100_000, rateDayMinor: 500_000, depositMinor: 1_500_000, cleaningFeeMinor: 120_000, replacementMinor: 5_000_000 });
  const costume = T('Hóa trang Halloween phù thủy (mẫu)', 'costume', { rateDayMinor: 150_000, depositMinor: 300_000, cleaningHours: 12, cleaningFeeMinor: 50_000, replacementMinor: 800_000, accessories: [{ name: 'Mũ phù thủy', feeMinor: 80_000 }] });
  const crown = T('Vương miện pha lê (mẫu)', 'accessory', { rateDayMinor: 100_000, depositMinor: 200_000, cleaningHours: 2, replacementMinor: 600_000 });

  const B = (typeId: string, lines: { size: string; color?: string; quantity: number }[], branchId = main) =>
    bulkCreateAssets(ctx, actor, { typeId, branchId, lines: lines.map((l) => ({ ...l, color: l.color ?? null })), condition: 'good', purchaseCostMinor: null });
  const [wS, wM1, wM2, wL] = B(wedding, [{ size: 'S', color: 'Trắng', quantity: 1 }, { size: 'M', color: 'Trắng', quantity: 2 }, { size: 'L', color: 'Kem', quantity: 1 }]) as [string, string, string, string];
  const aodaiIds = B(aodai, [{ size: 'S', color: 'Đỏ', quantity: 2 }, { size: 'M', color: 'Đỏ', quantity: 2 }, { size: 'L', color: 'Hồng', quantity: 1 }]);
  const vestIds = B(vest, [{ size: 'M', quantity: 2 }, { size: 'L', quantity: 2 }, { size: 'XL', quantity: 1 }]);
  B(party, [{ size: 'S', color: 'Bạc', quantity: 1 }, { size: 'M', color: 'Vàng', quantity: 1 }], b2);
  const costumeIds = B(costume, [{ size: 'Free', color: 'Đen', quantity: 3 }]);
  const crownIds = B(crown, [{ size: 'Free', quantity: 2 }]);
  saveSet(ctx, actor, null, { name: 'Bộ cưới cô dâu chú rể (mẫu)', typeIds: [wedding, vest, crown], note: 'Váy cưới + vest + vương miện', active: true });
  saveSet(ctx, actor, null, { name: 'Bộ áo dài ăn hỏi (mẫu)', typeIds: [aodai, crown], note: null, active: true });

  const C = (name: string, phone: string, n: string, heightCm: number, weightKg: number) =>
    saveCustomer(ctx, actor, null, {
      name,
      phone,
      idNo: `DEMO${n}`,
      heightCm,
      weightKg,
      sizeNote: null,
      birthYear: 1996,
      address: null,
      note: 'Khách mẫu',
      blacklisted: false,
      active: true,
    });
  const kh1 = C('Chị Mai (mẫu)', '0900000001', '0001', 160, 50);
  const kh2 = C('Anh Hùng (mẫu)', '0900000002', '0002', 172, 68);
  const kh3 = C('Chị Thảo (mẫu)', '0900000003', '0003', 155, 46);

  const insp = { accessories: [] as string[], conditionNote: null, note: null, photos: [], signedBy: null };
  // Lịch sử: đơn cưới đã thuê và quyết toán tuần trước (vest trả bẩn nặng)
  const t0 = hourStart - 9 * DAY_MS;
  at(ctx, t0 - HOUR_MS, () => openShift(ctx, actor, 0));
  const r1 = at(ctx, t0 - HOUR_MS, () => createRental(ctx, actor, { customerId: kh2, assetIds: [wM1, vestIds[2]!], startAt: t0, endAt: t0 + 2 * DAY_MS, quoteOnly: false, discountMinor: 0, clientKey: 'seed-r1-create' }, null)).id;
  at(ctx, t0 - HOUR_MS / 2, () => addPayment(ctx, actor, r1, { kind: 'deposit', method: 'cash', amountMinor: 4_000_000, idempotencyKey: 'seed-r1-dep' }));
  at(ctx, t0, () => handover(ctx, actor, r1, { ...insp, accessories: ['Voan cưới', 'Găng tay ren', 'Váy lót phồng', 'Cà vạt'], itemCount: 2, docsVerified: true, clientKey: 'seed-r1-ho' }, null));
  const items1 = ctx.db.all<Row>('SELECT id, asset_id FROM rental_items WHERE rental_id = ? ORDER BY sort', r1);
  at(ctx, t0 + 2 * DAY_MS + 2 * HOUR_MS, () =>
    returnItems(ctx, actor, r1, {
      ...insp,
      items: [
        { itemId: items1[0]!.id, condition: 'ok' },
        { itemId: items1[1]!.id, condition: 'dirty', note: 'Dính rượu vang' },
      ],
      missingAccessories: [],
      customerConfirmed: true,
      signedBy: 'Anh Hùng (mẫu)',
      clientKey: 'seed-r1-ret',
    }),
  );
  at(ctx, t0 + 2 * DAY_MS + 3 * HOUR_MS, () => settleRental(ctx, actor, r1, { collectMethod: 'cash', refundMethod: 'cash', idempotencyKey: 'seed-r1-settle' }));
  for (const c of ctx.db.all<Row>("SELECT id FROM care_orders WHERE rental_id = ? AND status = 'in_progress'", r1)) {
    at(ctx, t0 + 3 * DAY_MS, () => completeCare(ctx, actor, c.id, { costMinor: 60_000 }));
  }
  ctx.db.run("UPDATE shifts SET status = 'closed', closed_at = ?, expected_cash_minor = 0, counted_cash_minor = 0, diff_minor = 0 WHERE store_id = ? AND status = 'open'", t0 + 3 * DAY_MS, ctx.storeId());

  // Ca hiện tại
  openShift(ctx, actor, 2_000_000);
  // Đang thuê: áo dài ăn hỏi nhận hôm qua, trả ngày mai
  const s2 = hourStart - DAY_MS;
  const r2 = at(ctx, s2 - HOUR_MS, () => createRental(ctx, actor, { customerId: kh1, assetIds: [aodaiIds[0]!, crownIds[0]!], startAt: s2, endAt: s2 + 2 * DAY_MS, quoteOnly: false, discountMinor: 0, occasion: 'Lễ ăn hỏi', clientKey: 'seed-r2-create' }, null)).id;
  at(ctx, s2 - HOUR_MS / 2, () => addPayment(ctx, actor, r2, { kind: 'deposit', method: 'bank_transfer', amountMinor: 1_200_000, idempotencyKey: 'seed-r2-dep' }));
  at(ctx, s2 - HOUR_MS / 2, () => addCollateral(ctx, actor, r2, { kind: 'id_card', description: 'CCCD bản gốc DEMO0001 (mẫu)' }));
  at(ctx, s2, () => handover(ctx, actor, r2, { ...insp, accessories: ['Mấn / khăn đóng'], itemCount: 2, docsVerified: true, clientKey: 'seed-r2-ho' }, null));
  // Hóa trang đang thuê quá hạn (2 bộ)
  const s3 = hourStart - 3 * DAY_MS;
  const r3 = at(ctx, s3, () => createRental(ctx, actor, { customerId: kh3, assetIds: [costumeIds[0]!, costumeIds[1]!], startAt: s3, endAt: hourStart - 26 * HOUR_MS, quoteOnly: false, discountMinor: 0, occasion: 'Tiệc Halloween', clientKey: 'seed-r3-create' }, null)).id;
  at(ctx, s3, () => addPayment(ctx, actor, r3, { kind: 'deposit', method: 'cash', amountMinor: 600_000, idempotencyKey: 'seed-r3-dep' }));
  at(ctx, s3, () => handover(ctx, actor, r3, { ...insp, accessories: ['Mũ phù thủy'], itemCount: 2, docsVerified: true, clientKey: 'seed-r3-ho' }, null));
  // Đặt trước: bộ cưới nhận chiều nay, có lịch thử đồ sáng nay; áo dài tuần sau; báo giá vest
  createRental(
    ctx,
    actor,
    { customerId: kh3, assetIds: [wS, vestIds[0]!, crownIds[1]!], startAt: hourStart + 5 * HOUR_MS, endAt: hourStart + 5 * HOUR_MS + 2 * DAY_MS, fittingAt: hourStart + HOUR_MS, quoteOnly: false, discountMinor: 0, occasion: 'Chụp ảnh cưới', clientKey: 'seed-r4-create' },
    null,
  );
  createRental(ctx, actor, { customerId: kh2, assetIds: [aodaiIds[2]!], startAt: hourStart + 5 * DAY_MS, endAt: hourStart + 6 * DAY_MS, quoteOnly: false, discountMinor: 0, clientKey: 'seed-r5-create' }, null);
  createRental(ctx, actor, { customerId: kh1, assetIds: [vestIds[3]!], startAt: hourStart + 2 * DAY_MS, endAt: hourStart + 4 * DAY_MS, quoteOnly: true, discountMinor: 0, clientKey: 'seed-r6-create' }, null);
  // Phiếu sửa: váy cưới L sửa đường ren
  createCare(ctx, actor, { assetId: wL, kind: 'repair', title: 'Khâu lại đường ren tà váy (mẫu)', startAt: hourStart + 3 * DAY_MS, endAt: hourStart + 4 * DAY_MS, vendor: 'Tiệm may mẫu', estimatedCostMinor: 200_000 });
  void wM2;
}
