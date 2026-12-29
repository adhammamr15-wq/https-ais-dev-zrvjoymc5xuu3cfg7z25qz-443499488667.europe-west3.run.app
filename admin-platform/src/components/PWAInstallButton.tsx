import { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function PWAInstallButton({
  label = 'تثبيت لوحة الإدارة',
  variant = 'inline',
}: {
  label?: string;
  variant?: 'inline' | 'bottom' | 'card';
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
          className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-[#D4D7DD] bg-[#F4F5F7] hover:bg-[#E8EAEE] text-[#0F141A] text-sm font-bold transition cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0 text-[#B85A14]" />
          <span>{label}</span>
        </button>
      );
    }

    if (variant === 'bottom') {
      return (
        <div className="sticky bottom-0 z-30 border-t border-[#E2E4E9] bg-white/95 backdrop-blur px-5 py-3 flex items-center justify-between gap-3">
          <div className="text-xs font-semibold text-[#3C3F44] truncate">
            ثبّت تطبيق «إدارة مطاعم مصر» على تليفونك
          </div>
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-[#0F141A] hover:bg-[#B85A14] text-white text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{label}</span>
          </button>
        </div>
      );
    }

    return (
      <button
        type="button"
        onClick={handleInstall}
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#0F141A] hover:bg-[#B85A14] text-white text-xs font-bold whitespace-nowrap transition cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </button>
    );
  }

  if (isIOS) {
    const triggerButton =
      variant === 'card' ? (
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-[#D4D7DD] bg-[#F4F5F7] hover:bg-[#E8EAEE] text-[#0F141A] text-sm font-bold transition cursor-pointer"
        >
          <Smartphone className="w-4 h-4 shrink-0 text-[#B85A14]" />
          <span>{label}</span>
        </button>
      ) : variant === 'bottom' ? (
        <div className="sticky bottom-0 z-30 border-t border-[#E2E4E9] bg-white/95 backdrop-blur px-5 py-3 flex items-center justify-between gap-3">
          <div className="text-xs font-semibold text-[#3C3F44] truncate">
            ثبّت تطبيق «إدارة مطاعم مصر» على تليفونك
          </div>
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl border border-[#D4D7DD] bg-white text-[#0F141A] text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0 text-[#B85A14]" />
            <span>{label}</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#D4D7DD] bg-white text-[#0F141A] text-xs font-bold whitespace-nowrap cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0 text-[#B85A14]" />
          <span>{label}</span>
        </button>
      );

    return (
      <>
        {triggerButton}
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-extrabold text-base text-[#0F141A]">
                  تثبيت «إدارة مطاعم مصر» على iPhone
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-lg hover:bg-[#F4F5F7] cursor-pointer"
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
                  اضغط <strong>إضافة</strong> لتظهر أيقونة «إدارة مطاعم مصر» على تليفونك.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-10 rounded-xl bg-[#0F141A] text-white text-sm font-bold cursor-pointer"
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
