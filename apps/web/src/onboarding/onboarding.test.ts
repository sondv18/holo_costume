// SPDX-License-Identifier: GPL-3.0-or-later
// Kiểm thử module Hướng dẫn: lưu trữ, lọc vai trò, checklist, What's New, bản dịch và selector data-tour.
// Chỉ nạp các file thuần (không React, không Driver.js).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLE_PERMISSIONS } from '@costume/shared';
import { OnbStorage, normalize, storageKey, type KV } from './storage.ts';
import {
  autoStartJourney,
  autoStartTour,
  canView,
  checklistProgress,
  computeChecklist,
  journeySegments,
  nextPos,
  prevPos,
  resumePosition,
  routeAt,
  routeMatches,
  segmentForRoute,
  startStepForRoute,
  stepCounter,
  gatedSteps,
  stepsForDevice,
  tourStatus,
  toursForRoute,
  visibleTours,
} from './registry.ts';
import { compareVersions, pendingWhatsNew } from './version.ts';
import { CHECKLIST, CHECKLIST_PERM, FULL_JOURNEY, JOURNEYS, TOURS } from './tours/index.ts';
import EN from './i18n.en.ts';
import type { TourDef, TourStep, Viewer } from './types.ts';

const memKV = (): KV & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};
const viewer = (role: 'admin' | 'manager' | 'agent' | 'technician'): Viewer => ({ role, permissions: ROLE_PERMISSIONS[role] });

describe('Storage (localStorage theo tài khoản + cửa hàng)', () => {
  it('khóa tách theo app, cửa hàng, tài khoản', () => {
    expect(storageKey('costume', 'S1', 'U1')).toBe('holo.onb.v1:costume:S1:U1');
    const kv = memKV();
    const a = new OnbStorage('costume', 'S1', 'U1', kv);
    const b = new OnbStorage('costume', 'S1', 'U2', kv);
    a.markSeen('sales', 1, true, 100);
    expect(a.isSeen('sales')).toBe(true);
    expect(b.isSeen('sales')).toBe(false);
    expect(new OnbStorage('costume', 'S1', 'U1', kv).get().seen.sales).toEqual({ at: 100, v: 1, completed: true });
  });

  it('dữ liệu hỏng / thiếu trường / sai kiểu => mặc định, không ném lỗi', () => {
    const kv = memKV();
    kv.setItem(storageKey('costume', 'S', 'U'), '{không phải json');
    const s = new OnbStorage('costume', 'S', 'U', kv);
    expect(s.get().enabled).toBe(true);
    expect(normalize({ enabled: 'x', seen: { a: { at: 'x' }, b: { at: 5 } }, events: { e: 'x', f: 3 }, checklist: null, lastVersion: 3 })).toEqual({
      enabled: true,
      seen: { b: { at: 5, v: 1, completed: false } },
      events: { f: 3 },
      checklist: { hidden: false, collapsed: false },
      lastVersion: null,
      resume: null,
    });
    expect(normalize({ resume: { journeyId: 'j', tourId: 't', step: -1 } }).resume).toBeNull();
    expect(normalize({ resume: { journeyId: 'j', tourId: 't', step: 2, at: 5 } }).resume).toEqual({ journeyId: 'j', tourId: 't', step: 2, at: 5 });
  });

  it('ghi lỗi (hết dung lượng) vẫn giữ trạng thái trong phiên', () => {
    const kv = memKV();
    kv.setItem = () => {
      throw new Error('QuotaExceeded');
    };
    const s = new OnbStorage('costume', 'S', 'U', kv);
    s.setEnabled(false);
    expect(s.get().enabled).toBe(false);
  });

  it('sự kiện chỉ ghi lần đầu; reset giữ công tắc bật và phiên bản', () => {
    const s = new OnbStorage('costume', 'S', 'U', memKV());
    s.recordEvent('visit:/reports', 1);
    s.recordEvent('visit:/reports', 2);
    expect(s.get().events['visit:/reports']).toBe(1);
    s.setLastVersion('2.0.2');
    s.setEnabled(false);
    s.setChecklist({ hidden: true });
    s.markSeen('welcome');
    s.setResume({ journeyId: 'j', tourId: 'sales', step: 1, at: 1 });
    let calls = 0;
    s.subscribe(() => calls++);
    s.reset();
    expect(calls).toBe(1);
    expect(s.get()).toEqual({ enabled: true, seen: {}, events: {}, checklist: { hidden: false, collapsed: false }, lastVersion: '2.0.2', resume: null });
  });

  it('phiên bản nội dung tour: xem bản cũ => "Có cập nhật"', () => {
    const s = new OnbStorage('costume', 'S', 'U', memKV());
    const t: TourDef = { id: 'x', title: 'X', summary: '', steps: [], version: 2 };
    expect(tourStatus(t, s.get())).toBe('new');
    s.markSeen('x', 1);
    expect(tourStatus(t, s.get())).toBe('updated');
    expect(s.isSeen('x', 2)).toBe(false);
    s.markSeen('x', 2);
    expect(tourStatus(t, s.get())).toBe('seen');
  });
});

describe('Registry: lọc theo vai trò / quyền / màn', () => {
  const ids = (v: Viewer) => visibleTours(TOURS, v).map((t) => t.id);

  it('nhân viên cho thuê và kỹ thuật chỉ thấy tour màn mình được dùng', () => {
    expect(ids(viewer('agent')).sort()).toEqual(['calendar', 'care', 'customers', 'handover', 'rental-new', 'shifts', 'welcome'].sort());
    expect(ids(viewer('technician')).sort()).toEqual(['calendar', 'care', 'handover', 'welcome'].sort());
  });
  it('quản lý không thấy tour cần quyền cài đặt', () => {
    const m = ids(viewer('manager'));
    expect(m).toEqual(expect.arrayContaining(['asset-types', 'assets', 'customers', 'rental-new', 'handover', 'reports']));
    expect(m).not.toContain('store-info');
    expect(m).not.toContain('printing');
  });
  it('chủ cửa hàng thấy tất cả', () => {
    expect(ids(viewer('admin')).length).toBe(TOURS.length);
  });
  it('vai trò + quyền phải thỏa cả hai; chưa đăng nhập => không thấy gì', () => {
    const t: TourDef = { id: 'a', title: '', summary: '', roles: ['manager'], perms: ['reports.view'], steps: [] };
    expect(canView(t, viewer('manager'))).toBe(true);
    expect(canView(t, viewer('admin'))).toBe(false);
    expect(canView(t, { role: 'manager', permissions: [] })).toBe(false);
    expect(canView(t, null)).toBe(false);
  });
  it('khớp màn theo từng đoạn đường dẫn', () => {
    expect(routeMatches('/', '/')).toBe(true);
    expect(routeMatches('/', '/rentals')).toBe(false);
    expect(routeMatches('/rentals', '/rentals')).toBe(true);
    expect(routeMatches('/rentals', '/rentals/abc')).toBe(true);
    expect(routeMatches('/assets', '/asset-types')).toBe(false);
  });
  it('nút ❓: tour của màn hiện tại, đã lọc quyền, không gồm What\'s New', () => {
    expect(toursForRoute(TOURS, '/calendar', viewer('agent')).map((t) => t.id)).toEqual(['calendar']);
    expect(toursForRoute(TOURS, '/assets', viewer('agent'))).toEqual([]);
    expect(toursForRoute(TOURS, '/assets', viewer('admin')).map((t) => t.id)).toEqual(['assets']);
    expect(toursForRoute(TOURS, '/asset-types', viewer('manager')).map((t) => t.id)).toEqual(['asset-types']);
    // chi tiết đơn thuê: tour Giao / nhận đồ
    expect(toursForRoute(TOURS, '/rentals/abc', viewer('technician')).map((t) => t.id)).toEqual(['handover']);
  });
  it('hành trình đầy đủ tự hiện lần đầu cho chủ cửa hàng, không cho nhân viên; tắt hướng dẫn => không tự hiện', () => {
    const s = new OnbStorage('costume', 'S', 'U', memKV());
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('admin'), s.get())?.id).toBe(FULL_JOURNEY.id);
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('agent'), s.get())).toBeNull();
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('technician'), s.get())).toBeNull();
    expect(autoStartTour(TOURS, viewer('admin'), s.get())).toBeNull(); // tour lẻ không tự hiện
    s.markSeen(FULL_JOURNEY.id);
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('admin'), s.get())).toBeNull();
    s.reset();
    s.setEnabled(false);
    expect(autoStartJourney(JOURNEYS, TOURS, viewer('admin'), s.get())).toBeNull();
  });
});

describe('Hành trình liền mạch qua nhiều màn', () => {
  const ids = (v: Viewer) => journeySegments(FULL_JOURNEY, TOURS, v).map((t) => t.id);
  const tour = (id: string) => TOURS.find((x) => x.id === id)!;

  it('thứ tự nghiệp vụ cho thuê trang phục; màn không có quyền bị bỏ qua', () => {
    expect(ids(viewer('admin'))).toEqual(['welcome', 'store-info', 'asset-types', 'assets', 'customers', 'calendar', 'rental-new', 'handover', 'care', 'shifts', 'reports']);
    expect(ids(viewer('manager'))).toEqual(['welcome', 'asset-types', 'assets', 'customers', 'calendar', 'rental-new', 'handover', 'care', 'shifts', 'reports']);
    expect(ids(viewer('agent'))).toEqual(['welcome', 'customers', 'calendar', 'rental-new', 'handover', 'care', 'shifts']);
    expect(ids(viewer('technician'))).toEqual(['welcome', 'calendar', 'handover', 'care']);
    expect(journeySegments({ id: 'x', title: '', summary: '', tourIds: ['khong-co', 'handover'] }, TOURS, viewer('agent')).map((x) => x.id)).toEqual(['handover']);
  });

  it('chuyển bước qua màn: hết màn này sang bước đầu màn kế; lùi ở bước đầu về bước cuối màn trước; màn rỗng bị nhảy qua', () => {
    const lens = [3, 0, 2];
    expect(nextPos(lens, { seg: 0, step: 1 })).toEqual({ seg: 0, step: 2 });
    expect(nextPos(lens, { seg: 0, step: 2 })).toEqual({ seg: 2, step: 0 });
    expect(nextPos(lens, { seg: 2, step: 1 })).toBeNull();
    expect(prevPos(lens, { seg: 2, step: 0 })).toEqual({ seg: 0, step: 2 });
    expect(prevPos(lens, { seg: 0, step: 0 })).toBeNull();
  });

  it('bắt đầu từ màn hiện tại (nút ❓ ở màn giữa chạy màn đó → hết)', () => {
    const segs = journeySegments(FULL_JOURNEY, TOURS, viewer('admin'));
    expect(segmentForRoute(segs, '/')).toBe(0);
    expect(segmentForRoute(segs, '/asset-types')).toBe(2);
    expect(segmentForRoute(segs, '/assets')).toBe(3);
    expect(segmentForRoute(segs, '/calendar')).toBe(5);
    // /rentals/new thuộc màn Tạo đơn thuê (đứng trước Giao / nhận đồ), /rentals/<id> thuộc Giao / nhận đồ
    expect(segmentForRoute(segs, '/rentals/new')).toBe(6);
    expect(segmentForRoute(segs, '/rentals/abc')).toBe(7);
    expect(segmentForRoute(segs, '/rentals')).toBe(7);
    expect(segmentForRoute(segs, '/care')).toBe(8);
    expect(segmentForRoute(segs, '/maintenance')).toBe(-1);
    const h = tour('handover');
    const steps = stepsForDevice(h, true);
    expect(startStepForRoute(h, steps, '/rentals')).toBe(0);
    expect(routeAt(h, steps, 3)).toBe('/rentals?status=');
    // từ màn Tạo đơn thuê (/rentals/new) sang Giao / nhận đồ phải chuyển trang
    expect(routeMatches(routeAt(h, steps, 0)!, '/rentals/new')).toBe(false);
    expect(routeAt(tour('welcome'), stepsForDevice(tour('welcome'), true), 0)).toBe('/');
  });

  it('tiếp tục từ chỗ dừng: quy về bước theo thiết bị; màn không còn (đổi quyền) => từ đầu', () => {
    const segs = journeySegments(FULL_JOURNEY, TOURS, viewer('admin'));
    const r = (tourId: string, step: number) => ({ journeyId: FULL_JOURNEY.id, tourId, step, at: 1 });
    expect(resumePosition(segs, r('assets', 2), true, FULL_JOURNEY.id)).toEqual({ seg: 3, step: 2 });
    // bước 'calendar-legend' chỉ có trên máy tính (bước 2/3): trên điện thoại tiếp ở bước sau đó
    const cal = tour('calendar');
    expect(cal.steps[1]!.device).toBe('desktop');
    expect(resumePosition(segs, r('calendar', 1), true, FULL_JOURNEY.id)).toEqual({ seg: 5, step: 1 });
    expect(resumePosition(segs, r('calendar', 1), false, FULL_JOURNEY.id)).toEqual({ seg: 5, step: 1 });
    const tech = journeySegments(FULL_JOURNEY, TOURS, viewer('technician'));
    expect(resumePosition(tech, r('assets', 1), true, FULL_JOURNEY.id)).toBeNull();
    expect(resumePosition(segs, r('assets', 1), true, 'khac')).toBeNull();
    expect(resumePosition(segs, null, true, FULL_JOURNEY.id)).toBeNull();
  });

  it('bước chờ mở bản ghi vẫn tính vào tổng, chỉ ngay sau bước có advanceWhen', () => {
    const x = { id: 'x', title: 'X', routes: ['/rentals'], steps: [] } as unknown as TourDef;
    const steps = [
      { title: 'Danh sách', target: 'list' },
      { title: 'Bấm vào một đơn', target: 'row', advanceWhen: { appear: 'rental-detail' } },
      { title: 'Chi tiết', target: 'rental-detail', optional: true },
      { title: 'Bàn giao', target: 'handover', optional: true },
      { title: 'Lọc', target: 'filter' },
      { title: 'Ghi chú', target: 'note', optional: true },
    ] as TourStep[];
    expect([...gatedSteps(x, steps)]).toEqual([2, 3]);
    // tổng không đổi khi bước chờ hiện ra; bấm Tiếp không mở đơn thì mới bỏ khỏi tổng
    expect(stepCounter(6, new Set([5]), 1)).toEqual({ current: 2, total: 5 });
    expect(stepCounter(6, new Set([5]), 2)).toEqual({ current: 3, total: 5 });
    expect(stepCounter(6, new Set([2, 3, 5]), 4)).toEqual({ current: 3, total: 3 });
  });

  it('tour Giao / nhận đồ: các bước trong đơn thuê là bước chờ mở đơn', () => {
    const h = tour('handover');
    const steps = stepsForDevice(h, true);
    const gated = [...gatedSteps(h, steps)].map((i) => steps[i]!.target);
    expect(gated).toEqual(['rental-actions', 'rental-items', 'rental-payments']);
  });

  it('bộ đếm bước không tính bước bị bỏ qua', () => {
    // tour Giao / nhận đồ khi chưa mở đơn: hai bước trong đơn (2, 3) bị bỏ => "Bước 2/2" ở bước 1
    expect(stepCounter(4, new Set([2, 3]), 1)).toEqual({ current: 2, total: 2 });
    expect(stepCounter(4, new Set(), 0)).toEqual({ current: 1, total: 4 });
    expect(stepCounter(5, new Set([4]), 3)).toEqual({ current: 4, total: 4 });
  });

  it('mỗi màn trong hành trình có tên ngắn (nút "Tiếp: <màn> →") và màn đầu', () => {
    for (const id of FULL_JOURNEY.tourIds) {
      expect(tour(id).screen, id).toBeTruthy();
      expect(tour(id).routes?.length, id).toBeGreaterThan(0);
      expect(tour(id).steps[0]!.route, id).toBeTruthy();
    }
  });
});

describe('Checklist người mới (tính từ dữ liệu thật)', () => {
  it('6 việc, chỉ chủ cửa hàng thấy', () => {
    expect(CHECKLIST.map((c) => c.id)).toEqual(['store-info', 'first-asset', 'first-rental', 'handover', 'print', 'reports']);
    expect(ROLE_PERMISSIONS.admin).toContain(CHECKLIST_PERM);
    expect(ROLE_PERMISSIONS.manager).not.toContain(CHECKLIST_PERM);
    expect(ROLE_PERMISSIONS.agent).not.toContain(CHECKLIST_PERM);
    expect(ROLE_PERMISSIONS.technician).not.toContain(CHECKLIST_PERM);
  });

  it('việc có dữ kiện: chỉ xong theo dữ liệu, xem tour không tính', () => {
    const s = new OnbStorage('costume', 'S', 'U', memKV());
    s.markSeen('assets');
    const rows = computeChecklist(CHECKLIST, { hasAsset: false, storeInfo: undefined }, s.get());
    expect(rows.find((r) => r.id === 'first-asset')!.done).toBe(false);
    const rows2 = computeChecklist(CHECKLIST, { hasAsset: true, storeInfo: true, hasRental: true, hasHandover: true }, s.get());
    expect(rows2.filter((r) => r.done).map((r) => [r.id, r.source])).toEqual([
      ['store-info', 'data'],
      ['first-asset', 'data'],
      ['first-rental', 'data'],
      ['handover', 'data'],
    ]);
  });

  it('việc không suy ra được từ dữ liệu: xong khi xem tour hoặc quan sát điều hướng', () => {
    const s = new OnbStorage('costume', 'S', 'U', memKV());
    const get = () => computeChecklist(CHECKLIST, {}, s.get());
    expect(get().find((r) => r.id === 'print')!.done).toBe(false);
    s.markSeen('printing');
    expect(get().find((r) => r.id === 'print')).toMatchObject({ done: true, source: 'tour' });
    s.recordEvent('visit:/reports');
    expect(get().find((r) => r.id === 'reports')).toMatchObject({ done: true, source: 'event' });
    expect(checklistProgress(get())).toEqual({ done: 2, total: 6, complete: false });
  });

  it('hoàn thành đủ 6 việc', () => {
    const s = new OnbStorage('costume', 'S', 'U', memKV());
    s.recordEvent('print:rental');
    s.recordEvent('visit:/reports');
    const rows = computeChecklist(CHECKLIST, { hasAsset: true, storeInfo: true, hasRental: true, hasHandover: true }, s.get());
    expect(checklistProgress(rows).complete).toBe(true);
  });
});

describe("What's New theo số phiên bản", () => {
  const wn = (v: string): TourDef => ({ id: 'wn-' + v, title: '', summary: '', whatsNewVersion: v, steps: [] });
  const list = [wn('2.0.2'), wn('2.1.0'), wn('2.0.10')];
  it('so sánh phiên bản theo số', () => {
    expect(compareVersions('2.0.10', '2.0.9')).toBe(1);
    expect(compareVersions('2.0.2', '2.0.2')).toBe(0);
    expect(compareVersions('2.0', '2.0.1')).toBe(-1);
  });
  it('chỉ hiện sau khi cập nhật, một lần, lấy bản mới nhất trong khoảng', () => {
    expect(pendingWhatsNew(list, null, '2.0.2')).toBeNull(); // người dùng mới: không hiện
    expect(pendingWhatsNew(list, '2.0.2', '2.0.2')).toBeNull(); // chưa cập nhật
    expect(pendingWhatsNew(list, '2.0.1', '2.0.2')?.id).toBe('wn-2.0.2');
    expect(pendingWhatsNew(list, '2.0.1', '2.0.10')?.id).toBe('wn-2.0.10');
    expect(pendingWhatsNew(list, '2.0.1', '3.0.0')?.id).toBe('wn-2.1.0');
    expect(pendingWhatsNew(list, '2.1.0', '3.0.0')).toBeNull();
  });
  it('không có tour "Có gì mới" cho phiên bản chưa phát hành (0.1.0 là bản đầu tiên, chưa có tour nào)', () => {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as { version: string };
    for (const t of TOURS) if (t.whatsNewVersion) expect(compareVersions(t.whatsNewVersion, pkg.version), t.id).toBeLessThanOrEqual(0);
  });
});

describe('Nội dung tour', () => {
  it('mã tour không trùng, mỗi tour có bước, checklist trỏ tới tour có thật', () => {
    const ids = TOURS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of TOURS) expect(t.steps.length, t.id).toBeGreaterThan(0);
    for (const c of CHECKLIST) expect(ids, c.id).toContain(c.tourId);
  });

  it('mọi câu hiển thị đều có bản dịch tiếng Anh', () => {
    const texts = new Set<string>();
    for (const t of TOURS) {
      texts.add(t.title).add(t.summary);
      for (const s of t.steps) texts.add(s.title).add(s.body);
    }
    for (const c of CHECKLIST) texts.add(c.title);
    for (const j of JOURNEYS) texts.add(j.title).add(j.summary);
    for (const t of TOURS) if (t.screen) texts.add(t.screen);
    const missing = [...texts].filter((x) => EN[x] === undefined);
    expect(missing).toEqual([]);
  });

  it('mọi câu t()/ot() trong giao diện module có bản dịch', () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const src = ['components.tsx', 'engine.ts'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    const keys = [...src.matchAll(/\bot\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]!.replace(/\\'/g, "'"));
    expect(keys.length).toBeGreaterThan(10);
    expect(keys.filter((k) => EN[k] === undefined)).toEqual([]);
  });
});

describe('Selector data-tour có trong giao diện', () => {
  // Kiểm tra tĩnh: mỗi tên data-tour mà tour dùng phải được gắn trong mã nguồn giao diện.
  // Gắn bằng data-tour="..." trong JSX hoặc thuộc tính tour="..." của Card / Table / Modal (components/ui.tsx).
  // Kiểm tra trên màn hình thật (máy tính + điện thoại): scripts/tour-e2e.ts (Playwright).
  const webSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx$/.test(e.name)) files.push(p);
    }
  };
  walk(webSrc);
  const declared = new Set<string>();
  for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/(?:data-tour|\btour)="([^"]+)"/g)) declared.add(m[1]!);

  for (const t of TOURS) {
    it(`tour ${t.id}`, () => {
      const missing: string[] = [];
      for (const s of t.steps) {
        const names = s.target ? (Array.isArray(s.target) ? s.target : [s.target]) : [];
        if (names.length && !names.some((n) => declared.has(n))) missing.push(names.join(' | '));
        if (s.advanceWhen?.appear && !declared.has(s.advanceWhen.appear)) missing.push(s.advanceWhen.appear);
        for (const n of names) if (!declared.has(n)) expect.soft(declared.has(n), `data-tour="${n}" (tour ${t.id})`).toBe(true);
      }
      expect(missing).toEqual([]);
    });
  }
});
