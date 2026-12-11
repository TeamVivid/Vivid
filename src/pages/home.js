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

import { getTrending, getChannel, getChannelContinuation, proxyImageUrl } from '../api.js';
import { createSubsFeed } from '../subsFeed.js';
import { escapeHtml } from '../router.js';
import { getSettings } from '../settings.js';
import { videoMenuButton } from '../videoMenu.js';
import { formatViews, formatPublished } from '../format.js';

export async function renderHome(app) {
  const subsIds = JSON.parse(localStorage.getItem('vivid_subs') || '[]');
  const showSubs = subsIds.length > 0 && localStorage.getItem('vivid_subs_toggle') === 'true';
  document.title = showSubs ? 'Subscriptions - Vivid' : 'Trending - Vivid';
  const settings = getSettings();
  const isListLayout = settings.layoutStyle === 'list';
  const subsBtn = `<button id="toggle-subs" class="search-chip${showSubs ? ' active' : ''}" ${subsIds.length === 0 ? 'disabled' : ''}>${showSubs ? 'Show Trending' : 'Show Subscriptions'}</button>`;
  const toggleSubs = () => {
    localStorage.setItem('vivid_subs_toggle', showSubs ? 'false' : 'true');
    renderHome(app);
  };

  if (settings.disablePopularHome && !showSubs) {
    document.title = 'Vivid';
    app.innerHTML = `
      <div class="page-header page-header-end">
        ${subsBtn}
      </div>
      <div id="home-grid"></div>
    `;

    document.getElementById('toggle-subs').addEventListener('click', toggleSubs);
    return;
  }

  app.innerHTML = `
    <div class="page-header">
      <h1 class="page-title">${showSubs ? 'Subscriptions' : 'Trending'}</h1>
      ${subsBtn}
    </div>
    <div class="${isListLayout ? 'video-list' : 'video-grid'}" id="home-grid">
      <div class="loading grid-span"><div class="spinner"></div></div>
    </div>
  `;

  document.getElementById('toggle-subs').addEventListener('click', toggleSubs);

  const grid = document.getElementById('home-grid');

  if (showSubs && subsIds.length > 0) {
    await renderSubsFeed(grid, subsIds, isListLayout);
  } else {
    try {
      const data = await getTrending();
      if (data.error) {
        grid.innerHTML = `<div class="error-msg">${escapeHtml(data.error)}</div>`;
        return;
      }
      const videos = data.videos || [];
      grid.innerHTML = videos.map(v => videoCard(v, isListLayout)).join('');
      if (videos.length === 0) grid.innerHTML = '<p class="empty-note grid-span">No trending videos found</p>';
    } catch (e) {
      grid.innerHTML = `<div class="error-msg">${escapeHtml(e.message)}</div>`;
    }
  }
}

async function renderSubsFeed(grid, subsIds, isListLayout) {
  const feed = createSubsFeed(subsIds, { getChannel, getMore: getChannelContinuation });
  const sentinel = document.createElement('div');
  sentinel.className = 'loading grid-span';
  sentinel.innerHTML = '<div class="spinner"></div>';
  let first = true;
  let busy = false;
  let observer = null;

  const loadPage = async () => {
    if (busy) return;
    busy = true;
    const videos = await feed.next(24);
    busy = false;
    if (!grid.isConnected) return observer?.disconnect();
    if (first) {
      grid.innerHTML = '';
      grid.appendChild(sentinel);
      first = false;
    }
    sentinel.insertAdjacentHTML('beforebegin', videos.map(v => videoCard(v, isListLayout)).join(''));
    if (!feed.hasMore() || !videos.length) {
      observer?.disconnect();
      sentinel.remove();
      if (!grid.children.length) {
        grid.innerHTML = feed.failedCount()
          ? '<div class="error-msg">Could not load subscriptions</div>'
          : '<p class="empty-note grid-span">No videos from subscriptions found</p>';
      }
      return;
    }
    observer?.unobserve(sentinel);
    observer?.observe(sentinel);
  };

  await loadPage();
  if (!sentinel.isConnected) return;
  observer = new IntersectionObserver((entries) => {
    if (!grid.isConnected) return observer.disconnect();
    if (entries.some(e => e.isIntersecting)) loadPage();
  }, { rootMargin: '600px' });
  observer.observe(sentinel);
}

export function verifiedBadge(verified) {
  return verified
    ? '<svg class="verified-badge" viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-label="Verified"><path d="M12 2a10 10 0 100 20 10 10 0 000-20zm-1.5 14.5l-4-4 1.4-1.4 2.6 2.6 5.6-5.6 1.4 1.4-7 7z"/></svg>'
    : '';
}

export function videoCard(v, isList = false) {
  if (!v) return '';
  const vid = v.videoId || v.id || '';
  const href = v.url || (vid ? `/watch?v=${vid}` : '#');
  let thumb = v.thumbnailUrl || (vid ? `https://i.ytimg.com/vi/${vid}/mqdefault.jpg` : '');
  if (thumb.includes('/default.jpg')) thumb = thumb.replace('/default.jpg', '/mqdefault.jpg');
  if (thumb.includes('/hqdefault.jpg')) thumb = thumb.replace('/hqdefault.jpg', '/mqdefault.jpg');

  const channelHref = v.authorId
    ? `#/channel/${encodeURIComponent(v.authorId)}`
    : (v.authorUrl ? `#${v.authorUrl.startsWith('/') ? v.authorUrl : '/' + v.authorUrl}` : '');

  const authorHtml = v.author
    ? (channelHref
        ? `<a href="${channelHref}" class="video-card-author" onclick="event.stopPropagation();">${escapeHtml(v.author)}${verifiedBadge(v.verified)}</a>`
        : `<span class="video-card-author">${escapeHtml(v.author)}${verifiedBadge(v.verified)}</span>`)
    : '';

  if (isList) {
    return `
      <div class="video-list-entry">
        <div class="video-list-item" onclick="if (!event.target.closest('a')) location.hash = '#${href}';">
          <a href="#${href}" class="video-list-thumb" tabindex="-1">
            <img src="${proxyImageUrl(thumb)}" alt="" loading="lazy">
            ${v.duration ? `<span class="video-card-duration">${escapeHtml(v.duration)}</span>` : ''}
          </a>
          <div class="video-list-info">
            <a href="#${href}" class="video-list-title">${escapeHtml(v.title || '')}</a>
            <div class="video-list-meta">
              ${authorHtml}
              <span class="video-card-stats">${[formatViews(v.views), formatPublished(v.publishDate)].filter(Boolean).map(escapeHtml).join(' • ')}</span>
            </div>
          </div>
        </div>
        ${videoMenuButton(v, thumb)}
      </div>
    `;
  }

  return `
    <div class="video-card">
      <div class="video-card-link" onclick="if (!event.target.closest('a')) location.hash = '#${href}';">
        <a href="#${href}" class="video-card-thumb" tabindex="-1">
          <img src="${proxyImageUrl(thumb)}" alt="" loading="lazy">
          ${v.duration ? `<span class="video-card-duration">${escapeHtml(v.duration)}</span>` : ''}
        </a>
        <div class="video-card-info">
          <a href="#${href}" class="video-card-title">${escapeHtml(v.title || '')}</a>
          <div class="video-card-meta">
            ${authorHtml}
            <span class="video-card-stats">${[formatViews(v.views), formatPublished(v.publishDate)].filter(Boolean).map(escapeHtml).join(' • ')}</span>
          </div>
        </div>
      </div>
      ${videoMenuButton(v, thumb)}
    </div>
  `;
}
