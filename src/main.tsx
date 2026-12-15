import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './index.css';

// Register PWA service worker for offline studio usage when served over HTTP(S)
if (
  typeof window !== 'undefined' &&
  (window.location.protocol === 'https:' ||
    window.location.protocol === 'http:')
) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
