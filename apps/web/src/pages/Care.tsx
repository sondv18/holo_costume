// SPDX-License-Identifier: GPL-3.0-or-later
// Giặt / sửa: phiếu tự tạo khi khách trả đồ (BR-18) hoặc lên lịch tay; hiện vật bị giữ lịch tới khi hoàn tất,
// hoàn tất thì hiện vật sẵn sàng cho thuê lại (có thể cập nhật độ mới).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { Plus } from 'lucide-react';
import { ASSET_CONDITIONS, CARE_KINDS, DAY_MS } from '@costume/shared';
import { api, errMsg } from '../lib/api.ts';
import { careKindLabel, conditionLabel, dt, money } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Field, Input, Modal, MoneyInput, PageHeader, Select, Table } from '../components/ui.tsx';
import { DateTimeInput, nextHalfHour } from '../components/DateTime.tsx';

const STATUS: Record<string, [string, 'slate' | 'amber' | 'green' | 'red' | 'blue']> = {
  planned: ['Đã lên lịch', 'blue'],
  in_progress: ['Đang làm', 'amber'],
  done: ['Hoàn tất', 'green'],
  cancelled: ['Đã hủy', 'red'],
};

export default function Care() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [status, setStatus] = useState('planned,in_progress');
  const [kind, setKind] = useState('');
  const [creating, setCreating] = useState(false);
  const [completing, setCompleting] = useState<any | null>(null);
  const list = useQuery({ queryKey: ['care', status, kind], queryFn: () => api.get<any[]>(`/care?status=${status}&kind=${kind}`) });
  const openId = sp.get('id');
  const sel = list.data?.find((m) => m.id === openId);
  const now = Date.now();
  const refresh = () => {
    for (const k of ['care', 'assets', 'asset', 'calendar', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
  };
  const act = async (m: any, action: 'start' | 'cancel') => {
    try {
      if (action === 'cancel') {
        const reason = window.prompt(t('Lý do hủy phiếu giặt / sửa'));
        if (!reason || reason.trim().length < 3) return;
        await api.post(`/care/${m.id}/cancel`, { reason });
      } else await api.post(`/care/${m.id}/start`);
      toast(t('Đã cập nhật phiếu giặt / sửa'));
      refresh();
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Giặt / sửa')}
        actions={
          can('care.write') && (
            <Button data-tour="care-add" onClick={() => setCreating(true)}>
              <Plus size={16} /> {t('Tạo phiếu giặt / sửa')}
            </Button>
          )
        }
      >
        {t('Đồ khách trả tự vào hàng giặt / sửa. Hiện vật chưa hoàn tất phiếu thì không giao được cho khách.')}
      </PageHeader>
      <div data-tour="care-filter" className="flex flex-wrap gap-2">
        <div className="w-60">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="planned,in_progress">{t('Chưa xong')}</option>
            <option value="done">{t('Hoàn tất')}</option>
            <option value="cancelled">{t('Đã hủy')}</option>
            <option value="">{t('Tất cả')}</option>
          </Select>
        </div>
        <div className="w-60">
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t('Mọi loại việc')}</option>
            {CARE_KINDS.map((k) => (
              <option key={k} value={k}>
                {careKindLabel(k)}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {sel && <Alert kind="info">{t('Đang xem phiếu {code}', { code: sel.code })}</Alert>}
      <Table
        tour="care-list"
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={(r) => setSp({ id: r.id })}
        empty={t('Không có phiếu nào')}
        columns={[
          { key: 'c', header: t('Mã phiếu'), render: (r) => <span className={r.id === openId ? 'font-mono font-bold text-brand-700' : 'font-mono'}>{r.code}</span> },
          {
            key: 'x',
            header: t('Hiện vật'),
            render: (r) => (
              <div>
                <div className="font-mono font-semibold">
                  {r.assetCode} · {r.size}
                </div>
                <div className="text-xs text-slate-500">{r.typeName}</div>
              </div>
            ),
          },
          {
            key: 't',
            header: t('Nội dung'),
            render: (r) => (
              <div>
                <div>{r.title}</div>
                <div className="text-xs text-slate-500">
                  {careKindLabel(r.kind)}
                  {r.vendor ? ` · ${r.vendor}` : ''}
                  {r.rentalCode && (
                    <>
                      {' · '}
                      <Link className="text-brand-700 hover:underline" to={`/rentals/${r.rentalId}`} onClick={(e) => e.stopPropagation()}>
                        {r.rentalCode}
                      </Link>
                    </>
                  )}
                </div>
              </div>
            ),
          },
          {
            key: 's',
            header: t('Thời gian'),
            render: (r) => (
              <span className={['planned', 'in_progress'].includes(r.status) && r.endAt < now ? 'font-semibold text-red-700' : ''}>
                {dt(r.startAt)} → {dt(r.endAt)}
              </span>
            ),
          },
          { key: 'm', header: t('Chi phí'), align: 'right', render: (r) => (r.status === 'done' ? money(r.costMinor) : `~${money(r.estimatedCostMinor)}`) },
          { key: 'st', header: t('Trạng thái'), render: (r) => <Badge color={STATUS[r.status]?.[1] ?? 'slate'}>{t(STATUS[r.status]?.[0] ?? r.status)}</Badge> },
          {
            key: 'a',
            header: '',
            render: (r) =>
              can('care.write') && ['planned', 'in_progress'].includes(r.status) ? (
                <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                  {r.status === 'planned' && (
                    <Button size="sm" variant="outline" onClick={() => void act(r, 'start')}>
                      {t('Bắt đầu')}
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setCompleting(r)}>
                    {t('Hoàn tất')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void act(r, 'cancel')}>
                    {t('Hủy')}
                  </Button>
                </span>
              ) : null,
          },
        ]}
      />
      {creating && <CreateForm onClose={() => setCreating(false)} onDone={refresh} />}
      {completing && <CompleteForm m={completing} onClose={() => setCompleting(null)} onDone={refresh} />}
    </div>
  );
}

function CreateForm({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [code, setCode] = useState('');
  const assets = useQuery({ queryKey: ['assets', 'care-pick', code], queryFn: () => api.get<any[]>(`/assets?q=${encodeURIComponent(code)}&state=ready,cleaning,repair`) });
  const [assetId, setAssetId] = useState('');
  const [kind, setKind] = useState('laundry');
  const [title, setTitle] = useState('');
  const [startAt, setStartAt] = useState<number | null>(nextHalfHour());
  const [endAt, setEndAt] = useState<number | null>(nextHalfHour() + DAY_MS);
  const [vendor, setVendor] = useState('');
  const [est, setEst] = useState<number | null>(0);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      await api.post('/care', { assetId, kind, title: title || careKindLabel(kind), startAt, endAt, vendor: vendor || null, estimatedCostMinor: est ?? 0 });
      toast(t('Đã tạo phiếu giặt / sửa'));
      onDone();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={t('Tạo phiếu giặt / sửa')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button disabled={!assetId} onClick={() => void save()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tìm hiện vật (mã, quét QR)')}>
          <Input autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label={t('Hiện vật')}>
          <Select value={assetId} onChange={(e) => setAssetId(e.target.value)}>
            <option value="">{t('Chọn hiện vật…')}</option>
            {assets.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.typeName} · {a.size}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Loại việc')}>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            {CARE_KINDS.map((k) => (
              <option key={k} value={k}>
                {careKindLabel(k)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Nội dung')}>
          <Input value={title} placeholder={t('Giặt hấp, khâu lại ren, bóp eo…')} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t('Bắt đầu')}>
          <DateTimeInput value={startAt} onChange={setStartAt} />
        </Field>
        <Field label={t('Dự kiến xong')}>
          <DateTimeInput value={endAt} onChange={setEndAt} />
        </Field>
        <Field label={t('Tiệm giặt / thợ may')}>
          <Input value={vendor} onChange={(e) => setVendor(e.target.value)} />
        </Field>
        <Field label={t('Chi phí dự kiến')}>
          <MoneyInput value={est} onChange={setEst} />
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

function CompleteForm({ m, onClose, onDone }: { m: any; onClose: () => void; onDone: () => void }) {
  const [cost, setCost] = useState<number | null>(m.estimatedCostMinor);
  const [condition, setCondition] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    try {
      await api.post(`/care/${m.id}/complete`, { costMinor: cost ?? 0, condition: condition || undefined, note: note || null });
      toast(t('Đã hoàn tất, hiện vật sẵn sàng cho thuê'));
      onDone();
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Hoàn tất {code} · {asset}', { code: m.code, asset: m.assetCode })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button onClick={() => void save()}>{t('Hoàn tất')}</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Chi phí thực tế')}>
          <MoneyInput value={cost} onChange={setCost} />
        </Field>
        <Field label={t('Độ mới sau giặt / sửa')}>
          <Select value={condition} onChange={(e) => setCondition(e.target.value)}>
            <option value="">{t('Giữ nguyên')}</option>
            {ASSET_CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {conditionLabel(c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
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
