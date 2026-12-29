import { createRoot } from 'react-dom/client';
import { AdminApp } from './AdminApp.tsx';
import { DemoBanner } from './components/DemoBanner.tsx';
import './index.css';

if (
  'serviceWorker' in navigator &&
  window.location.pathname.startsWith('/admin')
) {
  window.addEventListener('load', async () => {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        const regPath = new URL(reg.scope).pathname;
        if (regPath === '/') {
          await reg.unregister();
        }
      }
    } catch {
      // ignore
    }
    navigator.serviceWorker.register('/admin-sw.js', { scope: '/admin' }).catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <>
    <DemoBanner activePortal="admin" />
    <AdminApp />
  </>
);
