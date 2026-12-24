// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo: doanh thu theo mẫu, hiệu quả từng hiện vật (tỷ lệ sử dụng, doanh thu, lợi nhuận — BR-22), doanh thu theo ngày,
// bán thanh lý, dòng tiền, công nợ.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { api, download, errMsg } from '../lib/api.ts';
import { dt, methodLabel, money, monthStartIso, paymentKindLabel, pct, todayIso } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { t, viDates } from '../lib/i18n.ts';
import { DateRange, rangeQs, type Range } from '../components/DateRange.tsx';
import { Button, Card, PageHeader, Stat, Table, Tabs } from '../components/ui.tsx';
import { BranchSelect } from './Rentals.tsx';

type Kind = 'types' | 'assets' | 'revenue' | 'sales' | 'debts';

export default function Reports() {
  const [kind, setKind] = useState<Kind>('types');
  const [range, setRange] = useState<Range>({ from: monthStartIso(), to: todayIso() });
  const [branchId, setBranchId] = useState('');
  const qs = `${rangeQs(range)}${branchId ? `&branchId=${branchId}` : ''}`;
  const summary = useQuery({ queryKey: ['report-summary', qs], queryFn: () => api.get<any>(`/reports/summary?${qs}`) });
  const data = useQuery({ queryKey: ['report', kind, qs], queryFn: () => api.get<any[]>(`/reports/${kind}?${qs}`) });
  const exp = (format: 'xlsx' | 'csv') => download(`/reports/${kind}?${qs}&format=${format}`, `bao-cao.${format}`).catch((e) => toast(errMsg(e), 'error'));
  const s = summary.data;
  const rows = data.data ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Báo cáo')}
        actions={
          <>
            <Button data-tour="reports-export" variant="outline" onClick={() => void exp('xlsx')}>
              <FileSpreadsheet size={16} /> Excel
            </Button>
            <Button variant="outline" onClick={() => void exp('csv')}>
              <FileText size={16} /> CSV
            </Button>
          </>
        }
      >
        {t('Doanh thu ghi nhận khi khách trả đủ đồ: tiền thuê + phụ phí − giảm giá. Lợi nhuận đã trừ chi phí giặt, sửa và cộng tiền bán thanh lý.')}
      </PageHeader>
      <div data-tour="reports-filter" className="flex flex-wrap items-center gap-3">
        <DateRange value={range} onChange={setRange} />
        <div className="w-56">
          <BranchSelect value={branchId} onChange={setBranchId} />
        </div>
      </div>
      {s && (
        <div data-tour="reports-stats" className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
          <Stat label={t('Doanh thu')} value={money(s.revenueMinor)} sub={t('{n} đơn · tiền thuê {base} · phụ phí {charges}', { n: s.rentals, base: money(s.baseMinor), charges: money(s.chargesMinor) })} />
          <Stat label={t('Giảm giá')} value={money(s.discountMinor)} />
          <Stat label={t('Chi phí giặt, sửa')} value={money(s.careCostMinor)} sub={t('Bán thanh lý {n} món: {amount}', { n: s.salesCount, amount: money(s.salesMinor) })} />
          <Stat label={t('Lợi nhuận')} value={money(s.profitMinor)} tone="green" />
        </div>
      )}
      <div data-tour="reports-tabs">
      <Tabs
        value={kind}
        onChange={setKind}
        items={[
          { value: 'types', label: t('Doanh thu theo mẫu') },
          { value: 'assets', label: t('Hiệu quả từng hiện vật') },
          { value: 'revenue', label: t('Doanh thu theo ngày') },
          { value: 'sales', label: t('Bán thanh lý') },
          { value: 'debts', label: t('Công nợ khách hàng') },
        ]}
      />
      </div>
      {kind === 'assets' && (
        <Table
          rows={rows}
          rowKey={(r) => r.assetId}
          columns={[
            {
              key: 'p',
              header: t('Hiện vật'),
              render: (r) => (
                <Link to={`/assets?id=${r.assetId}`} className="hover:underline">
                  <span className="font-mono font-semibold">{r.code}</span>{' '}
                  <span className="text-xs text-slate-500">
                    {r.typeName} · {r.size}
                  </span>
                </Link>
              ),
            },
            { key: 'b', header: t('Chi nhánh'), render: (r) => r.branchName },
            { key: 'n', header: t('Số lượt thuê'), align: 'right', render: (r) => r.rentals },
            { key: 'h', header: t('Giờ cho thuê'), align: 'right', render: (r) => r.rentedHours },
            {
              key: 'u',
              header: t('Tỷ lệ sử dụng'),
              render: (r) => (
                <div className="flex items-center gap-2">
                  <div className="h-2 w-24 rounded bg-slate-100">
                    <div className="h-2 rounded bg-brand-500" style={{ width: `${r.utilizationBp / 100}%` }} />
                  </div>
                  <span className="tabular text-xs">{pct(r.utilizationBp)}</span>
                </div>
              ),
            },
            { key: 'r', header: t('Doanh thu'), align: 'right', render: (r) => money(r.revenueMinor) },
            { key: 'm', header: t('Chi phí giặt, sửa'), align: 'right', render: (r) => money(r.careCostMinor) },
            { key: 'pr', header: t('Lợi nhuận'), align: 'right', render: (r) => <b className={r.profitMinor < 0 ? 'text-red-600' : 'text-emerald-700'}>{money(r.profitMinor)}</b> },
          ]}
        />
      )}
      {kind === 'types' && (
        <Table
          rows={rows}
          rowKey={(r) => r.typeId}
          columns={[
            {
              key: 'p',
              header: t('Mẫu'),
              render: (r) => (
                <Link to={`/assets?typeId=${r.typeId}`} className="hover:underline">
                  <span className="font-mono text-xs">{r.typeCode}</span> <span className="font-semibold">{r.typeName}</span>
                </Link>
              ),
            },
            { key: 'c', header: t('Số hiện vật'), align: 'right', render: (r) => r.pieces },
            { key: 'sz', header: t('Size'), render: (r) => r.sizes.join(', ') },
            { key: 'n', header: t('Số lượt thuê'), align: 'right', render: (r) => r.rentals },
            { key: 'u', header: t('Tỷ lệ sử dụng'), align: 'right', render: (r) => pct(r.utilizationBp) },
            { key: 'r', header: t('Doanh thu'), align: 'right', render: (r) => money(r.revenueMinor) },
            { key: 'm', header: t('Chi phí giặt, sửa'), align: 'right', render: (r) => money(r.careCostMinor) },
            { key: 'pr', header: t('Lợi nhuận'), align: 'right', render: (r) => <b className={r.profitMinor < 0 ? 'text-red-600' : 'text-emerald-700'}>{money(r.profitMinor)}</b> },
          ]}
        />
      )}
      {kind === 'sales' && (
        <Table
          rows={rows}
          rowKey={(r) => r.docNo}
          empty={t('Chưa có hiện vật bán thanh lý trong kỳ')}
          columns={[
            { key: 'd', header: t('Chứng từ'), render: (r) => <span className="font-mono">{r.docNo}</span> },
            { key: 'a', header: t('Thời điểm'), render: (r) => dt(r.at) },
            {
              key: 'c',
              header: t('Hiện vật'),
              render: (r) => (
                <span>
                  <span className="font-mono">{r.code}</span> · {r.typeName} · {r.size}
                </span>
              ),
            },
            { key: 'b', header: t('Người mua'), render: (r) => r.buyer ?? '' },
            { key: 'm', header: t('Hình thức'), render: (r) => methodLabel(r.method) },
            { key: 'p', header: t('Giá bán'), align: 'right', render: (r) => money(r.priceMinor) },
            { key: 'rs', header: t('Lý do'), render: (r) => r.reason },
          ]}
        />
      )}
      {kind === 'revenue' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Table
              rows={rows}
              rowKey={(r) => r.day}
              columns={[
                { key: 'd', header: t('Ngày'), render: (r) => viDates(r.day) },
                { key: 'n', header: t('Số đơn'), align: 'right', render: (r) => r.rentals },
                { key: 'c', header: t('Phụ phí'), align: 'right', render: (r) => money(r.chargesMinor) },
                { key: 'r', header: t('Doanh thu'), align: 'right', render: (r) => <b>{money(r.revenueMinor)}</b> },
              ]}
            />
          </div>
          <Card title={t('Dòng tiền trong kỳ')}>
            <div className="space-y-1 text-sm">
              {(s?.cashflow ?? []).map((c: any) => (
                <div key={`${c.kind}${c.method}`} className="flex justify-between">
                  <span>
                    {paymentKindLabel(c.kind)} · {c.method === 'internal' ? t('Nội bộ') : methodLabel(c.method)}
                  </span>
                  <span className="tabular">{money(c.amountMinor)}</span>
                </div>
              ))}
              {!s?.cashflow?.length && <div className="text-slate-400">{t('Chưa có')}</div>}
            </div>
          </Card>
        </div>
      )}
      {kind === 'debts' && (
        <Table
          rows={rows}
          rowKey={(r) => r.id}
          columns={[
            { key: 'c', header: t('Mã'), render: (r) => r.code },
            { key: 'n', header: t('Khách hàng'), render: (r) => r.name },
            { key: 'p', header: t('SĐT'), render: (r) => r.phone ?? '' },
            { key: 'b', header: t('Dư nợ'), align: 'right', render: (r) => <b className="text-red-600">{money(r.debtBalanceMinor)}</b> },
          ]}
        />
      )}
    </div>
  );
}
