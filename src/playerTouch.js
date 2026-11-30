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

const SEEK_S = 10;
const IGNORE = '.vjs-control-bar, .vjs-settings-menu, .vjs-player-ctx, .autoplay-countdown, .vjs-menu, .wave-pin, button';

export function setupPlayerTouch({ player, onSwipeDown }) {
  const root = player.el();
  const wrapper = root.parentElement;

  function flash(side, text) {
    const f = document.createElement('div');
    f.className = `tap-seek ${side}`;
    f.textContent = text;
    root.appendChild(f);
    setTimeout(() => f.remove(), 600);
  }

  const PLAY = '<svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.6v12.8a1 1 0 001.53.85l10.2-6.4a1 1 0 000-1.7L9.53 4.75A1 1 0 008 5.6z"/></svg>';
  const PAUSE = '<svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1.4"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4"/></svg>';
  const center = document.createElement('button');
  center.type = 'button';
  center.className = 'vjs-center-toggle';
  const syncCenter = () => {
    const paused = player.paused() || player.ended();
    center.innerHTML = paused ? PLAY : PAUSE;
    center.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  };
  let hideTimer = null;
  const hideCenter = () => {
    clearTimeout(hideTimer);
    root.classList.remove('vjs-center-visible');
    player.userActive(false);
  };
  const showCenter = () => {
    root.classList.add('vjs-center-visible');
    player.userActive(true);
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideCenter, 3000);
  };
  const toggle = () => {
    if (player.paused() || player.ended()) player.play()?.catch(() => {});
    else player.pause();
    showCenter();
  };
  center.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
  const centerWrap = document.createElement('div');
  centerWrap.className = 'vjs-center-wrap';
  centerWrap.appendChild(center);
  root.appendChild(centerWrap);
  syncCenter();
  player.on(['play', 'pause', 'ended', 'loadstart'], syncCenter);
  let start = null;
  let last = { t: 0, side: '' };
  let pendingTap = null;
  root.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    start = e.touches.length === 1 && !e.target.closest(IGNORE) ? { x: t.clientX, y: t.clientY } : null;
  }, { capture: true, passive: true });
  root.addEventListener('touchend', (e) => {
    const st = start;
    start = null;
    if (!st || e.changedTouches.length !== 1 || e.target.closest(IGNORE)) return;
    const t = e.changedTouches[0];
    if (Math.abs(t.clientX - st.x) > 10 || Math.abs(t.clientY - st.y) > 10) return;
    e.preventDefault();
    e.stopPropagation();
    const r = root.getBoundingClientRect();
    const x = (t.clientX - r.left) / r.width;
    const side = x < 0.35 ? 'left' : x > 0.65 ? 'right' : 'mid';
    const now = Date.now();
    if (now - last.t < 320 && last.side === side) {
      clearTimeout(pendingTap);
      last = { t: 0, side: '' };
      if (side === 'mid') return;
      const dur = player.duration() || Infinity;
      const to = player.currentTime() + (side === 'left' ? -SEEK_S : SEEK_S);
      player.currentTime(Math.max(0, Math.min(dur, to)));
      flash(side, side === 'left' ? `« ${SEEK_S}s` : `${SEEK_S}s »`);
      return;
    }
    last = { t: now, side };
    clearTimeout(pendingTap);
    pendingTap = setTimeout(() => {
      if (root.classList.contains('vjs-center-visible')) hideCenter();
      else showCenter();
    }, 300);
  }, { capture: true });
  player.on('dispose', () => { clearTimeout(pendingTap); clearTimeout(hideTimer); });

  let sy = 0, sx = 0, dy = 0, drag = false;
  const reset = () => {
    if (!wrapper) return;
    wrapper.style.transition = 'transform 0.18s ease, opacity 0.18s ease';
    wrapper.style.transform = '';
    wrapper.style.opacity = '';
  };
  root.addEventListener('touchstart', (e) => {
    drag = e.touches.length === 1 && !player.isFullscreen() && !e.target.closest(IGNORE);
    if (drag) { sy = e.touches[0].clientY; sx = e.touches[0].clientX; dy = 0; if (wrapper) wrapper.style.transition = 'none'; }
  }, { passive: true });
  root.addEventListener('touchmove', (e) => {
    if (!drag) return;
    const t = e.touches[0];
    dy = t.clientY - sy;
    if (Math.abs(t.clientX - sx) > Math.abs(dy) || dy < 0) { dy = 0; return; }
    if (wrapper && dy > 8) {
      wrapper.style.transform = `translateY(${dy * 0.6}px)`;
      wrapper.style.opacity = String(Math.max(0.4, 1 - dy / 400));
    }
  }, { passive: true });
  root.addEventListener('touchend', () => {
    if (!drag) return;
    drag = false;
    const go = dy > 90;
    reset();
    if (go) onSwipeDown?.();
  });
  root.addEventListener('touchcancel', () => { drag = false; reset(); });

  const orient = screen.orientation;
  const onOrient = () => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const land = orient.type.startsWith('landscape');
    if (land && !player.isFullscreen() && !player.paused()) player.requestFullscreen?.();
    else if (!land && player.isFullscreen()) player.exitFullscreen?.();
  };
  orient?.addEventListener?.('change', onOrient);
  player.on('fullscreenchange', () => {
    if (player.isFullscreen()) orient?.lock?.('landscape').catch(() => {});
    else orient?.unlock?.();
  });
  player.on('dispose', () => orient?.removeEventListener?.('change', onOrient));
    }
