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
import { escapeHtml } from './router.js';

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

const ROWS = [
  { id: 'ps-autoplay', label: 'Autoplay', icon: 'autoplay' },
  { id: 'ps-loop', label: 'Loop', icon: 'repeat', toggle: true },
  { id: 'speed', label: 'Playback speed', icon: 'speed', speed: true },
  { id: 'ps-quality', label: 'Quality', icon: 'sliders' },
  { id: 'ps-audio', label: 'Audio track', icon: 'audio' },
  { id: 'ps-audio-quality', label: 'Audio quality', icon: 'audio' },
  { id: 'codecs', label: 'Codecs', icon: 'codec', group: ['ps-vcodec', 'ps-acodec'] },
];

const LEAVES = {
  'ps-vcodec': { label: 'Video', icon: 'codec', parent: 'codecs' },
  'ps-acodec': { label: 'Audio', icon: 'audio', parent: 'codecs' },
};

const rowDef = (id) => ROWS.find(r => r.id === id) || { id, ...LEAVES[id] };

export function setupPlayerSettingsMenu({ menu, button, player }) {
  const panel = menu.querySelector('#ps-panel');
  let view = 'main';

  const native = (id) => menu.querySelector(`#${id}`);
  const isVisible = (id) => {
    const el = native(id);
    const section = el?.closest('.vjs-settings-section');
    return !!el && !!section && section.style.display !== 'none';
  };
  const rowVisible = (r) => r.speed || (r.group ? r.group.some(isVisible) : isVisible(r.id));
  const speedLabel = (v) => (v === 1 ? 'Normal' : String(v));

  function animate(direction) {
    panel.classList.remove('slide-left', 'slide-right');
    if (direction) {
      void panel.offsetWidth;
      panel.classList.add(direction === 'forward' ? 'slide-left' : 'slide-right');
    }
  }

  const selectedText = (id) => {
    const el = native(id);
    return el?.options[el.selectedIndex]?.text || '';
  };
  const valueOf = (row) => {
    if (row.speed) return speedLabel(player.playbackRate());
    if (row.group) return row.group.filter(isVisible).map(selectedText).join(' · ');
    return selectedText(row.id);
  };
  const isDisabled = (row) => !row.speed && !row.group && !!native(row.id)?.disabled;

  function rowHtml(row) {
    if (row.toggle) {
      const on = native(row.id).checked;
      return `<button type="button" class="ps-row" role="menuitemcheckbox" aria-checked="${on}" data-row="${row.id}">
        ${icon(row.icon, 20)}<span class="ps-label">${row.label}</span><span class="ps-switch${on ? ' on' : ''}"></span>
      </button>`;
    }
    return `<button type="button" class="ps-row${isDisabled(row) ? ' disabled' : ''}" role="menuitem" aria-haspopup="true" data-row="${row.id}">
      ${icon(row.icon, 20)}<span class="ps-label">${row.label}</span><span class="ps-value">${escapeHtml(valueOf(row))}</span>${icon('chevronRight', 18)}
    </button>`;
  }

  const listRows = () => (view === 'codecs'
    ? rowDef('codecs').group.filter(isVisible).map(rowDef)
    : ROWS.filter(rowVisible));

  function refreshValues() {
    if ((view !== 'main' && view !== 'codecs') || menu.classList.contains('hidden')) return;
    const rows = listRows();
    const buttons = [...panel.querySelectorAll('.ps-row')];
    if (buttons.length !== rows.length || rows.some((r, i) => r.id !== buttons[i].dataset.row)) {
      return view === 'main' ? renderMain() : renderGroup('codecs');
    }
    rows.forEach((row, i) => {
      const btn = buttons[i];
      if (row.toggle) {
        const on = native(row.id).checked;
        btn.setAttribute('aria-checked', String(on));
        btn.querySelector('.ps-switch')?.classList.toggle('on', on);
      } else {
        const v = btn.querySelector('.ps-value');
        const text = valueOf(row);
        if (v && v.textContent !== text) v.textContent = text;
        btn.classList.toggle('disabled', isDisabled(row));
      }
    });
  }
  const refreshSoon = () => { refreshValues(); setTimeout(refreshValues, 0); setTimeout(refreshValues, 250); };

  function renderMain(direction) {
    view = 'main';
    panel.innerHTML = ROWS.filter(rowVisible).map(rowHtml).join('');
    animate(direction);
  }

  function renderGroup(id, direction) {
    view = id;
    const row = rowDef(id);
    panel.innerHTML = `
      <div class="ps-head"><button type="button" class="ps-back" data-back>${icon('chevronLeft', 18)}<span>${row.label}</span></button></div>
      ${row.group.filter(isVisible).map(c => rowHtml(rowDef(c))).join('')}`;
    animate(direction);
  }

  function renderSub(id, direction) {
    view = id;
    const row = rowDef(id);
    let options;
    if (row.speed) {
      const cur = player.playbackRate();
      options = SPEEDS.map(v => ({ value: String(v), text: speedLabel(v), selected: v === cur }));
    } else {
      const el = native(id);
      options = [...el.options].map(o => ({ value: o.value, text: o.text, selected: o.selected }));
    }
    const title = row.parent ? `${rowDef(row.parent).label} · ${row.label}` : row.label;
    panel.innerHTML = `
      <div class="ps-head"><button type="button" class="ps-back" data-back>${icon('chevronLeft', 18)}<span>${title}</span></button></div>
      <div class="ps-list" role="menu">
        ${options.map(o => `<button type="button" class="ps-opt${o.selected ? ' selected' : ''}" role="menuitemradio" aria-checked="${o.selected}" data-value="${escapeHtml(o.value)}">
          <span class="ps-check">${o.selected ? icon('check', 18, { stroke: 2.5 }) : ''}</span><span>${escapeHtml(o.text)}</span>
        </button>`).join('')}
      </div>`;
    animate(direction);
    panel.querySelector('.ps-opt.selected')?.scrollIntoView({ block: 'nearest' });
  }

  const goBack = () => {
    const parent = LEAVES[view]?.parent;
    return parent ? renderGroup(parent, 'back') : renderMain('back');
  };

  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-back]')) return goBack();

    const rowBtn = e.target.closest('.ps-row');
    if (rowBtn) {
      const row = rowDef(rowBtn.dataset.row);
      if (row.toggle) {
        const input = native(row.id);
        input.checked = !input.checked;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        renderMain();
        return refreshSoon();
      }
      return row.group ? renderGroup(row.id, 'forward') : renderSub(row.id, 'forward');
    }

    const opt = e.target.closest('.ps-opt');
    if (opt) {
      if (view === 'speed') {
        player.playbackRate(parseFloat(opt.dataset.value));
      } else {
        const el = native(view);
        el.value = opt.dataset.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      goBack();
      refreshSoon();
    }
  });
  menu.addEventListener('change', refreshSoon);
  player.on('ratechange', refreshSoon);
  const poll = setInterval(refreshValues, 400);

  const open = () => { renderMain(); menu.classList.remove('hidden'); };
  const close = () => menu.classList.add('hidden');

  let lastTouch = 0;
  const toggle = () => (menu.classList.contains('hidden') ? open() : close());
  button.addEventListener('touchend', (e) => {
    lastTouch = Date.now();
    e.preventDefault();
    e.stopPropagation();
    toggle();
  }, { passive: false });
  button.addEventListener('click', () => { if (Date.now() - lastTouch > 700) toggle(); });

  const onDocClick = (e) => {
    if (menu.classList.contains('hidden')) return;
    const path = e.composedPath();
    if (!path.includes(menu) && !path.includes(button)) close();
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && !menu.classList.contains('hidden')) { close(); e.preventDefault(); }
  };
  document.addEventListener('click', onDocClick);
  const onDocTouch = (e) => { if (Date.now() - lastTouch > 700) onDocClick(e); };
  document.addEventListener('touchend', onDocTouch, true);
  document.addEventListener('keydown', onKey);
  player.on('dispose', () => {
    clearInterval(poll);
    document.removeEventListener('click', onDocClick);
    document.removeEventListener('touchend', onDocTouch, true);
    document.removeEventListener('keydown', onKey);
  });

  return { open, close, toggle: () => (menu.classList.contains('hidden') ? open() : close()) };
}
