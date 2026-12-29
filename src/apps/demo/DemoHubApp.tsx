import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  LayoutDashboard,
  RotateCcw,
  ShieldCheck,
  Store,
  Tag,
  UtensilsCrossed,
} from 'lucide-react';
import { BrandMark } from '../../components/BrandMark.tsx';

interface DemoInfo {
  ok: boolean;
  demoOnlyPublic?: boolean;
  counts: {
    restaurants: number;
    menuItems: number;
    orders: number;
    coupons: number;
  };
  coupons: Array<{ code: string; title: string; minOrder: number }>;
}

const DEMO_PORTALS = [
  {
    key: 'customer',
    href: '/demo/customer',
    title: 'تطبيق العميل التجريبي',
    subtitle: 'دخول تلقائي كعميل تجريبي',
    description:
      'تصفّح المطاعم والمنيو، أضف للسلة، طبّق كوبونات الخصم، نفّذ طلبات حقيقية داخل النسخة التجريبية، وتابع حالتها لحظيًا.',
    icon: UtensilsCrossed,
    accent: 'border-[#B85A14]/30 hover:border-[#B85A14]',
    iconBg: 'bg-[#FCF3EB] text-[#B85A14]',
    ctaLabel: 'افتح تطبيق العميل التجريبي',
  },
  {
    key: 'restaurant',
    href: '/demo/restaurant',
    title: 'نظام المطعم التجريبي',
    subtitle: 'حرافيش النيل للمشويات — دخول تلقائي',
    description:
      'استقبل الطلبات الجديدة من تطبيق العميل التجريبي لحظيًا، اقبلها وحوّلها للتجهيز والاكتمال، وجرّب تعديل المنيو والفروع.',
    icon: Store,
    accent: 'border-[#0F766E]/30 hover:border-[#0F766E]',
    iconBg: 'bg-[#EDF7F5] text-[#0F766E]',
    ctaLabel: 'افتح نظام المطعم التجريبي',
  },
  {
    key: 'admin',
    href: '/demo/admin',
    title: 'لوحة الإدارة التجريبية',
    subtitle: 'دخول تلقائي كمدير منصة تجريبي',
    description:
      'راجع المطاعم وأكواد التفعيل، تابع العمولات والحسابات المالية، أدر الكوبونات والشكاوى، وتأكد من عزل البيانات عن الأساسية.',
    icon: LayoutDashboard,
    accent: 'border-[#111315]/25 hover:border-[#111315]',
    iconBg: 'bg-[#111315] text-white',
    ctaLabel: 'افتح لوحة الإدارة التجريبية',
  },
] as const;

export function DemoHubApp() {
  const [info, setInfo] = useState<DemoInfo | null>(null);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [message, setMessage] = useState('');

  const loadInfo = useCallback(async () => {
    try {
      const res = await fetch('/demo-api/demo/info');
      if (res.ok) {
        const data = (await res.json()) as DemoInfo;
        setInfo(data);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    loadInfo();
  }, [loadInfo]);

  const handleReset = async () => {
    setResetting(true);
    setMessage('');
    try {
      const res = await fetch('/demo-api/demo/reset', { method: 'POST' });
      if (!res.ok) throw new Error('تعذر إعادة ضبط البيانات التجريبية.');
      setConfirmReset(false);
      setMessage('تمت إعادة ضبط النسخة التجريبية لحالتها الافتراضية بنجاح.');
      await loadInfo();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'حدث خطأ أثناء إعادة الضبط.');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F7F4] text-[#111315] flex flex-col">
      <header className="bg-white border-b border-[#E4E2DC]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark />
            <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full bg-[#FFFBEB] text-[#B45309] border border-[#F5D08A]">
              <FlaskConical className="w-3.5 h-3.5" />
              نسخة تجريبية
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs sm:text-sm font-medium">
            {info && !info.demoOnlyPublic && (
              <a
                href="/customer"
                className="px-3 py-1.5 rounded-lg text-[#5B5E63] hover:text-[#111315] hover:bg-[#F1EFEA] transition"
              >
                العودة للنسخة الأساسية
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-10">
        <section className="space-y-4">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#0F766E] bg-[#EDF7F5] border border-[#0F766E]/20 px-3 py-1.5 rounded-full">
            <ShieldCheck className="w-4 h-4" />
            النسخة الأساسية محفوظة ومعزولة تمامًا عن أي تعديل هنا
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold font-display leading-tight">
            مركز تجربة منصات مطاعم مصر
          </h1>
          <p className="text-base sm:text-lg text-[#5B5E63] max-w-2xl leading-relaxed">
            جرّب التطبيقات الثلاثة بحسابات جاهزة ودخول تلقائي بدون أي تأثير على قاعدة البيانات
            الأساسية. أي طلب تنفذه في تطبيق العميل التجريبي هيوصل لحظيًا لنظام المطعم التجريبي
            وللوحة الإدارة التجريبية.
          </p>
        </section>

        {message && (
          <div className="flex items-center gap-2.5 bg-[#EDF7F5] border border-[#0F766E]/25 text-[#0F766E] rounded-xl px-4 py-3 text-sm font-bold animate-fade-in">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{message}</span>
          </div>
        )}

        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {DEMO_PORTALS.map((portal) => {
            const Icon = portal.icon;
            return (
              <a
                key={portal.key}
                href={portal.href}
                className={`group bg-white rounded-2xl border ${portal.accent} p-6 flex flex-col justify-between gap-6 transition shadow-[0_1px_2px_rgba(17,19,21,0.04)] hover:shadow-[0_10px_28px_rgba(17,19,21,0.06)]`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${portal.iconBg}`}>
                      <Icon className="w-6 h-6" />
                    </div>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#F8F7F4] border border-[#E4E2DC] text-[#5B5E63]">
                      معزول
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-extrabold font-display">{portal.title}</h2>
                    <p className="text-xs font-bold text-[#B85A14]">{portal.subtitle}</p>
                  </div>
                  <p className="text-sm text-[#5B5E63] leading-relaxed">{portal.description}</p>
                </div>
                <div className="inline-flex items-center justify-between text-sm font-bold text-[#111315] pt-3 border-t border-[#EFECE6]">
                  <span>{portal.ctaLabel}</span>
                  <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-1" />
                </div>
              </a>
            );
          })}
        </section>

        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-[#E4E2DC] p-6 space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="text-lg font-extrabold font-display">ملخص البيئة التجريبية الآن</h3>
              {info && (
                <div className="flex items-center gap-4 text-xs font-bold text-[#5B5E63] tabular-nums">
                  <span>{info.counts.restaurants} مطاعم</span>
                  <span>{info.counts.menuItems} وجبات</span>
                  <span>{info.counts.orders} طلبات</span>
                  <span>{info.counts.coupons} كوبونات</span>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(info?.coupons || [
                { code: 'MASR15', title: 'خصم ١٥٪ على طلبك القادم', minOrder: 150 },
                { code: 'FIRST50', title: 'خصم ٥٠ ج.م للطلبات الأولى', minOrder: 200 },
              ]).map((c) => (
                <div
                  key={c.code}
                  className="rounded-xl bg-[#F8F7F4] border border-[#E4E2DC] px-4 py-3 flex items-start gap-3"
                >
                  <Tag className="w-4 h-4 text-[#B85A14] mt-0.5 shrink-0" />
                  <div className="space-y-0.5">
                    <div className="font-mono text-sm font-extrabold tracking-wide text-[#111315]">
                      {c.code}
                    </div>
                    <div className="text-xs text-[#5B5E63]">
                      {c.title} (الحد الأدنى {c.minOrder} ج.م)
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-xs text-[#5B5E63]">
              ملاحظة: الدفع الإلكتروني مقفول على وضع «قريبًا»، ونظام التوصيل يتم عبر المطاعم فقط بدون
              سائقين — تمامًا مثل النسخة الأساسية.
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#E4E2DC] p-6 flex flex-col justify-between gap-5">
            <div className="space-y-2">
              <h3 className="text-lg font-extrabold font-display">إعادة ضبط التجربة</h3>
              <p className="text-sm text-[#5B5E63] leading-relaxed">
                لو جرّبت طلبات وتعديلات كتير وعايز تبدأ من جديد، اضغط هنا لإرجاع بيانات النسخة
                التجريبية فقط لحالتها الأصلية بدون ما تقرّب من النسخة الأساسية.
              </p>
            </div>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2] px-4 py-3 text-sm font-bold transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                إعادة ضبط البيانات التجريبية
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={resetting}
                  onClick={handleReset}
                  className="flex-1 rounded-xl bg-[#B91C1C] text-white px-4 py-2.5 text-sm font-bold hover:bg-[#991B1B] disabled:opacity-60 transition cursor-pointer"
                >
                  {resetting ? 'جاري الضبط...' : 'تأكيد إعادة الضبط'}
                </button>
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => setConfirmReset(false)}
                  className="rounded-xl border border-[#E4E2DC] bg-white px-4 py-2.5 text-sm font-bold text-[#5B5E63] hover:text-[#111315] transition cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-2xl bg-white border border-[#E4E2DC] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-sm text-[#5B5E63]">
            <strong className="text-[#111315]">النسخة الأساسية محفوظة ومعزولة بالكامل:</strong>{' '}
            {info && !info.demoOnlyPublic ? (
              <>
                بياناتك الأصلية موجودة في مكانها ومعزولة عن كل ما يحدث داخل مسار{' '}
                <code className="font-mono text-xs bg-[#F8F7F4] px-1.5 py-0.5 rounded border border-[#E4E2DC]">
                  /demo
                </code>
              </>
            ) : (
              <>هذا الرابط العام مخصص لعرض وتجربة النسخة التجريبية المعزولة فقط.</>
            )}
          </div>
          {info && !info.demoOnlyPublic && (
            <div className="flex items-center gap-2 text-xs font-bold shrink-0 flex-wrap">
              <a href="/customer" className="px-3 py-1.5 rounded-lg border border-[#E4E2DC] hover:bg-[#F8F7F4]">
                العميل الأساسي
              </a>
              <a href="/restaurant" className="px-3 py-1.5 rounded-lg border border-[#E4E2DC] hover:bg-[#F8F7F4]">
                المطعم الأساسي
              </a>
              <a href="/admin" className="px-3 py-1.5 rounded-lg border border-[#E4E2DC] hover:bg-[#F8F7F4]">
                الإدارة الأساسية
              </a>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
