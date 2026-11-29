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


import { esc, q } from './html.js';

const swfObject = (swf, vars, w, h, inner, inUrl = false) => {
  const fv = esc(vars);
  const url = inUrl ? esc(swf + '?' + vars) : swf;
  return `<object classid="clsid:d27cdb6e-ae6d-11cf-96b8-444553540000" width="${w}" height="${h}">
  <param name="movie" value="${url}">
  <param name="flashvars" value="${fv}">
  <param name="allowFullScreen" value="true">
  <param name="allowScriptAccess" value="never">
  <param name="quality" value="high">
  <param name="bgcolor" value="#0E0818">
  <!--[if !IE]> <-->
  <object type="application/x-shockwave-flash" data="${url}" width="${w}" height="${h}">
  <param name="flashvars" value="${fv}">
  <param name="allowFullScreen" value="true">
  <param name="bgcolor" value="#0E0818">
  <!--> <![endif]-->
  ${inner}
  <!--[if !IE]> <-->
  </object>
  <!--> <![endif]-->
  </object>`;
};

const videoTag = (src, poster, w, h, inner) =>
`<video src="${src}" poster="${poster}" width="${w}" height="${h}" controls="controls" preload="none">${inner}</video>`;

export function playerHtml({ mode, id, base, poster, title = '' }) {
  const mp4 = '/legacy/media/' + q(id) + '.mp4';
  const nm = title ? '?n=' + q(String(title).slice(0, 100)) : '';
  const extra = process.env.VIVID_WMV === '0' ? '' : ` | <a href="/legacy/wmv/${q(id)}.wmv${nm}">Download WMV (WMV2, live)</a> | <a href="/legacy/avi/${q(id)}.avi${nm}">Download AVI (WMV2)</a>`;
  const link = `<p class="nop">No player available in this browser. <a href="${mp4}">Download the video (MP4)</a>${extra}</p>`;
  const dl = `<p class="dl"><a href="${mp4}">Download MP4</a>${extra}</p>`;

  if (mode === 'wii') {
    const flv = base + '/legacy/wii/' + q(id) + '.flv';
    const vars = 'flv_name=' + q(flv) + '&wii_flv_name=' + q(flv) + '&filename=' + q(flv) + '&auto_play=1';
    return swfObject('/legacy/swf/wiiplayer.swf', vars, 384, 256, link) + '\n<p class="dl">Wii mode: 140p, encoded while you watch.</p>';
  }
  if (mode === 'link') return link;

  const flv = base + '/legacy/flv/' + q(id) + '.flv';
  const vars = 'videopath=' + q(flv) + '&autoplay=0&poster=' + q(poster);
  const flash = (inner) => swfObject('/legacy/swf/purpleplayer.swf', vars, 480, 300, inner, true);
  if (mode === 'flash') return flash(videoTag(mp4, poster, 480, 270, link)) + dl;
  return videoTag(mp4, poster, 480, 270, flash(link)) + dl;
}

export function pickPlayer(info, prefs, ruffle) {
  if (info.wii) return 'wii';
  if (ruffle) return 'flash';
  if (info.player === 'link') return 'link';
  if (prefs.player === 'flash' || prefs.player === 'video') return prefs.player;
  return info.player === 'flash' ? 'flash' : 'video';
}
