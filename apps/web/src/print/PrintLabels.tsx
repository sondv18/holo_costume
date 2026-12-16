// SPDX-License-Identifier: GPL-3.0-or-later
// Nhãn QR dán mác hiện vật: mã hiện vật (quét để tìm nhanh khi giao / nhận), mẫu, size, màu.
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../lib/api.ts';
import { autoPrint } from '../lib/print.ts';
import { QrImage } from '../components/QrImage.tsx';

export default function PrintLabels() {
  const ids = (new URLSearchParams(location.search).get('ids') ?? '').split(',').filter(Boolean).slice(0, 500);
  const q = useQuery({ queryKey: ['labels', ids.join(',')], queryFn: () => Promise.all(ids.map((id) => api.get<any>(`/assets/${id}`))) });
  useEffect(() => {
    if (q.data) autoPrint();
  }, [q.data]);
  if (!q.data) return null;
  return (
    <div className="labels">
      <style>{`
        @page { size: A4; margin: 8mm; }
        html, body, #root { height: auto; background: #fff; }
        .labels { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; font-family: Arial, sans-serif; color: #000; }
        .label { border: 1px dashed #999; padding: 2mm; display: flex; gap: 2mm; align-items: center; break-inside: avoid; font-size: 10px; }
        .label b { font-size: 12px; }
      `}</style>
      {q.data.map((a) => (
        <div key={a.id} className="label">
          <QrImage text={a.code} size={72} />
          <div>
            <b>{a.code}</b>
            <div>{a.typeName}</div>
            <div>
              Size {a.size}
              {a.color ? ` · ${a.color}` : ''}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
