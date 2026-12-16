// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { ROLE_CODES } from '@costume/shared';
import { dt, roleLabel } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { t } from '../lib/i18n.ts';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Modal, PageHeader, Select, Table } from '../components/ui.tsx';

export default function Users() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['users'], queryFn: () => api.get<any[]>('/admin/users') });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => api.get<any[]>('/branches') });
  const [edit, setEdit] = useState<any | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body: any = { username: edit.username, fullName: edit.fullName, role: edit.role, branchId: edit.role === 'admin' ? null : edit.branchId || null, active: edit.active };
      if (edit.password) body.password = edit.password;
      if (edit.pin) body.pin = edit.pin;
      if (edit.clearPin) body.pin = null;
      if (edit.id) await api.put(`/admin/users/${edit.id}`, body);
      else await api.post('/admin/users', body);
      toast(t('Đã lưu người dùng'));
      void qc.invalidateQueries({ queryKey: ['users'] });
      setEdit(null);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Người dùng')}
        actions={
          <Button onClick={() => setEdit({ username: '', fullName: '', role: 'agent', branchId: '', active: true, password: '', pin: '' })}>
            <Plus size={16} /> {t('Thêm người dùng')}
          </Button>
        }
      />
      <Table
        rows={list.data ?? []}
        rowKey={(r) => r.id}
        onRow={(r) => setEdit({ ...r, branchId: r.branchId ?? '', password: '', pin: '' })}
        columns={[
          { key: 'u', header: t('Tên đăng nhập'), render: (r) => <span className="font-mono">{r.username}</span> },
          { key: 'n', header: t('Họ tên'), render: (r) => r.fullName },
          { key: 'r', header: t('Vai trò'), render: (r) => <Badge color={r.role === 'admin' ? 'blue' : r.role === 'manager' ? 'amber' : 'slate'}>{roleLabel(r.role)}</Badge> },
          { key: 'b', header: t('Chi nhánh'), render: (r) => r.branchName ?? t('Mọi chi nhánh') },
          { key: 'p', header: t('PIN duyệt'), render: (r) => (r.hasPin ? t('Đã đặt') : '—') },
          { key: 'l', header: t('Đăng nhập gần nhất'), render: (r) => dt(r.lastLoginAt) },
          { key: 'a', header: '', render: (r) => (!r.active ? <Badge color="red">{t('Đã khóa')}</Badge> : null) },
        ]}
      />
      <ChangePassword />
      {edit && (
        <Modal
          open
          onClose={() => setEdit(null)}
          title={edit.id ? t('Sửa: {name}', { name: edit.fullName }) : t('Thêm người dùng')}
          footer={
            <Button onClick={() => void save()} loading={busy}>
              {t('Lưu')}
            </Button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('Tên đăng nhập')}>
              <Input value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} disabled={!!edit.id} />
            </Field>
            <Field label={t('Họ tên')}>
              <Input value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} />
            </Field>
            <Field label={t('Vai trò')}>
              <Select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                {ROLE_CODES.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </Select>
            </Field>
            {edit.role !== 'admin' && (
              <Field label={t('Chi nhánh')} hint={t('Để trống: làm việc ở mọi chi nhánh.')}>
                <Select value={edit.branchId ?? ''} onChange={(e) => setEdit({ ...edit, branchId: e.target.value })}>
                  <option value="">{t('Mọi chi nhánh')}</option>
                  {branches.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <div className="pt-6">
              <Checkbox checked={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} label={t('Đang hoạt động')} />
            </div>
            <Field label={edit.id ? t('Mật khẩu mới (để trống nếu không đổi)') : t('Mật khẩu (tối thiểu 8 ký tự)')}>
              <Input type="password" autoComplete="new-password" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} />
            </Field>
            <Field label={t('PIN duyệt 4–6 số (quản lý/chủ)')} hint={edit.hasPin ? t('Đã có PIN. Nhập để đổi.') : t('Dùng để duyệt giảm giá, hủy đơn, giao đồ khi chưa đủ điều kiện.')}>
              <Input type="password" inputMode="numeric" maxLength={6} value={edit.pin} onChange={(e) => setEdit({ ...edit, pin: e.target.value.replace(/\D/g, '') })} />
            </Field>
            {edit.hasPin && (
              <div className="sm:col-span-2">
                <Checkbox checked={!!edit.clearPin} onChange={(v) => setEdit({ ...edit, clearPin: v })} label={t('Xóa PIN')} />
              </div>
            )}
            <div className="text-xs text-slate-500 sm:col-span-2">
              <b>{roleLabel('agent')}</b>: {t('tạo đơn, bàn giao / nhận lại đồ, thu tiền cọc và tiền thuê, mở / kết ca.')} <b>{roleLabel('technician')}</b>: {t('xem hiện vật, nhận lại đồ, làm phiếu giặt / sửa.')} <b>{roleLabel('manager')}</b>:{' '}
              {t('thêm quản lý mẫu, hiện vật, bảng giá, bán thanh lý, báo cáo, duyệt PIN.')} <b>{roleLabel('admin')}</b>: {t('toàn quyền, gồm người dùng, cài đặt, khôi phục dữ liệu.')}
            </div>
            {err && (
              <div className="sm:col-span-2">
                <Alert kind="error">{err}</Alert>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

export function ChangePassword() {
  const [oldPassword, setOld] = useState('');
  const [newPassword, setNew] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await api.post('/auth/change-password', { oldPassword, newPassword });
      toast(t('Đã đổi mật khẩu'));
      setOld('');
      setNew('');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={t('Đổi mật khẩu của tôi')}>
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('Mật khẩu hiện tại')} className="w-64">
          <Input type="password" value={oldPassword} onChange={(e) => setOld(e.target.value)} />
        </Field>
        <Field label={t('Mật khẩu mới (≥ 8 ký tự)')} className="w-64">
          <Input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} />
        </Field>
        <Button onClick={() => void submit()} loading={busy} disabled={!oldPassword || newPassword.length < 8}>
          {t('Đổi mật khẩu')}
        </Button>
      </div>
    </Card>
  );
}
