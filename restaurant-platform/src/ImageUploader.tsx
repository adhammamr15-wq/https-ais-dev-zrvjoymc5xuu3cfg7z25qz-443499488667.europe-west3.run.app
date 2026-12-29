import { Camera, ImagePlus, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { ImageWithFallback } from './components/ImageWithFallback.tsx';
import { apiRequest } from './lib/api.ts';

export function ImageUploader({
  label,
  value,
  onChange,
  portal = 'restaurant',
}: {
  label: string;
  value?: string;
  onChange: (url: string) => void;
  portal?: 'restaurant' | 'admin';
}) {
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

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
      const res = await apiRequest<{ asset: { url: string } }>(portal, '/api/uploads', {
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
    <div className="space-y-2">
      <div className="text-xs font-semibold text-[#3C3F44]">{label}</div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) uploadFile(file);
        }}
        className={`rounded-2xl border border-dashed p-3.5 transition-colors flex flex-col sm:flex-row items-center gap-4 ${
          dragging ? 'border-[#B85A14] bg-[#FCF3EB]' : 'border-[#CFCBC2] bg-[#FAFAF8]'
        }`}
      >
        <ImageWithFallback
          src={value}
          alt={label}
          className="w-20 h-20 rounded-xl object-cover shrink-0 bg-[#ECEAE4]"
        />
        <div className="flex-1 text-center sm:text-right space-y-2">
          <div className="text-xs text-[#5B5E63]">
            اسحب الصورة وأفلتها هنا أو اختر من الجهاز (JPEG / PNG / WebP)
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <button
              type="button"
              disabled={uploading}
              onClick={() => galleryRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111315] text-white text-xs font-semibold hover:bg-[#B85A14] transition-colors disabled:opacity-50 cursor-pointer"
            >
              {uploading ? <Upload className="w-3.5 h-3.5 animate-pulse" /> : <ImagePlus className="w-3.5 h-3.5" />}
              <span>{uploading ? 'جارٍ الرفع...' : 'اختيار صورة'}</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => cameraRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CFCBC2] bg-white text-[#111315] text-xs font-semibold hover:border-[#111315] transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>التقاط بالكاميرا</span>
            </button>
          </div>
          {error && <div className="text-xs text-[#B91C1C] font-medium">{error}</div>}
        </div>
      </div>

      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) uploadFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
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
