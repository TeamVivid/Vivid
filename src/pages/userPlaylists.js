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


import { getPlaylists, createPlaylist, deletePlaylist, importYoutubePlaylist } from '../playlistManager.js';
import { proxyImageUrl, getPlaylist } from '../api.js';
import { escapeHtml } from '../router.js';
import { icon } from '../icons.js';
import { promptDialog, confirmDialog, alertDialog } from '../dialog.js';

export function renderUserPlaylists(app) {
  document.title = 'My Playlists - Vivid';
  const playlists = getPlaylists();

  app.innerHTML = `
    <div class="page-header">
      <h1 class="page-title">My Playlists</h1>
      <div class="page-actions">
        <button id="import-yt-btn" class="modal-btn-secondary">
          ${icon('download', 16)}
          <span>Import YouTube Playlist</span>
        </button>
        <button id="create-pl-btn" class="modal-btn-primary">
          ${icon('plus', 16, { stroke: 2.5 })}
          <span>New Playlist</span>
        </button>
      </div>
    </div>

    <div class="video-grid" id="user-playlists-grid">
      ${playlists.map(p => renderPlaylistCard(p)).join('')}
      ${playlists.length === 0 ? `
        <div class="empty-state">
          ${icon('playlists', 48)}
          <p>No playlists yet. Create one or save videos from any watch page!</p>
        </div>
      ` : ''}
    </div>
  `;

  app.querySelector('#import-yt-btn').addEventListener('click', async () => {
    const input = await promptDialog({
      title: 'Import YouTube playlist',
      label: 'Playlist URL or ID',
      placeholder: 'https://www.youtube.com/playlist?list=PL...',
      confirmText: 'Import',
    });
    if (!input) return;
    let listId = input;
    const match = listId.match(/[?&]list=([a-zA-Z0-9_-]+)/);
    if (match) listId = match[1];

    const btn = app.querySelector('#import-yt-btn');
    btn.disabled = true;
    btn.innerHTML = `${icon('download', 16)}<span>Importing...</span>`;

    try {
      const data = await getPlaylist(listId);
      if (data.error) throw new Error(data.error);
      const newId = importYoutubePlaylist(data.title || 'Imported Playlist', data.videos || []);
      renderUserPlaylists(app);
      window.location.hash = `#/playlist?list=${newId}`;
    } catch (e) {
      await alertDialog({ title: 'Import failed', message: e.message });
      renderUserPlaylists(app);
    }
  });

  app.querySelector('#create-pl-btn').addEventListener('click', async () => {
    const name = await promptDialog({
      title: 'New playlist',
      label: 'Name',
      placeholder: 'My playlist',
      confirmText: 'Create',
    });
    if (name) {
      createPlaylist(name);
      renderUserPlaylists(app);
    }
  });

  app.querySelectorAll('.delete-pl-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.id;
      const pl = playlists.find(p => p.id === id);
      const ok = await confirmDialog({
        title: 'Delete playlist',
        message: `"${pl?.name || 'This playlist'}" will be deleted. This can't be undone.`,
        confirmText: 'Delete',
        danger: true,
      });
      if (ok) {
        deletePlaylist(id);
        renderUserPlaylists(app);
      }
    });
  });
}

function renderPlaylistCard(p) {
  const firstVideo = p.videos?.[0];
  const thumb = firstVideo?.thumbnailUrl || '';
  const count = p.videos?.length || 0;
  return `
    <div class="video-card">
      <a href="#/playlist?list=${p.id}" class="video-card-link">
        <div class="video-card-thumb">
          ${thumb
            ? `<img src="${proxyImageUrl(thumb)}" alt="" loading="lazy">`
            : `<div class="thumb-placeholder">${icon('playlists', 32)}</div>`}
          <span class="video-card-duration video-card-badge">
            ${icon('play', 10)}${count} ${count === 1 ? 'video' : 'videos'}
          </span>
        </div>
        <div class="video-card-info">
          <div class="video-card-title">${escapeHtml(p.name)}</div>
          <div class="video-card-meta">Local Playlist</div>
        </div>
      </a>
      <button type="button" class="video-menu-btn delete-pl-btn" data-id="${p.id}" title="Delete playlist" aria-label="Delete playlist">
        ${icon('trash', 16)}
      </button>
    </div>
  `;
}
