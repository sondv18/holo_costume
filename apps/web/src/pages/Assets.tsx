// SPDX-License-Identifier: GPL-3.0-or-later
// Hiện vật: từng chiếc váy / bộ vest / phụ kiện có mã riêng (in nhãn QR, BR-01), size, màu, độ mới, trạng thái;
// thêm nhanh nhiều hiện vật theo size / màu; ngừng khai thác; bán thanh lý (BR-23).
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { Download, Plus, Printer, QrCode, Trash2 } from 'lucide-react';
import { ASSET_CONDITIONS, ASSET_KINDS, ASSET_STATES } from '@costume/shared';
import { api, download, errMsg, newIdemKey } from '../lib/api.ts';
import { assetStateLabel, careKindLabel, conditionLabel, dt, kindLabel, methodLabel, money } from '../lib/format.ts';
import { printUrl } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Field, Input, Modal, MoneyInput, PageHeader, Select, Table, Tabs } from '../components/ui.tsx';
import { QrImage } from '../components/QrImage.tsx';
import { BranchSelect, StatusBadge } from './Rentals.tsx';

const STATE_COLOR: Record<string, 'green' | 'blue' | 'amber' | 'red' | 'slate'> = {
  ready: 'green',
  on_rent: 'blue',
  cleaning: 'amber',
  repair: 'amber',
  retired: 'slate',
  sold: 'slate',
  lost: 'red',
};
export function AssetStateBadge({ state }: { state: string }) {
  return <Badge color={STATE_COLOR[state] ?? 'slate'}>{assetStateLabel(state)}</Badge>;
}

/** In nhãn QR cho các hiện vật (dán vào mác áo). */
export function printLabels(ids: string[]) {
  if (ids.length) void printUrl(`/print/labels?ids=${ids.join(',')}`);
}

export default function Assets() {
  const can = useApp((s) => s.can);
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [kind, setKind] = useState('');
  const [typeId, setTypeId] = useState(sp.get('typeId') ?? '');
  const [size, setSize] = useState('');
  const [branchId, setBranchId] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const [bulk, setBulk] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const openId = sp.get('id');
  const types = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const qs = `q=${encodeURIComponent(q)}&state=${state}&kind=${kind}&typeId=${typeId}&size=${encodeURIComponent(size)}&branchId=${branchId}`;
  const list = useQuery({ queryKey: ['assets', qs], queryFn: () => api.get<any[]>(`/assets?${qs}`) });
  const exportXlsx = async () => {
    try {
      await download(`/assets?format=xlsx&${qs}`, 'danh-sach-hien-vat.xlsx');
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const rows = list.data ?? [];
  const allPicked = rows.length > 0 && rows.every((r) => picked.includes(r.id));
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Hiện vật')}
        actions={
          <>
            <Button data-tour="assets-labels" variant="outline" disabled={picked.length === 0} onClick={() => printLabels(picked)}>
              <QrCode size={16} /> {t('In nhãn QR')} {picked.length > 0 && `(${picked.length})`}
            </Button>
            <Button variant="outline" onClick={() => void exportXlsx()}>
              <Download size={16} /> {t('Xuất Excel')}
            </Button>
            {can('assets.write') && (
              <>
                <Button data-tour="assets-bulk" variant="outline" onClick={() => setBulk(true)}>
                  <Plus size={16} /> {t('Thêm nhiều')}
                </Button>
                <Button data-tour="assets-add" onClick={() => setEdit({})}>
                  <Plus size={16} /> {t('Thêm hiện vật')}
                </Button>
              </>
            )}
          </>
        }
      >
        {t('Mỗi hiện vật là một chiếc cụ thể có mã riêng; lịch thuê và chống trùng tính theo từng hiện vật.')}
      </PageHeader>
      <div data-tour="assets-filter" className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Input placeholder={t('Mã, tên mẫu, màu…')} value={q} onChange={(e) => setQ(e.target.value)} />
        <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          <option value="">{t('Mọi mẫu')}</option>
          {(types.data ?? []).map((ty) => (
            <option key={ty.id} value={ty.id}>
              {ty.code} · {ty.name}
            </option>
          ))}
        </Select>
        <Input placeholder={t('Size')} value={size} onChange={(e) => setSize(e.target.value)} />
        <Select value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">{t('Mọi trạng thái')}</option>
          {ASSET_STATES.map((s) => (
            <option key={s} value={s}>
              {assetStateLabel(s)}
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
        <BranchSelect value={branchId} onChange={setBranchId} />
      </div>
      <Table
        tour="assets-list"
        rows={rows}
        rowKey={(r) => r.id}
        onRow={(r) => setSp({ id: r.id })}
        columns={[
          {
            key: 'pick',
            header: (
              <input
                type="checkbox"
                aria-label={t('Chọn tất cả')}
                checked={allPicked}
                onChange={(e) => setPicked(e.target.checked ? rows.map((r) => r.id) : [])}
              />
            ) as any,
            render: (r) => (
              <input
                type="checkbox"
                aria-label={r.code}
                checked={picked.includes(r.id)}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setPicked((x) => (e.target.checked ? [...x, r.id] : x.filter((y) => y !== r.id)))}
              />
            ),
          },
          { key: 'c', header: t('Mã hiện vật'), render: (r) => <span className="font-mono font-semibold">{r.code}</span> },
          { key: 't', header: t('Mẫu'), render: (r) => `${r.typeName} · ${kindLabel(r.kind)}` },
          { key: 'sz', header: t('Size'), render: (r) => <span className="font-semibold">{r.size}</span> },
          { key: 'cl', header: t('Màu'), render: (r) => r.color ?? '' },
          { key: 'cd', header: t('Độ mới'), render: (r) => conditionLabel(r.condition) },
          { key: 'b', header: t('Chi nhánh'), render: (r) => r.branchName },
          { key: 'n', header: t('Lượt thuê'), align: 'right', render: (r) => r.rentCount },
          { key: 'nb', header: t('Lịch đặt gần nhất'), render: (r) => (r.nextBookingAt ? dt(r.nextBookingAt) : '') },
          { key: 's', header: t('Trạng thái'), render: (r) => <AssetStateBadge state={r.state} /> },
        ]}
      />
      {openId && <AssetDetail id={openId} onClose={() => setSp({})} onEdit={(a) => setEdit(a)} />}
      {edit && <AssetForm asset={edit.id ? edit : null} onClose={() => setEdit(null)} />}
      {bulk && <BulkForm onClose={() => setBulk(false)} />}
    </div>
  );
}

function useDefaults(typeId: string, setTypeId: (v: string) => void, branchId: string, setBranchId: (v: string) => void) {
  const types = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api.get<any[]>('/branches') });
  useEffect(() => {
    if (!typeId && types.data?.[0]) setTypeId(types.data[0].id);
    if (!branchId && branches.data?.[0]) setBranchId(branches.data[0].id);
  }, [types.data, branches.data, typeId, branchId, setTypeId, setBranchId]);
  return { types: types.data ?? [], branches: branches.data ?? [], typesLoaded: !!types.data };
}

function TypeBranchFields({ typeId, setTypeId, branchId, setBranchId, types, branches }: { typeId: string; setTypeId: (v: string) => void; branchId: string; setBranchId: (v: string) => void; types: any[]; branches: any[] }) {
  const me = useApp((s) => s.me)!;
  return (
    <>
      <Field label={t('Mẫu')}>
        <Select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          {types.map((ty) => (
            <option key={ty.id} value={ty.id}>
              {ty.code} · {ty.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('Chi nhánh')}>
        <Select value={branchId} disabled={!!me.user.branchId} onChange={(e) => setBranchId(e.target.value)}>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </Field>
    </>
  );
}

function AssetForm({ asset, onClose }: { asset: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const me = useApp((s) => s.me)!;
  const [typeId, setTypeId] = useState<string>(asset?.typeId ?? '');
  const [branchId, setBranchId] = useState<string>(asset?.branchId ?? me.user.branchId ?? '');
  const { types, branches, typesLoaded } = useDefaults(typeId, setTypeId, branchId, setBranchId);
  const [code, setCode] = useState(asset?.code ?? '');
  const [size, setSize] = useState(asset?.size ?? '');
  const [color, setColor] = useState(asset?.color ?? '');
  const [condition, setCondition] = useState(asset?.condition ?? 'new');
  const [note, setNote] = useState(asset?.note ?? '');
  const [purchase, setPurchase] = useState<number | null>(asset?.purchaseCostMinor ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = { typeId, branchId, code: code.trim() || null, size, color: color.trim() || null, condition, purchaseCostMinor: purchase, note: note.trim() || null };
      if (asset) await api.put(`/assets/${asset.id}`, body);
      else await api.post('/assets', body);
      toast(t('Đã lưu hiện vật'));
      void qc.invalidateQueries({ queryKey: ['assets'] });
      void qc.invalidateQueries({ queryKey: ['asset'] });
      void qc.invalidateQueries({ queryKey: ['asset-types'] });
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      tour="asset-form"
      title={asset ? t('Sửa hiện vật {code}', { code: asset.code }) : t('Thêm hiện vật')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} disabled={!typeId || !size.trim()} onClick={() => void save()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      {typesLoaded && types.length === 0 && <Alert kind="warn">{t('Chưa có mẫu. Vào Mẫu trang phục để tạo trước.')}</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <TypeBranchFields typeId={typeId} setTypeId={setTypeId} branchId={branchId} setBranchId={setBranchId} types={types} branches={branches} />
        <Field label={t('Size')}>
          <Input autoFocus value={size} placeholder="S, M, L, 38, 4T…" onChange={(e) => setSize(e.target.value)} />
        </Field>
        <Field label={t('Màu')}>
          <Input value={color} onChange={(e) => setColor(e.target.value)} />
        </Field>
        <Field label={t('Mã hiện vật (trống = tự sinh)')}>
          <Input value={code} placeholder="M001-M-01" onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label={t('Độ mới')}>
          <Select value={condition} onChange={(e) => setCondition(e.target.value)}>
            {ASSET_CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {conditionLabel(c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Giá mua (tính lợi nhuận)')}>
          <MoneyInput value={purchase} onChange={setPurchase} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}

/** Thêm nhanh nhiều hiện vật cùng mẫu: mỗi dòng một size / màu / số lượng; xong có thể in nhãn ngay. */
function BulkForm({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const me = useApp((s) => s.me)!;
  const [typeId, setTypeId] = useState('');
  const [branchId, setBranchId] = useState<string>(me.user.branchId ?? '');
  const { types, branches } = useDefaults(typeId, setTypeId, branchId, setBranchId);
  const [lines, setLines] = useState<{ size: string; color: string; quantity: string }[]>([
    { size: 'S', color: '', quantity: '1' },
    { size: 'M', color: '', quantity: '1' },
    { size: 'L', color: '', quantity: '1' },
  ]);
  const [condition, setCondition] = useState('new');
  const [purchase, setPurchase] = useState<number | null>(null);
  const [created, setCreated] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setLine = (i: number, patch: Partial<(typeof lines)[number]>) => setLines((x) => x.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + (l.size.trim() ? Number(l.quantity) || 0 : 0), 0);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = {
        typeId,
        branchId,
        condition,
        purchaseCostMinor: purchase,
        lines: lines.filter((l) => l.size.trim() && Number(l.quantity) > 0).map((l) => ({ size: l.size.trim(), color: l.color.trim() || null, quantity: Number(l.quantity) })),
      };
      const r = await api.post<{ ids: string[] }>('/assets/bulk', body);
      toast(t('Đã thêm {n} hiện vật', { n: r.ids.length }));
      void qc.invalidateQueries({ queryKey: ['assets'] });
      void qc.invalidateQueries({ queryKey: ['asset-types'] });
      setCreated(r.ids);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      tour="asset-form"
      title={t('Thêm nhiều hiện vật')}
      footer={
        created ? (
          <>
            <Button variant="outline" onClick={onClose}>
              {t('Đóng')}
            </Button>
            <Button onClick={() => printLabels(created)}>
              <Printer size={16} /> {t('In {n} nhãn QR', { n: created.length })}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onClose}>
              {t('Đóng')}
            </Button>
            <Button loading={busy} disabled={!typeId || total === 0} onClick={() => void save()}>
              {t('Thêm {n} hiện vật', { n: total })}
            </Button>
          </>
        )
      }
    >
      {created ? (
        <Alert kind="ok">{t('Đã thêm {n} hiện vật. Mã được tự sinh theo mẫu và size; in nhãn QR để dán vào mác.', { n: created.length })}</Alert>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <TypeBranchFields typeId={typeId} setTypeId={setTypeId} branchId={branchId} setBranchId={setBranchId} types={types} branches={branches} />
            <Field label={t('Độ mới')}>
              <Select value={condition} onChange={(e) => setCondition(e.target.value)}>
                {ASSET_CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {conditionLabel(c)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('Giá mua mỗi chiếc')}>
              <MoneyInput value={purchase} onChange={setPurchase} />
            </Field>
          </div>
          <div className="space-y-2">
            <div className="grid grid-cols-[1fr_1fr_90px_40px] gap-2 text-xs font-semibold text-slate-500">
              <span>{t('Size')}</span>
              <span>{t('Màu')}</span>
              <span>{t('Số lượng')}</span>
              <span />
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_90px_40px] gap-2">
                <Input value={l.size} onChange={(e) => setLine(i, { size: e.target.value })} />
                <Input value={l.color} onChange={(e) => setLine(i, { color: e.target.value })} />
                <Input inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value.replace(/\D/g, '') })} />
                <Button variant="ghost" size="sm" title={t('Xóa')} onClick={() => setLines((x) => x.filter((_, j) => j !== i))}>
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
            <Button size="sm" variant="outline" onClick={() => setLines((x) => [...x, { size: '', color: '', quantity: '1' }])}>
              <Plus size={14} /> {t('Thêm dòng')}
            </Button>
          </div>
        </div>
      )}
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}

function AssetDetail({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (a: any) => void }) {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const nav = useNavigate();
  const [tab, setTab] = useState<'rentals' | 'care'>('rentals');
  const [sell, setSell] = useState(false);
  const a = useQuery({ queryKey: ['asset', id], queryFn: () => api.get<any>(`/assets/${id}`) });
  const rentals = useQuery({ queryKey: ['rentals', 'asset', id], queryFn: () => api.get<{ items: any[] }>(`/rentals?assetId=${id}&limit=100`), enabled: tab === 'rentals' });
  const care = useQuery({ queryKey: ['care', 'asset', id], queryFn: () => api.get<any[]>(`/care?assetId=${id}`), enabled: tab === 'care' && can('care.read') });
  const x = a.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['asset', id] });
    void qc.invalidateQueries({ queryKey: ['assets'] });
  };
  const setState = async (state: 'ready' | 'retired') => {
    const reason = window.prompt(state === 'retired' ? t('Lý do ngừng khai thác hiện vật') : t('Lý do đưa hiện vật trở lại cho thuê'));
    if (!reason || reason.trim().length < 3) return;
    try {
      await api.post(`/assets/${id}/state`, { state, reason });
      toast(t('Đã cập nhật trạng thái hiện vật'));
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <Modal
      open
      size="xl"
      onClose={onClose}
      title={x ? `${x.code} · ${x.typeName} · ${t('Size')} ${x.size}` : t('Hiện vật')}
      footer={
        x && (
          <>
            <Button variant="outline" onClick={() => printLabels([x.id])}>
              <QrCode size={16} /> {t('In nhãn QR')}
            </Button>
            {can('assets.write') && (
              <>
                {x.state === 'ready' && (
                  <Button variant="danger" onClick={() => void setState('retired')}>
                    {t('Ngừng khai thác')}
                  </Button>
                )}
                {x.state === 'retired' && (
                  <Button variant="outline" onClick={() => void setState('ready')}>
                    {t('Cho thuê lại')}
                  </Button>
                )}
                {['ready', 'retired'].includes(x.state) && can('payments.collect') && (
                  <Button variant="outline" onClick={() => setSell(true)}>
                    {t('Bán thanh lý')}
                  </Button>
                )}
                {!['sold', 'lost'].includes(x.state) && (
                  <Button variant="outline" onClick={() => onEdit(x)}>
                    {t('Sửa thông tin')}
                  </Button>
                )}
              </>
            )}
          </>
        )
      }
    >
      {x && (
        <div className="space-y-4">
          <div className="flex gap-4">
            <QrImage text={x.code} size={120} />
            <div className="grid flex-1 grid-cols-2 gap-2 text-sm lg:grid-cols-4">
              <div>
                <div className="text-slate-500">{t('Trạng thái')}</div>
                <AssetStateBadge state={x.state} />
              </div>
              <div>
                <div className="text-slate-500">{t('Mẫu')}</div>
                <div className="font-semibold">
                  {x.typeCode} · {x.typeName}
                </div>
              </div>
              <div>
                <div className="text-slate-500">{t('Size / màu')}</div>
                <div className="font-semibold">{[x.size, x.color].filter(Boolean).join(' / ')}</div>
              </div>
              <div>
                <div className="text-slate-500">{t('Độ mới')}</div>
                <div>{conditionLabel(x.condition)}</div>
              </div>
              <div>
                <div className="text-slate-500">{t('Chi nhánh')}</div>
                <div>{x.branchName}</div>
              </div>
              <div>
                <div className="text-slate-500">{t('Lượt thuê')}</div>
                <div>{x.rentCount}</div>
              </div>
              <div>
                <div className="text-slate-500">{t('Giá mua')}</div>
                <div>{money(x.purchaseCostMinor)}</div>
              </div>
              <div>
                <div className="text-slate-500">{t('Ghi chú')}</div>
                <div>{x.note ?? '—'}</div>
              </div>
            </div>
          </div>
          {x.sale && (
            <Alert kind="info">
              {t('Đã bán thanh lý {doc} ngày {at}: {price}', { doc: x.sale.docNo, at: dt(x.sale.at), price: money(x.sale.priceMinor) })}
              {x.sale.buyer ? ` · ${x.sale.buyer}` : ''} · {x.sale.reason}
            </Alert>
          )}
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { value: 'rentals', label: t('Lịch sử cho thuê') },
              { value: 'care', label: t('Giặt / sửa') },
            ]}
          />
          {tab === 'rentals' && (
            <Table
              rows={rentals.data?.items ?? []}
              rowKey={(r) => r.id}
              onRow={(r) => nav(`/rentals/${r.id}`)}
              columns={[
                { key: 'c', header: t('Số hợp đồng'), render: (r) => <span className="font-mono">{r.code}</span> },
                { key: 'k', header: t('Khách hàng'), render: (r) => r.customerName },
                { key: 's', header: t('Nhận đồ'), render: (r) => dt(r.actualStartAt ?? r.startAt) },
                { key: 'e', header: t('Trả đồ'), render: (r) => dt(r.actualEndAt ?? r.endAt) },
                { key: 't', header: t('Tổng tiền'), align: 'right', render: (r) => money(r.totalMinor) },
                { key: 'st', header: '', render: (r) => <StatusBadge status={r.status} overdue={r.overdue} /> },
              ]}
            />
          )}
          {tab === 'care' && (
            <Table
              rows={care.data ?? []}
              rowKey={(r) => r.id}
              onRow={(r) => nav(`/care?id=${r.id}`)}
              empty={t('Chưa có phiếu giặt / sửa')}
              columns={[
                { key: 'c', header: t('Mã phiếu'), render: (r) => <span className="font-mono">{r.code}</span> },
                { key: 'k', header: t('Loại'), render: (r) => careKindLabel(r.kind) },
                { key: 't', header: t('Nội dung'), render: (r) => r.title },
                { key: 's', header: t('Thời gian'), render: (r) => dt(r.doneAt ?? r.startAt) },
                { key: 'm', header: t('Chi phí'), align: 'right', render: (r) => money(r.costMinor || r.estimatedCostMinor) },
              ]}
            />
          )}
        </div>
      )}
      {sell && x && (
        <SellForm
          asset={x}
          onClose={() => setSell(false)}
          onDone={() => {
            setSell(false);
            refresh();
          }}
        />
      )}
    </Modal>
  );
}

function SellForm({ asset, onClose, onDone }: { asset: any; onClose: () => void; onDone: () => void }) {
  const [price, setPrice] = useState<number | null>(null);
  const [method, setMethod] = useState('cash');
  const [buyer, setBuyer] = useState('');
  const [reason, setReason] = useState('');
  const [key] = useState(newIdemKey);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<any>(`/assets/${asset.id}/sell`, { priceMinor: price ?? 0, method, buyer: buyer.trim() || null, reason, idempotencyKey: key });
      toast(t('Đã bán thanh lý, chứng từ {doc}', { doc: r.docNo }));
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Bán thanh lý {code}', { code: asset.code })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} disabled={price === null || reason.trim().length < 3} onClick={() => void save()}>
            {t('Ghi bán thanh lý')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Alert kind="warn">{t('Hiện vật sẽ chuyển sang Đã thanh lý và không cho thuê được nữa. Tiền bán ghi vào ca đang mở.')}</Alert>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('Giá bán')}>
            <MoneyInput autoFocus value={price} onChange={setPrice} />
          </Field>
          <Field label={t('Hình thức')}>
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {['cash', 'bank_transfer', 'card'].map((m) => (
                <option key={m} value={m}>
                  {methodLabel(m)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('Người mua')}>
            <Input value={buyer} onChange={(e) => setBuyer(e.target.value)} />
          </Field>
          <Field label={t('Lý do')}>
            <Input value={reason} placeholder={t('Cũ, lỗi mốt, hư hỏng…')} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}
