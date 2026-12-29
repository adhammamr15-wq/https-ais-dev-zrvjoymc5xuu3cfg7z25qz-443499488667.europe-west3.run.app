import { createRoot } from 'react-dom/client';
import { DemoBanner } from './components/DemoBanner.tsx';
import { RestaurantApp } from './RestaurantApp.tsx';
import './index.css';

if (
  'serviceWorker' in navigator &&
  window.location.pathname.startsWith('/restaurant')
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
    navigator.serviceWorker.register('/restaurant-sw.js', { scope: '/restaurant' }).catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <>
    <DemoBanner activePortal="restaurant" />
    <RestaurantApp />
  </>
);
