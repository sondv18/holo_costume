// SPDX-License-Identifier: GPL-3.0-or-later
// Lịch đồ: mỗi hiện vật một dòng, các khoảng đã giữ (đặt / đang thuê / giặt, sửa) vẽ thành thanh theo thời gian;
// phần xám sau mỗi lượt là thời gian giặt. Bấm ô trống để tạo đơn cho hiện vật đó; bấm thanh để mở đơn / phiếu.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ASSET_KINDS, DAY_MS, startOfBusinessDay } from '@costume/shared';
import { api } from '../lib/api.ts';
import { assetStateLabel, dt, kindLabel, statusLabel, tz } from '../lib/format.ts';
import { useApp } from '../lib/store.ts';
import { getLang, t } from '../lib/i18n.ts';
import { Alert, Button, Input, Loading, PageHeader, Select, cx } from '../components/ui.tsx';
import { BranchSelect } from './Rentals.tsx';

const COLORS: Record<string, string> = {
  quote: 'bg-slate-300 text-slate-800',
  reserved: 'bg-sky-500 text-white',
  active: 'bg-emerald-600 text-white',
  returned: 'bg-amber-400 text-slate-900',
  closed: 'bg-slate-400 text-white',
  overdue: 'bg-red-600 text-white',
  care: 'bg-violet-500 text-white',
};

export default function Calendar() {
  const nav = useNavigate();
  const can = useApp((s) => s.can);
  const [start, setStart] = useState(() => startOfBusinessDay(Date.now(), tz()) - DAY_MS);
  const [days, setDays] = useState(14);
  const [kind, setKind] = useState('');
  const [typeId, setTypeId] = useState('');
  const [size, setSize] = useState('');
  const types = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const [branchId, setBranchId] = useState('');
  const end = start + days * DAY_MS;
  const q = useQuery({
    queryKey: ['calendar', start, days, kind, branchId, typeId, size],
    queryFn: () => api.get<any>(`/calendar?startAt=${start}&endAt=${end}&kind=${kind}&branchId=${branchId}&typeId=${typeId}&size=${encodeURIComponent(size)}`),
    refetchInterval: 60_000,
  });
  const dayList = useMemo(() => Array.from({ length: days }, (_, i) => start + i * DAY_MS), [start, days]);
  const pct = (at: number) => ((Math.min(Math.max(at, start), end) - start) / (end - start)) * 100;
  const now = Date.now();
  const fmtDay = (d: number) => new Intl.DateTimeFormat(getLang() === 'en' ? 'en-GB' : 'vi-VN', { timeZone: tz(), weekday: 'short', day: '2-digit', month: '2-digit' }).format(d);

  return (
    <div className="space-y-3">
      <PageHeader title={t('Lịch đồ')}>{t('Bấm vào ô trống để đặt đồ, bấm vào thanh để xem đơn. Phần xám là thời gian giặt.')}</PageHeader>
      <div data-tour="calendar-filter" className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setStart(start - Math.max(1, Math.floor(days / 2)) * DAY_MS)} aria-label={t('Lùi')}>
          <ChevronLeft size={16} />
        </Button>
        <Button variant="outline" size="sm" onClick={() => setStart(startOfBusinessDay(Date.now(), tz()) - DAY_MS)}>
          {t('Hôm nay')}
        </Button>
        <Button variant="outline" size="sm" onClick={() => setStart(start + Math.max(1, Math.floor(days / 2)) * DAY_MS)} aria-label={t('Tới')}>
          <ChevronRight size={16} />
        </Button>
        <div className="w-32">
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>{t('{n} ngày', { n: 7 })}</option>
            <option value={14}>{t('{n} ngày', { n: 14 })}</option>
            <option value={31}>{t('{n} ngày', { n: 31 })}</option>
          </Select>
        </div>
        <div className="w-36">
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('Mọi phân loại')}</option>
            {ASSET_KINDS.map((k) => (
              <option key={k} value={k}>
                {kindLabel(k)}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-48">
          <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">{t('Mọi mẫu')}</option>
            {types.data?.map((ty) => (
              <option key={ty.id} value={ty.id}>
                {ty.code} · {ty.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-24">
          <Input placeholder={t('Size')} value={size} onChange={(e) => setSize(e.target.value)} />
        </div>
        <div className="w-48">
          <BranchSelect value={branchId} onChange={setBranchId} />
        </div>
        <div data-tour="calendar-legend" className="ml-auto flex flex-wrap gap-2 text-xs">
          {(['reserved', 'active', 'overdue', 'returned', 'care'] as const).map((k) => (
            <span key={k} className={cx('rounded px-2 py-0.5', COLORS[k])}>
              {k === 'overdue' ? t('Quá hạn trả') : k === 'care' ? t('Giặt / sửa') : statusLabel(k)}
            </span>
          ))}
        </div>
      </div>
      {q.isLoading && <Loading />}
      {q.data && q.data.assets.length === 0 && <Alert kind="info">{t('Chưa có hiện vật nào. Vào Hiện vật để thêm.')}</Alert>}
      {q.data && q.data.assets.length > 0 && (
        <div data-tour="calendar-grid" className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <div style={{ minWidth: 180 + days * (days > 14 ? 44 : 80) }}>
            <div className="sticky top-0 z-10 flex border-b border-slate-200 bg-slate-50 text-xs">
              <div className="w-44 shrink-0 px-2 py-2 font-semibold">{t('Hiện vật')}</div>
              <div className="flex flex-1">
                {dayList.map((d) => (
                  <div key={d} className={cx('flex-1 border-l border-slate-200 px-1 py-2 text-center', now >= d && now < d + DAY_MS && 'bg-brand-50 font-semibold text-brand-700')}>
                    {fmtDay(d)}
                  </div>
                ))}
              </div>
            </div>
            {q.data.assets.map((a: any) => {
              const holds = q.data.holds.filter((h: any) => h.assetId === a.id);
              return (
                <div key={a.id} className="flex border-b border-slate-100 last:border-0">
                  <div className="w-44 shrink-0 px-2 py-1.5 text-sm">
                    <div className="font-mono font-semibold">
                      {a.code} <span className="font-sans text-slate-600">· {a.size}</span>
                    </div>
                    <div className="truncate text-xs text-slate-500">
                      {a.typeName}
                      {a.state !== 'ready' && a.state !== 'on_rent' && ` · ${assetStateLabel(a.state)}`}
                    </div>
                  </div>
                  <div className="relative flex flex-1">
                    {dayList.map((d) => (
                      <button
                        key={d}
                        type="button"
                        className="flex-1 border-l border-slate-100 hover:bg-brand-50"
                        title={t('Đặt {code} từ {at}', { code: a.code, at: dt(Math.max(d + 8 * 3_600_000, now)) })}
                        onClick={() => can('rentals.create') && nav(`/rentals/new?assetId=${a.id}&startAt=${Math.max(d + 8 * 3_600_000, Math.ceil(now / 1_800_000) * 1_800_000)}`)}
                      />
                    ))}
                    {now > start && now < end && <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-red-500" style={{ left: `${pct(now)}%` }} />}
                    {holds.map((h: any) => {
                      const color = h.sourceType === 'care' ? COLORS.care : h.overdue ? COLORS.overdue : (COLORS[h.status] ?? COLORS.reserved);
                      const left = pct(h.startAt);
                      const right = pct(h.effectiveEndAt);
                      const buf = pct(h.effectiveEndAt + h.bufferMs) - right;
                      return (
                        <div key={h.id} className="absolute inset-y-1 flex" style={{ left: `${left}%`, width: `${Math.max(0.5, right - left + buf)}%` }}>
                          <button
                            type="button"
                            className={cx('h-full min-w-0 flex-1 truncate rounded px-1 text-left text-[11px] font-semibold shadow-sm', color)}
                            title={`${h.label}\n${dt(h.startAt)} → ${dt(h.effectiveEndAt)}`}
                            onClick={() => nav(h.sourceType === 'rental' ? `/rentals/${h.sourceId}` : `/care?id=${h.sourceId}`)}
                          >
                            {h.label}
                          </button>
                          {buf > 0 && <div className="h-full bg-slate-200/70" style={{ width: `${(buf / Math.max(0.5, right - left + buf)) * 100}%` }} title={t('Thời gian giặt, chuẩn bị')} />}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
