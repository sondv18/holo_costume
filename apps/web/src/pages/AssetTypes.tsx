// SPDX-License-Identifier: GPL-3.0-or-later
// Mẫu trang phục & bảng giá: giá giờ / ngày / tuần, cọc, phí quá hạn, thời gian giặt, phí giặt, giá trị bồi thường,
// phụ kiện kèm (BR-04..07). Bộ trang phục: các mẫu thường thuê cùng nhau (BR-05).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { ASSET_KINDS } from '@costume/shared';
import { api, errMsg } from '../lib/api.ts';
import { kindLabel, money } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Checkbox, Field, Input, Modal, MoneyInput, PageHeader, Select, Table, Tabs, Textarea } from '../components/ui.tsx';

export default function AssetTypes() {
  const can = useApp((s) => s.can);
  const [tab, setTab] = useState<'types' | 'sets'>('types');
  const list = useQuery({ queryKey: ['asset-types'], queryFn: () => api.get<any[]>('/asset-types') });
  const sets = useQuery({ queryKey: ['outfit-sets'], queryFn: () => api.get<any[]>('/outfit-sets') });
  const [edit, setEdit] = useState<any | null>(null);
  const [editSet, setEditSet] = useState<any | null>(null);
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Mẫu trang phục & bảng giá')}
        actions={
          can('assets.write') &&
          (tab === 'types' ? (
            <Button data-tour="asset-types-add" onClick={() => setEdit({})}>
              <Plus size={16} /> {t('Thêm mẫu')}
            </Button>
          ) : (
            <Button data-tour="asset-sets-add" onClick={() => setEditSet({})}>
              <Plus size={16} /> {t('Thêm bộ trang phục')}
            </Button>
          ))
        }
      >
        {t('Mỗi mẫu có nhiều hiện vật theo size, màu. Giá thuê tính theo tuần → ngày → giờ; sau khi trả, hiện vật được giữ lịch thêm thời gian giặt.')}
      </PageHeader>
      <div data-tour="asset-types-tabs">
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'types', label: t('Mẫu trang phục') },
          { value: 'sets', label: t('Bộ trang phục') },
        ]}
      />
      </div>
      {tab === 'types' ? (
        <Table
          tour="asset-types-list"
          rows={list.data ?? []}
          rowKey={(r) => r.id}
          onRow={can('assets.write') ? (r) => setEdit(r) : undefined}
          columns={[
            { key: 'c', header: t('Mã'), render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            {
              key: 'n',
              header: t('Mẫu'),
              render: (r) => (
                <span>
                  <span className="font-semibold">{r.name}</span> {!r.active && <Badge color="red">{t('Ngừng cho thuê')}</Badge>}
                  <span className="block text-xs text-slate-500">{kindLabel(r.kind)}</span>
                </span>
              ),
            },
            { key: 'sz', header: t('Size'), render: (r) => r.sizes.join(', ') || '—' },
            { key: 'd', header: t('Giá ngày'), align: 'right', render: (r) => money(r.rateDayMinor) },
            { key: 'w', header: t('Giá tuần'), align: 'right', render: (r) => (r.rateWeekMinor === null ? '—' : money(r.rateWeekMinor)) },
            { key: 'dep', header: t('Cọc'), align: 'right', render: (r) => money(r.depositMinor) },
            { key: 'cl', header: t('Giặt (giờ)'), align: 'right', render: (r) => r.cleaningHours },
            { key: 'rp', header: t('Bồi thường mất'), align: 'right', render: (r) => money(r.replacementMinor) },
            { key: 'a', header: t('Sẵn sàng / tổng'), align: 'right', render: (r) => `${r.readyCount} / ${r.assetCount}` },
          ]}
        />
      ) : (
        <Table
          rows={sets.data ?? []}
          rowKey={(r) => r.id}
          onRow={can('assets.write') ? (r) => setEditSet(r) : undefined}
          empty={t('Chưa có bộ trang phục')}
          columns={[
            { key: 'c', header: t('Mã'), render: (r) => <span className="font-mono text-xs">{r.code}</span> },
            {
              key: 'n',
              header: t('Bộ trang phục'),
              render: (r) => (
                <span>
                  <span className="font-semibold">{r.name}</span> {!r.active && <Badge color="red">{t('Ngừng')}</Badge>}
                </span>
              ),
            },
            { key: 't', header: t('Gồm các mẫu'), render: (r) => r.typeNames.join(' + ') },
            { key: 'note', header: t('Ghi chú'), render: (r) => r.note ?? '' },
          ]}
        />
      )}
      {edit && <TypeForm type={edit.id ? edit : null} onClose={() => setEdit(null)} />}
      {editSet && <SetForm set={editSet.id ? editSet : null} types={list.data ?? []} onClose={() => setEditSet(null)} />}
    </div>
  );
}

function TypeForm({ type, onClose }: { type: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [code, setCode] = useState(type?.code ?? '');
  const [name, setName] = useState(type?.name ?? '');
  const [kind, setKind] = useState(type?.kind ?? 'wedding');
  const [description, setDescription] = useState(type?.description ?? '');
  const [rateHour, setRateHour] = useState<number | null>(type?.rateHourMinor ?? null);
  const [rateDay, setRateDay] = useState<number | null>(type?.rateDayMinor ?? null);
  const [rateWeek, setRateWeek] = useState<number | null>(type?.rateWeekMinor ?? null);
  const [deposit, setDeposit] = useState<number | null>(type?.depositMinor ?? 0);
  const [lateDay, setLateDay] = useState<number | null>(type?.lateDayFeeMinor ?? null);
  const [cleaningHours, setCleaningHours] = useState(String(type?.cleaningHours ?? 24));
  const [cleaningFee, setCleaningFee] = useState<number | null>(type?.cleaningFeeMinor ?? 0);
  const [replacement, setReplacement] = useState<number | null>(type?.replacementMinor ?? 0);
  const [accessories, setAccessories] = useState<{ name: string; feeMinor: number | null }[]>(type?.accessories ?? []);
  const [active, setActive] = useState(type?.active ?? true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = {
        code: code.trim() || null,
        name,
        kind,
        description: description.trim() || null,
        rateHourMinor: rateHour || null,
        rateDayMinor: rateDay ?? 0,
        rateWeekMinor: rateWeek || null,
        depositMinor: deposit ?? 0,
        lateDayFeeMinor: lateDay || null,
        cleaningHours: Math.max(0, Math.floor(Number(cleaningHours) || 0)),
        cleaningFeeMinor: cleaningFee ?? 0,
        replacementMinor: replacement ?? 0,
        accessories: accessories.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), feeMinor: a.feeMinor ?? 0 })),
        active,
      };
      if (type) await api.put(`/asset-types/${type.id}`, body);
      else await api.post('/asset-types', body);
      toast(t('Đã lưu mẫu'));
      void qc.invalidateQueries({ queryKey: ['asset-types'] });
      onClose();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const setAcc = (i: number, patch: Partial<{ name: string; feeMinor: number | null }>) => setAccessories((a) => a.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      tour="asset-type-form"
      title={type ? t('Sửa mẫu') : t('Thêm mẫu')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t('Mã mẫu (trống = tự sinh)')}>
          <Input value={code} placeholder="M001" onChange={(e) => setCode(e.target.value)} />
        </Field>
        <Field label={t('Tên mẫu')}>
          <Input autoFocus value={name} placeholder={t('Váy cưới đuôi cá ren trắng')} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('Phân loại')}>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            {ASSET_KINDS.map((k) => (
              <option key={k} value={k}>
                {kindLabel(k)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Giá giờ (để trống = không thuê giờ)')}>
          <MoneyInput value={rateHour} onChange={setRateHour} />
        </Field>
        <Field label={t('Giá ngày (24 giờ)')}>
          <MoneyInput value={rateDay} onChange={setRateDay} />
        </Field>
        <Field label={t('Giá tuần (để trống = không có)')}>
          <MoneyInput value={rateWeek} onChange={setRateWeek} />
        </Field>
        <Field label={t('Tiền cọc mỗi món')}>
          <MoneyInput value={deposit} onChange={setDeposit} />
        </Field>
        <Field label={t('Phí quá hạn mỗi ngày (trống = giá ngày)')}>
          <MoneyInput value={lateDay} onChange={setLateDay} />
        </Field>
        <Field label={t('Thời gian giặt giữa hai lượt (giờ)')}>
          <Input inputMode="numeric" value={cleaningHours} onChange={(e) => setCleaningHours(e.target.value.replace(/\D/g, ''))} />
        </Field>
        <Field label={t('Phí giặt khi trả bẩn nặng')}>
          <MoneyInput value={cleaningFee} onChange={setCleaningFee} />
        </Field>
        <Field label={t('Giá trị bồi thường khi mất')}>
          <MoneyInput value={replacement} onChange={setReplacement} />
        </Field>
        <Field label={t('Mô tả')} className="sm:col-span-2 lg:col-span-3">
          <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="sm:col-span-2 lg:col-span-3">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-sm font-semibold">{t('Phụ kiện kèm và phí khi thiếu')}</span>
            <Button size="sm" variant="outline" onClick={() => setAccessories((a) => [...a, { name: '', feeMinor: 0 }])}>
              <Plus size={14} /> {t('Thêm phụ kiện')}
            </Button>
          </div>
          {accessories.length === 0 && <p className="text-sm text-slate-500">{t('Không có phụ kiện kèm')}</p>}
          <div className="space-y-2">
            {accessories.map((a, i) => (
              <div key={i} className="flex gap-2">
                <Input value={a.name} placeholder={t('Khăn voan, thắt lưng…')} onChange={(e) => setAcc(i, { name: e.target.value })} />
                <div className="w-40 shrink-0">
                  <MoneyInput value={a.feeMinor} onChange={(v) => setAcc(i, { feeMinor: v })} />
                </div>
                <Button variant="ghost" size="sm" title={t('Xóa')} onClick={() => setAccessories((x) => x.filter((_, j) => j !== i))}>
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>
        </div>
        <div className="sm:col-span-2 lg:col-span-3">
          <Checkbox checked={active} onChange={setActive} label={t('Đang cho thuê')} />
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

function SetForm({ set, types, onClose }: { set: any | null; types: any[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(set?.name ?? '');
  const [typeIds, setTypeIds] = useState<string[]>(set?.typeIds ?? []);
  const [note, setNote] = useState(set?.note ?? '');
  const [active, setActive] = useState(set?.active ?? true);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = { name, typeIds, note: note.trim() || null, active };
      if (set) await api.put(`/outfit-sets/${set.id}`, body);
      else await api.post('/outfit-sets', body);
      toast(t('Đã lưu bộ trang phục'));
      void qc.invalidateQueries({ queryKey: ['outfit-sets'] });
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
      onClose={onClose}
      title={set ? t('Sửa bộ trang phục') : t('Thêm bộ trang phục')}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} disabled={!name.trim() || typeIds.length === 0} onClick={() => void save()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label={t('Tên bộ')}>
          <Input autoFocus value={name} placeholder={t('Bộ cưới cô dâu')} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t('Gồm các mẫu')}>
          <div className="max-h-64 space-y-1 overflow-auto rounded-lg border border-slate-200 p-2">
            {types.map((ty) => (
              <Checkbox
                key={ty.id}
                checked={typeIds.includes(ty.id)}
                onChange={(v) => setTypeIds((x) => (v ? [...x, ty.id] : x.filter((y) => y !== ty.id)))}
                label={`${ty.code} · ${ty.name}`}
              />
            ))}
          </div>
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Checkbox checked={active} onChange={setActive} label={t('Đang dùng')} />
      </div>
      {err && (
        <div className="mt-3">
          <Alert kind="error">{err}</Alert>
        </div>
      )}
    </Modal>
  );
}
