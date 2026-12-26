// SPDX-License-Identifier: GPL-3.0-or-later
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../lib/api.ts';
import { careKindLabel, dt, money, pct } from '../lib/format.ts';
import { useApp } from '../lib/store.ts';
import { t, tMsg } from '../lib/i18n.ts';
import { OnboardingChecklist } from '../onboarding/index.ts';
import { Alert, Card, Loading, PageHeader, Stat } from '../components/ui.tsx';
import { UpdateButton, type UpdateCheck } from '../components/UpdateButton.tsx';

export default function Dashboard() {
  const can = useApp((s) => s.can);
  const me = useApp((s) => s.me)!;
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get('/reports/dashboard'), refetchInterval: 60_000 });
  const info = useQuery({ queryKey: ['system-info'], queryFn: () => api.get('/system/info') });
  const upd = useQuery({ queryKey: ['update-check'], queryFn: () => api.get<UpdateCheck>('/system/update-check'), staleTime: 6 * 3600_000 });
  const d = q.data;

  return (
    <div>
      <PageHeader title={t('Xin chào, {name}', { name: me.user.fullName })}>{t('Tổng quan hoạt động hôm nay')}</PageHeader>
      <OnboardingChecklist />
      <div className="mb-4 space-y-2">
        {info.data?.backup?.externalWarning && can('backup.create') && (
          <Alert kind="warn">
            {t('Đã lâu chưa có bản sao lưu ra ổ ngoài/USB. Vào')}{' '}
            <Link className="font-semibold underline" to="/backup">
              {t('Sao lưu')}
            </Link>{' '}
            {t('để cấu hình thư mục sao lưu ngoài.')}
          </Alert>
        )}
        {info.data?.backup?.lastExternalError && can('backup.create') && <Alert kind="error">{t('Sao lưu ra thư mục ngoài lỗi: {error}', { error: tMsg(info.data.backup.lastExternalError) })}</Alert>}
        {upd.data?.newer && (
          <Alert kind="info">
            {t('Có phiên bản mới {version}.', { version: upd.data.latest ?? '' })}{' '}
            <a className="font-semibold underline" href={upd.data.url} target="_blank" rel="noreferrer">
              {t('Xem chi tiết')}
            </a>
            <UpdateButton info={upd.data} />
          </Alert>
        )}
      </div>
      {q.isLoading || !d ? (
        <Loading />
      ) : (
        <div className="space-y-4">
          <div data-tour="dashboard-stats" className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
            <Stat label={t('Hiện vật ở chỗ khách')} value={`${d.assetStates.on_rent ?? 0}`} sub={t('Tỷ lệ sử dụng hiện tại {pct}', { pct: pct(d.utilizationNowBp) })} />
            <Stat
              label={t('Hiện vật sẵn sàng')}
              value={`${d.assetStates.ready ?? 0}`}
              sub={t('{a} đang giặt · {b} đang sửa', { a: d.assetStates.cleaning ?? 0, b: d.assetStates.repair ?? 0 })}
              tone="green"
            />
            <Stat label={t('Quá hạn trả')} value={d.overdue.length} tone={d.overdue.length ? 'red' : undefined} sub={t('{n} đơn chờ quyết toán', { n: d.toSettle.length })} />
            {d.today ? (
              <Stat label={t('Doanh thu ghi nhận hôm nay')} value={money(d.today.revenueMinor)} sub={t('{n} đơn đã nhận lại đồ', { n: d.today.rentals })} />
            ) : (
              <Stat label={t('Bàn giao hôm nay')} value={d.pickups.length} />
            )}
          </div>
          {d.blocked.length > 0 && (
            <Alert kind="error">
              <div className="font-semibold">{t('Đơn sắp giao nhưng có món chưa về hoặc đang giặt / sửa')}</div>
              {d.blocked.map((r: any) => (
                <div key={r.id}>
                  <Link className="font-mono underline" to={`/rentals/${r.id}`}>
                    {r.code}
                  </Link>{' '}
                  · {r.codes} · {r.customerName} · {dt(r.startAt)}
                </div>
              ))}
            </Alert>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <RentalList title={t('Quá hạn trả đồ')} rows={d.overdue} at="endAt" tone="red" empty={t('Không có đơn quá hạn')} />
            <RentalList title={t('Cần bàn giao (đến hết hôm nay)')} rows={d.pickups} at="startAt" empty={t('Không có đơn cần giao')} />
            <RentalList title={t('Khách trả đồ hôm nay')} rows={d.returns} at="endAt" empty={t('Không có đơn cần nhận lại')} />
            <RentalList title={t('Hẹn thử đồ hôm nay')} rows={d.fittings} at="fittingAt" empty={t('Không có lịch thử đồ')} />
            <RentalList title={t('Chờ quyết toán')} rows={d.toSettle} at="endAt" empty={t('Không có đơn chờ quyết toán')} />
            <Card
              title={`${t('Giặt / sửa quá giờ dự kiến')} (${d.careLate.length})`}
              actions={
                can('care.read') && (
                  <Link className="text-sm text-brand-700 hover:underline" to="/care">
                    {t('{n} phiếu chưa xong', { n: d.careOpen })}
                  </Link>
                )
              }
            >
              {d.careLate.length === 0 ? (
                <div className="text-sm text-slate-400">{t('Không có phiếu trễ')}</div>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.careLate.map((x: any) => (
                    <li key={x.id} className="flex justify-between gap-2">
                      <Link className="font-mono hover:underline" to={`/care?id=${x.id}`}>
                        {x.assetCode} · {x.size}
                      </Link>
                      <span>{careKindLabel(x.kind)}</span>
                      <span className="font-semibold text-red-600">{dt(x.endAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function RentalList({ title, rows, at, empty, tone }: { title: string; rows: any[]; at: 'startAt' | 'endAt' | 'fittingAt'; empty: string; tone?: 'red' }) {
  return (
    <Card title={`${title} (${rows.length})`}>
      {rows.length === 0 ? (
        <div className="text-sm text-slate-400">{empty}</div>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to={`/rentals/${r.id}`} className="flex items-center justify-between gap-2 py-1.5 hover:bg-slate-50">
                <span>
                  <span className="font-mono font-semibold">{r.code}</span> · {r.customerName}
                  <span className="block text-xs text-slate-500">
                    {t('{n} món', { n: r.items })} · {r.codes} · {r.phone ?? ''}
                  </span>
                </span>
                <span className={tone === 'red' ? 'font-semibold text-red-600' : 'text-slate-600'}>{dt(r[at])}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
