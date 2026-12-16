// SPDX-License-Identifier: GPL-3.0-or-later
// Mọi câu t('...') trong giao diện phải có bản tiếng Anh (thêm bằng: node scripts/i18n.mjs missing / merge).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EN } from '../packages/shared/src/i18n/en/index.ts';

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? files(p) : /\.tsx?$/.test(d.name) ? [p] : [];
  });
}

const unescape = (s: string) => s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));

describe('i18n', () => {
  it('có bản tiếng Anh cho mọi câu t() trong giao diện', () => {
    const missing = new Set<string>();
    for (const f of files(path.resolve(__dirname, '../apps/web/src'))) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const key = unescape(m[1]!);
        if (!(key in EN)) missing.add(key);
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('có bản tiếng Anh cho nhãn dịch gián tiếp: menu, nhãn trạng thái, điều khoản mẫu', async () => {
    const S = await import('../packages/shared/src/index.ts');
    const keys: string[] = [];
    for (const set of [S.RENTAL_STATUS_LABELS, S.ASSET_STATE_LABELS, S.ASSET_KIND_LABELS, S.ASSET_CONDITION_LABELS, S.CARE_KIND_LABELS, S.ITEM_STATUS_LABELS, S.RETURN_CONDITION_LABELS, S.CHARGE_KIND_LABELS, S.PAYMENT_KIND_LABELS, S.COLLATERAL_KIND_LABELS, S.METHOD_LABELS, S.ROLE_NAMES, S.PERMISSION_LABELS])
      keys.push(...(Object.values(set) as string[]));
    const web = (f: string) => fs.readFileSync(path.resolve(__dirname, '../apps/web/src', f), 'utf8');
    for (const m of web('components/Layout.tsx').matchAll(/(?:label|group): '([^']+)'/g)) keys.push(m[1]!);
    for (const f of ['pages/Care.tsx'])
      for (const m of web(f).matchAll(/ (?:planned|in_progress|done|cancelled|scheduled|repair|inspection|other|accident|breakdown|traffic_fine): \[?'([^']+)'/g)) keys.push(m[1]!);
    const terms = /DEFAULT_TERMS = \[([\s\S]*?)\];/.exec(web('print/PrintRental.tsx'))![1]!;
    for (const m of terms.matchAll(/'((?:[^'\\]|\\.)*)'/g)) keys.push(unescape(m[1]!));
    expect(keys.filter((k) => !(k in EN))).toEqual([]);
  });
});
