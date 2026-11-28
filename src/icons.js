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


const svg = (size, attrs, inner, cls = '') =>
  `<svg class="icon${cls ? ' ' + cls : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" ${attrs} aria-hidden="true" focusable="false">${inner}</svg>`;

const SOLID = 'fill="currentColor"';
const LINE = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

const GEAR = 'M10.32 5.93 L10.63 3.81 L13.37 3.81 L13.68 5.93 L15.10 6.52 L16.82 5.24 L18.76 7.18 L17.48 8.90 L18.07 10.32 L20.19 10.63 L20.19 13.37 L18.07 13.68 L17.48 15.10 L18.76 16.82 L16.82 18.76 L15.10 17.48 L13.68 18.07 L13.37 20.19 L10.63 20.19 L10.32 18.07 L8.90 17.48 L7.18 18.76 L5.24 16.82 L6.52 15.10 L5.93 13.68 L3.81 13.37 L3.81 10.63 L5.93 10.32 L6.52 8.90 L5.24 7.18 L7.18 5.24 L8.90 6.52Z M15.6 12 a3.6 3.6 0 1 0 -7.2 0 a3.6 3.6 0 1 0 7.2 0Z';

const solid = {
  home: '<path d="M17.56 21H6.44a2.5 2.5 0 01-2.5-2.5V10.9a2.5 2.5 0 01.93-1.95l5.56-4.45a2.5 2.5 0 013.14 0l5.56 4.45a2.5 2.5 0 01.93 1.95v7.6a2.5 2.5 0 01-2.5 2.5z"/>',
  moon: '<path d="M12 3a9 9 0 109 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 01-4.4 2.26 5.403 5.403 0 01-3.14-9.8c-.44-.06-.9-.1-1.36-.1z"/>',
  playlists: '<rect x="3.5" y="5" width="13" height="2.6" rx="1.3"/><rect x="3.5" y="10.7" width="13" height="2.6" rx="1.3"/><rect x="3.5" y="16.4" width="7" height="2.6" rx="1.3"/><path d="M15.2 15.6v4.8l4.4-2.4z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  account: '<circle cx="12" cy="8" r="4.2"/><path d="M4.5 19.5c0-3.3 3.4-5.5 7.5-5.5s7.5 2.2 7.5 5.5v.3a1.2 1.2 0 01-1.2 1.2H5.7a1.2 1.2 0 01-1.2-1.2z"/>',
  settings: `<path fill-rule="evenodd" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="${GEAR}"/>`,
  play: '<path d="M8 5.6v12.8a1 1 0 001.53.85l10.2-6.4a1 1 0 000-1.7L9.53 4.75A1 1 0 008 5.6z"/>',
  more: '<circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/>',
  pin: '<path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>',
  heart: '<path fill="#f00" d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/>',
};

const line = {
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"/>',
  download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  headphones: '<path d="M3 18v-6a9 9 0 0118 0v6"/><path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z"/>',
  thumbUp: '<path d="M14 9V5a3 3 0 00-3-3l-4 9v11h11.28a2 2 0 002-1.7l1.38-9a2 2 0 00-2-2.3H14z"/><path d="M7 22H4a2 2 0 01-2-2v-7a2 2 0 012-2h3"/>',
  thumbDown: '<path d="M10 15v4a3 3 0 003 3l4-9V2H5.72a2 2 0 00-2 1.7l-1.38 9a2 2 0 002 2.3H10z"/><path d="M17 2h2.67A2.31 2.31 0 0122 4v7a2.31 2.31 0 01-2.33 2H17"/>',
  comment: '<path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>',
  shuffle: '<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/>',
  sync: '<path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0118.8-4.3M22 12.5a10 10 0 01-18.8 4.3"/>',
  logout: '<path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  close: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  chevronRight: '<polyline points="9 6 15 12 9 18"/>',
  chevronLeft: '<polyline points="15 6 9 12 15 18"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  speed: '<path d="M12 14l4-4"/><path d="M3.34 19a10 10 0 1117.32 0"/>',
  audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  repeat: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 01-4 4H3"/>',
  autoplay: '<circle cx="12" cy="12" r="9"/><polygon points="10 8.5 16 12 10 15.5"/>',
  palette: '<path d="M12 2.69l5.66 5.66a8 8 0 11-11.31 0z"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  link: '<path d="M10 13a5 5 0 007.07 0l3-3a5 5 0 00-7.07-7.07l-1.5 1.5"/><path d="M14 11a5 5 0 00-7.07 0l-3 3a5 5 0 007.07 7.07l1.5-1.5"/>',
  clockLink: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
  pip: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><rect x="12" y="11" width="7" height="5" rx="1.2" fill="currentColor" stroke="none"/>',
  pause: '<line x1="8" y1="5" x2="8" y2="19"/><line x1="16" y1="5" x2="16" y2="19"/>',
  codec: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  theatre: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/>',
};

export function icon(name, size = 18, opts = {}) {
  if (solid[name]) return svg(size, SOLID, solid[name], opts.cls);
  if (line[name]) {
    const attrs = opts.stroke ? LINE.replace('stroke-width="2"', `stroke-width="${opts.stroke}"`) : LINE;
    return svg(size, attrs, line[name], opts.cls);
  }
  return '';
}
