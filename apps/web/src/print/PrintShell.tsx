// SPDX-License-Identifier: GPL-3.0-or-later
// Khung trang in: phiếu nhiệt 58/80mm hoặc khổ A4 (hợp đồng, biên bản).
import { useEffect, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { autoPrint } from '../lib/print.ts';
import { t } from '../lib/i18n.ts';

export function useStoreSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => api.get<any>('/settings') });
}

export function PrintShell({ ready, children, a4 }: { ready: boolean; children: (s: any) => ReactNode; a4?: boolean }) {
  const s = useStoreSettings();
  const ok = ready && !!s.data;
  useEffect(() => {
    if (ok) autoPrint();
  }, [ok]);
  if (!s.data) return null;
  const isA4 = a4 || s.data.paperWidth === 'A4';
  const w = isA4 ? 210 : s.data.paperWidth === '58' ? 58 : 80;
  return (
    <div className={isA4 ? 'receipt a4' : 'receipt'} style={{ width: isA4 ? '186mm' : `${w - 6}mm` }}>
      <style>{`
        @page { size: ${isA4 ? 'A4' : `${w}mm auto`}; margin: ${isA4 ? '12mm' : '0'}; }
        html, body, #root { height: auto; background: #fff; }
        body { margin: 0; }
        .receipt { margin: 0 auto; padding: 2mm 3mm; font-family: Arial, 'Segoe UI', sans-serif; font-size: ${w === 58 ? 10 : 12}px; color: #000; line-height: 1.3; }
        .receipt .c { text-align: center; }
        .receipt .r { text-align: right; }
        .receipt .b { font-weight: bold; }
        .receipt .big { font-size: ${w === 58 ? 13 : 16}px; font-weight: bold; }
        .receipt hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }
        .receipt table { width: 100%; border-collapse: collapse; }
        .receipt td { vertical-align: top; padding: 1px 0; }
        .receipt .row { display: flex; justify-content: space-between; gap: 4px; }
        .receipt.a4 { font-size: 13px; padding: 0; font-family: 'Times New Roman', serif; line-height: 1.45; }
        .receipt.a4 .big { font-size: 18px; }
        .receipt.a4 h3 { font-size: 14px; font-weight: bold; margin: 10px 0 4px; }
        .receipt.a4 table.grid { width: 100%; }
        .receipt.a4 table.grid td, .receipt.a4 table.grid th { border: 1px solid #000; padding: 3px 6px; text-align: left; }
        .receipt.a4 table.grid th { width: 28%; }
        .receipt.a4 table.grid td.r { text-align: right; white-space: nowrap; }
        .receipt.a4 hr { border-top: 1px solid #000; }
        @media screen { body { background: #e2e8f0; } .receipt { background: #fff; margin: 16px auto; box-shadow: 0 1px 4px rgba(0,0,0,.2); } }
      `}</style>
      {!isA4 && (
        <>
          <div className="c">
            <div className="big">{s.data.name}</div>
            {s.data.address && <div>{s.data.address}</div>}
            {s.data.phone && <div>{t('ĐT: {phone}', { phone: s.data.phone })}</div>}
          </div>
          <hr />
        </>
      )}
      {children(s.data)}
    </div>
  );
}

export const Line = ({ l, r, b }: { l: ReactNode; r: ReactNode; b?: boolean }) => (
  <div className={`row ${b ? 'b' : ''}`}>
    <span>{l}</span>
    <span>{r}</span>
  </div>
);
