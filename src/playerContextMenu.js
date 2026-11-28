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

export function setupPlayerContextMenu({ player, videoId, listId, openSettings }) {
  const root = player.el();
  let menu = null;

  const close = () => { menu?.remove(); menu = null; };

  const link = (withTime) => {
    let url = `${location.origin}${location.pathname}#/watch?v=${videoId}`;
    if (listId) url += `&list=${listId}`;
    if (withTime) url += `&t=${Math.floor(player.currentTime() || 0)}`;
    return url;
  };
  const copy = (text) => { navigator.clipboard?.writeText(text).catch(() => {}); };

  function open(e) {
    if (e.shiftKey) return;
    e.preventDefault();
    close();

    const loopInput = document.getElementById('ps-loop');
    const videoEl = root.querySelector('video');
    const canPip = !!(document.pictureInPictureEnabled && videoEl && !videoEl.disablePictureInPicture);
    const paused = player.paused();

    menu = document.createElement('div');
    menu.className = 'vjs-player-ctx';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
      <button type="button" class="ctx-item" role="menuitem" data-act="toggle">${icon(paused ? 'play' : 'pause', 20)}<span class="ctx-label">${paused ? 'Play' : 'Pause'}</span></button>
      ${loopInput ? `<button type="button" class="ctx-item" role="menuitemcheckbox" aria-checked="${loopInput.checked}" data-act="loop">${icon('repeat', 20)}<span class="ctx-label">Loop</span>${loopInput.checked ? `<span class="ctx-check">${icon('check', 18, { stroke: 2.5 })}</span>` : ''}</button>` : ''}
      <div class="ctx-sep"></div>
      <button type="button" class="ctx-item" role="menuitem" data-act="url">${icon('link', 20)}<span class="ctx-label">Copy video URL</span></button>
      <button type="button" class="ctx-item" role="menuitem" data-act="url-time">${icon('clockLink', 20)}<span class="ctx-label">Copy video URL at current time</span></button>
      ${canPip ? `<div class="ctx-sep"></div><button type="button" class="ctx-item" role="menuitem" data-act="pip">${icon('pip', 20)}<span class="ctx-label">Picture in picture</span></button>` : ''}
      ${openSettings ? `<button type="button" class="ctx-item" role="menuitem" data-act="settings">${icon('sliders', 20)}<span class="ctx-label">Settings</span></button>` : ''}
    `;
    root.appendChild(menu);

    const r = root.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    const x = Math.max(4, Math.min(e.clientX - r.left, r.width - mw - 4));
    const y = Math.max(4, Math.min(e.clientY - r.top, r.height - mh - 4));
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    menu.querySelector('.ctx-item')?.focus({ preventScroll: true });
  }

  const onMenuClick = (e) => {
    const item = e.target.closest('.vjs-player-ctx [data-act]');
    if (!item) return;
    const act = item.dataset.act;
    e.stopPropagation();
    close();
    if (act === 'toggle') player.paused() ? player.play()?.catch(() => {}) : player.pause();
    else if (act === 'loop') {
      const input = document.getElementById('ps-loop');
      input.checked = !input.checked;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    else if (act === 'url') copy(link(false));
    else if (act === 'url-time') copy(link(true));
    else if (act === 'pip') root.querySelector('video')?.requestPictureInPicture?.().catch(() => {});
    else if (act === 'settings') openSettings?.();
  };

  const onDocDown = (e) => { if (menu && !menu.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape' && menu) { close(); e.preventDefault(); } };

  root.addEventListener('contextmenu', open);
  root.addEventListener('click', onMenuClick);
  document.addEventListener('mousedown', onDocDown);
  document.addEventListener('keydown', onKey);
  window.addEventListener('blur', close);
  window.addEventListener('hashchange', close);
  player.on('dispose', () => {
    close();
    document.removeEventListener('mousedown', onDocDown);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('blur', close);
    window.removeEventListener('hashchange', close);
  });
}
