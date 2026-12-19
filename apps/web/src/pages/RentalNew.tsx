// SPDX-License-Identifier: GPL-3.0-or-later
// Tạo đơn thuê: chọn thời gian → xem hiện vật trống theo mẫu / size kèm báo giá (BR-02, BR-04) → chọn nhiều món
// (cả bộ trang phục, BR-05) → khách hàng, lịch thử đồ → báo giá hoặc đặt giữ lịch (BR-03).
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { Plus, Search, X } from 'lucide-react';
import { ASSET_KINDS, DAY_MS } from '@costume/shared';
import { api, errMsg, newIdemKey } from '../lib/api.ts';
import { dt, duration, kindLabel, money } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Card, Field, Input, MoneyInput, PageHeader, Select, Textarea, cx } from '../components/ui.tsx';
import { DateTimeInput, nextHalfHour } from '../components/DateTime.tsx';
import { BranchSelect } from './Rentals.tsx';
import { CustomerForm, customerSizeText } from './Customers.tsx';

export default function RentalNew() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [sp] = useSearchParams();
  const initStart = Number(sp.get('startAt')) || nextHalfHour();
  const [startAt, setStartAt] = useState<number | null>(initStart);
  const [endAt, setEndAt] = useState<number | null>(Number(sp.get('endAt')) || initStart + DAY_MS);
  const [kind, setKind] = useState('');
  const [typeId, setTypeId] = useState('');
  const [setId, setSetId] = useState('');
  const [size, setSize] = useState('');
  const [q, setQ] = useState('');
  const [onlyFree, setOnlyFree] = useState(true);
  const [branchId, setBranchId] = useState('');
  const [picked, setPicked] = useState<string[]>(sp.get('assetId') ? [sp.get('assetId')!] : []);
  const [customer, setCustomer] = useState<any | null>(null);
  const [cq, setCq] = useState('');
  const [newCustomer, setNewCustomer] = useState(false);
  const [fittingAt, setFittingAt] = useState<number | null>(null);
  const [occasion, setOccasion] = useState('');
  const [deposit, setDeposit] = useState<number | null>(null);
  const [discount, setDiscount] = useState<number | null>(0);
  const [discountReason, setDiscountReason] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Một khóa cho một lần tạo: bấm hai lần không sinh hai đơn (BR-15)
  const [clientKey] = useState(newIdemKey);

  const types = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const sets = useQuery({ queryKey: ['outfit-sets'], queryFn: () => api.get<any[]>('/outfit-sets') });
  const validRange = !!startAt && !!endAt && endAt > startAt;
  const avail = useQuery({
    queryKey: ['availability', startAt, endAt, kind, branchId, typeId, size, q],
    queryFn: () =>
      api.get<any[]>(
        `/availability?startAt=${startAt}&endAt=${endAt}&kind=${kind}&branchId=${branchId}&typeId=${typeId}&size=${encodeURIComponent(size)}&q=${encodeURIComponent(q)}`,
      ),
    enabled: validRange,
  });
  // Giữ thông tin các món đã chọn kể cả khi đổi bộ lọc
  const [pickedRows, setPickedRows] = useState<Record<string, any>>({});
  const customers = useQuery({
    queryKey: ['customers', cq, 'pick'],
    queryFn: () => api.get<{ items: any[] }>(`/customers?q=${encodeURIComponent(cq)}&limit=8`),
    enabled: !customer,
  });
  const set = sets.data?.find((s) => s.id === setId);
  const rows = useMemo(() => (avail.data ?? []).filter((a) => (!set || set.typeIds.includes(a.asset.typeId)) && (!onlyFree || a.available || picked.includes(a.asset.id))), [avail.data, set, onlyFree, picked]);
  // Cập nhật báo giá các món đã chọn theo khoảng thời gian mới nhất
  const chosen = picked.map((id) => avail.data?.find((a) => a.asset.id === id) ?? pickedRows[id]).filter(Boolean);
  const byType = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const a of rows) m.set(a.asset.typeId, [...(m.get(a.asset.typeId) ?? []), a]);
    return [...m.entries()];
  }, [rows]);
  const subtotal = chosen.reduce((s, a) => s + a.quote.totalMinor, 0);
  const depositDefault = chosen.reduce((s, a) => s + a.quote.depositMinor, 0);
  const total = subtotal - (discount ?? 0);
  const allFree = chosen.every((a) => a.available);
  const missingTypes = set ? set.typeIds.filter((tid: string) => !chosen.some((a) => a.asset.typeId === tid)) : [];

  const toggle = (a: any) => {
    setDeposit(null);
    if (picked.includes(a.asset.id)) setPicked((x) => x.filter((y) => y !== a.asset.id));
    else {
      setPicked((x) => [...x, a.asset.id]);
      setPickedRows((m) => ({ ...m, [a.asset.id]: a }));
    }
  };

  const submit = async (quoteOnly: boolean) => {
    if (!chosen.length || !customer || !startAt || !endAt) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ id: string; code: string }>('/rentals', {
        assetIds: chosen.map((a) => a.asset.id),
        customerId: customer.id,
        startAt,
        endAt,
        fittingAt,
        quoteOnly,
        depositRequiredMinor: deposit ?? depositDefault,
        discountMinor: discount ?? 0,
        discountReason: discountReason || null,
        occasion: occasion || null,
        note: note || null,
        clientKey,
      });
      toast(quoteOnly ? t('Đã lưu báo giá {code}', { code: r.code }) : t('Đã đặt đồ, hợp đồng {code}', { code: r.code }));
      for (const k of ['rentals', 'calendar', 'dashboard', 'availability']) void qc.invalidateQueries({ queryKey: [k] });
      nav(`/rentals/${r.id}`);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title={t('Tạo đơn thuê')}>{t('Chọn thời gian thuê, hệ thống chỉ cho chọn hiện vật còn trống (đã tính thời gian giặt).')}</PageHeader>
      <Card tour="rental-new-time" title={t('1. Thời gian thuê')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={t('Nhận đồ lúc')}>
            <DateTimeInput value={startAt} onChange={(v) => (setStartAt(v), v && endAt && endAt <= v && setEndAt(v + DAY_MS))} />
          </Field>
          <Field label={t('Trả đồ lúc')} hint={validRange ? duration(endAt! - startAt!) : undefined} error={startAt && endAt && endAt <= startAt ? t('Thời gian trả phải sau thời gian nhận') : null}>
            <DateTimeInput value={endAt} min={startAt ?? undefined} onChange={setEndAt} />
          </Field>
          <Field label={t('Hẹn thử đồ (tùy chọn)')}>
            <DateTimeInput value={fittingAt} onChange={setFittingAt} />
          </Field>
          <Field label={t('Chi nhánh')}>
            <BranchSelect value={branchId} onChange={setBranchId} />
          </Field>
        </div>
      </Card>

      <Card tour="rental-new-assets" title={t('2. Chọn đồ')}>
        <div className="mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Select value={setId} onChange={(e) => (setSetId(e.target.value), setTypeId(''))}>
            <option value="">{t('Không theo bộ')}</option>
            {sets.data
              ?.filter((s) => s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </Select>
          <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">{t('Mọi mẫu')}</option>
            {types.data
              ?.filter((ty) => ty.active && (!set || set.typeIds.includes(ty.id)))
              .map((ty) => (
                <option key={ty.id} value={ty.id}>
                  {ty.code} · {ty.name}
                </option>
              ))}
          </Select>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('Mọi phân loại')}</option>
            {ASSET_KINDS.map((k) => (
              <option key={k} value={k}>
                {kindLabel(k)}
              </option>
            ))}
          </Select>
          <Input placeholder={t('Size')} value={size} onChange={(e) => setSize(e.target.value)} />
          <Input placeholder={t('Mã hiện vật, màu…')} value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} /> {t('Chỉ hiện đồ trống')}
          </label>
        </div>
        {avail.isError && <Alert kind="error">{errMsg(avail.error)}</Alert>}
        {avail.data?.length === 0 && <div className="py-6 text-center text-slate-500">{t('Không có hiện vật phù hợp. Vào Hiện vật để thêm.')}</div>}
        <div className="space-y-3">
          {byType.map(([tid, list]) => (
            <div key={tid}>
              <div className="mb-1 flex items-baseline justify-between text-sm">
                <span className="font-semibold">
                  {list[0].asset.typeCode} · {list[0].asset.typeName}
                </span>
                <span className="text-slate-500">
                  {money(list[0].quote.totalMinor)} · {priceText(list[0].quote)} · {t('Cọc')} {money(list[0].quote.depositMinor)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {list.map((a) => {
                  const sel = picked.includes(a.asset.id);
                  return (
                    <button
                      key={a.asset.id}
                      type="button"
                      disabled={!a.available && !sel}
                      title={a.conflicts.map((c: any) => `${c.label ?? ''} ${dt(c.startAt)} → ${dt(c.endAt)}`).join('\n') || undefined}
                      onClick={() => toggle(a)}
                      className={cx(
                        'min-w-24 rounded-lg border px-3 py-2 text-left text-sm transition',
                        sel ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-500' : 'border-slate-200 bg-white hover:border-brand-400',
                        !a.available && 'cursor-not-allowed opacity-60',
                      )}
                    >
                      <div className="text-base font-bold">{a.asset.size}</div>
                      <div className="font-mono text-xs">{a.asset.code}</div>
                      {a.asset.color && <div className="text-xs text-slate-500">{a.asset.color}</div>}
                      {!a.available && <div className="text-xs text-red-600">{a.asset.state === 'repair' ? t('Đang sửa') : t('Kín lịch')}</div>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card tour="rental-new-customer" title={t('3. Khách hàng')}>
        {customer ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold">
                {customer.name} {customer.blacklisted && <Badge color="red">{t('Hạn chế')}</Badge>}
              </div>
              <div className="text-sm text-slate-500">{[customer.phone, customer.idNo && `${t('CCCD')} ${customer.idNo}`, customerSizeText(customer)].filter(Boolean).join(' · ')}</div>
              {customer.debtBalanceMinor > 0 && <div className="text-sm text-red-600">{t('Đang nợ {amount}', { amount: money(customer.debtBalanceMinor) })}</div>}
            </div>
            <Button variant="outline" onClick={() => setCustomer(null)}>
              {t('Đổi khách')}
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input className="pl-9" placeholder={t('Tìm theo tên, SĐT, CCCD…')} value={cq} onChange={(e) => setCq(e.target.value)} />
              </div>
              <Button variant="outline" onClick={() => setNewCustomer(true)}>
                <Plus size={16} /> {t('Khách mới')}
              </Button>
            </div>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {customers.data?.items.map((c) => (
                <button key={c.id} type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => setCustomer(c)}>
                  <span>
                    <span className="font-semibold">{c.name}</span> <span className="text-slate-500">{c.phone}</span>
                  </span>
                  <span className="text-xs text-slate-500">{customerSizeText(c)}</span>
                </button>
              ))}
              {customers.data?.items.length === 0 && <div className="px-3 py-4 text-center text-sm text-slate-500">{t('Không tìm thấy khách hàng')}</div>}
            </div>
          </div>
        )}
      </Card>

      <Card tour="rental-new-terms" title={t('4. Tiền cọc, giảm giá, dịp sử dụng')}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={t('Tiền cọc yêu cầu')}>
            <MoneyInput value={deposit ?? depositDefault} onChange={setDeposit} />
          </Field>
          <Field label={t('Giảm giá')}>
            <MoneyInput value={discount} onChange={setDiscount} />
          </Field>
          <Field label={t('Lý do giảm giá')} className="lg:col-span-2">
            <Input value={discountReason} disabled={!discount} onChange={(e) => setDiscountReason(e.target.value)} />
          </Field>
          <Field label={t('Dịp sử dụng')} className="sm:col-span-2">
            <Input value={occasion} placeholder={t('Đám cưới, chụp kỷ yếu, biểu diễn…')} onChange={(e) => setOccasion(e.target.value)} />
          </Field>
          <Field label={t('Ghi chú')} className="sm:col-span-2">
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card tour="rental-new-submit">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {chosen.length ? (
              <>
                <div className="mb-2 flex flex-wrap gap-1">
                  {chosen.map((a) => (
                    <span key={a.asset.id} className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs', a.available ? 'border-slate-300' : 'border-red-400 text-red-700')}>
                      {a.asset.code} · {a.asset.size} · {money(a.quote.totalMinor)}
                      <button type="button" title={t('Bỏ chọn')} onClick={() => toggle(a)}>
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="text-sm text-slate-500">
                  {t('{n} món', { n: chosen.length })} · {dt(startAt)} → {dt(endAt)}
                </div>
                <div className="text-2xl font-bold">{money(total)}</div>
                <div className="text-sm text-slate-500">
                  {t('Cọc')} {money(deposit ?? depositDefault)}
                </div>
                {missingTypes.length > 0 && <div className="text-sm text-amber-700">{t('Bộ còn thiếu {n} mẫu chưa chọn', { n: missingTypes.length })}</div>}
                {!allFree && <div className="text-sm text-red-700">{t('Có món đã kín lịch trong khoảng thời gian mới, hãy bỏ chọn hoặc đổi thời gian.')}</div>}
              </>
            ) : (
              <div className="text-slate-500">{t('Chọn đồ và khách hàng để tạo đơn.')}</div>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" disabled={!chosen.length || !customer} loading={busy} onClick={() => void submit(true)}>
              {t('Lưu báo giá')}
            </Button>
            <Button disabled={!chosen.length || !customer || !allFree} loading={busy} onClick={() => void submit(false)}>
              {t('Đặt đồ (giữ lịch)')}
            </Button>
          </div>
        </div>
        {err && (
          <div className="mt-3">
            <Alert kind="error">{err}</Alert>
          </div>
        )}
      </Card>
      {newCustomer && <CustomerForm customer={null} onClose={() => setNewCustomer(false)} onSaved={(c) => setCustomer(c)} />}
    </div>
  );
}

export function priceText(p: { weeks: number; days: number; extraHours: number }): string {
  const parts: string[] = [];
  if (p.weeks) parts.push(t('{n} tuần', { n: p.weeks }));
  if (p.days) parts.push(t('{n} ngày', { n: p.days }));
  if (p.extraHours) parts.push(t('{n} giờ', { n: p.extraHours }));
  return parts.join(' + ');
}
