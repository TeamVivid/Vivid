/*
 * Vivid - A privacy focused alternative YouTube frontend inspired by Invidious and Nitter
 * Copyright (C) 2026  TheErrorExe, zUnpaid
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */


const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

let installPrompt = null;

export const canInstall = () => !isStandalone() && installPrompt !== null;
export const isInstalled = () => isStandalone();
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function promptInstall() {
  if (!installPrompt) return false;
  const ev = installPrompt;
  installPrompt = null;
  ev.prompt();
  const { outcome } = await ev.userChoice.catch(() => ({ outcome: 'dismissed' }));
  window.dispatchEvent(new CustomEvent('vivid-install-changed'));
  return outcome === 'accepted';
}

function setupInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    window.dispatchEvent(new CustomEvent('vivid-install-changed'));
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    window.dispatchEvent(new CustomEvent('vivid-install-changed'));
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('[PWA] service worker failed:', e.message));
  });
}

function setupMobileChrome() {
  const header = document.getElementById('header');
  const openBtn = document.getElementById('mobile-search-btn');
  const closeBtn = document.getElementById('mobile-search-close');
  const input = document.getElementById('search-input');
  const form = document.getElementById('search-form');
  if (!header || !openBtn || !closeBtn || !input) return;

  const setSearch = (open) => {
    header.classList.toggle('search-open', open);
    openBtn.hidden = open;
    closeBtn.hidden = !open;
    if (open) input.focus();
    else input.blur();
  };
  const mq = window.matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)');
  const sync = () => {
    openBtn.hidden = !mq.matches || header.classList.contains('search-open');
    closeBtn.hidden = !mq.matches || !header.classList.contains('search-open');
    if (!mq.matches) header.classList.remove('search-open');
  };
  mq.addEventListener('change', sync);
  sync();

  openBtn.addEventListener('click', () => setSearch(true));
  closeBtn.addEventListener('click', () => setSearch(false));
  form?.addEventListener('submit', () => setTimeout(() => mq.matches && setSearch(false), 0));
  window.addEventListener('hashchange', () => mq.matches && header.classList.contains('search-open') && setSearch(false));

  const tabs = [
    ['nav-home', (r) => r === '/' || r === '' || r.startsWith('/search') || r.startsWith('/watch') || r.startsWith('/channel')],
    ['nav-playlists', (r) => r.startsWith('/playlist')],
  ].map(([id, test]) => [document.getElementById(id), test]);
  const markTab = () => {
    const route = location.hash.replace(/^#/, '').split('?')[0] || '/';
    let hit = false;
    for (const [el, test] of [...tabs].reverse()) {
      if (!el) continue;
      const on = !hit && test(route);
      if (on) hit = true;
      el.classList.toggle('tab-active', on);
    }
  };
  window.addEventListener('hashchange', markTab);
  markTab();

  document.getElementById('header-nav')?.addEventListener('click', (e) => {
    if (e.target.closest('.nav-link')) navigator.vibrate?.(8);
  });

  let sx = 0, sy = 0, st = 0, tracking = false;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    tracking = e.touches.length === 1 && t.clientX < 22
      && !e.target.closest('.video-js, input, textarea, .modal-backdrop, .settings-page');
    if (tracking) { sx = t.clientX; sy = t.clientY; st = Date.now(); }
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!tracking) return;
    tracking = false;
    const t = e.changedTouches[0];
    if (t.clientX - sx > 80 && Math.abs(t.clientY - sy) < 60 && Date.now() - st < 600) history.back();
  }, { passive: true });
}

export function setupMobileApp() {
  if (isStandalone()) document.documentElement.classList.add('pwa');
  setupInstallPrompt();
  registerServiceWorker();
  setupMobileChrome();
                                                    }
