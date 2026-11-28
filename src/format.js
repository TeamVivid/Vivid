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


const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function compact(n) {
  const units = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [size, suffix] of units) {
    if (n >= size) {
      const v = n / size;
      const out = v < 10 ? Math.floor(v * 10) / 10 : Math.floor(v);
      return `${out}${suffix}`;
    }
  }
  return String(n);
}

export function formatViews(text) {
  if (text === null || text === undefined) return '';
  const str = String(text).trim();
  const m = str.match(/^(\d[\d.,\u00a0\u202f ]*)(\s.*)?$/);
  if (!m) return str;
  const digits = m[1].replace(/\D/g, '');
  if (!digits) return str;
  const n = parseInt(digits, 10);
  if (!Number.isFinite(n) || n < 1000) return str;
  return `${compact(n)}${m[2] || ''}`;
}

function ago(date, now = new Date()) {
  const days = Math.floor((now - date) / 86400000);
  if (days < 0) return null;
  const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (days < 1) return 'today';
  if (days < 7) return plural(days, 'day');
  if (days < 30) return plural(Math.floor(days / 7), 'week');
  if (days < 365) return plural(Math.floor(days / 30.44), 'month');
  return plural(Math.floor(days / 365.25), 'year');
}

export function formatPublished(text) {
  if (text === null || text === undefined) return '';
  const str = String(text).trim();
  const m = str.match(/^(Premiered|Streamed live on|Streamed|Started streaming on)?\s*([A-Za-z]{3,9})\.? (\d{1,2}), (\d{4})$/);
  if (!m) return str;
  const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
  if (month < 0) return str;
  const rel = ago(new Date(+m[4], month, +m[3]));
  if (!rel) return str;
  const prefix = m[1] ? (m[1] === 'Premiered' ? 'Premiered ' : 'Streamed ') : '';
  return `${prefix}${rel}`;
}
