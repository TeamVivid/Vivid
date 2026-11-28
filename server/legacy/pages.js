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


import { Router } from 'express';
import {
  esc, q, isVideoId, layout, errorPage, videoRow, channelRow, playlistRow, listTable, videoThumb,
  formatDescription, putToken, getToken, readPrefs, prefsCookie, parseCookies,
} from './html.js';
import { shouldUseLite } from './ua.js';
import { playerHtml, pickPlayer } from './player.js';
import mediaRouter from './media.js';
import {
  esc, q, isVideoId, layout, errorPage, videoRow, channelRow, playlistRow, listTable, videoThumb,
  formatDescription, putToken, getToken, readPrefs, prefsCookie, parseCookies, baseUrl,
} from './html.js';

const router = Router();

function ctxOf(req) {
  const cookies = parseCookies(req.headers.cookie);
  const decision = shouldUseLite({ ua: req.headers['user-agent'], query: req.query, cookies });
  const rq = req.query.ruffle;
  const ruffle = rq !== undefined ? String(rq) === '1' : cookies.vivid_ruffle === '1';
  return { use: decision.use || ruffle, ruffle, ua: decision.info, prefs: readPrefs(cookies), cookies };
}
const send = (res, html) => {
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.send(html);
};
const guard = (fn) => async (req, res, next) => {
  const ctx = ctxOf(req);
  if (!ctx.use) return next();
  try { await fn(req, res, ctx); } catch (e) { res.status(500); send(res, errorPage(e.message || 'Unknown error', ctx)); }
};
const more = (href) => `<p class="more"><a href="${href}">More &raquo;</a></p>`;

router.use((req, res, next) => {
  if (req.query.ruffle !== undefined && req.method === 'GET') {
    res.append('Set-Cookie', `vivid_ruffle=${req.query.ruffle === '1' ? '1' : '0'}; Path=/; Max-Age=31536000`);
  }
  if (req.query.lite !== undefined && (req.path === '/' || req.method === 'GET')) {
    const v = req.query.lite === '1' ? '1' : '0';
    res.append('Set-Cookie', `vivid_lite=${v}; Path=/; Max-Age=31536000`);
    if (v === '0' && req.path === '/') return res.redirect(302, '/');
  }
  next();
});

router.get('/', guard(async (req, res, ctx) => {
  const t = await req.extractor.getTrending();
  const rows = (t.videos || []).map((v) => videoRow(v, ctx.prefs)).join('');
  send(res, layout({ title: 'Vivid lite', ...ctx, body: `<h1>Trending</h1>${listTable(rows) || '<p>Nothing to show right now.</p>'}` }));
}));

router.get('/results', guard(async (req, res, ctx) => {
  const query = String(req.query.search_query || req.query.q || '').slice(0, 200);
  if (!query) return res.redirect(302, '/');
  const cont = getToken(req.query.page);
  const r = cont ? await req.extractor.searchContinuation(cont, false, false) : await req.extractor.search(query, {});
  if (r.error && !(r.results || []).length) throw new Error(r.error);
  const rows = (r.results || []).map((it) => {
    if (it.type === 'channel') return channelRow(it, ctx.prefs);
    if (it.type === 'playlist') return playlistRow(it, ctx.prefs);
    if (it.type === 'shorts' && it.items) return it.items.map((v) => videoRow(v, ctx.prefs)).join('');
    return videoRow(it, ctx.prefs);
  }).join('');
  const next = putToken(r.continuationToken);
  send(res, layout({
    title: query + ' - Vivid', ...ctx, query,
    body: `<h1>Results for &quot;${esc(query)}&quot;</h1>${listTable(rows) || '<p>No results.</p>'}${next ? more('/results?search_query=' + q(query) + '&amp;page=' + next) : ''}`,
  }));
}));

router.get('/watch', guard(async (req, res, ctx) => {
  const id = String(req.query.v || '');
  if (!isVideoId(id)) throw new Error('Invalid video id');
  const list = req.query.list ? String(req.query.list) : null;
  const d = await req.extractor.getVideoDetail(id, list);
  if (!d || d.error) throw new Error((d && d.error) || 'Could not load video');
  const mode = pickPlayer(ctx.ua, ctx.prefs, ctx.ruffle);
  const base = baseUrl(req);
  const player = playerHtml({ mode, id, base, poster: base + videoThumb(id) });
  const a = d.author || {};
  const stats = [d.views, d.publishDate, d.likes && d.likes !== '0' ? d.likes + ' likes' : ''].filter(Boolean).map(esc).join(' &middot; ');
  const related = (d.suggestions || []).filter((s) => s && (s.videoId || s.id)).slice(0, 25).map((s) => videoRow(s, ctx.prefs)).join('');
  const pl = d.playlist && d.playlist.videos
    ? `<h2>${esc(d.playlist.title || 'Playlist')}</h2>${listTable(d.playlist.videos.slice(0, 50).map((v) => videoRow({ ...v, listId: list }, ctx.prefs)).join(''))}` : '';
  send(res, layout({
    title: (d.title || 'Video') + ' - Vivid', ...ctx,
    body: `<h1 class="wt">${esc(d.title)}</h1>
<div class="player">${player}</div>
<p class="meta">${stats}</p>
${a.name ? `<p class="by">${a.id ? `<a href="/channel/${q(a.id)}">${esc(a.name)}</a>` : esc(a.name)}${a.subscribers ? ' &middot; ' + esc(a.subscribers) : ''}</p>` : ''}
<div class="desc">${formatDescription(d.description)}</div>
${pl}<h2>Related</h2>${listTable(related) || '<p>None.</p>'}`,
  }));
}));

router.get('/channel/:id', guard(async (req, res, ctx) => {
  const cont = getToken(req.query.page);
  let ch = null;
  let items;
  let token;
  if (cont) {
    const m = await req.extractor.loadMoreChannelItems(cont);
    items = m.items || []; token = m.continuationToken;
  } else {
    ch = await req.extractor.getChannel(req.params.id);
    if (ch.error && !ch.name) throw new Error(ch.error);
    items = ch.videos || []; token = ch.videosContinuationToken;
  }
  const rows = items.map((v) => videoRow(v, ctx.prefs)).join('');
  const next = putToken(token);
  const head = ch ? `<h1>${esc(ch.name)}</h1><p class="meta">${[ch.handle, ch.subscriberCount].filter(Boolean).map(esc).join(' &middot; ')}</p>${ch.description ? `<div class="desc">${formatDescription(ch.description)}</div>` : ''}<h2>Videos</h2>` : '<h1>Channel</h1>';
  send(res, layout({
    title: (ch ? ch.name : 'Channel') + ' - Vivid', ...ctx,
    body: `${head}${listTable(rows) || '<p>No videos.</p>'}${next ? more('/channel/' + q(req.params.id) + '?page=' + next) : ''}`,
  }));
}));

router.get('/playlist', guard(async (req, res, ctx) => {
  const id = String(req.query.list || '');
  if (!/^[\w-]{10,64}$/.test(id)) throw new Error('Invalid playlist id');
  const p = await req.extractor.getPlaylist(id);
  if (p.error && !(p.videos || []).length) throw new Error(p.error);
  const rows = (p.videos || []).map((v) => videoRow({ ...v, listId: id }, ctx.prefs)).join('');
  send(res, layout({
    title: (p.title || 'Playlist') + ' - Vivid', ...ctx,
    body: `<h1>${esc(p.title || 'Playlist')}</h1><p class="meta">${[p.authorName, p.videoCount ? p.videoCount + ' videos' : '', p.viewCount].filter(Boolean).map(esc).join(' &middot; ')}</p>${listTable(rows) || '<p>Empty playlist.</p>'}`,
  }));
}));

router.get('/settings', guard(async (req, res, ctx) => {
  if (req.query.save) {
    const p = { ...ctx.prefs };
    if (req.query.theme === 'dark' || req.query.theme === 'light') p.theme = req.query.theme;
    p.thumbs = req.query.thumbs === '1' ? '1' : '0';
    if (['auto', 'video', 'flash'].includes(req.query.player)) p.player = req.query.player;
    res.append('Set-Cookie', `vivid_lite_prefs=${encodeURIComponent(prefsCookie(p))}; Path=/; Max-Age=31536000`);
    return res.redirect(302, '/settings?saved=1');
  }
  const p = ctx.prefs;
  const sel = (a, b) => (a === b ? ' checked="checked"' : '');
  send(res, layout({
    title: 'Settings - Vivid', ...ctx,
    body: `<h1>Settings</h1>${req.query.saved ? '<p class="ok">Saved.</p>' : ''}
<form action="/settings" method="get"><input type="hidden" name="save" value="1">
<table cellspacing="0" cellpadding="6" border="0">
<tr><td>Theme</td><td><input type="radio" name="theme" value="dark"${sel(p.theme, 'dark')}> Dark <input type="radio" name="theme" value="light"${sel(p.theme, 'light')}> Light</td></tr>
<tr><td>Thumbnails</td><td><input type="checkbox" name="thumbs" value="1"${sel(p.thumbs, '1')}> Show thumbnails</td></tr>
<tr><td>Player</td><td><input type="radio" name="player" value="auto"${sel(p.player, 'auto')}> Automatic <input type="radio" name="player" value="video"${sel(p.player, 'video')}> Video tag first <input type="radio" name="player" value="flash"${sel(p.player, 'flash')}> Flash first</td></tr>
<tr><td></td><td><input type="submit" value="Save" class="btn"></td></tr>
</table></form>
<p>Detected: ${esc(ctx.ua.family || 'unknown')} ${ctx.ua.version || ''} (${esc(ctx.ua.reason || 'modern browser')}), player: ${esc(pickPlayer(ctx.ua, ctx.prefs, ctx.ruffle))}</p>
<p>Ruffle (Flash emulator): ${ctx.ruffle ? 'on - <a href="/settings?ruffle=0">turn off</a>' : 'off - <a href="/settings?ruffle=1">turn on</a>'}</p>
<p><a href="/?lite=0">Use the full site</a></p>`,
  }));
}));

router.use('/legacy', mediaRouter);
export default router;
