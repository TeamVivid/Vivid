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


import { icon } from './icons.js';
import { escapeHtml, setRestoreHook } from './router.js';

export const isPhone = () => window.matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)').matches;

let lastBrowse = '#/';
window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#/watch') && !location.hash.startsWith('#/embed')) lastBrowse = location.hash || '#/';
});
if (!location.hash.startsWith('#/watch')) lastBrowse = location.hash || '#/';
export const browseHash = () => lastBrowse;

let mini = null;

export const miniActive = () => !!mini;

export function closeMini(stop = true) {
  if (!mini) return;
  const m = mini;
  mini = null;
  m.cleanup();
  m.el.remove();
  document.body.classList.remove('has-mini');
  if (stop) m.onClose?.();
}

export function openMini({ player, meta, watchHash, videoId, listId, page, wrapper, leave, onClose }) {
  closeMini(false);
  const el = document.createElement('div');
  el.className = 'mini-player';
  el.innerHTML = `
    <div class="mini-video"></div>
    <div class="mini-info" role="button" tabindex="0" aria-label="Open video">
      <div class="mini-title">${escapeHtml(meta.title || '')}</div>
      <div class="mini-author">${escapeHtml(meta.author || '')}</div>
    </div>
    <button type="button" class="mini-btn mini-toggle" aria-label="Play or pause"></button>
    <button type="button" class="mini-btn mini-close" aria-label="Close">${icon('close', 22, { stroke: 2.5 })}</button>
    <div class="mini-progress"><i></i></div>`;
  el.querySelector('.mini-video').appendChild(player.el());
  document.body.appendChild(el);
  document.body.classList.add('has-mini');

  const toggle = el.querySelector('.mini-toggle');
  const bar = el.querySelector('.mini-progress i');
  const paint = () => { toggle.innerHTML = icon(player.paused() ? 'play' : 'pause', 22); };
  const prog = () => {
    const d = player.duration();
    bar.style.width = d > 0 ? `${Math.min(100, (player.currentTime() / d) * 100)}%` : '0%';
  };
  paint();
  player.on(['play', 'pause'], paint);
  player.on('timeupdate', prog);
  const onEnded = () => closeMini();
  player.on('ended', onEnded);

  toggle.addEventListener('click', () => { player.paused() ? player.play()?.catch(() => {}) : player.pause(); });
  el.querySelector('.mini-close').addEventListener('click', () => closeMini());
  const expand = () => { location.hash = watchHash; };
  el.querySelector('.mini-info').addEventListener('click', expand);
  el.querySelector('.mini-video').addEventListener('click', expand);

  let y0 = null;
  el.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (y0 !== null && e.changedTouches[0].clientY - y0 > 50) closeMini();
    y0 = null;
  }, { passive: true });

  mini = {
    el, onClose, player, videoId, listId, page, wrapper, leave,
    cleanup() {
      player.off(['play', 'pause'], paint);
      player.off('timeupdate', prog);
      player.off('ended', onEnded);
    },
  };
}

setRestoreHook((hash) => {
  const m = mini;
  if (!m || !m.page || !m.wrapper) return null;
  const [path, query = ''] = hash.split('?');
  if (path !== '/watch') return null;
  const q = new URLSearchParams(query);
  if (q.get('v') !== m.videoId || (q.get('list') || null) !== (m.listId || null)) return null;
  const { page, wrapper, leave, player } = m;
  wrapper.appendChild(player.el());
  const t = Number(q.get('t'));
  closeMini(false);
  if (t > 0) player.currentTime(t);
  return { page, leave };
});
