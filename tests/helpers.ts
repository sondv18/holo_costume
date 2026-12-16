// SPDX-License-Identifier: GPL-3.0-or-later
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { Db } from '../apps/server/src/db/database.ts';
import { AppContext } from '../apps/server/src/core/context.ts';
import { buildApp } from '../apps/server/src/http/app.ts';
import { backupIdle } from '../apps/server/src/application/backup.ts';

export interface TestEnv {
  app: FastifyInstance;
  ctx: AppContext;
  dir: string;
  clock: { now: number };
  close: () => Promise<void>;
}

export async function makeEnv(opts: { sample?: boolean; file?: boolean } = {}): Promise<TestEnv> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coholo-'));
  const db = new Db(opts.file ? path.join(dir, 'costume.db') : ':memory:');
  db.migrate();
  const clock = { now: Date.UTC(2026, 11, 14, 3, 0, 0) }; // 10:00 giờ VN
  const ctx = new AppContext(db, { dataDir: dir, version: '0.0.0-test', now: () => clock.now, launcherToken: 'launcher-test-token' });
  const app = await buildApp(ctx, { logger: false, port: 47999 });
  await app.ready();
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/setup',
    headers: { host: '127.0.0.1:47999' },
    payload: {
      storeName: 'Cửa hàng Test',
      adminUsername: 'admin',
      adminFullName: 'Chủ cửa hàng',
      adminPassword: 'admin12345',
      adminPin: '1234',
      sampleData: opts.sample ?? false,
    },
  });
  if (res.statusCode !== 200) throw new Error('setup failed: ' + res.body);
  // Kiểm thử tua đồng hồ nhiều ngày: phiên đăng nhập không hết hạn giữa chừng
  ctx.setSetting('sessionIdleHours', 24 * 60);
  return {
    app,
    ctx,
    dir,
    clock,
    close: async () => {
      await backupIdle();
      await app.close();
      ctx.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export class Client {
  cookie = '';
  csrf = '';
  constructor(private readonly env: TestEnv) {}

  static async login(env: TestEnv, username = 'admin', password = 'admin12345'): Promise<Client> {
    const c = new Client(env);
    const r = await env.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { host: '127.0.0.1:47999' }, payload: { username, password } });
    if (r.statusCode !== 200) throw new Error('login failed: ' + r.body);
    const sc = r.headers['set-cookie'];
    c.cookie = (Array.isArray(sc) ? sc[0] : sc)!.split(';')[0]!;
    const me = await c.get('/auth/me');
    c.csrf = me.json().csrfToken;
    return c;
  }

  async req(method: string, url: string, payload?: unknown, headers: Record<string, string> = {}) {
    return this.env.app.inject({
      method: method as any,
      url: '/api/v1' + url,
      headers: { host: '127.0.0.1:47999', cookie: this.cookie, 'x-csrf-token': this.csrf, ...headers },
      payload: payload as any,
    });
  }
  get(url: string, headers?: Record<string, string>) {
    return this.req('GET', url, undefined, headers);
  }
  post(url: string, payload?: unknown, headers?: Record<string, string>) {
    return this.req('POST', url, payload ?? {}, headers);
  }
  put(url: string, payload?: unknown, headers?: Record<string, string>) {
    return this.req('PUT', url, payload, headers);
  }
  patch(url: string, payload?: unknown, headers?: Record<string, string>) {
    return this.req('PATCH', url, payload, headers);
  }
  del(url: string, headers?: Record<string, string>) {
    return this.req('DELETE', url, undefined, headers);
  }
  /** Gọi và yêu cầu mã thành công, trả JSON. */
  async ok<T = any>(method: string, url: string, payload?: unknown, headers?: Record<string, string>): Promise<T> {
    const r = await this.req(method, url, payload ?? (method === 'GET' ? undefined : {}), headers);
    if (r.statusCode >= 300) throw new Error(`${method} ${url} -> ${r.statusCode} ${r.body}`);
    return r.json() as T;
  }
}

let keySeq = 0;
export const idem = () => `test-key-${Date.now()}-${++keySeq}`;

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export async function openShift(c: Client, cash = 500000) {
  return c.ok<any>('POST', '/shifts/open', { openingCashMinor: cash });
}

export async function mainBranch(c: Client): Promise<string> {
  return (await c.ok<any[]>('GET', '/branches'))[0].id;
}

/** Mẫu váy: ngày 500k, tuần 2tr, cọc 1tr, giặt 24 giờ, phí giặt bẩn 100k, bồi thường 5tr, phụ kiện voan 200k. */
export async function createType(c: Client, over: Record<string, unknown> = {}) {
  return c.ok<any>('POST', '/asset-types', {
    name: 'Váy test',
    kind: 'wedding',
    rateHourMinor: null,
    rateDayMinor: 500_000,
    rateWeekMinor: 2_000_000,
    depositMinor: 1_000_000,
    lateDayFeeMinor: null,
    cleaningHours: 24,
    cleaningFeeMinor: 100_000,
    replacementMinor: 5_000_000,
    accessories: [{ name: 'Voan', feeMinor: 200_000 }],
    ...over,
  });
}

/** Một hiện vật (chiếc) của mẫu. */
export async function createPiece(c: Client, typeId: string, size = 'M', opts: { branchId?: string; code?: string; color?: string } = {}) {
  return c.ok<any>('POST', '/assets', { typeId, branchId: opts.branchId ?? (await mainBranch(c)), size, color: opts.color ?? 'Trắng', code: opts.code ?? null });
}

export async function createCustomer(c: Client, name = 'Khách test', over: Record<string, unknown> = {}) {
  const n = String(++keySeq).padStart(4, '0');
  return c.ok<any>('POST', '/customers', { name, idNo: `ID${n}`, heightCm: 160, weightKg: 50, ...over });
}

export const inspection = (over: Record<string, unknown> = {}) => ({ accessories: [], photos: [], ...over });

/** Tạo đơn đặt (giữ lịch) cho danh sách hiện vật. */
export async function book(c: Client, assetIds: string[], customerId: string, startAt: number, endAt: number, over: Record<string, unknown> = {}) {
  return c.req('POST', '/rentals', { assetIds, customerId, startAt, endAt, clientKey: idem(), ...over });
}
