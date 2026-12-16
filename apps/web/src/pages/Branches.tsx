// SPDX-License-Identifier: GPL-3.0-or-later
// Chi nhánh: hiện vật, đơn thuê và nhân viên gắn với chi nhánh (BR-19).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { toast } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Checkbox, Field, Input, Modal, PageHeader, Table } from '../components/ui.tsx';

export default function Branches() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['branches'], queryFn: () => api.get<any[]>('/branches') });
  const [edit, setEdit] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setErr(null);
    try {
      const body = { name: edit.name, address: edit.address || null, phone: edit.phone || null, active: edit.active };
      if (edit.id) await api.put(`/branches/${edit.id}`, body);
      else await api.post('/branches', body);
      toast(t('Đã lưu chi nhánh'));
      void qc.invalidateQueries({ queryKey: ['branches'] });
      setEdit(null);
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Chi nhánh')}
        actions={
          <Button onClick={() => setEdit({ name: '', address: '', phone: '', active: true })}>
            <Plus size={16} /> {t('Thêm chi nhánh')}
          </Button>
        }
      >
        {t('Nhân viên gắn với một chi nhánh chỉ thấy hiện vật và đơn của chi nhánh đó.')}
      </PageHeader>
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={(r) => setEdit({ ...r, address: r.address ?? '', phone: r.phone ?? '' })}
        columns={[
          { key: 'c', header: t('Mã'), render: (r) => <span className="font-mono">{r.code}</span> },
          { key: 'n', header: t('Tên chi nhánh'), render: (r) => r.name },
          { key: 'a', header: t('Địa chỉ'), render: (r) => r.address ?? '' },
          { key: 'p', header: t('Điện thoại'), render: (r) => r.phone ?? '' },
          { key: 's', header: '', render: (r) => (!r.active ? <Badge color="red">{t('Ngừng hoạt động')}</Badge> : null) },
        ]}
      />
      {edit && (
        <Modal
          open
          onClose={() => setEdit(null)}
          title={edit.id ? t('Sửa chi nhánh') : t('Thêm chi nhánh')}
          footer={
            <>
              <Button variant="outline" onClick={() => setEdit(null)}>
                {t('Đóng')}
              </Button>
              <Button onClick={() => void save()}>{t('Lưu')}</Button>
            </>
          }
        >
          <div className="space-y-3">
            <Field label={t('Tên chi nhánh')}>
              <Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label={t('Địa chỉ')}>
              <Input value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
            </Field>
            <Field label={t('Điện thoại')}>
              <Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </Field>
            <Checkbox checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label={t('Đang hoạt động')} />
            {err && <Alert kind="error">{err}</Alert>}
          </div>
        </Modal>
      )}
    </div>
  );
}
