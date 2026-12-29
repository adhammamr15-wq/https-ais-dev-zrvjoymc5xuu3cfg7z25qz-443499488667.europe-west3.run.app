import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { CustomerApp } from '../apps/customer/CustomerApp.tsx';
import { DemoBanner } from '../components/DemoBanner.tsx';
import '../index.css';

if (!/^\/(admin|restaurant|demo)(\/|$)/.test(window.location.pathname)) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <>
    <DemoBanner activePortal="customer" />
    <CustomerApp />
  </>
);
