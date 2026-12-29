import { useState } from 'react';
import { FlaskConical, RotateCcw } from 'lucide-react';
import { isDemoClient } from '../lib/api.ts';

export function DemoBanner({ activePortal }: { activePortal: 'customer' | 'restaurant' | 'admin' }) {
  const [resetting, setResetting] = useState(false);

  if (!isDemoClient()) return null;

  const handleReset = async () => {
    setResetting(true);
    try {
      await fetch('/demo-api/demo/reset', { method: 'POST' });
      window.location.reload();
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="sticky top-0 z-50 bg-[#111315] text-white border-b border-white/10 text-xs no-print">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 py-2 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 font-bold">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#B45309] text-white">
            <FlaskConical className="w-3.5 h-3.5" />
            نسخة تجريبية معزولة
          </span>
          <span className="hidden sm:inline text-white/75 font-normal">
            أي تعديل هنا لا يؤثر على النسخة الأساسية
          </span>
        </div>

        <nav className="flex items-center gap-1.5 flex-wrap">
          <a
            href="/demo"
            className="px-2.5 py-1 rounded-md text-white/85 hover:text-white hover:bg-white/10 transition font-medium"
          >
            مركز التجربة
          </a>
          <a
            href="/demo/customer"
            className={`px-2.5 py-1 rounded-md transition font-bold ${
              activePortal === 'customer'
                ? 'bg-[#B85A14] text-white'
                : 'text-white/80 hover:text-white hover:bg-white/10'
            }`}
          >
            العميل
          </a>
          <a
            href="/demo/restaurant"
            className={`px-2.5 py-1 rounded-md transition font-bold ${
              activePortal === 'restaurant'
                ? 'bg-[#0F766E] text-white'
                : 'text-white/80 hover:text-white hover:bg-white/10'
            }`}
          >
            المطعم
          </a>
          <a
            href="/demo/admin"
            className={`px-2.5 py-1 rounded-md transition font-bold ${
              activePortal === 'admin'
                ? 'bg-white text-[#111315]'
                : 'text-white/80 hover:text-white hover:bg-white/10'
            }`}
          >
            الإدارة
          </a>
          <button
            type="button"
            disabled={resetting}
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-white/20 text-white/90 hover:bg-white/10 disabled:opacity-50 transition font-medium cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            {resetting ? 'جاري الضبط...' : 'إعادة ضبط'}
          </button>
        </nav>
      </div>
    </div>
  );
}
