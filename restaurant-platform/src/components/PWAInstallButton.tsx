import { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function PWAInstallButton({
  label = 'تثبيت منصة المطاعم',
  variant = 'inline',
}: {
  label?: string;
  variant?: 'inline' | 'card';
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (isInstalled) return null;

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
    }
  };

  if (deferredPrompt) {
    if (variant === 'card') {
      return (
        <button
          type="button"
          onClick={handleInstall}
          className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-[#DBD8D0] bg-[#F4F3EE] hover:bg-[#E7E5DC] text-[#111315] text-sm font-bold transition cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0 text-[#0F766E]" />
          <span>{label}</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={handleInstall}
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold whitespace-nowrap transition cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'card'
              ? 'w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-[#DBD8D0] bg-[#F4F3EE] hover:bg-[#E7E5DC] text-[#111315] text-sm font-bold transition cursor-pointer'
              : 'inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#DBD8D0] bg-white text-[#111315] text-xs font-bold whitespace-nowrap cursor-pointer'
          }
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0 text-[#0F766E]" />
          <span>{label}</span>
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-base text-[#111315]">
                  تثبيت «منصة المطاعم» على iPhone
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-lg hover:bg-[#F4F3EE] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-[#3C3F44] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  اضغط زر <strong>المشاركة (Share)</strong> أسفل Safari.
                </li>
                <li>
                  اختر <strong>إضافة إلى الشاشة الرئيسية</strong>.
                </li>
                <li>
                  اضغط <strong>إضافة</strong> لتظهر أيقونة «منصة المطاعم» على تليفونك.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-10 rounded-xl bg-[#0F766E] text-white text-sm font-bold cursor-pointer"
              >
                حسنًا
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
