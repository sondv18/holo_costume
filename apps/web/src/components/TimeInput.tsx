// SPDX-License-Identifier: GPL-3.0-or-later
// Ô giờ 24h và ô ngày + giờ, thay ô chọn giờ của trình duyệt (trình duyệt tiếng Việt vẽ kiểu 12 giờ "09:00 SA").
import { t } from '../lib/i18n.ts';
import { HOUR_OPTIONS, joinHHMM, minuteOptions, splitHHMM } from '../lib/time24.ts';
import { Input, Select, cx } from './ui.tsx';

export function TimeInput({ value, onChange, step = 5, disabled, className }: { value: string; onChange: (v: string) => void; step?: number; disabled?: boolean; className?: string }) {
  const { h, m } = splitHHMM(value);
  return (
    <div className={cx('flex items-center gap-1', className)}>
      <Select aria-label={t('Giờ')} className="min-w-0 flex-1 tabular-nums" disabled={disabled} value={HOUR_OPTIONS[h]} onChange={(e) => onChange(joinHHMM(Number(e.target.value), m))}>
        {HOUR_OPTIONS.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
      <span className="text-slate-500">:</span>
      <Select aria-label={t('Phút')} className="min-w-0 flex-1 tabular-nums" disabled={disabled} value={String(m).padStart(2, '0')} onChange={(e) => onChange(joinHHMM(h, Number(e.target.value)))}>
        {minuteOptions(step, m).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    </div>
  );
}

/** Ô ngày + ô giờ 24h cho giá trị dạng "YYYY-MM-DDTHH:MM" (rỗng = chưa chọn). `min` là ngày nhỏ nhất "YYYY-MM-DD". */
export function LocalDateTimeInput({ value, onChange, min, defaultTime = '17:00', step = 5, disabled, className }: { value: string; onChange: (v: string) => void; min?: string; defaultTime?: string; step?: number; disabled?: boolean; className?: string }) {
  const day = value ? value.slice(0, 10) : '';
  const hm = value ? value.slice(11, 16) : defaultTime;
  return (
    <div className={cx('flex flex-wrap items-center gap-2', className)}>
      <Input type="date" className="w-44" disabled={disabled} value={day} min={min} onChange={(e) => onChange(e.target.value ? `${e.target.value}T${hm}` : '')} />
      <TimeInput className="w-36" step={step} disabled={disabled || !day} value={hm} onChange={(x) => day && onChange(`${day}T${x}`)} />
    </div>
  );
}
