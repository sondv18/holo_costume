// SPDX-License-Identifier: GPL-3.0-or-later
// In hợp đồng thuê trang phục (hoặc báo giá) và biên bản bàn giao / nhận lại (danh sách món, số lượng), khổ A4.
import { useParams, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { chargeLabel, collateralLabel, dt, money, paymentKindLabel, returnConditionLabel } from '../lib/format.ts';
import { t, tMsg } from '../lib/i18n.ts';
import { PrintShell } from './PrintShell.tsx';
import { customerSizeText } from '../pages/Customers.tsx';

/** Điều khoản mẫu khi cửa hàng chưa tự soạn. Cửa hàng cần tự rà soát cho phù hợp. */
const DEFAULT_TERMS = [
  'Bên thuê kiểm tra số lượng, tình trạng từng món và phụ kiện khi nhận; biên bản bàn giao là căn cứ khi trả.',
  'Trả đồ quá hạn sau thời gian ân hạn tính phí theo ngày cho từng món.',
  'Đồ trả bị bẩn nặng tính phí giặt; hư hỏng bồi thường theo mức sửa chữa, không vượt giá trị bồi thường của mẫu; mất hoặc thiếu phụ kiện bồi thường theo giá đã niêm yết.',
  'Bên thuê không tự ý sửa, cắt, nhuộm, giặt tẩy trang phục.',
  'Tiền cọc được cấn trừ các khoản phát sinh và hoàn lại phần còn dư khi quyết toán.',
];

export default function PrintRental() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const kind = (sp.get('kind') ?? 'contract') as 'contract' | 'handover' | 'return';
  const q = useQuery({ queryKey: ['print-rental', id], queryFn: () => api.get<any>(`/rentals/${id}`) });
  const r = q.data;
  return (
    <PrintShell ready={!!r} a4>
      {(s) => {
        if (!r) return null;
        const terms = ((s.contractTerms as string | null)?.split('\n').map((x) => x.trim()).filter(Boolean) ?? []).length
          ? (s.contractTerms as string).split('\n').map((x) => x.trim()).filter(Boolean)
          : DEFAULT_TERMS.map((x) => t(x));
        const insp = r.inspections.filter((i: any) => i.kind === kind).at(-1);
        if (kind !== 'contract')
          return (
            <>
              <div className="c big">{kind === 'handover' ? t('BIÊN BẢN BÀN GIAO TRANG PHỤC') : t('BIÊN BẢN NHẬN LẠI TRANG PHỤC')}</div>
              <div className="c">{t('Hợp đồng số {code}', { code: r.code })}</div>
              <hr />
              <Party r={r} s={s} />
              {insp ? (
                <table className="grid" style={{ marginTop: 8 }}>
                  <tbody>
                    <tr>
                      <th>{t('Thời điểm')}</th>
                      <td>{dt(insp.at)}</td>
                    </tr>
                    <tr>
                      <th>{t('Số món')}</th>
                      <td>
                        <b>{insp.itemCount}</b>
                      </td>
                    </tr>
                    <tr>
                      <th>{t('Phụ kiện kèm theo')}</th>
                      <td>{insp.accessories.join(', ') || '—'}</td>
                    </tr>
                    <tr>
                      <th>{t('Tình trạng chung')}</th>
                      <td>{insp.conditionNote ?? t('Bình thường')}</td>
                    </tr>
                    <tr>
                      <th>{t('Số ảnh chụp lưu hồ sơ')}</th>
                      <td>{insp.photoIds.length}</td>
                    </tr>
                    {insp.note && (
                      <tr>
                        <th>{t('Ghi chú')}</th>
                        <td>{insp.note}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              ) : (
                <div>{t('Chưa có biên bản.')}</div>
              )}
              {insp && (
                <table className="grid" style={{ marginTop: 8 }}>
                  <tbody>
                    {insp.items.map((x: any, n: number) => (
                      <tr key={x.itemId}>
                        <td>{n + 1}</td>
                        <td>{x.assetCode}</td>
                        <td>
                          {x.typeName} · {x.size}
                        </td>
                        <td>{x.condition ? returnConditionLabel(x.condition) : ''}</td>
                        <td className="r">{x.feeMinor ? money(x.feeMinor) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {kind === 'return' && insp?.customerConfirmed && <div style={{ marginTop: 6 }}>{t('Bên thuê đã xác nhận các khoản bồi thường.')}</div>}
              {kind === 'return' && r.charges.some((c: any) => !c.voidedAt) && (
                <>
                  <h3>{t('Phụ phí phát sinh')}</h3>
                  <Charges r={r} />
                </>
              )}
              <Signs left={t('Bên thuê ký, ghi rõ họ tên')} right={t('Nhân viên {name}', { name: insp?.createdBy ?? '' })} />
            </>
          );
        return (
          <>
            <div className="c">
              <b>{t('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM')}</b>
              <div>{t('Độc lập - Tự do - Hạnh phúc')}</div>
            </div>
            <div className="c big" style={{ marginTop: 12 }}>
              {r.status === 'quote' ? t('BÁO GIÁ THUÊ TRANG PHỤC') : t('HỢP ĐỒNG THUÊ TRANG PHỤC')}
            </div>
            <div className="c">
              {t('Số: {code}', { code: r.code })} · {dt(r.createdAt)}
            </div>
            <Party r={r} s={s} />
            <h3>{t('Trang phục cho thuê')}</h3>
            <table className="grid">
              <tbody>
                {r.items
                  .filter((i: any) => i.status !== 'swapped')
                  .map((i: any, n: number) => (
                    <tr key={i.id}>
                      <td>{n + 1}</td>
                      <td>{i.assetCode}</td>
                      <td>
                        {i.typeName} · {t('Size')} {i.size}
                        {i.color ? ` · ${i.color}` : ''}
                      </td>
                      <td className="r">{money(i.baseMinor)}</td>
                      <td className="r">
                        {t('Cọc')} {money(i.depositMinor)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {r.accessories.length > 0 && (
              <div>
                {t('Phụ kiện kèm')}: {r.accessories.map((a: any) => a.name).join(', ')}
              </div>
            )}
            <h3>{t('Thời gian và giá thuê')}</h3>
            <table className="grid">
              <tbody>
                <tr>
                  <th>{t('Nhận đồ')}</th>
                  <td>{dt(r.startAt)}</td>
                </tr>
                <tr>
                  <th>{t('Trả đồ')}</th>
                  <td>{dt(r.endAt)}</td>
                </tr>
                <tr>
                  <th>{t('Tiền thuê')}</th>
                  <td>
                    {money(r.money.baseMinor)}
                  </td>
                </tr>
                {r.money.discountMinor > 0 && (
                  <tr>
                    <th>{t('Giảm giá')}</th>
                    <td>{money(r.money.discountMinor)}</td>
                  </tr>
                )}
                <tr>
                  <th>{t('Tiền cọc')}</th>
                  <td>{money(r.depositRequiredMinor)}</td>
                </tr>
                {r.occasion && (
                  <tr>
                    <th>{t('Dịp sử dụng')}</th>
                    <td>{r.occasion}</td>
                  </tr>
                )}
                <tr>
                  <th>{t('Trả trễ')}</th>
                  <td>{t('Ân hạn {n} phút, sau đó tính phí quá hạn theo ngày cho từng món', { n: r.graceMinutes })}</td>
                </tr>
              </tbody>
            </table>
            {r.collaterals.length > 0 && (
              <>
                <h3>{t('Giấy tờ / tài sản bên thuê để lại')}</h3>
                <ul>
                  {r.collaterals.map((c: any) => (
                    <li key={c.id}>
                      {collateralLabel(c.kind)}: {c.description}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {r.charges.some((c: any) => !c.voidedAt) && (
              <>
                <h3>{t('Phụ phí')}</h3>
                <Charges r={r} />
              </>
            )}
            {r.payments.length > 0 && (
              <>
                <h3>{t('Đã thu / chi')}</h3>
                <table className="grid">
                  <tbody>
                    {r.payments.map((p: any) => (
                      <tr key={p.id}>
                        <td>{p.docNo}</td>
                        <td>{paymentKindLabel(p.kind)}</td>
                        <td>{dt(p.createdAt)}</td>
                        <td className="r">{money(p.amountMinor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <h3>{t('Điều khoản')}</h3>
            <ol style={{ paddingLeft: 18, margin: 0 }}>
              {terms.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ol>
            <Signs left={t('BÊN THUÊ')} right={t('BÊN CHO THUÊ')} />
          </>
        );
      }}
    </PrintShell>
  );
}

function Party({ r, s }: { r: any; s: any }) {
  return (
    <>
      <h3>{t('Bên cho thuê')}</h3>
      <div>
        <b>{s.name}</b> · {r.branch.name}
      </div>
      <div>
        {r.branch.address ?? s.address ?? ''}
        {(r.branch.phone ?? s.phone) ? ` · ${t('ĐT')} ${r.branch.phone ?? s.phone}` : ''}
        {s.taxCode ? ` · ${t('MST')} ${s.taxCode}` : ''}
      </div>
      <h3>{t('Bên thuê')}</h3>
      <div>
        <b>{r.customer.name}</b>
        {r.customer.phone ? ` · ${t('ĐT')} ${r.customer.phone}` : ''}
      </div>
      <div>
        {t('CCCD / hộ chiếu')}: {r.customer.idNo ?? '……………'}
        {customerSizeText(r.customer) ? ` · ${t('Số đo')}: ${customerSizeText(r.customer)}` : ''}
      </div>
      {r.customer.address && <div>{r.customer.address}</div>}
    </>
  );
}

function Charges({ r }: { r: any }) {
  return (
    <table className="grid">
      <tbody>
        {r.charges
          .filter((c: any) => !c.voidedAt)
          .map((c: any) => (
            <tr key={c.id}>
              <td>{chargeLabel(c.kind)}</td>
              <td>{tMsg(c.description)}</td>
              <td className="r">{money(c.amountMinor)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

function Signs({ left, right }: { left: string; right: string }) {
  return (
    <div className="row" style={{ marginTop: 24, textAlign: 'center' }}>
      <div style={{ width: '45%' }}>
        <b>{left}</b>
        <div style={{ height: 70 }} />
      </div>
      <div style={{ width: '45%' }}>
        <b>{right}</b>
        <div style={{ height: 70 }} />
      </div>
    </div>
  );
}
