import { createRoot } from 'react-dom/client';
import './index.css';
import { initPwaInstall } from './features/pwaInstall.js';
import { initAppHealth } from './features/appHealth.js';

// Capture the install prompt BEFORE React mounts — Chrome fires beforeinstallprompt once, early,
// and a missed event means no in-app install offer for the whole page load.
// On a touch screen every dropdown opens as a sheet of large tiles (font.js, house standard 33)
// instead of the phone's own picker. A mouse keeps the compact native control.
// ponytail: decided once at start; a tablet that gains a mouse mid-session keeps the tiles.
if (window.matchMedia?.('(pointer: coarse)').matches) {
  document.documentElement.setAttribute('data-tiles', '');
  // React changes a dropdown by marking an option selected, which font.js's button does not hear,
  // so its label would go stale (after "Clear filters", say). font.js redraws a button when its
  // select's attributes change: nudge the ones that are out of step, after anything the reader does.
  // ponytail: a change that arrives with no tap or key (a sync pull) waits for the next one.
  const nudge = () => document.querySelectorAll('select').forEach((s) => {
    const b = s._afTiles, o = s.options[s.selectedIndex];
    if (b && o && (b.textContent !== o.textContent || b.disabled !== s.disabled)) s.toggleAttribute('data-af-nudge');
  });
  for (const ev of ['click', 'change', 'keyup']) document.addEventListener(ev, () => { requestAnimationFrame(nudge); setTimeout(nudge, 400); }, true);
}
initPwaInstall();
initAppHealth(); // new-version notice (font.js in index.html does the other house standards)

// Languages: wait for the shared font.js dictionary, THEN load the app, so labels defined at module
// level (menus, operation names) are translated too. English resolves at once.
(window.appFont?.ready || Promise.resolve()).catch(() => {})
  .then(() => import('./state/themes.js')).then(({ registerExtraThemes }) => registerExtraThemes()) // house standard 24
  .then(() => import('./App.jsx'))
  .then(({ default: App }) => createRoot(document.getElementById('root')).render(<App />));

// Let the maker's app portal (adervec.github.io — same origin as this Pages site) know Tachyread is
// installed, by stamping a timestamp under a shared localStorage key it reads. Only written when
// actually running as an installed app: a normal browser tab proves nothing about installation.
try {
  const modes = ['standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay'];
  if (navigator.standalone === true || modes.some((m) => window.matchMedia?.(`(display-mode: ${m})`)?.matches)) {
    const key = 'portal-installed';
    const reg = JSON.parse(localStorage.getItem(key) || '{}');
    reg['Tachyread'] = Date.now();
    localStorage.setItem(key, JSON.stringify(reg));
  }
} catch { /* ignore — private mode, storage full, or unparseable registry */ }

// Register the service worker (PWA install + offline) only in production builds, so the dev server's
// HMR isn't intercepted. Scope is the app's base path, so it works under /Tachyread/ on Pages.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  });
}
