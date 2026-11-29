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

import { createHash } from 'crypto';
import { version } from '../version.js';

export const esc = (s) => String(s == null ? '' : s)
.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const q = (s) => encodeURIComponent(String(s == null ? '' : s));
export function baseUrl(req) {
  const raw = String(req.headers.host || '').trim();
  const m = raw.match(/^(\[[^\]]+\]|[^:]*)(?::(\d+))?$/);
  const host = (m && m[1]) || 'localhost';
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const isLocal = /^(localhost|127(\.\d+){3}|\[::1\])$/i.test(host);
  let port = (m && m[2]) || (isLocal ? String(Number(process.env.PORT) || 3067) : '');
  if ((proto === 'http' && port === '80') || (proto === 'https' && port === '443')) port = '';
  return proto + '://' + host + (port ? ':' + port : '');
}
export const isVideoId = (id) => /^[\w-]{11}$/.test(String(id || ''));

export function proxyImg(url) {
  if (!url) return '';
  if (url.indexOf('//') === 0) url = 'https:' + url;
    return '/api/v1/proxy/image?url=' + q(url);
}
export const videoThumb = (id) => proxyImg('https://i.ytimg.com/vi/' + id + '/mqdefault.jpg');

export function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).replace(/^\s+|\s+$/g, '');
    if (!k) return;
    const raw = part.slice(i + 1).replace(/^\s+|\s+$/g, '');
    try { out[k] = decodeURIComponent(raw); } catch (e) { out[k] = raw; }
  });
  return out;
}
export function readPrefs(cookies) {
  const prefs = { theme: 'dark', thumbs: '1', player: 'auto', comments: '1', avatars: '1', js: '0' };
  String((cookies && cookies.vivid_lite_prefs) || '').split('&').forEach((pair) => {
    const kv = pair.split('=');
    if (kv[0] === 'theme' && (kv[1] === 'dark' || kv[1] === 'light')) prefs.theme = kv[1];
    if (kv[0] === 'thumbs' && (kv[1] === '0' || kv[1] === '1')) prefs.thumbs = kv[1];
    if (kv[0] === 'player' && (kv[1] === 'auto' || kv[1] === 'video' || kv[1] === 'flash')) prefs.player = kv[1];
    if (kv[0] === 'comments' && (kv[1] === '0' || kv[1] === '1')) prefs.comments = kv[1];
    if (kv[0] === 'avatars' && (kv[1] === '0' || kv[1] === '1')) prefs.avatars = kv[1];
    if (kv[0] === 'js' && (kv[1] === '0' || kv[1] === '1')) prefs.js = kv[1];
  });
    return prefs;
}
export const prefsCookie = (p) => `theme=${p.theme}&thumbs=${p.thumbs}&player=${p.player}&comments=${p.comments}&avatars=${p.avatars}&js=${p.js}`;

const tokens = new Map();
export function putToken(token) {
  if (!token) return '';
  const id = createHash('sha1').update(token).digest('hex').slice(0, 16);
  tokens.set(id, { token, exp: Date.now() + 30 * 60 * 1000 });
  if (tokens.size > 800) {
    const now = Date.now();
    for (const [k, v] of tokens) if (v.exp < now) tokens.delete(k);
    if (tokens.size > 800) tokens.delete(tokens.keys().next().value);
  }
  return id;
}
export function getToken(id) {
  const hit = tokens.get(String(id || ''));
  return hit && hit.exp > Date.now() ? hit.token : '';
}

export const RUFFLE_SRC = 'https://unpkg.com/@ruffle-rs/ruffle';

export function layout({ title, body, prefs, query = '', ua, ruffle = false, frag = false }) {
  if (frag) return body;
  const info = ua && ua.reason ? esc(ua.reason) : '';
  return `<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01 Transitional//EN" "http://www.w3.org/TR/html4/loose.dtd">
  <html lang="en">
  <head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
  <meta name="viewport" content="width=device-width">
  <title>${esc(title)}</title>
  <link rel="stylesheet" type="text/css" href="/legacy/lite.css">
  <link rel="shortcut icon" href="/favicon.png">
  ${ruffle ? `<script type="text/javascript" src="${RUFFLE_SRC}"></script>\n` : ''}</head>
  <body class="${prefs.theme === 'light' ? 'light' : 'dark'}">
  <table class="top" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
  <td class="logo"><a href="/">Vivid</a> <span class="lite">lite</span></td>
  <td class="search"><form action="/results" method="get"><input type="text" name="search_query" value="${esc(query)}" size="28" class="box"> <input type="submit" value="Search" class="btn"></form></td>
  <td class="nav"><a href="/">Home</a> | <a href="/settings">Settings</a></td>
  </tr></table>
  <div class="page">
  ${body}
  </div>
  <div class="foot">Vivid ${esc(version)} lite${info ? ' - ' + info : ''} ${ruffle ? ' | Ruffle on (<a href="/?ruffle=0">off</a>)' : ''} | <a href="/?lite=0">Full site</a> | <a href="https://github.com/TeamVivid/Vivid">Source</a></div>
  ${prefs.js === '1' ? '<script type="text/javascript" src="/legacy/lite.js"></script>\n  ' : ''}</body>
  </html>
  `;
}
export function errorPage(message, ctx) {
  return layout({ title: 'Error - Vivid', prefs: ctx.prefs, ua: ctx.ua,
    body: `<h1>Something went wrong</h1><p class="err">${esc(message)}</p><p><a href="/">Back to the home page</a></p>` });
}

const dot = ' &middot; ';
const thumbCell = (href, src, w, h, prefs) => prefs.thumbs === '1' && src
? `<td class="th" width="${w + 4}" valign="top"><a href="${href}"><img src="${src}" width="${w}" height="${h}" alt="" border="0"></a></td>` : '';

export function videoRow(v, prefs) {
  if (!v) return '';
  const id = v.videoId || v.id;
  if (!isVideoId(id)) return '';
  const author = v.author || v.authorName || '';
  const meta = [];
  if (author) meta.push(v.authorId ? `<a href="/channel/${q(v.authorId)}">${esc(author)}</a>` : esc(author));
  [v.views, v.publishDate, v.duration].forEach((x) => { if (x) meta.push(esc(x)); });
  const href = '/watch?v=' + q(id) + (v.listId ? '&amp;list=' + q(v.listId) : '');
  return `<tr>${thumbCell(href, videoThumb(id), 120, 68, prefs)}<td class="tx" valign="top"><a class="vt" href="${href}">${esc(v.title || id)}</a><br><span class="meta">${meta.join(dot)}</span></td></tr>`;
}
export function channelRow(c, prefs) {
  const id = c && (c.id || c.channelId);
  if (!id) return '';
  const href = '/channel/' + q(id);
  const meta = [c.subscribers || c.subscriberCount, c.videoCount].filter(Boolean).map(esc).join(dot);
  return `<tr>${thumbCell(href, proxyImg(c.iconUrl || c.thumbnailUrl), 68, 68, prefs)}<td class="tx" valign="top"><a class="vt" href="${href}">${esc(c.name || c.title || id)}</a><br><span class="meta">Channel${meta ? dot + meta : ''}</span></td></tr>`;
}
export function playlistId(pl) {
  if (!pl) return '';
  if (pl.id || pl.playlistId) return pl.id || pl.playlistId;
  const m = /[?&]list=([\w-]+)/.exec(pl.url || '');
  return m ? m[1] : '';
}
export function playlistRow(pl, prefs) {
  const id = playlistId(pl);
  if (!id) return '';
  const href = '/playlist?list=' + q(id);
  const meta = [pl.author || pl.authorName, pl.videoCount ? pl.videoCount + ' videos' : ''].filter(Boolean).map(esc).join(dot);
  return `<tr>${thumbCell(href, proxyImg(pl.thumbnailUrl), 120, 68, prefs)}<td class="tx" valign="top"><a class="vt" href="${href}">${esc(pl.title || 'Playlist')}</a><br><span class="meta">Playlist${meta ? dot + meta : ''}</span></td></tr>`;
}
export const listTable = (rows) => rows ? `<!--vl:a--><table class="list" width="100%" cellspacing="0" cellpadding="4" border="0">${rows}</table><!--/vl:a-->` : '';
export function formatDescription(text) {
  return esc(String(text || '').slice(0, 5000))
  .replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" rel="nofollow">${u}</a>`)
  .replace(/\r?\n/g, '<br>\n');
}

export function avatarImg(url, size, prefs) {
  if (!prefs || prefs.avatars !== '1' || !url) return '';
  return `<img class="avi" src="${proxyImg(url)}" width="${size}" height="${size}" alt="" border="0">`;
}
export function withAvatar(url, size, prefs, inner) {
  const img = avatarImg(url, size, prefs);
  if (!img) return inner;
  return `<table class="chan" cellspacing="0" cellpadding="0" border="0"><tr><td class="av" width="${size + 10}" valign="middle">${img}</td><td valign="middle">${inner}</td></tr></table>`;
}

export function commentRow(c, prefs, { vid, from = '', reply = false } = {}) {
  if (!c) return '';
  const size = reply ? 24 : 32;
  const img = avatarImg(c.authorIconUrl, size, prefs);
  const av = img ? `<td class="av" width="${size + 10}" valign="top">${img}</td>` : '';
  const name = c.authorName || 'Unknown';
  const who = c.authorId ? `<a href="/channel/${q(c.authorId)}">${esc(name)}</a>` : esc(name);
  const badges = [
    c.authorIsChannelOwner ? '<span class="badge">Creator</span>' : '',
    c.isPinned ? '<span class="badge">Pinned</span>' : '',
    c.creatorHeart ? '<span class="badge">&hearts; by creator</span>' : '',
  ].filter(Boolean).join(' ');
  const meta = [c.publishDate, c.upvotes ? c.upvotes + ' likes' : ''].filter(Boolean).map(esc).join(dot);
  let rl = '';
  if (!reply && c.repliesContinuationToken && vid) {
    const n = Number(c.replyCount) || 0;
    const label = n ? `${n} ${n === 1 ? 'reply' : 'replies'}` : 'Replies';
    rl = `<br><a class="rl js-rep" href="/comments?v=${q(vid)}&amp;replies=${putToken(c.repliesContinuationToken)}${from ? '&amp;from=' + from : ''}">${label} &raquo;</a>`;
  }
  return `<table class="cm${reply ? ' rp' : ''}" width="100%" cellspacing="0" cellpadding="4" border="0"><tr>${av}<td class="tx" valign="top"><b>${who}</b> ${badges}${badges ? ' ' : ''}<span class="meta">${meta}</span><br><div class="ct">${formatDescription(String(c.content || '').slice(0, 1500))}</div>${rl}</td></tr></table>`;
}
