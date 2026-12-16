// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất bảng ra Excel (xlsx) / CSV.
import ExcelJS from 'exceljs';
import { translate, type Lang } from '@costume/shared';
import type { AppContext } from '../core/context.ts';
import { fmtCell, type Sheet } from './reports.ts';

export async function sheetToXlsx(ctx: AppContext, sheets: Sheet[], lang: Lang = 'vi'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HOLO Costume';
  for (const s of sheets) {
    const headers = s.columns.map((c) => translate(lang, c.header));
    const ws = wb.addWorksheet(translate(lang, s.title).slice(0, 31));
    ws.addRow(headers);
    ws.getRow(1).font = { bold: true };
    for (const r of s.rows) ws.addRow(s.columns.map((c) => fmtCell(ctx, r[c.key], c.type)));
    s.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.type === 'money' ? 16 : c.type === 'datetime' ? 18 : Math.max(12, headers[i]!.length + 2);
      if (c.type === 'money') col.numFmt = '#,##0';
      if (c.type === 'qty') col.numFmt = '#,##0.###';
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function sheetToCsv(ctx: AppContext, s: Sheet, lang: Lang = 'vi'): string {
  const esc = (v: unknown) => {
    const t = v === null || v === undefined ? '' : String(v);
    return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const lines = [s.columns.map((c) => esc(translate(lang, c.header))).join(',')];
  for (const r of s.rows) lines.push(s.columns.map((c) => esc(fmtCell(ctx, r[c.key], c.type))).join(','));
  return '﻿' + lines.join('\r\n');
}
