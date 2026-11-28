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

export const VIDEO_CODECS = { auto: 'Auto', h264: 'H.264', vp9: 'VP9', av1: 'AV1' };
export const AUDIO_CODECS = { auto: 'Auto', opus: 'Opus', aac: 'AAC' };

const RESOLUTIONS = [144, 240, 360, 480, 720, 1080, 1440, 2160];

export function videoCodec(mime = '') {
  const m = String(mime).toLowerCase();
  if (/avc1|h264/.test(m)) return 'h264';
  if (/vp0?9/.test(m)) return 'vp9';
  if (/av01|av1/.test(m)) return 'av1';
  return '';
}

export function audioCodec(mime = '') {
  const m = String(mime).toLowerCase();
  if (/opus/.test(m)) return 'opus';
  if (/mp4a|aac/.test(m)) return 'aac';
  return '';
}

function playable(mime) {
  try {
    if (window.MediaSource?.isTypeSupported) return MediaSource.isTypeSupported(mime);
  } catch {}
  return true;
}

export function buildQualityMap(streams, pref, needUrl = false) {
  if (!pref || pref === 'auto') return null;
  const order = [pref, ...['h264', 'vp9', 'av1'].filter(c => c !== pref)];
  const buckets = {};
  for (const st of streams || []) {
    if (needUrl && !st.url) continue;
    const codec = videoCodec(st.mimeType);
    if (!codec || !st.height || !playable(st.mimeType)) continue;
    const res = RESOLUTIONS.reduce((p, c) => (Math.abs(c - st.height) < Math.abs(p - st.height) ? c : p));
    const slot = (buckets[res] ||= {});
    if (!slot[codec] || (st.bitrate || 0) > (slot[codec].bitrate || 0)) slot[codec] = st;
  }
  const map = {};
  for (const [res, slot] of Object.entries(buckets)) {
    const codec = order.find(c => slot[c]);
    if (codec) map[res] = slot[codec];
  }
  return Object.keys(map).length ? map : null;
}

export function codecTag(stream) {
  const c = videoCodec(stream?.mimeType);
  return c && c !== 'h264' ? ` ${VIDEO_CODECS[c]}` : '';
}

export function parseTimeParam(v) {
  if (!v) return 0;
  const s = String(v).trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (m && (m[1] || m[2] || m[3])) return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
  const parts = s.split(':').map(Number);
  if (parts.length > 1 && parts.every(Number.isFinite)) return parts.reduce((a, b) => a * 60 + b, 0);
  return 0;
}
