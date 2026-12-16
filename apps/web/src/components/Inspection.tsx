// SPDX-License-Identifier: GPL-3.0-or-later
// Biên bản giao / nhận đồ (BR-09): phụ kiện kèm, tình trạng, ảnh, người ký.
import { useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { t } from '../lib/i18n.ts';
import { Checkbox, Field, Input, Textarea } from './ui.tsx';

export interface InspectionValue {
  accessories: string[];
  conditionNote: string;
  note: string;
  photos: string[];
  signedBy: string;
}

export const newInspection = (accessories: string[], signedBy = ''): InspectionValue => ({
  accessories: [...accessories],
  conditionNote: '',
  note: '',
  photos: [],
  signedBy,
});

export const inspectionBody = (v: InspectionValue) => ({
  accessories: v.accessories,
  conditionNote: v.conditionNote || null,
  note: v.note || null,
  photos: v.photos,
  signedBy: v.signedBy || null,
});

/** Thu nhỏ ảnh về JPEG cạnh dài tối đa 1280px để lưu gọn trong cơ sở dữ liệu. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = fail;
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function InspectionForm({ value, onChange, allAccessories, accessoryLabel }: { value: InspectionValue; onChange: (v: InspectionValue) => void; allAccessories: string[]; accessoryLabel?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<InspectionValue>) => onChange({ ...value, ...p });
  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    setBusy(true);
    try {
      const out = [...value.photos];
      for (const f of Array.from(files)) {
        if (out.length >= 8) break;
        out.push(await shrink(f));
      }
      set({ photos: out });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {allAccessories.length > 0 && (
        <Field label={accessoryLabel ?? t('Phụ kiện kèm theo')} className="sm:col-span-2">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {allAccessories.map((a) => (
              <Checkbox key={a} checked={value.accessories.includes(a)} label={a} onChange={(v) => set({ accessories: v ? [...value.accessories, a] : value.accessories.filter((x) => x !== a) })} />
            ))}
          </div>
        </Field>
      )}
      <Field label={t('Tình trạng chung (vết bẩn, sứt chỉ, rách…)')} className="sm:col-span-2">
        <Textarea rows={2} value={value.conditionNote} placeholder={t('Ví dụ: váy sạch, đủ cúc, ren nguyên vẹn')} onChange={(e) => set({ conditionNote: e.target.value })} />
      </Field>
      <Field label={t('Ảnh đồ (tối đa 8 ảnh)')} className="sm:col-span-2">
        <div className="flex flex-wrap gap-2">
          {value.photos.map((p, i) => (
            <div key={i} className="relative">
              <img src={p} alt="" className="h-20 w-28 rounded object-cover" />
              <button type="button" className="absolute right-1 top-1 rounded bg-black/60 p-0.5 text-white" onClick={() => set({ photos: value.photos.filter((_, j) => j !== i) })} aria-label={t('Xóa ảnh')}>
                <X size={14} />
              </button>
            </div>
          ))}
          {value.photos.length < 8 && (
            <button type="button" disabled={busy} className="flex h-20 w-28 flex-col items-center justify-center rounded border-2 border-dashed border-slate-300 text-xs text-slate-500 hover:border-brand-500" onClick={() => fileRef.current?.click()}>
              <Camera size={20} />
              {busy ? t('Đang xử lý…') : t('Thêm ảnh')}
            </button>
          )}
          <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => (void addPhotos(e.target.files), (e.target.value = ''))} />
        </div>
      </Field>
      <Field label={t('Người ký biên bản (khách)')}>
        <Input value={value.signedBy} onChange={(e) => set({ signedBy: e.target.value })} />
      </Field>
      <Field label={t('Ghi chú')}>
        <Input value={value.note} onChange={(e) => set({ note: e.target.value })} />
      </Field>
    </div>
  );
}
