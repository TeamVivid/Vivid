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
import { VIDEO_CODECS, AUDIO_CODECS } from './codecs.js';
import { canInstall, isInstalled, isIos, promptInstall } from './mobile.js';

export const THEMES = [
  { id: 'dark', name: 'Dark (Default)', bg: '#0f0f0f', surface: '#1a1a1a', accent: '#7c4dff' },
  { id: 'oled', name: 'OLED Pure Black', bg: '#000000', surface: '#141414', accent: '#8b5cf6' },
  { id: 'dracula', name: 'Dracula', bg: '#282a36', surface: '#44475a', accent: '#bd93f9' },
  { id: 'nord', name: 'Nord', bg: '#2e3440', surface: '#434c5e', accent: '#88c0d0' },
  { id: 'catppuccin', name: 'Catppuccin Mocha', bg: '#1e1e2e', surface: '#313244', accent: '#cba6f7' },
  { id: 'cyberpunk', name: 'Cyberpunk', bg: '#0b0e14', surface: '#1b2234', accent: '#ff007f' },
  { id: 'light', name: 'Light', bg: '#f9f9f9', surface: '#ffffff', accent: '#7c4dff' },
];

export const AUTOPLAY_MODES = {
  always: 'Always',
  playlists: 'Playlists only',
  off: 'Off',
};

export const AUDIO_QUALITIES = {
  high: 'Highest',
  medium: 'Medium',
  low: 'Lowest',
};

export function pickAudioByQuality(list, quality = 'high') {
  const sorted = [...list].sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  const idx = quality === 'low' ? sorted.length - 1 : quality === 'medium' ? Math.floor((sorted.length - 1) / 2) : 0;
  return sorted[idx] || null;
}

export const SPONSOR_CATEGORIES = {
  sponsor: { name: 'Sponsor', defaultBehavior: 'skip_show', color: '#00d400' },
  intro: { name: 'Intermission / Intro', defaultBehavior: 'skip_show', color: '#00d8d8' },
  outro: { name: 'Outro / Endcards', defaultBehavior: 'skip_show', color: '#5c6bc0' },
  interaction: { name: 'Interaction Reminder', defaultBehavior: 'show_only', color: '#ec407a' },
  selfpromo: { name: 'Self-promotion', defaultBehavior: 'skip_show', color: '#ffd54f' },
  music_offtopic: { name: 'Non-music Section', defaultBehavior: 'show_only', color: '#ff9800' },
  preview: { name: 'Preview / Recap', defaultBehavior: 'show_only', color: '#29b6f6' },
  filler: { name: 'Filler Tangent / Jokes', defaultBehavior: 'show_only', color: '#7300ff' },
  poi_highlight: { name: 'Highlight / Point of Interest', defaultBehavior: 'show_only', color: '#ff1493' },
};

export const DEFAULT_SETTINGS = {
  theme: 'dark',
  layoutStyle: 'grid',
  uiScale: 'normal',
  defaultQuality: 'auto',
  autoplayMode: 'always',
  autoplayCountdown: 0,
  defaultAudioQuality: 'high',
  loopVideo: false,
  playbackSpeed: 1,
  preferredVideoCodec: 'auto',
  preferredAudioCodec: 'auto',
  trySabr: true,
  disablePopularHome: false,
  showShortsInResults: false,
  sponsorBlockEnabled: true,
  sponsorCategories: {
    sponsor: 'skip_show',
    intro: 'skip_show',
    outro: 'skip_show',
    interaction: 'show_only',
    selfpromo: 'skip_show',
    music_offtopic: 'show_only',
    preview: 'show_only',
    filler: 'show_only',
    poi_highlight: 'show_only',
  }
};

const SETTINGS_KEY = 'vivid_settings';

export function getSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const hasCustomLayout = parsed.customLayout === true || localStorage.getItem('vivid_custom_layout') === 'true';
    const layoutStyle = hasCustomLayout && (parsed.layoutStyle === 'list' || parsed.layoutStyle === 'grid')
      ? parsed.layoutStyle
      : 'grid';
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      layoutStyle,
      autoplayMode: parsed.autoplayMode || (parsed.autoplay === false ? 'off' : 'always'),
      sponsorCategories: {
        ...DEFAULT_SETTINGS.sponsorCategories,
        ...(parsed.sponsorCategories || {})
      }
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    if (settings.customLayout) {
      localStorage.setItem('vivid_custom_layout', 'true');
    }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    localStorage.setItem('vivid-theme', settings.theme);
  } catch {}
  applySettings(settings);
  window.dispatchEvent(new CustomEvent('vivid-settings-changed', { detail: settings }));
}

export function applySettings(settings = getSettings()) {
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme);
  root.setAttribute('data-scale', settings.uiScale);
  root.setAttribute('data-layout', settings.layoutStyle);
}

const PANES = [
  { id: 'appearance', label: 'Appearance', icon: 'palette' },
  { id: 'playback', label: 'Playback', icon: 'autoplay' },
  { id: 'sponsorblock', label: 'SponsorBlock', icon: 'shield' },
];

const seg = (key, options, value, extra = '') => `
  <div class="segmented" role="radiogroup" data-key="${key}" ${extra}>
    ${options.map(([v, label]) => `<button type="button" role="radio" aria-checked="${String(v) === String(value)}" class="${String(v) === String(value) ? 'active' : ''}" data-value="${v}">${label}</button>`).join('')}
  </div>`;

const toggle = (key, checked) => `
  <label class="setting-switch">
    <input type="checkbox" data-key="${key}" ${checked ? 'checked' : ''}>
    <span class="setting-slider"></span>
  </label>`;

const row = (label, desc, control) => `
  <div class="setting-item">
    <div class="setting-info">
      <div class="setting-label">${label}</div>
      ${desc ? `<div class="setting-desc">${desc}</div>` : ''}
    </div>
    ${control}
  </div>`;

const installRow = () => {
  if (isInstalled()) return row('Install app', 'Vivid is installed on this device', '<span class="setting-desc">Installed</span>');
  if (canInstall()) return row('Install app', 'Add Vivid to your home screen or desktop', '<button type="button" class="search-chip" id="pwa-install-btn">Install</button>');
  if (isIos()) return row('Install app', 'Tap Share, then "Add to Home Screen"', '');
  return row('Install app', 'Not available in this browser right now', '<button type="button" class="search-chip" id="pwa-install-btn" disabled>Install</button>');
};

const SB_ACTIONS = [['skip_show', 'Skip'], ['show_only', 'Show'], ['disabled', 'Off']];


export function openSettingsModal() {
  document.getElementById('settings-modal')?.remove();

  let cur = getSettings();
  const page = document.createElement('div');
  page.id = 'settings-modal';
  page.className = 'settings-page';
  page.setAttribute('role', 'dialog');
  page.setAttribute('aria-modal', 'true');
  page.setAttribute('aria-label', 'Settings');

  const themeCard = (t) => `
    <button type="button" class="theme-card${cur.theme === t.id ? ' active' : ''}" data-theme-id="${t.id}" aria-pressed="${cur.theme === t.id}">
      <span class="theme-preview" style="background:${t.bg}">
        <span class="tp-surface" style="background:${t.surface}"></span>
        <span class="tp-dot" style="background:${t.accent}"></span>
      </span>
      <span class="theme-name">${t.name}</span>
    </button>`;

  const sbCard = ([key, c]) => `
    <div class="sb-card" style="--cat-color:${c.color}">
      <div class="sb-name">${c.name}</div>
      ${seg('cat', SB_ACTIONS, cur.sponsorCategories[key] || c.defaultBehavior, `data-cat="${key}"`)}
    </div>`;

  page.innerHTML = `
    <div class="settings-top">
      <h2 class="settings-heading">Settings</h2>
      <button type="button" class="modal-close-btn" id="settings-close" aria-label="Close settings">${icon('close', 20, { stroke: 2.5 })}</button>
    </div>
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="Settings sections">
        ${PANES.map((p, i) => `<button type="button" class="settings-nav-btn${i === 0 ? ' active' : ''}" data-pane="${p.id}">${icon(p.icon, 18)}<span>${p.label}</span></button>`).join('')}
      </nav>
      <div class="settings-content">

        <section class="settings-pane active" id="pane-appearance">
          <h3 class="settings-group-title">Theme</h3>
          <div class="theme-grid" id="theme-grid">${THEMES.map(themeCard).join('')}</div>

          <h3 class="settings-group-title">Layout</h3>
          <div class="settings-group">
            ${row('Video layout', 'Show videos as a grid of cards or as a list', seg('layoutStyle', [['grid', 'Grid'], ['list', 'List']], cur.layoutStyle))}
            ${row('Interface size', 'Scales text, cards and thumbnails', seg('uiScale', [['normal', 'Standard'], ['large', 'Large'], ['xlarge', 'Extra large']], cur.uiScale))}
          </div>

          <h3 class="settings-group-title">Content</h3>
          <div class="settings-group">
            ${row('Hide popular on home', 'Do not show trending videos on the home page', toggle('disablePopularHome', cur.disablePopularHome))}
            ${row('Shorts in search', 'Show the Shorts shelf and filter on the results page', toggle('showShortsInResults', cur.showShortsInResults))}
          </div>

          <h3 class="settings-group-title">App</h3>
          <div class="settings-group" id="pwa-install-group">${installRow()}</div>
        </section>

        <section class="settings-pane" id="pane-playback">
          <h3 class="settings-group-title">Quality</h3>
          <div class="settings-group">
            ${row('Video quality', 'Preferred stream resolution', seg('defaultQuality', [['auto', 'Auto'], ['1080', '1080p'], ['720', '720p'], ['480', '480p'], ['360', '360p']], cur.defaultQuality))}
            ${row('Audio quality', 'Used for audio only mode and downloads', seg('defaultAudioQuality', Object.entries(AUDIO_QUALITIES), cur.defaultAudioQuality))}
            ${row('SABR streaming', 'Decode adaptive SABR streams in the browser when available', toggle('trySabr', cur.trySabr))}
          </div>

          <h3 class="settings-group-title">Codecs</h3>
          <div class="settings-group">
            ${row('Video codec', 'Preferred when a resolution offers it, otherwise falls back automatically', seg('preferredVideoCodec', Object.entries(VIDEO_CODECS), cur.preferredVideoCodec))}
            ${row('Audio codec', 'Opus is usually higher quality, AAC is more compatible', seg('preferredAudioCodec', Object.entries(AUDIO_CODECS), cur.preferredAudioCodec))}
          </div>

          <h3 class="settings-group-title">Autoplay</h3>
          <div class="settings-group">
            ${row('Play next video', 'When to continue after a video ends', seg('autoplayMode', Object.entries(AUTOPLAY_MODES), cur.autoplayMode))}
            ${row('Countdown', 'Wait before the next video starts', seg('autoplayCountdown', [[0, 'Off'], [3, '3s'], [5, '5s'], [10, '10s'], [15, '15s']], cur.autoplayCountdown, 'data-number="1"'))}
          </div>
        </section>

        <section class="settings-pane" id="pane-sponsorblock">
          <div class="settings-group">
            ${row('Enable SponsorBlock', 'Mark sponsored parts on the timeline and skip them', toggle('sponsorBlockEnabled', cur.sponsorBlockEnabled))}
          </div>
          <div id="sb-body" class="${cur.sponsorBlockEnabled ? '' : 'sb-disabled'}">
            <div class="sb-tools">
              <span>Set all to</span>
              <button type="button" class="search-chip" data-preset="skip_show">Skip</button>
              <button type="button" class="search-chip" data-preset="show_only">Show</button>
              <button type="button" class="search-chip" data-preset="disabled">Off</button>
            </div>
            <p class="sb-legend"><b>Skip</b> jumps over the segment and marks it · <b>Show</b> only marks it on the timeline · <b>Off</b> ignores it</p>
            <div class="sb-grid">${Object.entries(SPONSOR_CATEGORIES).map(sbCard).join('')}</div>
          </div>
        </section>

      </div>
    </div>
  `;

  document.body.appendChild(page);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const refreshInstall = () => {
    const g = page.querySelector('#pwa-install-group');
    if (g) g.innerHTML = installRow();
  };
  window.addEventListener('vivid-install-changed', refreshInstall);

  const close = () => {
    window.removeEventListener('vivid-install-changed', refreshInstall);
    page.remove();
    document.body.style.overflow = prevOverflow;
  };
  page._dismiss = close;
  page.querySelector('#settings-close').addEventListener('click', close);

  const update = (patch) => {
    cur = { ...cur, ...patch, customLayout: true };
    saveSettings(cur);
  };

  const setActive = (group, value) => {
    group.querySelectorAll('button').forEach(b => {
      const on = b.dataset.value === String(value);
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
  };

  page.addEventListener('click', (e) => {
    if (e.target.closest('#pwa-install-btn')) {
      promptInstall();
      return;
    }
    const nav = e.target.closest('.settings-nav-btn');
    if (nav) {
      page.querySelectorAll('.settings-nav-btn').forEach(b => b.classList.toggle('active', b === nav));
      page.querySelectorAll('.settings-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${nav.dataset.pane}`));
      page.querySelector('.settings-content').scrollTop = 0;
      return;
    }

    const themeBtn = e.target.closest('.theme-card');
    if (themeBtn) {
      update({ theme: themeBtn.dataset.themeId });
      page.querySelectorAll('.theme-card').forEach(b => {
        b.classList.toggle('active', b === themeBtn);
        b.setAttribute('aria-pressed', String(b === themeBtn));
      });
      return;
    }

    const preset = e.target.closest('[data-preset]');
    if (preset) {
      const sponsorCategories = {};
      Object.keys(SPONSOR_CATEGORIES).forEach(k => { sponsorCategories[k] = preset.dataset.preset; });
      update({ sponsorCategories });
      page.querySelectorAll('.segmented[data-cat]').forEach(g => setActive(g, preset.dataset.preset));
      return;
    }

    const optBtn = e.target.closest('.segmented button');
    if (optBtn) {
      const group = optBtn.parentElement;
      const raw = optBtn.dataset.value;
      setActive(group, raw);
      if (group.dataset.cat) {
        update({ sponsorCategories: { ...cur.sponsorCategories, [group.dataset.cat]: raw } });
      } else {
        update({ [group.dataset.key]: group.dataset.number ? parseInt(raw, 10) : raw });
      }
    }
  });

  page.addEventListener('change', (e) => {
    const input = e.target.closest('input[type="checkbox"][data-key]');
    if (!input) return;
    update({ [input.dataset.key]: input.checked });
    if (input.dataset.key === 'sponsorBlockEnabled') {
      page.querySelector('#sb-body').classList.toggle('sb-disabled', !input.checked);
    }
  });
}
