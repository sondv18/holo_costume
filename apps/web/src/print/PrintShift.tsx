// SPDX-License-Identifier: GPL-3.0-or-later
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { dt, money } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { Line, PrintShell } from './PrintShell.tsx';

export default function PrintShift() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['print-shift', id], queryFn: () => api.get<any>(`/shifts/${id}`) });
  const s = q.data;
  return (
    <PrintShell ready={!!s}>
      {() =>
        s && (
          <>
            <div className="c big">{t('PHIẾU KẾT CA')}</div>
            <div>{t('Nhân viên: {name}', { name: s.cashierName })}</div>
            <div>{t('Mở ca: {time}', { time: dt(s.openedAt) })}</div>
            <div>{t('Kết ca: {time}', { time: s.closedAt ? dt(s.closedAt) : t('(đang mở)') })}</div>
            <hr />
            <Line l={t('Tiền đầu ca')} r={money(s.openingCashMinor)} />
            <Line l={'+ ' + t('Thu cọc tiền mặt')} r={money(s.depositCashMinor)} />
            <Line l={'+ ' + t('Thu tiền thuê tiền mặt')} r={money(s.paymentCashMinor)} />
            <Line l={'+ ' + t('Thu nợ tiền mặt')} r={money(s.debtCollectedCashMinor)} />
            <Line l={'- ' + t('Hoàn cọc tiền mặt')} r={money(s.depositRefundCashMinor)} />
            <Line l={'- ' + t('Hoàn tiền mặt')} r={money(s.refundCashMinor)} />
            <Line l={t('TM dự kiến')} r={money(s.expectedCashMinor)} b />
            {s.countedCashMinor !== null && (
              <>
                <Line l={t('TM thực tế')} r={money(s.countedCashMinor)} b />
                <Line l={t('Chênh lệch')} r={money(s.diffMinor)} b />
              </>
            )}
            <hr />
            <Line l={t('Số phiếu thu chi trong ca')} r={s.transactionCount} b />
            <Line l={t('Thu cọc chuyển khoản / thẻ')} r={money(s.depositOtherMinor)} />
            <Line l={t('Thu tiền thuê chuyển khoản / thẻ')} r={money(s.paymentOtherMinor)} />
            <Line l={t('Thu nợ chuyển khoản')} r={money(s.debtCollectedTransferMinor)} />
            <Line l={t('Hoàn cọc chuyển khoản')} r={money(s.depositRefundOtherMinor)} />
            <Line l={t('Hoàn tiền chuyển khoản')} r={money(s.refundOtherMinor)} />
            {s.note && (
              <>
                <hr />
                <div>{t('Ghi chú: {note}', { note: s.note })}</div>
              </>
            )}
            <hr />
            <div className="row" style={{ marginTop: 16 }}>
              <span>{t('Nhân viên ký')}</span>
              <span>{t('Quản lý ký')}</span>
            </div>
            <div style={{ height: 40 }} />
          </>
        )
      }
    </PrintShell>
  );
}
