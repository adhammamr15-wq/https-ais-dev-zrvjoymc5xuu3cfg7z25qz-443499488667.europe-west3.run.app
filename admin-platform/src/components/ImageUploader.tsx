import { ImagePlus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

export function ImageUploader({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: string;
  onChange: (url: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const uploadFile = async (file: File) => {
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('الصيغ المسموحة فقط: JPEG و PNG و WebP.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setError('الحد الأقصى لحجم الصورة هو ٦ ميجابايت.');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await apiRequest<{ asset: { url: string } }>('admin', '/api/uploads', {
        method: 'POST',
        body: fd,
      });
      onChange(res.asset.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل رفع الصورة.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-[#5B5E63]">{label}</div>
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-[#D4D7DD] bg-[#F8F9FB] p-2.5">
        <ImageWithFallback
          src={value}
          alt={label}
          className="w-12 h-12 rounded-lg object-cover shrink-0 bg-[#ECEAE4] border border-[#E2E4E9]"
        />
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F141A] hover:bg-[#B85A14] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {uploading ? <Upload className="w-3.5 h-3.5 animate-pulse" /> : <ImagePlus className="w-3.5 h-3.5" />}
            <span>{uploading ? 'جارٍ الرفع...' : 'رفع شعار / صورة (اختياري)'}</span>
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D4D7DD] bg-white text-[#B91C1C] text-xs font-semibold hover:bg-[#FEF2F2] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>إزالة</span>
            </button>
          )}
          {error && <div className="w-full text-[11px] text-[#B91C1C] font-medium">{error}</div>}
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) uploadFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}
