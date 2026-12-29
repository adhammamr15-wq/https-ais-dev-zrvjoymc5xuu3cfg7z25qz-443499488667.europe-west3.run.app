import { createRoot } from 'react-dom/client';
import { DemoHubApp } from '../apps/demo/DemoHubApp.tsx';
import '../index.css';

createRoot(document.getElementById('root')!).render(<DemoHubApp />);
