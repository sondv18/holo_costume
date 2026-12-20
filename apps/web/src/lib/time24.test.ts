// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { HOUR_OPTIONS, joinHHMM, minuteOptions, splitHHMM } from './time24.ts';

describe('Ô chọn giờ 24h', () => {
  it('đủ 24 giờ 00..23, không có SA / CH', () => {
    expect(HOUR_OPTIONS).toHaveLength(24);
    expect(HOUR_OPTIONS[0]).toBe('00');
    expect(HOUR_OPTIONS[23]).toBe('23');
  });
  it('tách và ghép "HH:MM"', () => {
    expect(splitHHMM('18:30')).toEqual({ h: 18, m: 30 });
    expect(splitHHMM('9:05')).toEqual({ h: 9, m: 5 });
    expect(splitHHMM('')).toEqual({ h: 0, m: 0 });
    expect(joinHHMM(7, 5)).toBe('07:05');
  });
  it('phút theo bước, giữ phút đang chọn lệch bước (vd. 23:59)', () => {
    expect(minuteOptions(15)).toEqual(['00', '15', '30', '45']);
    expect(minuteOptions(15, 59)).toEqual(['00', '15', '30', '45', '59']);
    expect(minuteOptions(15, 30)).toEqual(['00', '15', '30', '45']);
    // giờ báo nghỉ: chọn từng phút
    expect(minuteOptions(1)).toHaveLength(60);
  });
});

describe('Không dùng ô giờ của trình duyệt (hiện kiểu 12 giờ trên máy tiếng Việt)', () => {
  it('giao diện không còn type="datetime-local" / type="time"', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith('.tsx') && /<(Input|input)\b[^>]*type="(datetime-local|time)"/.test(fs.readFileSync(p, 'utf8'))) bad.push(e.name);
      }
    };
    walk(root);
    expect(bad).toEqual([]);
  });
});
