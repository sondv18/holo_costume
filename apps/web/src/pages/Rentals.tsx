// SPDX-License-Identifier: GPL-3.0-or-later
// Danh sách đơn thuê: tìm kiếm, lọc theo trạng thái / chi nhánh / thời gian, xuất Excel.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Download, FilePlus2 } from 'lucide-react';
import { RENTAL_STATUSES } from '@costume/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { dt, money, statusLabel } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Badge, Button, Input, PageHeader, Pager, Select, Table } from '../components/ui.tsx';

const STATUS_COLOR: Record<string, 'slate' | 'green' | 'red' | 'amber' | 'blue'> = {
  quote: 'slate',
  reserved: 'blue',
  active: 'green',
  returned: 'amber',
  closed: 'slate',
  cancelled: 'red',
};

export function StatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <Badge color="red">{t('Quá hạn trả')}</Badge>;
  return <Badge color={STATUS_COLOR[status] ?? 'slate'}>{statusLabel(status)}</Badge>;
}

export function BranchSelect({ value, onChange, all = true }: { value: string; onChange: (v: string) => void; all?: boolean }) {
  const me = useApp((s) => s.me)!;
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api.get<any[]>('/branches') });
  if (me.user.branchId) return null;
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      {all && <option value="">{t('Tất cả chi nhánh')}</option>}
      {branches.data?.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))}
    </Select>
  );
}

const LIMIT = 50;

export default function Rentals() {
  const can = useApp((s) => s.can);
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const status = sp.get('status') ?? '';
  const view = sp.get('view') ?? '';
  const [branchId, setBranchId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [offset, setOffset] = useState(0);
  const qs = () => {
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (status) p.set('status', status);
    if (view) p.set('view', view);
    if (branchId) p.set('branchId', branchId);
    if (from || to) {
      p.set('from', from || '2000-01-01');
      p.set('to', to || '2100-01-01');
    }
    return p;
  };
  const list = useQuery({
    queryKey: ['rentals', q, status, view, branchId, from, to, offset],
    queryFn: () => {
      const p = qs();
      p.set('limit', String(LIMIT));
      p.set('offset', String(offset));
      return api.get<{ total: number; items: any[] }>(`/rentals?${p}`);
    },
  });
  const setFilter = (k: string, v: string) => {
    const n = new URLSearchParams(sp);
    if (v) n.set(k, v);
    else n.delete(k);
    if (k === 'status') n.delete('view');
    setSp(n);
    setOffset(0);
  };
  const exportXlsx = async () => {
    try {
      const p = qs();
      p.set('format', 'xlsx');
      await download(`/rentals?${p}`, 'don-thue.xlsx');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Đơn thuê')}
        actions={
          <>
            <Button variant="outline" onClick={() => void exportXlsx()}>
              <Download size={16} /> {t('Xuất Excel')}
            </Button>
            {can('rentals.create') && (
              <Link to="/rentals/new">
                <Button>
                  <FilePlus2 size={16} /> {t('Tạo đơn thuê')}
                </Button>
              </Link>
            )}
          </>
        }
      />
      <div data-tour="rentals-filter" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <Input className="lg:col-span-2" placeholder={t('Số hợp đồng, khách, SĐT, mã hiện vật…')} value={q} onChange={(e) => (setQ(e.target.value), setOffset(0))} />
        <Select value={view === 'overdue' ? 'overdue' : status} onChange={(e) => (e.target.value === 'overdue' ? setFilter('view', 'overdue') : setFilter('status', e.target.value))}>
          <option value="">{t('Mọi trạng thái')}</option>
          {RENTAL_STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
          <option value="overdue">{t('Quá hạn trả')}</option>
        </Select>
        <BranchSelect value={branchId} onChange={(v) => (setBranchId(v), setOffset(0))} />
        <Input type="date" value={from} title={t('Từ ngày')} onChange={(e) => (setFrom(e.target.value), setOffset(0))} />
        <Input type="date" value={to} title={t('Đến ngày')} onChange={(e) => (setTo(e.target.value), setOffset(0))} />
      </div>
      <Table
        tour="rentals-list"
        rows={list.data?.items ?? []}
        rowKey={(r) => r.id}
        onRow={(r) => nav(`/rentals/${r.id}`)}
        columns={[
          { key: 'c', header: t('Số hợp đồng'), render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
          {
            key: 'k',
            header: t('Khách hàng'),
            render: (r) => (
              <div>
                <div>{r.customerName}</div>
                <div className="text-xs text-slate-500">{r.customerPhone}</div>
              </div>
            ),
          },
          {
            key: 'x',
            header: t('Hiện vật'),
            render: (r) => (
              <div>
                <div className="max-w-56 truncate font-mono text-xs" title={r.assetCodes}>
                  {r.assetCodes}
                </div>
                <div className="text-xs text-slate-500">
                  {t('{n} món', { n: r.itemCount })}
                  {r.status === 'active' && r.outCount < r.itemCount ? ` · ${t('khách đang giữ {n}', { n: r.outCount })}` : ''}
                </div>
              </div>
            ),
          },
          { key: 's', header: t('Nhận đồ'), render: (r) => dt(r.actualStartAt ?? r.startAt) },
          { key: 'e', header: t('Trả đồ'), render: (r) => dt(r.actualEndAt ?? r.endAt) },
          { key: 't', header: t('Tổng tiền'), align: 'right', render: (r) => money(r.totalMinor) },
          { key: 'b', header: t('Còn phải thu'), align: 'right', render: (r) => (r.balanceMinor > 0 ? <span className="font-semibold text-red-600">{money(r.balanceMinor)}</span> : money(r.balanceMinor)) },
          { key: 'd', header: t('Cọc đang giữ'), align: 'right', render: (r) => money(r.depositHeldMinor) },
          { key: 'st', header: t('Trạng thái'), render: (r) => <StatusBadge status={r.status} overdue={r.overdue} /> },
        ]}
      />
      {list.data && <Pager total={list.data.total} limit={LIMIT} offset={offset} onChange={setOffset} />}
    </div>
  );
}
