// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết đơn thuê: báo giá → đặt giữ lịch → bàn giao (đếm số món, ảnh) → đổi size / gia hạn → nhận lại từng phần
// (bẩn / hỏng / mất có khách xác nhận) → quyết toán; cùng tiền cọc, giấy tờ giữ, phụ phí, nhật ký.
import { useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Printer, X } from 'lucide-react';
import { COLLATERAL_KINDS, RETURN_CONDITIONS, lateFee, rentalPrice } from '@costume/shared';
import { api, errMsg, newIdemKey } from '../lib/api.ts';
import { chargeLabel, collateralLabel, dt, duration, itemStatusLabel, methodLabel, money, paymentKindLabel, returnConditionLabel } from '../lib/format.ts';
import { printRental } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { t, tMsg } from '../lib/i18n.ts';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Loading, Modal, MoneyInput, Select, Table, Tabs } from '../components/ui.tsx';
import { DateTimeInput } from '../components/DateTime.tsx';
import { InspectionForm, inspectionBody, newInspection, type InspectionValue } from '../components/Inspection.tsx';
import { QrImage } from '../components/QrImage.tsx';
import { confirmDialog } from '../components/dialogs.tsx';
import { StatusBadge } from './Rentals.tsx';
import { customerSizeText } from './Customers.tsx';

type Dlg = null | 'edit' | 'cancel' | 'handover' | 'return' | 'extend' | 'swap' | 'charge' | 'payment' | 'settle' | 'collateral';

const ITEM_COLOR: Record<string, 'slate' | 'blue' | 'green' | 'red' | 'amber'> = { reserved: 'slate', out: 'blue', returned: 'green', lost: 'red', swapped: 'amber', removed: 'slate' };
const accName = (a: { name: string; typeName: string }) => `${a.name} · ${a.typeName}`;

export default function RentalDetail() {
  const { id } = useParams();
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['rental', id], queryFn: () => api.get<any>(`/rentals/${id}`) });
  const [dlg, setDlg] = useState<Dlg>(null);
  const [swapItem, setSwapItem] = useState<any | null>(null);
  const [payKind, setPayKind] = useState<'deposit' | 'payment' | 'deposit_refund' | 'refund'>('deposit');
  const [tab, setTab] = useState<'money' | 'inspections' | 'events'>('money');
  const r = q.data;
  const refresh = () => {
    for (const k of ['rental', 'rentals', 'calendar', 'dashboard', 'availability', 'assets', 'care', 'shift-current']) void qc.invalidateQueries({ queryKey: [k] });
  };
  const done = (msg: string) => {
    toast(msg);
    setDlg(null);
    setSwapItem(null);
    refresh();
  };
  if (q.isLoading) return <Loading />;
  if (q.isError || !r) return <Alert kind="error">{errMsg(q.error)}</Alert>;

  const m = r.money;
  const st = r.status as string;
  const openCollaterals = r.collaterals.filter((c: any) => !c.returnedAt);
  const pay = (k: typeof payKind) => (setPayKind(k), setDlg('payment'));
  const liveItems = r.items.filter((i: any) => i.status !== 'swapped');
  const confirmQuote = async () => {
    try {
      await api.post(`/rentals/${r.id}/confirm`);
      done(t('Đã xác nhận đặt đồ'));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const returnCollateral = async (c: any) => {
    if (!(await confirmDialog(t('Trả giấy tờ cho khách'), `${collateralLabel(c.kind)}: ${c.description}`))) return;
    try {
      await api.post(`/rentals/${r.id}/collaterals/${c.id}/return`);
      done(t('Đã ghi nhận trả giấy tờ'));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };
  const voidCharge = async (c: any) => {
    const reason = window.prompt(t('Lý do hủy phụ phí'));
    if (!reason || reason.trim().length < 3) return;
    try {
      await api.post(`/rentals/${r.id}/charges/${c.id}/void`, { reason });
      done(t('Đã hủy phụ phí'));
    } catch (e) {
      toast(errMsg(e), 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Link to="/rentals" className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label={t('Quay lại')}>
            <ArrowLeft size={20} />
          </Link>
          <h1 className="font-mono text-xl font-bold">{r.code}</h1>
          <StatusBadge status={st} overdue={r.overdue} />
          {r.overdue && <span className="text-sm text-red-600">{t('Quá hạn {d}', { d: duration(Date.now() - r.endAt) })}</span>}
        </div>
        <div data-tour="rental-actions" className="flex flex-wrap gap-2">
          {st === 'quote' && can('rentals.create') && <Button onClick={() => void confirmQuote()}>{t('Xác nhận đặt đồ')}</Button>}
          {st === 'reserved' && can('rentals.handover') && <Button onClick={() => setDlg('handover')}>{t('Bàn giao đồ')}</Button>}
          {st === 'active' && can('rentals.return') && <Button onClick={() => setDlg('return')}>{t('Nhận lại đồ')}</Button>}
          {st === 'returned' && can('rentals.return') && <Button onClick={() => setDlg('settle')}>{t('Quyết toán & đóng đơn')}</Button>}
          {['quote', 'reserved'].includes(st) && can('rentals.create') && (
            <Button variant="outline" onClick={() => setDlg('edit')}>
              {t('Sửa đơn')}
            </Button>
          )}
          {st === 'active' && can('rentals.create') && (
            <Button variant="outline" onClick={() => setDlg('extend')}>
              {t('Gia hạn')}
            </Button>
          )}
          {['quote', 'reserved'].includes(st) && can('rentals.create') && (
            <Button variant="danger" onClick={() => setDlg('cancel')}>
              {t('Hủy đơn')}
            </Button>
          )}
          <Button variant="outline" onClick={() => void printRental(r.id, 'contract')}>
            <Printer size={16} /> {st === 'quote' ? t('In báo giá') : t('In hợp đồng')}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t('Khách hàng')}>
          <Info label={t('Họ tên')}>
            <span className="font-semibold">{r.customer.name}</span> {r.customer.blacklisted && <Badge color="red">{t('Hạn chế')}</Badge>}
          </Info>
          <Info label={t('Điện thoại')}>{r.customer.phone ?? '—'}</Info>
          <Info label={t('CCCD / hộ chiếu')}>{r.customer.idNo ?? '—'}</Info>
          <Info label={t('Số đo')}>{customerSizeText(r.customer) || '—'}</Info>
          {r.customer.debtBalanceMinor > 0 && (
            <Info label={t('Công nợ')}>
              <span className="text-red-600">{money(r.customer.debtBalanceMinor)}</span>
            </Info>
          )}
        </Card>
        <Card title={t('Thời gian')}>
          <Info label={t('Nhận đồ (hợp đồng)')}>{dt(r.startAt)}</Info>
          <Info label={t('Trả đồ (hợp đồng)')}>{dt(r.endAt)}</Info>
          <Info label={t('Thời lượng')}>{duration(r.endAt - r.startAt)}</Info>
          {r.fittingAt && <Info label={t('Hẹn thử đồ')}>{dt(r.fittingAt)}</Info>}
          {r.actualStartAt && <Info label={t('Bàn giao thực tế')}>{dt(r.actualStartAt)}</Info>}
          {r.actualEndAt && <Info label={t('Nhận lại đủ lúc')}>{dt(r.actualEndAt)}</Info>}
        </Card>
        <Card title={t('Đơn')}>
          <Info label={t('Chi nhánh')}>{r.branch.name}</Info>
          <Info label={t('Số món')}>
            {liveItems.length}
            {st === 'active' && ` · ${t('khách đang giữ {n}', { n: r.outCount })}`}
          </Info>
          {r.occasion && <Info label={t('Dịp sử dụng')}>{r.occasion}</Info>}
          <Info label={t('Người lập')}>{r.createdBy ?? '—'}</Info>
        </Card>
      </div>

      {st === 'cancelled' && <Alert kind="warn">{t('Đơn đã hủy. Lý do: {reason}', { reason: r.cancelReason ?? '' })}</Alert>}
      {r.note && <Alert kind="info">{r.note}</Alert>}

      <Card tour="rental-items" title={t('Các món trong đơn')}>
        <Table
          rows={r.items}
          rowKey={(i: any) => i.id}
          columns={[
            {
              key: 'c',
              header: t('Hiện vật'),
              render: (i: any) => (
                <div className={i.status === 'swapped' ? 'text-slate-400 line-through' : ''}>
                  <Link to={`/assets?id=${i.assetId}`} className="font-mono font-semibold text-brand-700 hover:underline">
                    {i.assetCode}
                  </Link>
                  <div className="text-xs text-slate-500">{i.typeName}</div>
                </div>
              ),
            },
            { key: 's', header: t('Size / màu'), render: (i: any) => [i.size, i.color].filter(Boolean).join(' / ') },
            { key: 'p', header: t('Tiền thuê'), align: 'right', render: (i: any) => money(i.baseMinor) },
            { key: 'd', header: t('Cọc'), align: 'right', render: (i: any) => money(i.depositMinor) },
            {
              key: 't',
              header: t('Giao / trả'),
              render: (i: any) => (
                <div className="text-xs">
                  {i.handedAt && <div>↗ {dt(i.handedAt)}</div>}
                  {i.returnedAt && <div>↘ {dt(i.returnedAt)}</div>}
                </div>
              ),
            },
            {
              key: 'st',
              header: t('Trạng thái'),
              render: (i: any) => (
                <div>
                  <Badge color={ITEM_COLOR[i.status] ?? 'slate'}>{itemStatusLabel(i.status)}</Badge>
                  {i.returnCondition && i.returnCondition !== 'ok' && <div className="text-xs text-amber-700">{returnConditionLabel(i.returnCondition)}</div>}
                  {i.returnNote && <div className="text-xs text-slate-500">{i.returnNote}</div>}
                </div>
              ),
            },
            {
              key: 'a',
              header: '',
              render: (i: any) =>
                ['reserved', 'out'].includes(i.status) && ['reserved', 'active'].includes(st) && can('rentals.handover') ? (
                  <Button size="sm" variant="outline" onClick={() => (setSwapItem(i), setDlg('swap'))}>
                    {t('Đổi size')}
                  </Button>
                ) : null,
            },
          ]}
        />
        {r.accessories.length > 0 && (
          <div className="mt-2 text-sm text-slate-600">
            {t('Phụ kiện kèm')}: {r.accessories.map((a: any) => a.name).join(', ')}
          </div>
        )}
      </Card>

      <div data-tour="rental-payments" className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <MoneyBox label={t('Tiền thuê')} value={m.baseMinor} />
        <MoneyBox label={t('Phụ phí')} value={m.chargesMinor} />
        <MoneyBox label={t('Giảm giá')} value={m.discountMinor ? -m.discountMinor : 0} sub={r.discountReason} />
        <MoneyBox label={t('Đã thanh toán')} value={m.paidMinor} />
        <MoneyBox label={t('Còn phải thu')} value={m.balanceMinor} strong={m.balanceMinor > 0} bold />
      </div>
      <div data-tour="rental-payments" className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <MoneyBox label={t('Cọc yêu cầu')} value={r.depositRequiredMinor} />
        <MoneyBox label={t('Cọc đang giữ')} value={m.depositHeldMinor} strong={m.depositHeldMinor < r.depositRequiredMinor && ['reserved', 'active'].includes(st)} />
        <div className="col-span-2 flex flex-wrap items-center gap-2 lg:col-span-3">
          {!['cancelled', 'closed'].includes(st) && can('payments.collect') && (
            <>
              <Button size="sm" variant="outline" onClick={() => pay('deposit')}>
                {t('Thu cọc')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => pay('payment')}>
                {t('Thu tiền')}
              </Button>
            </>
          )}
          {m.depositHeldMinor > 0 && can('payments.refund') && st !== 'active' && (
            <Button size="sm" variant="outline" onClick={() => pay('deposit_refund')}>
              {t('Hoàn cọc')}
            </Button>
          )}
          {m.balanceMinor < 0 && can('payments.refund') && (
            <Button size="sm" variant="outline" onClick={() => pay('refund')}>
              {t('Hoàn tiền thừa')}
            </Button>
          )}
          {['reserved', 'active', 'returned'].includes(st) && can('rentals.create') && (
            <Button size="sm" variant="outline" onClick={() => setDlg('collateral')}>
              {t('Nhận giấy tờ giữ')}
            </Button>
          )}
          {['active', 'returned'].includes(st) && can('rentals.return') && (
            <Button size="sm" variant="outline" onClick={() => setDlg('charge')}>
              {t('Thêm phụ phí')}
            </Button>
          )}
          {st === 'closed' && can('rentals.adjust') && (
            <Button size="sm" variant="outline" onClick={() => setDlg('charge')}>
              {t('Điều chỉnh sau quyết toán')}
            </Button>
          )}
        </div>
      </div>

      {openCollaterals.length > 0 && (
        <Alert kind="warn">
          <div className="font-semibold">{t('Đang giữ giấy tờ của khách')}</div>
          {openCollaterals.map((c: any) => (
            <div key={c.id} className="flex items-center justify-between gap-2">
              <span>
                {collateralLabel(c.kind)}: {c.description} ({dt(c.receivedAt)})
              </span>
              {can('rentals.return') && (
                <Button size="sm" variant="outline" onClick={() => void returnCollateral(c)}>
                  {t('Trả cho khách')}
                </Button>
              )}
            </div>
          ))}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'money', label: t('Tiền & phụ phí') },
          { value: 'inspections', label: t('Biên bản giao / nhận ({n})', { n: r.inspections.length }) },
          { value: 'events', label: t('Nhật ký ({n})', { n: r.events.length }) },
        ]}
      />
      {tab === 'money' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title={t('Phụ phí')}>
            <Table
              rows={r.charges}
              rowKey={(c: any) => c.id}
              empty={t('Chưa có phụ phí')}
              columns={[
                {
                  key: 'k',
                  header: t('Khoản'),
                  render: (c: any) => (
                    <div className={c.voidedAt ? 'text-slate-400 line-through' : ''}>
                      <div className="font-semibold">
                        {chargeLabel(c.kind)} {c.confirmedByCustomer && <Badge color="green">{t('Khách đã xác nhận')}</Badge>}
                      </div>
                      <div className="text-xs">{tMsg(c.description)}</div>
                      {c.reason && <div className="text-xs text-slate-500">{t('Lý do')}: {c.reason}</div>}
                      {c.voidedAt && <div className="text-xs text-red-600 no-underline">{t('Đã hủy: {reason}', { reason: c.voidReason ?? '' })}</div>}
                    </div>
                  ),
                },
                { key: 'a', header: t('Số tiền'), align: 'right', render: (c: any) => money(c.amountMinor) },
                {
                  key: 'x',
                  header: '',
                  render: (c: any) =>
                    !c.voidedAt && ['active', 'returned'].includes(st) && can('rentals.return') ? (
                      <Button size="sm" variant="ghost" onClick={() => void voidCharge(c)}>
                        {t('Hủy')}
                      </Button>
                    ) : null,
                },
              ]}
            />
          </Card>
          <Card title={t('Phiếu thu / chi')}>
            <Table
              rows={r.payments}
              rowKey={(p: any) => p.id}
              empty={t('Chưa có phiếu thu chi')}
              columns={[
                {
                  key: 'k',
                  header: t('Phiếu'),
                  render: (p: any) => (
                    <div>
                      <div className="font-semibold">{paymentKindLabel(p.kind)}</div>
                      <div className="text-xs text-slate-500">
                        {p.docNo} · {dt(p.createdAt)} · {p.createdBy}
                      </div>
                    </div>
                  ),
                },
                { key: 'm', header: t('Hình thức'), render: (p: any) => methodLabel(p.method) },
                { key: 'a', header: t('Số tiền'), align: 'right', render: (p: any) => <span className={['deposit_refund', 'refund'].includes(p.kind) ? 'text-red-600' : ''}>{money(p.amountMinor)}</span> },
              ]}
            />
          </Card>
        </div>
      )}
      {tab === 'inspections' && (
        <div className="space-y-3">
          {r.inspections.length === 0 && <div className="py-6 text-center text-slate-500">{t('Chưa có biên bản giao / nhận đồ')}</div>}
          {r.inspections.map((i: any) => (
            <Card
              key={i.id}
              title={`${i.kind === 'handover' ? t('Biên bản bàn giao') : i.kind === 'return' ? t('Biên bản nhận lại') : t('Biên bản đổi size')} · ${t('{n} món', { n: i.itemCount })} · ${dt(i.at)}`}
              actions={
                i.kind !== 'swap' && (
                  <Button size="sm" variant="outline" onClick={() => void printRental(r.id, i.kind)}>
                    <Printer size={14} /> {t('In')}
                  </Button>
                )
              }
            >
              <ul className="mb-2 space-y-0.5 text-sm">
                {i.items.map((x: any) => (
                  <li key={x.itemId} className="flex flex-wrap gap-x-2">
                    <span className="font-mono">{x.assetCode}</span>
                    <span>
                      {x.typeName} · {x.size}
                    </span>
                    {x.condition && <span className={x.condition === 'ok' ? 'text-slate-500' : 'text-amber-700'}>{returnConditionLabel(x.condition)}</span>}
                    {!!x.feeMinor && <span className="text-red-600">{money(x.feeMinor)}</span>}
                    {x.note && <span className="text-slate-500">{x.note}</span>}
                  </li>
                ))}
              </ul>
              <div className="grid gap-x-6 sm:grid-cols-2">
                <Info label={t('Phụ kiện')}>{i.accessories.join(', ') || '—'}</Info>
                <Info label={t('Tình trạng')}>{i.conditionNote ?? t('Bình thường')}</Info>
                <Info label={t('Khách ký')}>
                  {i.signedBy ?? '—'} {i.customerConfirmed && <Badge color="green">{t('Đã xác nhận bồi thường')}</Badge>}
                </Info>
                <Info label={t('Nhân viên')}>{i.createdBy ?? '—'}</Info>
              </div>
              {i.note && <div className="mt-2 text-sm text-slate-600">{i.note}</div>}
              {i.photoIds.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {i.photoIds.map((p: string) => (
                    <a key={p} href={`/api/v1/photos/${p}`} target="_blank" rel="noreferrer">
                      <img src={`/api/v1/photos/${p}`} alt="" className="h-24 w-32 rounded object-cover" loading="lazy" />
                    </a>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      {tab === 'events' && (
        <Card>
          <ol className="space-y-2 text-sm">
            {r.events.map((e: any) => (
              <li key={e.id} className="flex gap-3">
                <span className="w-36 shrink-0 text-slate-500">{dt(e.createdAt)}</span>
                <span className="flex-1">{tMsg(e.message)}</span>
                <span className="shrink-0 text-slate-500">{e.createdBy ?? ''}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {dlg === 'edit' && <EditDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã cập nhật đơn'))} />}
      {dlg === 'cancel' && <CancelDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã hủy đơn'))} />}
      {dlg === 'handover' && <HandoverDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã bàn giao đồ'))} />}
      {dlg === 'return' && <ReturnDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã nhận lại đồ'))} />}
      {dlg === 'extend' && <ExtendDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã gia hạn'))} />}
      {dlg === 'swap' && swapItem && <SwapDialog r={r} item={swapItem} onClose={() => (setDlg(null), setSwapItem(null))} onDone={() => done(t('Đã đổi size'))} />}
      {dlg === 'charge' && <ChargeDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã thêm phụ phí'))} />}
      {dlg === 'payment' && <PaymentDialog r={r} kind={payKind} onClose={() => setDlg(null)} onDone={() => done(t('Đã lập phiếu'))} />}
      {dlg === 'settle' && <SettleDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã quyết toán, đơn đã đóng'))} />}
      {dlg === 'collateral' && <CollateralDialog r={r} onClose={() => setDlg(null)} onDone={() => done(t('Đã ghi nhận giấy tờ giữ'))} />}
    </div>
  );
}

type DlgProps = { r: any; onClose: () => void; onDone: () => void };

function EditDialog({ r, onClose, onDone }: DlgProps) {
  const [startAt, setStartAt] = useState<number | null>(r.startAt);
  const [endAt, setEndAt] = useState<number | null>(r.endAt);
  const [fittingAt, setFittingAt] = useState<number | null>(r.fittingAt);
  const [deposit, setDeposit] = useState<number | null>(r.depositRequiredMinor);
  const [discount, setDiscount] = useState<number | null>(r.money.discountMinor);
  const [discountReason, setDiscountReason] = useState(r.discountReason ?? '');
  const [occasion, setOccasion] = useState(r.occasion ?? '');
  const [note, setNote] = useState(r.note ?? '');
  const [reason, setReason] = useState('');
  const initial = r.items.filter((i: any) => i.status === 'reserved');
  const [items, setItems] = useState<{ id: string; label: string }[]>(initial.map((i: any) => ({ id: i.assetId, label: `${i.assetCode} · ${i.typeName} · ${i.size}` })));
  const [add, setAdd] = useState('');
  const valid = !!startAt && !!endAt && endAt > startAt;
  const avail = useQuery({
    queryKey: ['availability', 'edit', r.id, startAt, endAt],
    queryFn: () => api.get<any[]>(`/availability?startAt=${startAt}&endAt=${endAt}&branchId=${r.branchId}`),
    enabled: valid,
  });
  const itemsChanged = items.length !== initial.length || items.some((x, k) => x.id !== initial[k]?.assetId);
  return (
    <ActionModal
      title={t('Sửa đơn {code}', { code: r.code })}
      okText={t('Lưu')}
      onClose={onClose}
      size="lg"
      disabled={!valid || items.length === 0}
      onSubmit={async () => {
        await api.patch(`/rentals/${r.id}`, {
          startAt: startAt ?? undefined,
          endAt: endAt ?? undefined,
          fittingAt,
          assetIds: itemsChanged ? items.map((x) => x.id) : undefined,
          depositRequiredMinor: deposit ?? 0,
          discountMinor: discount ?? 0,
          discountReason: discountReason || null,
          occasion: occasion || null,
          note: note || null,
          reason: reason || null,
        });
        onDone();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('Nhận đồ lúc')}>
          <DateTimeInput value={startAt} onChange={setStartAt} />
        </Field>
        <Field label={t('Trả đồ lúc')}>
          <DateTimeInput value={endAt} onChange={setEndAt} />
        </Field>
        <Field label={t('Hẹn thử đồ')}>
          <DateTimeInput value={fittingAt} onChange={setFittingAt} />
        </Field>
      </div>
      <Field label={t('Các món')}>
        <div className="flex flex-wrap gap-1">
          {items.map((x) => (
            <span key={x.id} className="inline-flex items-center gap-1 rounded-full border border-slate-300 px-2 py-0.5 text-xs">
              {x.label}
              <button type="button" title={t('Bỏ món')} onClick={() => setItems((a) => a.filter((y) => y.id !== x.id))}>
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <Select value={add} onChange={(e) => setAdd(e.target.value)}>
            <option value="">{t('Thêm món còn trống…')}</option>
            {avail.data
              ?.filter((a) => a.available && !items.some((x) => x.id === a.asset.id))
              .map((a) => (
                <option key={a.asset.id} value={a.asset.id}>
                  {a.asset.code} · {a.asset.typeName} · {a.asset.size}
                </option>
              ))}
          </Select>
          <Button
            variant="outline"
            disabled={!add}
            onClick={() => {
              const a = avail.data?.find((x) => x.asset.id === add);
              if (a) setItems((s) => [...s, { id: a.asset.id, label: `${a.asset.code} · ${a.asset.typeName} · ${a.asset.size}` }]);
              setAdd('');
            }}
          >
            {t('Thêm')}
          </Button>
        </div>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Tiền cọc yêu cầu')}>
          <MoneyInput value={deposit} onChange={setDeposit} />
        </Field>
        <Field label={t('Giảm giá')}>
          <MoneyInput value={discount} onChange={setDiscount} />
        </Field>
        <Field label={t('Lý do giảm giá')} className="sm:col-span-2">
          <Input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} />
        </Field>
        <Field label={t('Dịp sử dụng')}>
          <Input value={occasion} onChange={(e) => setOccasion(e.target.value)} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {r.status !== 'quote' && (
          <Field label={t('Lý do sửa đơn (bắt buộc trừ khi chỉ đổi lịch thử)')} className="sm:col-span-2">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
      </div>
    </ActionModal>
  );
}

function HandoverDialog({ r, onClose, onDone }: DlgProps) {
  const checks = useQuery({ queryKey: ['handover-checks', r.id], queryFn: () => api.get<{ problems: string[]; blocking: string[]; depositShortMinor: number; itemCount: number }>(`/rentals/${r.id}/handover-checks`) });
  const items = r.items.filter((i: any) => i.status === 'reserved');
  const typeIds = new Set(items.map((i: any) => i.typeId));
  const acc = r.accessories.filter((a: any) => typeIds.has(a.typeId)).map(accName);
  const [v, setV] = useState<InspectionValue>(() => newInspection(acc, r.customer.name));
  const [docsVerified, setDocsVerified] = useState(false);
  const [count, setCount] = useState('');
  const [clientKey] = useState(newIdemKey);
  const blocking = checks.data?.blocking ?? [];
  const warn = (checks.data?.problems ?? []).filter((p) => !blocking.includes(p));
  const countOk = Number(count) === items.length;
  return (
    <ActionModal
      title={t('Bàn giao {n} món cho khách', { n: items.length })}
      okText={t('Xác nhận bàn giao')}
      size="lg"
      onClose={onClose}
      disabled={!docsVerified || !countOk || blocking.length > 0}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/handover`, { ...inspectionBody(v), docsVerified, itemCount: Number(count), clientKey });
        onDone();
      }}
    >
      {blocking.length > 0 && (
        <Alert kind="error">
          <div className="font-semibold">{t('Chưa giao được:')}</div>
          <ul className="ml-4 list-disc">
            {blocking.map((p) => (
              <li key={p}>{tMsg(p)}</li>
            ))}
          </ul>
        </Alert>
      )}
      {warn.length > 0 && (
        <Alert kind="warn">
          <div className="font-semibold">{t('Chưa đủ điều kiện giao (cần quản lý duyệt nếu vẫn giao):')}</div>
          <ul className="ml-4 list-disc">
            {warn.map((p) => (
              <li key={p}>{tMsg(p)}</li>
            ))}
          </ul>
        </Alert>
      )}
      <ul className="rounded-lg bg-slate-50 p-3 text-sm">
        {items.map((i: any) => (
          <li key={i.id}>
            <span className="font-mono font-semibold">{i.assetCode}</span> · {i.typeName} · {i.size}
            {i.color ? ` · ${i.color}` : ''}
          </li>
        ))}
      </ul>
      <Field label={t('Đếm số món giao cho khách')} error={count && !countOk ? t('Số món phải bằng {n}', { n: items.length }) : null}>
        <Input inputMode="numeric" value={count} placeholder={String(items.length)} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} />
      </Field>
      <Checkbox checked={docsVerified} onChange={setDocsVerified} label={t('Đã kiểm tra bản gốc CCCD / hộ chiếu của khách')} />
      <InspectionForm value={v} onChange={setV} allAccessories={acc} />
    </ActionModal>
  );
}

interface ReturnLine {
  on: boolean;
  condition: string;
  fee: number | null;
  note: string;
}

function ReturnDialog({ r, onClose, onDone }: DlgProps) {
  const out = r.items.filter((i: any) => i.status === 'out');
  const [lines, setLines] = useState<Record<string, ReturnLine>>(() => Object.fromEntries(out.map((i: any) => [i.id, { on: true, condition: 'ok', fee: null, note: '' }])));
  const back = out.filter((i: any) => lines[i.id]!.on);
  const typeIds = new Set(back.map((i: any) => i.typeId));
  const accs = r.accessories.filter((a: any) => typeIds.has(a.typeId));
  const [v, setV] = useState<InspectionValue>(() => newInspection(r.accessories.map(accName), r.customer.name));
  const [accFee, setAccFee] = useState<Record<string, number | null>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [clientKey] = useState(newIdemKey);
  const now = Date.now();
  const setLine = (id: string, p: Partial<ReturnLine>) => setLines((x) => ({ ...x, [id]: { ...x[id]!, ...p } }));
  const defaultFee = (i: any, cond: string) => (cond === 'dirty' ? i.rates.cleaningFeeMinor : cond === 'lost' ? i.rates.replacementMinor : 0);
  const missing = accs.filter((a: any) => !v.accessories.includes(accName(a))).map((a: any) => ({ name: accName(a), feeMinor: accFee[accName(a)] ?? a.feeMinor }));
  const lateTotal = back.reduce((s: number, i: any) => s + lateFee(r.endAt, now, i.rates.lateDayFeeMinor, r.graceMinutes).feeMinor, 0);
  const comp = back.reduce((s: number, i: any) => {
    const l = lines[i.id]!;
    return s + (l.condition === 'ok' ? 0 : (l.fee ?? defaultFee(i, l.condition)));
  }, 0);
  const accTotal = missing.reduce((s: number, m: any) => s + (m.feeMinor ?? 0), 0);
  const needConfirm = comp + accTotal > 0;
  const damagedNoFee = back.some((i: any) => lines[i.id]!.condition === 'damaged' && !lines[i.id]!.fee);
  return (
    <ActionModal
      title={t('Nhận lại đồ')}
      okText={t('Xác nhận nhận lại {n} món', { n: back.length })}
      size="xl"
      onClose={onClose}
      disabled={back.length === 0 || (needConfirm && !confirmed)}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/return`, {
          ...inspectionBody(v),
          items: back.map((i: any) => {
            const l = lines[i.id]!;
            return { itemId: i.id, condition: l.condition, feeMinor: l.condition === 'ok' ? undefined : (l.fee ?? defaultFee(i, l.condition)), note: l.note || null };
          }),
          missingAccessories: missing.map((m: any) => ({ name: m.name, feeMinor: m.feeMinor ?? 0 })),
          customerConfirmed: confirmed,
          clientKey,
        });
        onDone();
      }}
    >
      <div className="space-y-2">
        {out.map((i: any) => {
          const l = lines[i.id]!;
          return (
            <div key={i.id} className="grid items-center gap-2 rounded-lg border border-slate-200 p-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
              <Checkbox
                checked={l.on}
                onChange={(on) => setLine(i.id, { on })}
                label={
                  <span>
                    <span className="font-mono font-semibold">{i.assetCode}</span> · {i.typeName} · {i.size}
                  </span>
                }
              />
              <Select value={l.condition} disabled={!l.on} onChange={(e) => setLine(i.id, { condition: e.target.value, fee: null })}>
                {RETURN_CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {returnConditionLabel(c)}
                  </option>
                ))}
              </Select>
              {l.condition === 'ok' ? <span /> : <MoneyInput value={l.fee ?? defaultFee(i, l.condition)} disabled={!l.on} onChange={(fee) => setLine(i.id, { fee })} />}
              <Input value={l.note} disabled={!l.on} placeholder={t('Ghi chú tình trạng')} onChange={(e) => setLine(i.id, { note: e.target.value })} />
            </div>
          );
        })}
        {back.length < out.length && <Alert kind="info">{t('Trả từng phần: {n} món còn lại vẫn tính ở chỗ khách.', { n: out.length - back.length })}</Alert>}
      </div>
      <InspectionForm value={v} onChange={setV} allAccessories={accs.map(accName)} accessoryLabel={t('Phụ kiện khách trả (bỏ chọn món thiếu)')} />
      {missing.length > 0 && (
        <div className="space-y-1">
          <div className="text-sm font-semibold">{t('Phụ kiện thiếu')}</div>
          {missing.map((m: any) => (
            <div key={m.name} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1">{m.name}</span>
              <div className="w-40 shrink-0">
                <MoneyInput value={m.feeMinor} onChange={(fee) => setAccFee((x) => ({ ...x, [m.name]: fee }))} />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="rounded-lg border border-slate-200 p-3 text-sm">
        <div className="mb-1 font-semibold">{t('Phụ phí dự kiến')}</div>
        {lateTotal > 0 && <Row label={t('Quá hạn {d}', { d: duration(now - r.endAt) })} value={lateTotal} />}
        {comp > 0 && <Row label={t('Giặt bẩn / hư hỏng / mất')} value={comp} />}
        {accTotal > 0 && <Row label={t('Thiếu phụ kiện')} value={accTotal} />}
        <Row label={t('Tổng phụ phí')} value={lateTotal + comp + accTotal} bold />
      </div>
      {damagedNoFee && <Alert kind="warn">{t('Có món hư hỏng chưa nhập phí bồi thường (để 0 nếu không thu).')}</Alert>}
      {needConfirm && <Checkbox checked={confirmed} onChange={setConfirmed} label={t('Khách đã xem và đồng ý các khoản bồi thường trên')} />}
    </ActionModal>
  );
}

function ExtendDialog({ r, onClose, onDone }: DlgProps) {
  const [endAt, setEndAt] = useState<number | null>(r.endAt + 86_400_000);
  const [reason, setReason] = useState('');
  const live = r.items.filter((i: any) => ['reserved', 'out'].includes(i.status));
  const newPrice = endAt && endAt > r.startAt ? live.reduce((s: number, i: any) => s + rentalPrice(endAt - r.startAt, i.rates).totalMinor, 0) : 0;
  const oldPrice = live.reduce((s: number, i: any) => s + i.baseMinor, 0);
  return (
    <ActionModal
      title={t('Gia hạn đơn {code}', { code: r.code })}
      okText={t('Gia hạn')}
      onClose={onClose}
      disabled={!endAt || endAt <= r.endAt}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/extend`, { endAt, reason: reason || null });
        onDone();
      }}
    >
      <Field label={t('Trả đồ mới lúc')} hint={t('Hạn hiện tại: {at}', { at: dt(r.endAt) })}>
        <DateTimeInput value={endAt} min={r.endAt} onChange={setEndAt} />
      </Field>
      <Field label={t('Ghi chú')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <div className="text-sm">
        {t('Tiền thuê các món đang giữ')}: <b>{money(newPrice)}</b> ({t('chênh')} {money(newPrice - oldPrice)})
      </div>
    </ActionModal>
  );
}

function SwapDialog({ r, item, onClose, onDone }: DlgProps & { item: any }) {
  const from = item.status === 'out' ? Date.now() : r.startAt;
  const avail = useQuery({
    queryKey: ['availability', 'swap', r.id, item.id],
    queryFn: () => api.get<any[]>(`/availability?startAt=${from}&endAt=${Math.max(r.endAt, from + 3_600_000)}&branchId=${r.branchId}&typeId=${item.typeId}`),
  });
  const [newAssetId, setNewAssetId] = useState('');
  const [reason, setReason] = useState('');
  const options = useMemo(() => avail.data?.filter((a) => a.available && a.asset.id !== item.assetId && a.asset.state === 'ready') ?? [], [avail.data, item.assetId]);
  return (
    <ActionModal
      title={t('Đổi size {code}', { code: item.assetCode })}
      okText={t('Xác nhận đổi')}
      onClose={onClose}
      disabled={!newAssetId || reason.trim().length < 3}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/swap`, { itemId: item.id, newAssetId, reason });
        onDone();
      }}
    >
      <Alert kind="info">
        {item.status === 'out'
          ? t('Khách trả lại {code} (chuyển đi giặt) và nhận hiện vật mới cùng mẫu; giá thuê giữ nguyên.', { code: item.assetCode })
          : t('Đổi hiện vật giữ lịch cho món {code}; giá thuê giữ nguyên.', { code: item.assetCode })}
      </Alert>
      <Field label={t('Hiện vật thay thế ({model})', { model: item.typeName })}>
        <Select value={newAssetId} onChange={(e) => setNewAssetId(e.target.value)}>
          <option value="">{t('Chọn size / màu còn trống…')}</option>
          {options.map((a) => (
            <option key={a.asset.id} value={a.asset.id}>
              {a.asset.size} · {a.asset.code}
              {a.asset.color ? ` · ${a.asset.color}` : ''}
            </option>
          ))}
        </Select>
      </Field>
      {avail.data && options.length === 0 && <Alert kind="warn">{t('Không còn hiện vật cùng mẫu trống trong thời gian này.')}</Alert>}
      <Field label={t('Lý do đổi')}>
        <Input value={reason} placeholder={t('Chật, rộng, đổi màu…')} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-0.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

function MoneyBox({ label, value, sub, strong, bold }: { label: string; value: number; sub?: string | null; strong?: boolean; bold?: boolean }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={strong ? 'text-lg font-bold text-red-600' : bold ? 'text-lg font-bold' : 'text-lg font-semibold'}>{money(value)}</div>
      {sub && <div className="truncate text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/** Khung hộp thoại thao tác: nút xác nhận + hiển thị lỗi. */
function ActionModal({ title, onClose, onSubmit, okText, children, size = 'md', disabled }: { title: string; onClose: () => void; onSubmit: () => Promise<void>; okText: string; children: ReactNode; size?: 'md' | 'lg' | 'xl'; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onSubmit();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      size={size}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={busy} disabled={disabled} onClick={() => void run()}>
            {okText}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {children}
        {err && <Alert kind="error">{err}</Alert>}
      </div>
    </Modal>
  );
}


function CancelDialog({ r, onClose, onDone }: DlgProps) {
  const [reason, setReason] = useState('');
  return (
    <ActionModal
      title={t('Hủy đơn {code}', { code: r.code })}
      okText={t('Hủy đơn')}
      onClose={onClose}
      disabled={reason.trim().length < 3}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/cancel`, { reason });
        onDone();
      }}
    >
      {r.money.depositHeldMinor > 0 && <Alert kind="warn">{t('Đơn đang giữ cọc {amount}. Hãy hoàn cọc trước khi hủy.', { amount: money(r.money.depositHeldMinor) })}</Alert>}
      <Field label={t('Lý do hủy')}>
        <Input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? 'mt-1 border-t border-slate-200 pt-1 font-semibold' : ''}`}>
      <span>{label}</span>
      <span>{money(value)}</span>
    </div>
  );
}

function ChargeDialog({ r, onClose, onDone }: DlgProps) {
  const closed = r.status === 'closed';
  const [kind, setKind] = useState(closed ? 'adjust' : 'damage');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [negative, setNegative] = useState(false);
  const [reason, setReason] = useState('');
  const kinds = closed ? ['adjust'] : ['damage', 'cleaning', 'loss', 'missing_accessory', 'delivery', 'other'];
  return (
    <ActionModal
      title={closed ? t('Điều chỉnh sau quyết toán') : t('Thêm phụ phí')}
      okText={t('Lưu')}
      onClose={onClose}
      disabled={!amount || !description.trim() || (closed && reason.trim().length < 3)}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/charges`, { kind, description, amountMinor: negative ? -(amount ?? 0) : (amount ?? 0), reason: reason || null });
        onDone();
      }}
    >
      {closed && <Alert kind="info">{t('Đơn đã đóng: chỉ điều chỉnh qua chứng từ liên kết. Đơn sẽ mở lại ở trạng thái Đã nhận lại để thu / hoàn phần chênh.')}</Alert>}
      <Field label={t('Loại')}>
        <Select value={kind} onChange={(e) => setKind(e.target.value)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {chargeLabel(k)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('Nội dung')}>
        <Input value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label={t('Số tiền')}>
        <MoneyInput value={amount} onChange={setAmount} />
      </Field>
      {closed && <Checkbox checked={negative} onChange={setNegative} label={t('Giảm trừ cho khách (số âm)')} />}
      <Field label={closed ? t('Lý do (bắt buộc)') : t('Lý do')}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function PaymentDialog({ r, kind, onClose, onDone }: DlgProps & { kind: 'deposit' | 'payment' | 'deposit_refund' | 'refund' }) {
  const m = r.money;
  const suggested = kind === 'deposit' ? Math.max(0, r.depositRequiredMinor - m.depositHeldMinor) : kind === 'payment' ? Math.max(0, m.balanceMinor) : kind === 'deposit_refund' ? m.depositHeldMinor : Math.max(0, -m.balanceMinor);
  const [amount, setAmount] = useState<number | null>(suggested || null);
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [key] = useState(newIdemKey);
  const qr = useQuery({
    queryKey: ['vietqr', r.id, amount],
    queryFn: () => api.get<{ payload: string }>(`/rentals/${r.id}/vietqr?amount=${amount}`),
    enabled: method === 'bank_transfer' && ['deposit', 'payment'].includes(kind) && !!amount && amount > 0,
    retry: false,
  });
  const title = { deposit: t('Thu tiền cọc'), payment: t('Thu tiền thuê'), deposit_refund: t('Hoàn cọc cho khách'), refund: t('Hoàn tiền thừa') }[kind];
  return (
    <ActionModal
      title={title}
      okText={t('Lập phiếu')}
      onClose={onClose}
      disabled={!amount || amount <= 0}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/payments`, { kind, method, amountMinor: amount, note: note || null, idempotencyKey: key });
        onDone();
      }}
    >
      <Field label={t('Số tiền')}>
        <MoneyInput autoFocus value={amount} onChange={setAmount} />
      </Field>
      <Field label={t('Hình thức')}>
        <Select value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="cash">{methodLabel('cash')}</option>
          <option value="bank_transfer">{methodLabel('bank_transfer')}</option>
          <option value="card">{methodLabel('card')}</option>
        </Select>
      </Field>
      {qr.data && (
        <div className="flex justify-center">
          <QrImage text={qr.data.payload} size={200} />
        </div>
      )}
      <Field label={t('Ghi chú')}>
        <Input value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </ActionModal>
  );
}

function SettleDialog({ r, onClose, onDone }: DlgProps) {
  const can = useApp((s) => s.can);
  const m = r.money;
  const apply = Math.min(m.depositHeldMinor, Math.max(0, m.balanceMinor));
  const refundDeposit = m.depositHeldMinor - apply;
  const collect = m.balanceMinor - apply;
  const [collectMethod, setCollectMethod] = useState('cash');
  const [refundMethod, setRefundMethod] = useState('cash');
  const [key] = useState(newIdemKey);
  const open = r.collaterals.filter((c: any) => !c.returnedAt);
  return (
    <ActionModal
      title={t('Quyết toán đơn {code}', { code: r.code })}
      okText={t('Quyết toán & đóng đơn')}
      onClose={onClose}
      disabled={open.length > 0}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/settle`, { collectMethod, refundMethod, idempotencyKey: key });
        onDone();
      }}
    >
      {open.length > 0 && <Alert kind="error">{t('Còn giữ giấy tờ của khách. Trả giấy tờ trước khi đóng đơn.')}</Alert>}
      <div className="rounded-lg border border-slate-200 p-3 text-sm">
        <Row label={t('Tổng tiền đơn')} value={m.totalMinor} />
        <Row label={t('Đã thanh toán')} value={m.paidMinor} />
        <Row label={t('Cọc đang giữ')} value={m.depositHeldMinor} />
        <Row label={t('Cấn trừ từ cọc')} value={apply} />
        {refundDeposit > 0 && <Row label={t('Hoàn cọc cho khách')} value={refundDeposit} bold />}
        {collect > 0 && <Row label={t('Khách cần trả thêm')} value={collect} bold />}
        {collect < 0 && <Row label={t('Hoàn tiền thừa cho khách')} value={-collect} bold />}
      </div>
      {collect > 0 && (
        <Field label={t('Thu phần còn thiếu bằng')}>
          <Select value={collectMethod} onChange={(e) => setCollectMethod(e.target.value)}>
            <option value="cash">{methodLabel('cash')}</option>
            <option value="bank_transfer">{methodLabel('bank_transfer')}</option>
            <option value="card">{methodLabel('card')}</option>
            {can('debt.sell') && <option value="debt">{t('Ghi công nợ khách')}</option>}
          </Select>
        </Field>
      )}
      {(refundDeposit > 0 || collect < 0) && (
        <Field label={t('Hoàn tiền bằng')}>
          <Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
            <option value="cash">{methodLabel('cash')}</option>
            <option value="bank_transfer">{methodLabel('bank_transfer')}</option>
          </Select>
        </Field>
      )}
    </ActionModal>
  );
}

function CollateralDialog({ r, onClose, onDone }: DlgProps) {
  const [kind, setKind] = useState('id_card');
  const [description, setDescription] = useState('');
  return (
    <ActionModal
      title={t('Nhận giấy tờ / tài sản giữ của khách')}
      okText={t('Ghi nhận')}
      onClose={onClose}
      disabled={!description.trim()}
      onSubmit={async () => {
        await api.post(`/rentals/${r.id}/collaterals`, { kind, description });
        onDone();
      }}
    >
      <Field label={t('Loại')}>
        <Select value={kind} onChange={(e) => setKind(e.target.value)}>
          {COLLATERAL_KINDS.map((k) => (
            <option key={k} value={k}>
              {collateralLabel(k)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('Mô tả (số giấy tờ, họ tên trên giấy…)')}>
        <Input autoFocus value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
    </ActionModal>
  );
}
