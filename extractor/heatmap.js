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


function findKey(node, key, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 40) return null;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findKey(n, key, depth + 1); if (r) return r; }
    return null;
  }
  if (key in node) return node[key];
  for (const k of Object.keys(node)) { const r = findKey(node[k], key, depth + 1); if (r) return r; }
  return null;
}

export function parseHeatmap(...sources) {
  for (const src of sources) {
    const renderer = findKey(src, 'heatmapRenderer');
    const raw = renderer?.heatMarkers;
    if (!Array.isArray(raw) || raw.length < 3) continue;

    const items = raw.map(m => m.heatMarkerRenderer).filter(Boolean).map(m => ({
      start: Number(m.timeRangeStartMillis) || 0,
      end: (Number(m.timeRangeStartMillis) || 0) + (Number(m.markerDurationMillis) || 0),
      raw: Number(m.heatMarkerIntensityScoreNormalized) || 0,
    }));
    if (!items.length) continue;

    let min = Infinity, max = -Infinity;
    for (const i of items) { if (i.raw < min) min = i.raw; if (i.raw > max) max = i.raw; }
    const span = max - min || 1;
    const markers = items.map(i => ({ start: i.start, end: i.end, value: (i.raw - min) / span }));

    const peaks = (renderer.heatMarkersDecorations || [])
      .map(d => d.timedMarkerDecorationRenderer)
      .filter(Boolean)
      .map(d => ({
        start: Number(d.visibleTimeRangeStartMillis) || 0,
        end: Number(d.visibleTimeRangeEndMillis) || 0,
        at: Number(d.decorationTimeMillis) || 0,
        label: (d.label?.runs || []).map(r => r.text).join('') || '',
      }));

    return { markers, peaks, durationMs: items[items.length - 1].end };
  }
  return null;
}

export default { parseHeatmap };
