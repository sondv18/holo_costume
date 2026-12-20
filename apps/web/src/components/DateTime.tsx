// SPDX-License-Identifier: GPL-3.0-or-later
// Ô nhập ngày / ngày giờ theo múi giờ cửa hàng; giá trị là epoch ms UTC (BR-21).
import { epochToZonedInput, zonedDateTimeToEpoch } from '@costume/shared';
import { tz } from '../lib/format.ts';
import { Input } from './ui.tsx';
import { LocalDateTimeInput } from './TimeInput.tsx';

/** Ô ngày + ô giờ 24h (không dùng datetime-local: trình duyệt tiếng Việt hiện kiểu 12 giờ). `min` chặn theo ngày. */
export function DateTimeInput({ value, onChange, min, className, disabled }: { value: number | null; onChange: (v: number | null) => void; min?: number; className?: string; disabled?: boolean }) {
  return (
    <LocalDateTimeInput
      className={className}
      disabled={disabled}
      value={value ? epochToZonedInput(value, tz()) : ''}
      min={min ? epochToZonedInput(min, tz()).slice(0, 10) : undefined}
      onChange={(v) => onChange(v ? zonedDateTimeToEpoch(v, tz()) : null)}
    />
  );
}

export function DateInput({ value, onChange, className, disabled }: { value: number | null; onChange: (v: number | null) => void; className?: string; disabled?: boolean }) {
  return (
    <Input
      type="date"
      className={className}
      disabled={disabled}
      value={value ? epochToZonedInput(value, tz()).slice(0, 10) : ''}
      onChange={(e) => onChange(e.target.value ? zonedDateTimeToEpoch(`${e.target.value}T00:00`, tz()) : null)}
    />
  );
}

/** Làm tròn lên mốc 30 phút kế tiếp. */
export const nextHalfHour = (from = Date.now()) => Math.ceil(from / 1_800_000) * 1_800_000;
