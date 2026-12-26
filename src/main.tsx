import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/source-sans-3/400.css';
import '@fontsource/source-sans-3/700.css';
import './ui/styles.css';
import { App } from './ui/App';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Cache the game for offline play after the first load.
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
// Assets fetched before the worker took control are handed to it to cache.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.ready.then((reg) => {
    const assets = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.startsWith(location.origin));
    reg.active?.postMessage([location.href, ...assets]);
  });
}
