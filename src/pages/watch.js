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

import videojs from 'video.js';
import 'video.js/dist/video-js.css';
import { getVideo, getStreams, getFullVideo, getComments, getCommentReplies, getCaptions, proxyImageUrl, proxyStreamUrl, proxyHlsUrl, getSponsorBlockSegments, syncAccount } from '../api.js';
import { escapeHtml } from '../router.js';
import { verifiedBadge } from './home.js';
import { getSettings, saveSettings, SPONSOR_CATEGORIES, AUTOPLAY_MODES, AUDIO_QUALITIES, pickAudioByQuality } from '../settings.js';
import { getPlaylists, addVideoToPlaylist, removeVideoFromPlaylist, isVideoInPlaylist, createPlaylist, syncWithServer } from '../playlistManager.js';
import { getShuffleOrder, startShuffle, stopShuffle } from '../shuffle.js';
import { SabrMediaSourcePlayer } from '../sabrPlayer.js';
import { DashMediaSourcePlayer } from '../dashPlayer.js';
import { startLiveChat } from '../liveChat.js';
import { videoMenuButton } from '../videoMenu.js';
import { icon } from '../icons.js';
import { setupPlayerSettingsMenu } from '../playerSettingsMenu.js';
import { setupPlayerContextMenu } from '../playerContextMenu.js';
import { setupPlayerTouch } from '../playerTouch.js';
import { openMini, closeMini, miniActive, isPhone, browseHash } from '../miniPlayer.js';
import { formatViews, formatPublished } from '../format.js';
import { VIDEO_CODECS, AUDIO_CODECS, audioCodec, buildQualityMap, codecTag, parseTimeParam } from '../codecs.js';
import { downloadAdaptive, downloadSabr, fetchStreamBlob, muxBlobs, DOWNLOAD_FORMATS } from '../downloader.js';

let vjsPlayer = null;
window.vjsPlayer = null;
let audioTrackPlayer = null;
let audioSyncInterval = null;
let stopChat = null;
let sponsorSegments = [];
const THEATRE_KEY = 'vivid_theatre';
const CLIENT_ORDER = ['mweb', 'web', 'tv', 'tv_simply', 'visionos'];

function clientKey(name = '') {
  const n = name.toLowerCase();
  if (n === 'mweb') return 'mweb';
  if (n.includes('simply')) return 'tv_simply';
  if (n.includes('vision')) return 'visionos';
  if (n.includes('tv')) return 'tv';
  return 'web';
}

function nextClientHash({ videoId, listId, isEmbed, audioParam, current, time = 0 }) {
  const next = CLIENT_ORDER[CLIENT_ORDER.indexOf(current) + 1];
  if (!next) return null;
  console.warn(`[client] ${current} failed, trying ${next}`);
  return isEmbed
    ? `#/embed/${videoId}?forceclient=${next}`
    : `#/watch?v=${videoId}${listId ? '&list=' + listId : ''}&forceclient=${next}${audioParam}${time ? '&t=' + time : ''}`;
}

const MEDIA_ACTIONS = ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'nexttrack'];
const VOLUME_KEY = 'vivid_volume';
const savedVolume = (() => {
  try {
    return JSON.parse(localStorage.getItem(VOLUME_KEY)) || {};
  } catch {
    return {};
  }
})();
let userVolume = typeof savedVolume.volume === 'number' ? Math.min(Math.max(savedVolume.volume, 0), 1) : 1;
let userMuted = !!savedVolume.muted;

function stopPlayback() {
  closeMini(false);
  if (window.sabrPlayerInstance) {
    window.sabrPlayerInstance.destroy();
    window.sabrPlayerInstance = null;
  }
  if (audioSyncInterval) { clearInterval(audioSyncInterval); audioSyncInterval = null; }
  if (stopChat) { stopChat(); stopChat = null; }
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = null;
    for (const action of MEDIA_ACTIONS) navigator.mediaSession.setActionHandler(action, null);
  }
  if (vjsPlayer) { vjsPlayer.dispose(); vjsPlayer = window.vjsPlayer = null; }
  if (audioTrackPlayer) {
    audioTrackPlayer.pause();
    audioTrackPlayer.removeAttribute('src');
    audioTrackPlayer.load();
    audioTrackPlayer = null;
  }
}

window.seekVideo = function(seconds) {
  if (window.vjsPlayer) {
    window.vjsPlayer.currentTime(seconds);
    window.vjsPlayer.play().catch(() => {});
  }
  const vid = document.getElementById('vjs-video') || document.querySelector('.watch-player-wrapper');
  if (vid) {
    vid.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
};

const ICONS = {
  thumbUp: icon('thumbUp', 16),
  thumbDown: icon('thumbDown', 16),
  comment: icon('comment', 14),
  pin: icon('pin', 11),
  heart: icon('heart', 11),
  shuffle: icon('shuffle', 14),
  listPlay: icon('playlists', 14),
};

function linkifyText(text) {
  if (!text) return '';
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const withTimestamps = escaped.replace(/(\d+:)?(\d{1,2}):(\d{2})(?!\w)/g, (match) => {
    const parts = match.split(':').filter(Boolean);
    let totalSeconds = 0;
    if (parts.length === 2) {
      totalSeconds = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
    } else if (parts.length === 3) {
      totalSeconds = parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseInt(parts[2], 10);
    }
    return `<a href="javascript:void(0)" onclick="seekVideo(${totalSeconds})" class="timestamp-link" style="color:var(--accent);text-decoration:underline;cursor:pointer;">${match}</a>`;
  });
  const withUrls = withTimestamps.replace(/(https?:\/\/[^\s<>"']+)/g, (url) => {
    return `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);word-break:break-all;">${url}</a>`;
  });
  return withUrls.replace(/\n/g, '<br>');
}

function linkifyComment(text) {
  text = escapeHtml(text);
  text = text.replace(/(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/.*[?&]v=)([a-zA-Z0-9_-]{11})/g, (match, videoId) => {
    return `<a href="javascript:void(0)" onclick="if(vjsPlayer)vjsPlayer.pause();window.location.hash='#/watch?v=${videoId}'" style="color:var(--accent);word-break:break-all;">/watch?v=${videoId}</a>`;
  });

  text = text.replace(/(\d+:)?(\d{1,2}):(\d{2})(?!\w)/g, (match) => {
    const parts = match.split(':').filter(p => p);
    let totalSeconds = 0;
    if (parts.length === 2) {
      totalSeconds = parseInt(parts[0]) * 60 + parseInt(parts[1]);
    } else if (parts.length === 3) {
      totalSeconds = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseInt(parts[2]);
    }
    return `<a href="javascript:void(0)" onclick="seekVideo(${totalSeconds})" style="color:var(--accent);">${match}</a>`;
  });

  text = text.replace(/(https?:\/\/[^\s<>"']+)/g, (url) => {
    return `<a href="${url}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);word-break:break-all;">${url}</a>`;
  });

  text = text.replace(/\n/g, '<br>');
  return text;
}

export async function renderWatch(app, params) {
  const videoId = params.v;
  const listId = params.list || null;
  const timestamp = parseTimeParam(params.t ?? params.start);
  if (!videoId) {
    app.innerHTML = '<div class="error-msg">No video ID provided</div>';
    return;
  }

  const urlSearch = new URLSearchParams(window.location.search);
  const forceClient = (params.forceclient || params.forceClient || params.client || urlSearch.get('forceclient') || urlSearch.get('forceClient') || urlSearch.get('client') || '').toLowerCase();
  const clientParam = forceClient ? `&forceclient=${encodeURIComponent(forceClient)}` : '';

  stopPlayback();

  app.innerHTML = '<div class="loading"><div class="spinner"></div></div>';

  let detailObj = {};
  let streamsObj = {};
  let capsObj = null;

  const isEmbed = params.embed === '1';
  const isAudioOnly = params.audio === '1' || params.listen === '1';
  const audioParam = isAudioOnly ? '&audio=1' : '';

  const [fullRes, sponsorRes] = await Promise.allSettled([
    getFullVideo(videoId, { list: listId, includeSabr: getSettings().trySabr, client: forceClient || undefined }),
    getSettings().sponsorBlockEnabled ? getSponsorBlockSegments(videoId) : Promise.resolve([])
  ]);

  if (fullRes.status === 'fulfilled' && fullRes.value) {
    const fv = fullRes.value;
    detailObj = fv.video || fv;
    streamsObj = fv.streams || fv;
    capsObj = fv.captions || fv;
  } else {
    const [detail, streams, captionsData] = await Promise.allSettled([
      getVideo(videoId, listId),
      getStreams(videoId, getSettings().trySabr, forceClient || null),
      getCaptions(videoId),
    ]);
    detailObj = detail.status === 'fulfilled' ? detail.value : {};
    streamsObj = streams.status === 'fulfilled' ? streams.value : {};
    capsObj = captionsData.status === 'fulfilled' ? captionsData.value : null;
  }

  if (isAudioOnly && (!streamsObj.sabr?.available || !getSettings().trySabr) && (!streamsObj.audioStreams || !streamsObj.audioStreams.some(a => a.url))) {
    try {
      const directStreams = await getStreams(videoId, false, forceClient || null);
      if (directStreams && directStreams.audioStreams?.some(a => a.url)) {
        streamsObj = directStreams;
      }
    } catch {}
  }

  if (!app.isConnected) return;

  sponsorSegments = [];
  if (sponsorRes.status === 'fulfilled' && Array.isArray(sponsorRes.value)) {
    sponsorSegments = sponsorRes.value;
  }

  if (detailObj.error && !detailObj.title) {
    app.innerHTML = `<div class="error-msg">${escapeHtml(detailObj.error)}</div>`;
    return;
  }
  if (streamsObj.error) {
    const next = nextClientHash({ videoId, listId, isEmbed, audioParam, current: forceClient ? clientKey(forceClient) : 'web' });
    if (next) {
      location.hash = next;
      return;
    }
    app.innerHTML = `<div class="error-msg">Stream Error: ${escapeHtml(streamsObj.error)}</div>`;
    return;
  }
  if (streamsObj.isLivestream) {
    detailObj.isLivestream = true;
  }
  if (detailObj.title) {
    document.title = `${detailObj.title} - Vivid`;
  }

  const appSettings = getSettings();
  let audioQuality = appSettings.defaultAudioQuality;
  const qualities = [];

  const trackKey = (a) => `${a.audioTrackId || ''}|${a.displayName || ''}`;

  const audioPref = appSettings.preferredAudioCodec;
  const byAudioCodec = (list) => {
    if (!audioPref || audioPref === 'auto') return null;
    const matches = list.filter(a => audioCodec(a.mimeType) === audioPref);
    return matches.length ? matches : null;
  };

  const sabrAudioFor = (video, choice) => {
    const container = video?.mimeType.split(';')[0].split('/')[1];
    const sameContainer = video ? streamsObj.audioStreams.filter(a => a.mimeType.includes(`/${container}`)) : [];
    const pool = byAudioCodec(streamsObj.audioStreams) || (sameContainer.length ? sameContainer : streamsObj.audioStreams);
    const track = (choice && pool.find(a => trackKey(a) === trackKey(choice)))
      || pool.find(a => a.isDefault) || pool.find(a => a.isOriginal) || pool[0];
    return pickAudioByQuality(pool.filter(a => trackKey(a) === trackKey(track)), audioQuality) || track;
  };

  const isTvClient = streamsObj.usedClient === 'TVHTML5_SIMPLY' || streamsObj.sabr?.clientName === 'TVHTML5_SIMPLY' || streamsObj.usedClient === 'tv_simply' || forceClient === 'tv_simply' || forceClient === 'tvhtml5_simply';
  const currentClient = clientKey(forceClient || streamsObj.sabr?.clientName || streamsObj.usedClient);
  const tryNextClient = () => {
    const next = app.isConnected && nextClientHash({ videoId, listId, isEmbed, audioParam, current: currentClient, time: Math.floor(window.vjsPlayer?.currentTime?.() || 0) });
    if (next) location.hash = next;
    return !!next;
  };
  let corruptRebuilds = 0;
  const onPlayerFatal = (err, rebuild) => {
    if (err?.corrupt && corruptRebuilds < 3 && app.isConnected) {
      corruptRebuilds++;
      console.warn(`[Player] corrupt data, rebuilding stream (${corruptRebuilds}/3)`);
      setTimeout(() => { if (app.isConnected) rebuild(); }, 300 * corruptRebuilds);
      return true;
    }
    return tryNextClient();
  };
  const videoPref = appSettings.preferredVideoCodec;
  const sabrMap = buildQualityMap(streamsObj.videoStreams, videoPref) || streamsObj.qualityMap;
  const directMap = buildQualityMap(streamsObj.videoStreams, videoPref, true) || streamsObj.qualityMap;
  if (streamsObj.sabr?.available && appSettings.trySabr && !isTvClient) {
    if (sabrMap && Object.keys(sabrMap).length) {
      for (const [res, stream] of Object.entries(sabrMap).sort((a,b)=>b[0]-a[0])) {
        qualities.push({
          label: `${res}p${codecTag(stream)} (SABR)`,
          type: 'sabr',
          sabrInfo: { ...streamsObj.sabr, videoId },
          videoFmt: stream,
        });
      }
    } else if (streamsObj.bestVideo && streamsObj.bestAudio) {
      qualities.push({
        label: 'SABR (Adaptive)',
        type: 'sabr',
        sabrInfo: { ...streamsObj.sabr, videoId },
        videoFmt: streamsObj.bestVideo,
      });
    }
    qualities.push({
      label: 'Audio Only (SABR)',
      type: 'sabr',
      sabrInfo: { ...streamsObj.sabr, videoId },
      videoFmt: null,
    });
  }

  if (streamsObj.combinedStreams?.length) {
    qualities.push({
      label: '360p',
      url: streamsObj.combinedStreams[0].url,
      mimeType: streamsObj.combinedStreams[0].mimeType || 'video/mp4',
      type: 'combined',
    });
  }
  if (directMap) {
    for (const [res, stream] of Object.entries(directMap).sort((a,b)=>b[0]-a[0])) {
      const label = `${res}p${codecTag(stream)}`;
      if (stream.url && !qualities.some(q => q.label === label)) {
        qualities.push({ label, url: stream.url, mimeType: stream.mimeType, audioUrl: streamsObj.bestAudio?.url, type: 'adaptive' });
      }
    }
  }

  const probe = document.createElement('audio');
  const seenTracks = new Set();
  const audioOptions = (streamsObj.audioStreams || []).filter(a => {
    if (!a.url && !streamsObj.sabr?.available) return false;
    if (!probe.canPlayType(a.mimeType)) return false;
    const key = trackKey(a);
    if (seenTracks.has(key)) return false;
    seenTracks.add(key);
    return true;
  }).sort((a, b) => (b.isDefault ? 2 : b.isOriginal ? 1 : 0) - (a.isDefault ? 2 : a.isOriginal ? 1 : 0));
  let initialAudioIdx = audioOptions.findIndex(a => a.isDefault);
  if (initialAudioIdx === -1) initialAudioIdx = audioOptions.findIndex(a => a.isOriginal);
  if (initialAudioIdx === -1) initialAudioIdx = 0;

  const activeAudio = audioOptions[initialAudioIdx] || audioOptions[0];
  const directAudioFor = (track, quality) => {
    const all = (streamsObj.audioStreams || []).filter(a => a.url && probe.canPlayType(a.mimeType));
    const sameTrack = all.filter(a => !track || trackKey(a) === trackKey(track));
    const pool = sameTrack.length ? sameTrack : all;
    const mp4 = pool.filter(a => (a.mimeType || '').includes('mp4'));
    return pickAudioByQuality(byAudioCodec(pool) || (mp4.length ? mp4 : pool), quality);
  };
  const preferredAudio = directAudioFor(activeAudio, audioQuality) || activeAudio;

  if (isAudioOnly) {
    if (preferredAudio?.url) {
      qualities.unshift({
        label: 'Audio Only',
        url: preferredAudio.url,
        mimeType: preferredAudio.mimeType,
        type: 'audio_direct'
      });
    }
    if (streamsObj.sabr?.available && appSettings.trySabr && !isTvClient) {
      qualities.unshift({
        label: 'Audio Only (SABR)',
        type: 'sabr',
        sabrInfo: { ...streamsObj.sabr, videoId },
        videoFmt: null,
      });
    }
  }

  let initialQ = isAudioOnly
    ? (qualities.find(q => q.type === 'sabr' && !q.videoFmt) || qualities.find(q => q.type === 'audio_direct') || qualities[0])
    : qualities.find(q => q.label.startsWith('720p')) || qualities.find(q => q.label.startsWith('1080p')) || qualities.find(q => q.label.startsWith('360p')) || qualities[0];
  let currentActiveStream = initialQ;

  const playlist = detailObj.playlist || null;
  const playlistVideos = playlist?.videos || [];
  const idOf = (v) => v.videoId || v.id;

  let shuffleOrder = listId && playlist ? getShuffleOrder(listId) : null;
  if (shuffleOrder && !shuffleOrder.some(v => idOf(v) === videoId)) {
    shuffleOrder = startShuffle(listId, playlistVideos, videoId);
  }

  const getListView = () => {
    const inList = listId && playlistVideos.length > 0;
    const videos = inList
      ? (shuffleOrder || playlistVideos)
      : (detailObj.suggestions || []).filter(s => s.type === 'video');
    const idx = inList
      ? (shuffleOrder ? shuffleOrder.findIndex(v => idOf(v) === videoId) : (playlist?.selectedIndex ?? -1))
      : -1;
    const total = shuffleOrder ? shuffleOrder.length : (playlist?.totalVideos || playlistVideos.length);
    return {
      videos,
      idx,
      next: inList ? videos.slice(idx + 1) : videos,
      title: listId && playlist ? `${escapeHtml(playlist.title || 'Playlist')} · ${idx + 1}/${total}` : 'Up next',
    };
  };

  let { videos: sidebarVideos, idx: currentIdx, next: nextVideos, title: sidebarTitle } = getListView();

  const posterUrl = proxyImageUrl(`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`);

  app.innerHTML = `
    <div class="watch-layout">
      <div class="watch-primary">
        <div class="watch-player-wrapper${isAudioOnly ? ' audio-only-active' : ''}">
          <video id="vjs-video" class="video-js vjs-default-skin vjs-big-play-centered" controls preload="auto" width="100%" height="auto" poster="${posterUrl}"></video>
        </div>

        <div class="watch-info">
          <h1 class="watch-title">${escapeHtml(detailObj.title || '')}</h1>
          <div class="watch-meta">
            ${detailObj.views ? `<span>${escapeHtml(formatViews(detailObj.views))}</span>` : ''}
            ${detailObj.publishDate ? `<span>${escapeHtml(formatPublished(detailObj.publishDate))}</span>` : ''}
          </div>
          <div class="watch-likes">
            <div class="watch-rating">
              <span class="watch-stat">${ICONS.thumbUp}<span>${escapeHtml(String(detailObj.likes || '0'))}</span></span>
              <span class="watch-stat">${ICONS.thumbDown}<span>${escapeHtml(String(detailObj.dislikes || '0'))}</span></span>
            </div>
            <button type="button" id="share-btn" class="watch-action-btn">${icon('share', 16)}<span>Share</span></button>
            <button type="button" id="save-pl-btn" class="watch-action-btn">${icon('bookmark', 16)}<span>Save</span></button>
            <button type="button" id="download-btn" class="watch-action-btn" title="Download">${icon('download', 16)}<span>Download</span></button>
            <button type="button" id="listen-mode-toggle" class="watch-action-btn" title="${isAudioOnly ? 'Switch to Video Mode' : 'Switch to Audio Only'}">${icon('headphones', 16)}<span>${isAudioOnly ? 'Video' : 'Audio only'}</span></button>
          </div>
          ${detailObj.author?.id ? `
            <div class="watch-channel">
              <a href="#/channel/${detailObj.author.id}" class="watch-channel-avatar">
                <img src="${proxyImageUrl(detailObj.author.iconUrl || '')}" alt="">
              </a>
              <div>
                ${detailObj.collaborators?.length > 1
                  ? `<div class="watch-channel-name">${detailObj.collaborators.map(c => `<a href="#/channel/${encodeURIComponent(c.id)}" class="watch-channel-name" title="${escapeHtml(c.subscribers ? `${c.name} · ${c.subscribers}` : c.name)}">${escapeHtml(c.name)}${verifiedBadge(c.verified)}</a>`).join(', ')}</div>`
                  : `<a href="#/channel/${detailObj.author.id}" class="watch-channel-name">${escapeHtml(detailObj.author.name || '')}${verifiedBadge(detailObj.author.verified)}</a>`}
                ${detailObj.author.subscribers ? `<div class="watch-channel-subs">${escapeHtml(detailObj.author.subscribers)}</div>` : ''}
              </div>
              <button id="watch-sub-btn" class="sub-btn watch-sub-btn">Subscribe</button>
            </div>
          ` : ''}
          ${detailObj.description || detailObj.descriptionSections?.length || capsObj?.baseLanguages?.length ? `
            <div class="watch-description" id="watch-description">
              <div class="watch-description-body">${linkifyText(detailObj.description || '')}</div>
              <div class="watch-description-extra">
          ${renderDescriptionSections(detailObj.descriptionSections)}
                ${capsObj?.baseLanguages?.some(t => t.baseUrl) ? `
                  <div class="watch-extra">
                    <h3 class="watch-extra-title">Transcript</h3>
                    <p class="watch-extra-sub">Follow along with the transcript.</p>
                    <div class="watch-transcript-bar">
                      <button class="search-chip" id="transcript-toggle">Show transcript</button>
                    </div>
                  </div>
                ` : ''}
                <div class="watch-extra">
                  <h3 class="watch-extra-title">Video details</h3>
                  <dl class="watch-details">
                    ${[['Date', detailObj.publishDate], ['Views', detailObj.views], ['Likes', detailObj.likes && detailObj.likes !== '0' ? detailObj.likes : ''], ['Category', detailObj.category], ['License', detailObj.license], ['Visibility', detailObj.visibility]]
                      .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(String(v))}</dd>`).join('')}
                  </dl>
                </div>
              </div>
              <button class="watch-desc-toggle" id="desc-toggle">Show more</button>
            </div>
          ` : ''}
        </div>

        <div class="comments-section" id="comments-section">
          <h3>Comments</h3>
          <div id="comments-list"></div>
          ${!detailObj.comments?.disabled ? '<button class="load-more" id="load-comments">Load comments</button>' : '<p class="empty-note compact">Comments are turned off for this video.</p>'}
        </div>
      </div>

      <div class="suggestions-sidebar">
      ${capsObj?.baseLanguages?.some(t => t.baseUrl) ? `
        <div class="transcript-panel" id="transcript-panel" hidden>
          <div class="transcript-header">
            <span>Transcript</span>
            <select class="filter-select" id="transcript-lang" ${capsObj.baseLanguages.filter(t => t.baseUrl).length < 2 ? 'hidden' : ''}>
              ${capsObj.baseLanguages.filter(t => t.baseUrl).map((t, i) => `<option value="${i}">${escapeHtml(t.name || t.languageCode)}</option>`).join('')}
            </select>
            <button type="button" class="search-chip active" id="transcript-sync" title="Follow the video">Sync</button>
            <button type="button" class="modal-close-btn" id="transcript-close" title="Close" aria-label="Close">${icon('close', 18, { stroke: 2.5 })}</button>
          </div>
          <div class="watch-transcript" id="transcript-list"></div>
        </div>
      ` : ''}
      ${detailObj.liveChat ? `
          <div class="live-chat-panel">
            <div class="live-chat-header">
              <span>${detailObj.liveChat.isReplay ? 'Chat Replay' : 'Live Chat'}</span>
              <button type="button" id="live-chat-toggle" class="live-chat-toggle">Hide</button>
              <span id="live-chat-status" class="live-chat-status"></span>
              ${detailObj.liveChat.modes.length ? `<select id="live-chat-mode" class="live-chat-mode">${detailObj.liveChat.modes.map(m => `<option value="${escapeHtml(m.continuation)}" ${m.selected ? 'selected' : ''}>${escapeHtml(m.title)}</option>`).join('')}</select>` : ''}
              ${detailObj.liveChat.isReplay ? '' : '<span class="live-chat-badge">● LIVE</span>'}
            </div>
            <div id="live-chat-messages" class="live-chat-messages"></div>
          </div>
      ` : ''}
        <div class="sidebar-header">
          ${listId && playlist ? `
            <a href="#/playlist?list=${listId}" class="sidebar-playlist-link">
              ${ICONS.listPlay} View full playlist
            </a>
            ${playlistVideos.length > 1 ? `
              <button id="shuffle-toggle" class="sidebar-shuffle-btn${shuffleOrder ? ' active' : ''}" title="Play this playlist in random order">
                ${ICONS.shuffle} Shuffle
              </button>
            ` : ''}
          ` : ''}
          <div class="sidebar-title" id="sidebar-title">${sidebarTitle}</div>
        </div>
        <div class="sidebar-list" id="sidebar-list">
          ${sidebarVideos.map((s, i) => renderSuggestion(s, listId, i, currentIdx, forceClient, audioParam)).join('')}
        </div>
      </div>
    </div>
  `;

  const shuffleBtn = document.getElementById('shuffle-toggle');
  if (shuffleBtn) {
    shuffleBtn.addEventListener('click', () => {
      if (shuffleOrder) {
        stopShuffle(listId);
        shuffleOrder = null;
      } else {
        shuffleOrder = startShuffle(listId, playlistVideos, videoId);
      }
      ({ videos: sidebarVideos, idx: currentIdx, next: nextVideos, title: sidebarTitle } = getListView());
      document.getElementById('sidebar-title').innerHTML = sidebarTitle;
      document.getElementById('sidebar-list').innerHTML = sidebarVideos
        .map((s, i) => renderSuggestion(s, listId, i, currentIdx, forceClient, audioParam)).join('');
      shuffleBtn.classList.toggle('active', !!shuffleOrder);
    });
  }

  const watchInfo = document.querySelector('.watch-info');
  const watchTitle = watchInfo?.querySelector('.watch-title');
  if (watchInfo && watchTitle && document.getElementById('watch-description')) {
    const flipDesc = () => {
      if (!isPhone()) return;
      const open = watchInfo.classList.toggle('desc-open');
      watchTitle.setAttribute('aria-expanded', String(open));
    };
    watchTitle.setAttribute('aria-expanded', 'false');
    if (isPhone()) { watchTitle.setAttribute('role', 'button'); watchTitle.tabIndex = 0; }
    watchTitle.addEventListener('click', flipDesc);
    watchTitle.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flipDesc(); } });
  }

  const descBox = document.getElementById('watch-description');
  const descToggle = document.getElementById('desc-toggle');
  if (descBox && descToggle) {
    descToggle.addEventListener('click', () => {
      descBox.classList.toggle('expanded');
      descToggle.textContent = descBox.classList.contains('expanded') ? 'Show less' : 'Show more';
    });
  }

  audioTrackPlayer = document.createElement('audio');

  vjsPlayer = window.vjsPlayer = videojs('vjs-video', {
    fill: true,
    poster: posterUrl,
    html5: { preloadTextTracks: false },
    playbackRates: [0.25, 0.5, 1, 1.25, 1.5, 2],
    controlBar: {
      currentTimeDisplay: true,
      timeDivider: true,
      durationDisplay: true,
      remainingTimeDisplay: false,
      volumePanel: {
        inline: true
      }
    }
  });

  const transcriptToggle = document.getElementById('transcript-toggle');
  if (transcriptToggle) {
    const panel = document.getElementById('transcript-panel');
    const list = document.getElementById('transcript-list');
    const langSelect = document.getElementById('transcript-lang');
    const syncBtn = document.getElementById('transcript-sync');
    const tracks = capsObj.baseLanguages.filter(t => t.baseUrl);
    let rows = [];
    let activeRow = null;
    let sync = true;

    const setOpen = (open) => {
      panel.hidden = !open;
      transcriptToggle.classList.toggle('active', open);
      transcriptToggle.textContent = open ? 'Hide transcript' : 'Show transcript';
      if (open && !rows.length) loadTranscript();
    };

    async function loadTranscript() {
      list.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
      rows = [];
      activeRow = null;
      try {
        const res = await fetch(`/api/v1/proxy/captions?format=json&url=${encodeURIComponent(tracks[langSelect.value].baseUrl)}`);
        const { captions: raw = [], error } = await res.json();
        const captions = [];
        for (const c of raw) {
          const content = c.content.replace(/\s+/g, ' ').trim();
          if (content && content !== captions[captions.length - 1]?.content) captions.push({ ...c, content });
        }
        list.innerHTML = captions.length
          ? captions.map(c => {
            const t = Math.floor(c.startTime);
            const stamp = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
            return `<button class="transcript-row" data-t="${c.startTime}"><span class="transcript-time">${stamp}</span><span>${escapeHtml(c.content)}</span></button>`;
          }).join('')
          : `<p class="empty-note compact">${escapeHtml(error || 'No transcript available')}</p>`;
        rows = [...list.querySelectorAll('.transcript-row')];
        highlight();
      } catch {
        list.innerHTML = '<p class="empty-note compact">Failed to load transcript</p>';
      }
    }

    function highlight() {
      if (!rows.length || panel.hidden) return;
      const now = vjsPlayer.currentTime();
      let idx = rows.findIndex(r => parseFloat(r.dataset.t) > now) - 1;
      if (idx < -1 || (idx === -1 && parseFloat(rows[0].dataset.t) <= now)) idx = rows.length - 1;
      const row = rows[idx];
      if (row === activeRow) return;
      activeRow?.classList.remove('active');
      activeRow = row || null;
      if (!row) return;
      row.classList.add('active');
      if (sync) list.scrollTo({ top: row.offsetTop - list.clientHeight / 2 + row.clientHeight / 2, behavior: 'smooth' });
    }

    transcriptToggle.addEventListener('click', () => setOpen(panel.hidden));
    document.getElementById('transcript-close').addEventListener('click', () => setOpen(false));
    langSelect.addEventListener('change', loadTranscript);
    syncBtn.addEventListener('click', () => {
      sync = !sync;
      syncBtn.classList.toggle('active', sync);
      if (sync) { activeRow?.classList.remove('active'); activeRow = null; highlight(); }
    });
    list.addEventListener('click', (e) => {
      const row = e.target.closest('.transcript-row');
      if (row) vjsPlayer.currentTime(parseFloat(row.dataset.t));
    });
    vjsPlayer.on('timeupdate', highlight);
  }

  const isLive = detailObj.isLivestream || streamsObj.isLivestream;
  const isLiveHls = !!streamsObj.hlsManifestUrl && isLive;
  if (isLiveHls) {
    const hlsSource = { src: proxyHlsUrl(streamsObj.hlsManifestUrl), type: 'application/x-mpegURL' };
    let hlsReloads = [];
    const reloadHls = (reason) => {
      const now = Date.now();
      hlsReloads = hlsReloads.filter(t => now - t < 60000);
      if (hlsReloads.length >= 5) return;
      hlsReloads.push(now);
      console.warn(`[HLS] ${reason}, reloading livestream`);
      vjsPlayer.src(hlsSource);
      vjsPlayer.ready(() => vjsPlayer.play()?.catch(() => {}));
    };
    vjsPlayer.on('error', () => {
      console.warn('[HLS]', vjsPlayer.error());
      reloadHls('player error');
    });
    vjsPlayer.on('ended', () => reloadHls('stream ended'));
    vjsPlayer.src(hlsSource);
    vjsPlayer.ready(() => {
      vjsPlayer.play()?.catch(() => {});
    });
  } else {
    vjsPlayer.on('error', () => {
      if (vjsPlayer.currentSrc() && !window.sabrPlayerInstance) tryNextClient();
    });
  }

  if (detailObj.liveChat && !isEmbed) {
    const chatPanel = document.querySelector('.live-chat-panel');
    const chatToggle = document.getElementById('live-chat-toggle');
    chatToggle.addEventListener('click', () => {
      chatPanel.classList.toggle('collapsed');
      chatToggle.textContent = chatPanel.classList.contains('collapsed') ? 'Show' : 'Hide';
    });
    stopChat = startLiveChat({
      videoId,
      chat: detailObj.liveChat,
      player: vjsPlayer,
      listEl: document.getElementById('live-chat-messages'),
      modeEl: document.getElementById('live-chat-mode'),
      statusEl: document.getElementById('live-chat-status'),
    });
  }

  let countdownTimer = null;
  const cancelCountdown = () => {
    clearInterval(countdownTimer);
    countdownTimer = null;
    vjsPlayer?.el()?.querySelector('.autoplay-countdown')?.remove();
  };
  const goNext = () => {
    cancelCountdown();
    const nextId = nextVideos[0] && idOf(nextVideos[0]);
    if (nextId) window.location.hash = `#/watch?v=${nextId}${listId ? '&list=' + listId : ''}${clientParam}${audioParam}`;
  };
  const playNext = () => {
    if (miniActive()) return;
    const { autoplayMode, autoplayCountdown } = getSettings();
    if (isEmbed || !nextVideos[0] || document.getElementById('ps-loop').checked || autoplayMode === 'off' || (autoplayMode === 'playlists' && !listId)) return;
    if (!autoplayCountdown || document.hidden) return goNext();
    let left = autoplayCountdown;
    const box = document.createElement('div');
    box.className = 'autoplay-countdown';
    box.innerHTML = `<div>Up next in <b>${left}</b>s</div><div class="autoplay-countdown-title">${escapeHtml(nextVideos[0].title || '')}</div><button type="button" class="modal-btn-secondary">Cancel</button>`;
    box.querySelector('button').addEventListener('click', cancelCountdown);
    vjsPlayer.el().appendChild(box);
    countdownTimer = setInterval(() => {
      box.querySelector('b').textContent = --left;
      if (left <= 0) goNext();
    }, 1000);
  };
  vjsPlayer.on('ended', playNext);
  vjsPlayer.on(['play', 'seeking', 'dispose'], cancelCountdown);
  audioTrackPlayer.addEventListener('ended', () => {
    if (!document.hidden) return;
    if (document.getElementById('ps-loop')?.checked) {
      audioTrackPlayer.currentTime = 0;
      audioTrackPlayer.play().catch(() => {});
    } else {
      playNext();
    }
  });

  const settingsMenuHtml = `
  <div class="vjs-settings-menu hidden" id="player-settings-menu">
  <div class="ps-panel" id="ps-panel"></div>
  <div class="ps-native" hidden>
  <div class="vjs-settings-section" ${detailObj.isLivestream ? 'style="display:none;"' : ''}>
  <label>Quality</label>
  <select id="ps-quality">
  ${qualities.map((q,i) => `<option value="${i}" ${q.label === initialQ?.label ? 'selected' : ''}>${q.label}</option>`).join('')}
  </select>
  </div>
  <div class="vjs-settings-section" ${detailObj.isLivestream ? 'style="display:none;"' : ''}>
  <label>Audio Track</label>
  <select id="ps-audio">
  ${audioOptions.map((a,i) => `<option value="${i}" ${i === initialAudioIdx ? 'selected' : ''}>${escapeHtml(a.displayName || 'Default')}</option>`).join('')}
  </select>
  </div>
  <div class="vjs-settings-section">
  <label><input type="checkbox" id="ps-loop" ${appSettings.loopVideo ? 'checked' : ''}> Loop Video</label>
  </div>
  <div class="vjs-settings-section" ${isAudioOnly ? '' : 'style="display:none;"'}>
  <label>Audio Quality</label>
  <select id="ps-audio-quality">
  ${Object.entries(AUDIO_QUALITIES).map(([k, v]) => `<option value="${k}" ${k === audioQuality ? 'selected' : ''}>${v}</option>`).join('')}
  </select>
  </div>
  <div class="vjs-settings-section" ${isAudioOnly ? 'style="display:none;"' : ''}>
  <label>Video codec</label>
  <select id="ps-vcodec">
  ${Object.entries(VIDEO_CODECS).map(([k, v]) => `<option value="${k}" ${k === appSettings.preferredVideoCodec ? 'selected' : ''}>${v}</option>`).join('')}
  </select>
  </div>
  <div class="vjs-settings-section">
  <label>Audio codec</label>
  <select id="ps-acodec">
  ${Object.entries(AUDIO_CODECS).map(([k, v]) => `<option value="${k}" ${k === appSettings.preferredAudioCodec ? 'selected' : ''}>${v}</option>`).join('')}
  </select>
  </div>
  <div class="vjs-settings-section">
  <label>Autoplay</label>
  <select id="ps-autoplay">
  ${Object.entries(AUTOPLAY_MODES).map(([k, v]) => `<option value="${k}" ${k === appSettings.autoplayMode ? 'selected' : ''}>${v}</option>`).join('')}
  </select>
  </div>
  </div>
  </div>
  `;
  const menuWrapper = document.createElement('div');
  menuWrapper.innerHTML = settingsMenuHtml;
  vjsPlayer.el().appendChild(menuWrapper.firstElementChild);

  const fullscreenToggle = vjsPlayer.controlBar.getChild('fullscreenToggle');
  const fullscreenIdx = vjsPlayer.controlBar.children().indexOf(fullscreenToggle);
  const settingsBtn = vjsPlayer.controlBar.addChild('button', {
    className: 'vjs-visible-control vjs-control vjs-button',
    title: 'Settings',
  }, fullscreenIdx !== -1 ? fullscreenIdx : undefined);
  settingsBtn.el().innerHTML = '<span class="vjs-icon-placeholder vjs-icon-cog" aria-hidden="true"></span>';
  const layoutEl = document.querySelector('.watch-layout');
  const toggleTheatre = () => {
    try { localStorage.setItem(THEATRE_KEY, layoutEl.classList.toggle('theatre') ? '1' : ''); } catch {}
  };
  if (localStorage.getItem(THEATRE_KEY)) layoutEl.classList.add('theatre');
  const theatreBtn = vjsPlayer.controlBar.addChild('button', {
    className: 'vjs-visible-control vjs-control vjs-button vjs-theatre-btn',
    title: 'Theatre mode (t)',
  }, fullscreenIdx !== -1 ? fullscreenIdx : undefined);
  theatreBtn.el().innerHTML = icon('theatre', 20);
  theatreBtn.el().addEventListener('click', toggleTheatre);
  const settingsMenuApi = setupPlayerSettingsMenu({
    menu: document.getElementById('player-settings-menu'),
    button: settingsBtn.el(),
    player: vjsPlayer,
  });
  setupPlayerContextMenu({ player: vjsPlayer, videoId, listId, openSettings: () => settingsMenuApi.open() });
  if (!isEmbed) {
    setupPlayerTouch({ player: vjsPlayer, onSwipeDown: () => { if (isPhone()) location.hash = browseHash(); } });
  }
  const volumePanel = vjsPlayer.controlBar.getChild('volumePanel');
  const volumePanelIdx = vjsPlayer.controlBar.children().indexOf(volumePanel);
  let isSyncing = false;
  let isAudioTrackActive = false;
  function addCaptions() {
    if (capsObj?.baseLanguages) {
      for (const track of capsObj.baseLanguages) {
        if (!track.baseUrl) continue;
        vjsPlayer.addRemoteTextTrack({
          kind: 'captions', label: track.name, language: track.languageCode,
          src: `/api/v1/proxy/captions?url=${encodeURIComponent(track.baseUrl)}`, default: false
        }, true);
      }
    }
  }

  addCaptions();

  vjsPlayer.on('play', () => {
    if (isAudioTrackActive && audioTrackPlayer.src) {
      audioTrackPlayer.play().catch(e => console.log('Audio play error:', e));
    }
  });
  vjsPlayer.on('pause', () => {
    if (!isAudioTrackActive || !audioTrackPlayer.src) return;
    if (document.hidden && !audioTrackPlayer.paused) return;
    audioTrackPlayer.pause();
  });
  function handleVisibility() {
    if (document.hidden || !isAudioTrackActive || audioTrackPlayer.paused || !vjsPlayer.paused()) return;
    vjsPlayer.currentTime(audioTrackPlayer.currentTime);
    vjsPlayer.play();
  }
  document.addEventListener('visibilitychange', handleVisibility);
  vjsPlayer.on('seeking', () => {
    if (isAudioTrackActive && audioTrackPlayer.src) {
      audioTrackPlayer.pause();
      audioTrackPlayer.currentTime = vjsPlayer.currentTime();
    }
  });
  vjsPlayer.on('seeked', () => {
    if (isAudioTrackActive && audioTrackPlayer.src) {
      audioTrackPlayer.currentTime = vjsPlayer.currentTime();
      if (!vjsPlayer.paused()) audioTrackPlayer.play().catch(() => {});
    }
  });
  vjsPlayer.on('waiting', () => {
    if (isAudioTrackActive && audioTrackPlayer.src) audioTrackPlayer.pause();
  });
  vjsPlayer.on('playing', () => {
    if (isAudioTrackActive && audioTrackPlayer.src && audioTrackPlayer.paused) {
      audioTrackPlayer.currentTime = vjsPlayer.currentTime();
      audioTrackPlayer.play().catch(() => {});
    }
  });
  vjsPlayer.on('ratechange', () => {
    if (isAudioTrackActive && audioTrackPlayer.src) {
      audioTrackPlayer.playbackRate = vjsPlayer.playbackRate();
    }
  });
  function syncVolumeUi() {
    if (!vjsPlayer) return;
    const vol = vjsPlayer.muted() ? 0 : vjsPlayer.volume();
    const pct = Math.round(vol * 100);
    const volLevel = vjsPlayer.el()?.querySelector('.vjs-volume-level');
    const volBar = vjsPlayer.el()?.querySelector('.vjs-volume-bar');
    if (volLevel) {
      if (volBar?.classList.contains('vjs-slider-vertical')) {
        volLevel.style.height = `${pct}%`;
        volLevel.style.width = '';
      } else {
        volLevel.style.width = `${pct}%`;
        volLevel.style.height = '';
      }
    }
    if (volBar) {
      volBar.setAttribute('aria-valuenow', pct);
      volBar.setAttribute('aria-valuetext', `${pct}%`);
    }
  }

  vjsPlayer.on('volumechange', () => {
    if (isSyncing) return;
    const newVolume = vjsPlayer.volume();
    const newMuted = vjsPlayer.muted();
    userVolume = newVolume;
    userMuted = newMuted;
    try {
      localStorage.setItem(VOLUME_KEY, JSON.stringify({ volume: newVolume, muted: newMuted }));
    } catch {}

    if (isAudioTrackActive && audioTrackPlayer) {
      audioTrackPlayer.volume = newVolume;
      audioTrackPlayer.muted = newMuted;
    }
    syncVolumeUi();
  });

  function handleSeekKey(e) {
    if (!vjsPlayer) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      vjsPlayer.currentTime(Math.max(0, vjsPlayer.currentTime() - 5));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const dur = vjsPlayer.duration() || Infinity;
      vjsPlayer.currentTime(Math.min(dur, vjsPlayer.currentTime() + 5));
    }
  }
  function handleKey(e) {
    if (!vjsPlayer) return;
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.code === 'KeyK' || e.code === 'Space') {
      e.preventDefault();
      if (vjsPlayer.paused()) {
        vjsPlayer.play();
      } else {
        vjsPlayer.pause();
      }
    }

    if (e.code === 'KeyT' && !e.ctrlKey && !e.metaKey) toggleTheatre();

    if (e.code === 'KeyF') {
      e.preventDefault();
      if (vjsPlayer.isFullscreen()) {
        vjsPlayer.exitFullscreen();
      } else {
        vjsPlayer.requestFullscreen();
      }
    }
  }
  function handleVolumeWheel(e) {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.05 : -0.05;
    const newVol = Math.min(1, Math.max(0, vjsPlayer.volume() + delta));
    vjsPlayer.volume(newVol);
    if (newVol > 0 && vjsPlayer.muted()) vjsPlayer.muted(false);
    if (newVol === 0) vjsPlayer.muted(true);
  }
  const volumePanelEl = vjsPlayer.controlBar.getChild('volumePanel')?.el();
  if (volumePanelEl) {
    volumePanelEl.addEventListener('wheel', handleVolumeWheel, { passive: false });
  }

  document.addEventListener('keydown', handleSeekKey);
  document.addEventListener('keydown', handleKey);
  vjsPlayer.on('dispose', () => {
    document.removeEventListener('keydown', handleSeekKey);
    document.removeEventListener('keydown', handleKey);
    document.removeEventListener('visibilitychange', handleVisibility);
    if (volumePanelEl) volumePanelEl.removeEventListener('wheel', handleVolumeWheel);
  });

  vjsPlayer.volume(userVolume);
  vjsPlayer.muted(userMuted);
  vjsPlayer.ready(syncVolumeUi);
  vjsPlayer.on('loadedmetadata', syncVolumeUi);
  setTimeout(syncVolumeUi, 50);
  setTimeout(syncVolumeUi, 250);
  setTimeout(syncVolumeUi, 600);

  if ('mediaSession' in navigator) {
    const session = navigator.mediaSession;
    session.metadata = new MediaMetadata({
      title: detailObj.title || '',
      artist: detailObj.author?.name || '',
      artwork: [{
        src: new URL(proxyImageUrl(`https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`), location.href).href,
        sizes: '1280x720',
        type: 'image/jpeg',
      }],
    });
    const actions = {
      play: () => {
        vjsPlayer.play();
        if (isAudioTrackActive) audioTrackPlayer.play().catch(() => {});
      },
      pause: () => {
        vjsPlayer.pause();
        if (isAudioTrackActive) audioTrackPlayer.pause();
      },
      seekbackward: () => vjsPlayer.currentTime(Math.max(0, vjsPlayer.currentTime() - 10)),
      seekforward: () => vjsPlayer.currentTime(vjsPlayer.currentTime() + 10),
      seekto: (d) => vjsPlayer.currentTime(d.seekTime),
    };
    actions.nexttrack = goNext;
    for (const [action, handler] of Object.entries(actions)) session.setActionHandler(action, handler);
  }

  if (timestamp > 0 && !isLiveHls) {
    vjsPlayer.one('loadedmetadata', () => {
      const d = vjsPlayer.duration();
      if (!d || timestamp < d) { try { vjsPlayer.currentTime(timestamp); } catch {} }
    });
  }

  if (initialQ && !isLiveHls) setStream(initialQ, initialQ.type === 'combined' ? null : audioOptions[initialAudioIdx]);

  let lastHardSync = 0;
  let lastAudioTime = -1;
  let stalledTicks = 0;
  let audioRecoveries = [];
  let audioRetryTimer = null;
  const recoverAudio = (reason) => {
    const el = audioTrackPlayer;
    if (audioRetryTimer || !isAudioTrackActive || !el?.getAttribute('src')) return;
    const now = Date.now();
    audioRecoveries = audioRecoveries.filter(t => now - t < 120000);
    if (audioRecoveries.length >= 6) return;
    const delay = 500 * 2 ** audioRecoveries.length;
    audioRecoveries.push(now);
    console.warn(`[audio] ${reason}, reloading audio stream in ${delay}ms`);
    audioRetryTimer = setTimeout(() => {
      audioRetryTimer = null;
      if (audioTrackPlayer !== el || !isAudioTrackActive) return;
      el.addEventListener('loadedmetadata', () => {
        el.currentTime = vjsPlayer.currentTime();
        el.playbackRate = vjsPlayer.playbackRate();
        if (!vjsPlayer.paused()) el.play().catch(() => {});
      }, { once: true });
      el.load();
    }, delay);
  };
  audioTrackPlayer.addEventListener('error', () => recoverAudio('error'));
  const watchAudio = () => {
    const el = audioTrackPlayer;
    if (!isAudioTrackActive || !el?.getAttribute('src') || vjsPlayer.seeking() || vjsPlayer.readyState() < 3) return;
    const cut = el.ended && vjsPlayer.duration() - el.currentTime > 3;
    if (el.error || cut) return recoverAudio(cut ? 'ended early' : 'error');
    if (el.ended) return;
    stalledTicks = el.currentTime === lastAudioTime ? stalledTicks + 1 : 0;
    lastAudioTime = el.currentTime;
    if (el.paused) el.play().catch(() => {});
    if (stalledTicks >= 4) {
      stalledTicks = 0;
      recoverAudio('stalled');
    }
  };
  if (audioSyncInterval) clearInterval(audioSyncInterval);
  audioSyncInterval = setInterval(() => {
    if (!vjsPlayer || vjsPlayer.paused()) return;
    watchAudio();
    const qIdx = document.getElementById('ps-quality')?.value;
    const q = qualities[qIdx] || initialQ;
    if (q?.type === 'adaptive' && audioTrackPlayer.src && !audioTrackPlayer.paused) {
      if (vjsPlayer.seeking() || vjsPlayer.readyState() < 3) return;
      const drift = Math.abs(audioTrackPlayer.currentTime - vjsPlayer.currentTime());
      if (drift > 0.4 && Date.now() - lastHardSync > 3000) {
        audioTrackPlayer.currentTime = vjsPlayer.currentTime();
        lastHardSync = Date.now();
      }
    }
  }, 1000);

  function sponsorMode(seg) {
    const cfg = getSettings();
    if (!cfg.sponsorBlockEnabled) return 'disabled';
    const cat = seg.category || 'sponsor';
    return cfg.sponsorCategories[cat] || SPONSOR_CATEGORIES[cat]?.defaultBehavior || 'skip_show';
  }

  function renderSponsorMarkers() {
    if (!vjsPlayer) return;
    const progressHolder = vjsPlayer.el()?.querySelector('.vjs-progress-holder');
    if (!progressHolder) return;
    let container = progressHolder.querySelector('.vjs-sponsor-markers-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'vjs-sponsor-markers-container';
      progressHolder.appendChild(container);
    }
    container.innerHTML = '';
    const duration = vjsPlayer.duration();
    if (!duration || duration <= 0 || !sponsorSegments.length) return;
    for (const seg of sponsorSegments) {
      const cat = seg.category || 'sponsor';
      if (sponsorMode(seg) === 'disabled') continue;
      const catInfo = SPONSOR_CATEGORIES[cat] || { name: cat, color: '#00d46a' };
      const start = Math.max(0, seg.segment[0]);
      const end = Math.min(duration, Math.max(start + 0.1, seg.segment[1]));
      if (start > end) continue;
      const left = (start / duration) * 100;
      const width = Math.max(0.3, ((end - start) / duration) * 100);
      const marker = document.createElement('div');
      marker.className = 'vjs-sponsor-marker';
      marker.style.cssText = `position:absolute;left:${left}%;width:${width}%;height:100%;background:${catInfo.color};opacity:0.85;border-radius:1px;pointer-events:none;`;
      marker.title = `${catInfo.name} (${Math.round(start)}s - ${Math.round(end)}s)`;
      container.appendChild(marker);
    }
  }

  function renderReplayWave() {
    if (!vjsPlayer) return;
    const hm = detailObj.heatmap;
    const holder = vjsPlayer.el()?.querySelector('.vjs-progress-holder');
    if (!holder || !hm?.markers?.length) return;
    holder.querySelector('.vjs-replay-wave')?.remove();

    const W = 1000, H = 100, total = hm.durationMs || hm.markers[hm.markers.length - 1].end;
    const pts = hm.markers.map(m => [((m.start + m.end) / 2 / total) * W, H - (0.12 + m.value * 0.88) * H]);
    pts.unshift([0, pts[0][1]]);
    pts.push([W, pts[pts.length - 1][1]]);
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], mx = ((x0 + x1) / 2).toFixed(1);
      d += ` C${mx},${y0.toFixed(1)} ${mx},${y1.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}`;
    }
    const area = `${d} L${W},${H} L0,${H} Z`;

    const wave = document.createElement('div');
    wave.className = 'vjs-replay-wave';
    const peak = (hm.peaks || [])[0];
    const peakLeft = peak ? (peak.at / total) * 100 : null;
    const peakRange = peak ? [(peak.start / total) * 100, (peak.end / total) * 100] : null;
    wave.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="vjs-wave-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="var(--accent)" stop-opacity="0.9"/>
            <stop offset="1" stop-color="var(--accent)" stop-opacity="0.15"/>
          </linearGradient>
          ${peakRange ? `<clipPath id="vjs-wave-peak"><rect x="${peakRange[0] * 10}" y="0" width="${(peakRange[1] - peakRange[0]) * 10}" height="${H}"/></clipPath>` : ''}
        </defs>
        <path class="wave-base" d="${area}"/>
        <path class="wave-played" d="${area}"/>
        ${peakRange ? `<path class="wave-peak" d="${area}" clip-path="url(#vjs-wave-peak)"/>` : ''}
        <path class="wave-line" d="${d}"/>
      </svg>
      ${peak ? `<button type="button" class="wave-pin" style="left:${peakLeft}%" title="${escapeHtml(peak.label)}" aria-label="${escapeHtml(peak.label)}"><span>★</span><em>${escapeHtml(peak.label)}</em></button>` : ''}`;
    holder.appendChild(wave);

    wave.querySelector('.wave-pin')?.addEventListener('click', (e) => {
      e.stopPropagation();
      vjsPlayer.currentTime(peak.at / 1000);
    });
    const updatePlayed = () => {
      const dur = vjsPlayer.duration();
      if (dur > 0) wave.style.setProperty('--played', `${Math.min(100, (vjsPlayer.currentTime() / dur) * 100)}%`);
    };
    vjsPlayer.on('timeupdate', updatePlayed);
    updatePlayed();
  }
  vjsPlayer.on('loadedmetadata', renderReplayWave);
  setTimeout(renderReplayWave, 600);

  vjsPlayer.on('loadedmetadata', renderSponsorMarkers);
  vjsPlayer.on('durationchange', renderSponsorMarkers);
  setTimeout(renderSponsorMarkers, 500);
  setTimeout(renderSponsorMarkers, 1500);

  const onSettingsChanged = () => renderSponsorMarkers();
  window.addEventListener('vivid-settings-changed', onSettingsChanged);
  vjsPlayer.on('dispose', () => {
    window.removeEventListener('vivid-settings-changed', onSettingsChanged);
  });

  let manualSeekInsideUuid = null;
  vjsPlayer.on('seeking', () => {
    const ct = vjsPlayer.currentTime();
    const inside = sponsorSegments.find(s => ct >= s.segment[0] && ct < s.segment[1]);
    manualSeekInsideUuid = inside ? (inside.UUID || `${inside.segment[0]}`) : null;
  });

  vjsPlayer.on('timeupdate', () => {
    if (!sponsorSegments.length) return;
    if (vjsPlayer.seeking && vjsPlayer.seeking()) return;
    const ct = vjsPlayer.currentTime();
    for (const seg of sponsorSegments) {
      const mode = sponsorMode(seg);
      if (mode.startsWith('skip') && ct >= seg.segment[0] && ct < seg.segment[1]) {
        const segId = seg.UUID || `${seg.segment[0]}`;
        if (manualSeekInsideUuid === segId) return;
        vjsPlayer.currentTime(seg.segment[1]);
        break;
      }
    }
    const currentInside = sponsorSegments.find(s => ct >= s.segment[0] && ct < s.segment[1]);
    if (!currentInside || (currentInside.UUID || `${currentInside.segment[0]}`) !== manualSeekInsideUuid) {
      manualSeekInsideUuid = null;
    }
  });

  const rawStoryboards = streamsObj.storyboards || detailObj.storyboards;
  const sbLevels = Array.isArray(rawStoryboards)
    ? rawStoryboards.map(s => ({
        width: s.width,
        height: s.height,
        count: s.count,
        interval: s.interval,
        cols: s.storyboardWidth || s.cols || 1,
        rows: s.storyboardHeight || s.rows || 1,
        framesPerSheet: (s.storyboardWidth || s.cols || 1) * (s.storyboardHeight || s.rows || 1),
        sheets: s.sheets || (s.templateUrl ? Array.from({ length: s.storyboardCount || 1 }, (_, i) => s.templateUrl.replace('$M', String(i))) : [])
      }))
    : (rawStoryboards?.levels || []);

  if (sbLevels.length) {
    const candidateLevels = [...sbLevels].sort((a, b) => Math.abs(a.height - 90) - Math.abs(b.height - 90));
    const sbLevel = candidateLevels[0] || sbLevels[0];
    vjsPlayer.el()?.classList.add('vjs-has-storyboards');
    const progressControl = vjsPlayer.el()?.querySelector('.vjs-progress-control');
    const progressHolder = vjsPlayer.el()?.querySelector('.vjs-progress-holder');

    if (progressControl && progressHolder && sbLevel) {
      let sbTooltip = progressControl.querySelector('.vjs-storyboard-tooltip');
      if (!sbTooltip) {
        sbTooltip = document.createElement('div');
        sbTooltip.className = 'vjs-storyboard-tooltip';
        sbTooltip.style.display = 'none';
        progressControl.appendChild(sbTooltip);
      }

      const onProgressHover = (e) => {
        const dur = vjsPlayer.duration();
        if (!dur || dur <= 0) return;
        const rect = progressHolder.getBoundingClientRect();
        const offsetX = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
        const pct = offsetX / rect.width;
        const timeSec = pct * dur;
        const timeMs = timeSec * 1000;

        const frameIdx = Math.max(0, Math.min(Math.floor(timeMs / sbLevel.interval), sbLevel.count - 1));
        const sheetIdx = Math.floor(frameIdx / (sbLevel.framesPerSheet || 1));
        const frameInSheet = frameIdx % (sbLevel.framesPerSheet || 1);
        const col = frameInSheet % (sbLevel.cols || 1);
        const row = Math.floor(frameInSheet / (sbLevel.cols || 1));
        const bgX = -(col * sbLevel.width);
        const bgY = -(row * sbLevel.height);
        const sheetUrl = sbLevel.sheets?.[sheetIdx];

        if (sheetUrl) {
          sbTooltip.style.display = 'flex';
          sbTooltip.style.opacity = '1';
          const clampedX = Math.max(sbLevel.width / 2, Math.min(offsetX, rect.width - (sbLevel.width / 2)));
          sbTooltip.style.transform = `translateX(${clampedX}px) translateX(-50%)`;

          const s = Math.floor(timeSec % 60).toString().padStart(2, '0');
          const m = Math.floor((timeSec % 3600) / 60);
          const h = Math.floor(timeSec / 3600);
          const timeText = dur >= 3600 ? `${h}:${m.toString().padStart(2, '0')}:${s}` : `${m}:${s}`;

          sbTooltip.innerHTML = `
            <div class="vjs-storyboard-frame" style="width:${sbLevel.width}px;height:${sbLevel.height}px;background-image:url('${proxyImageUrl(sheetUrl)}');background-position:${bgX}px ${bgY}px;background-size:${sbLevel.cols * sbLevel.width}px ${sbLevel.rows * sbLevel.height}px;"></div>
            <div class="vjs-storyboard-time">${timeText}</div>
          `;
        }
      };

      const onProgressLeave = () => {
        if (sbTooltip) {
          sbTooltip.style.opacity = '0';
          sbTooltip.style.display = 'none';
        }
      };

      progressControl.addEventListener('mousemove', onProgressHover);
      progressControl.addEventListener('mouseenter', onProgressHover);
      progressControl.addEventListener('mouseleave', onProgressLeave);

      vjsPlayer.on('dispose', () => {
        progressControl.removeEventListener('mousemove', onProgressHover);
        progressControl.removeEventListener('mouseenter', onProgressHover);
        progressControl.removeEventListener('mouseleave', onProgressLeave);
      });
    }
  }

  async function setStream(q, audioChoice) {
    currentActiveStream = q;
    const ct = vjsPlayer.currentTime() || 0;
    const paused = vjsPlayer.paused();

    const playerWrapper = document.querySelector('.watch-player-wrapper');
    if (playerWrapper) {
      if (q.type === 'audio_direct' || (q.type === 'sabr' && !q.videoFmt)) {
        playerWrapper.classList.add('audio-only-active');
      } else if (!isAudioOnly) {
        playerWrapper.classList.remove('audio-only-active');
      }
    }

    if (window.sabrPlayerInstance) {
      window.sabrPlayerInstance.destroy();
      window.sabrPlayerInstance = null;
    }

    if (q.type === 'audio_direct') {
      isAudioTrackActive = false;
      audioTrackPlayer.pause();
      audioTrackPlayer.src = '';
      if (!q.url) {
        try {
          const directStreams = await getStreams(videoId, false, forceClient || null);
          const pool = (directStreams?.audioStreams || []).filter(a => a.url);
          const best = pool.find(a => (a.mimeType || '').includes('mp4')) || pool[0];
          if (best) {
            q.url = best.url;
            q.mimeType = best.mimeType;
          }
        } catch {}
      }
      const vidEl = vjsPlayer.tech({ IWillNotUseThisInPlugins: true })?.el() || vjsPlayer.el().querySelector('video');
      if (vidEl && vidEl.src && vidEl.src.startsWith('blob:')) {
        vidEl.removeAttribute('src');
        vidEl.load();
      }
      const mime = (q.mimeType || '').toLowerCase();
      const vjsType = mime.includes('webm') ? 'video/webm' : 'video/mp4';
      vjsPlayer.src({ type: vjsType, src: proxyStreamUrl(q.url) });
      if (ct > 0) {
        vjsPlayer.one('loadedmetadata', () => {
          try { vjsPlayer.currentTime(ct); } catch {}
        });
      }
      vjsPlayer.ready(() => {
        if (!paused) vjsPlayer.play()?.catch(() => {});
      });
      return;
    }

    const mp4Audio = q.type === 'adaptive' && audioChoice && q.mimeType?.includes('mp4')
      ? (audioChoice.mimeType.includes('mp4') ? audioChoice : streamsObj.audioStreams.find(a =>
          a.mimeType.includes('mp4') && trackKey(a) === trackKey(audioChoice)))
      : null;

    const audioSelect = document.getElementById('ps-audio');
    if (audioSelect) {
      audioSelect.disabled = q.type === 'combined';
      audioSelect.style.opacity = q.type === 'combined' ? '0.5' : '1';
    }

    if (q.type === 'sabr' || mp4Audio) {
      isAudioTrackActive = false;
      audioTrackPlayer.pause();
      audioTrackPlayer.src = '';
      let player;
      try {
        const vidEl = vjsPlayer.tech({ IWillNotUseThisInPlugins: true })?.el() || vjsPlayer.el().querySelector('video');
        player = q.type === 'sabr'
          ? new SabrMediaSourcePlayer({ video: vidEl, sabrInfo: q.sabrInfo, videoFmt: q.videoFmt || null, audioFmt: sabrAudioFor(q.videoFmt, audioChoice), onFatal: (err) => onPlayerFatal(err, () => setStream(q, audioChoice)) })
          : new DashMediaSourcePlayer({
              video: vidEl,
              videoFmt: { url: proxyStreamUrl(q.url), mimeType: q.mimeType },
              audioFmt: { url: proxyStreamUrl(mp4Audio.url), mimeType: mp4Audio.mimeType },
              onFatal: (err) => onPlayerFatal(err, () => setStream(q, audioChoice)),
            });
        window.sabrPlayerInstance = player;
        await player.init();
        if (window.sabrPlayerInstance !== player) return;
        vjsPlayer.currentTime(ct);
        if (!paused) vjsPlayer.play();
        return;
      } catch (e) {
        if (player && window.sabrPlayerInstance !== player) return;
        console.warn('Streaming failed, falling back:', e);
        if (q.type === 'sabr' && tryNextClient()) return;
        if (window.sabrPlayerInstance) {
          window.sabrPlayerInstance.destroy();
          window.sabrPlayerInstance = null;
        }
        const vidEl = vjsPlayer.tech({ IWillNotUseThisInPlugins: true })?.el() || vjsPlayer.el().querySelector('video');
        if (vidEl) {
          vidEl.removeAttribute('src');
          vidEl.load();
        }
        if (q.type === 'sabr') {
          const fallback = qualities.find(x => x !== q && (x.type === 'adaptive' || x.type === 'combined' || x.type === 'audio_direct'));
          if (fallback) {
            setStream(fallback, audioChoice);
            return;
          }
          if (isAudioOnly || !q.videoFmt) {
            try {
              const directStreams = await getStreams(videoId, false, forceClient || null);
              const pool = (directStreams?.audioStreams || []).filter(x => x.url);
              const best = pool.find(x => (x.mimeType || '').includes('mp4')) || pool[0];
              if (best) {
                setStream({ label: 'Audio Only', url: best.url, mimeType: best.mimeType, type: 'audio_direct' }, best);
                return;
              }
            } catch {}
          }
          return;
        }
      }
    }

    const vidEl = vjsPlayer.tech({ IWillNotUseThisInPlugins: true })?.el() || vjsPlayer.el().querySelector('video');
    if (vidEl && vidEl.src && vidEl.src.startsWith('blob:')) {
      vidEl.removeAttribute('src');
      vidEl.load();
    }

    vjsPlayer.src({ type: q.mimeType || 'video/mp4', src: proxyStreamUrl(q.url) });

    if (q.type === 'adaptive') {
      isAudioTrackActive = true;
      const aSrc = audioChoice ? proxyStreamUrl(audioChoice.url) : proxyStreamUrl(q.audioUrl);
      if (audioTrackPlayer.src !== aSrc) {
        audioTrackPlayer.src = aSrc;
        audioTrackPlayer.load();
      }
      audioTrackPlayer.volume = userVolume;
      audioTrackPlayer.muted = userMuted;
    } else {
      isAudioTrackActive = false;
      audioTrackPlayer.pause();
      audioTrackPlayer.src = '';
      isSyncing = true;
      vjsPlayer.muted(userMuted);
      vjsPlayer.volume(userVolume);
      isSyncing = false;
    }

    vjsPlayer.ready(() => {
      vjsPlayer.currentTime(ct);
      if (isAudioTrackActive) {
        audioTrackPlayer.currentTime = ct;
      }
      if (!paused) {
        vjsPlayer.play();
        if (isAudioTrackActive) {
          audioTrackPlayer.play().catch(e => console.log('Audio play error:', e));
        }
      }
    });
  }

  document.getElementById('ps-quality').addEventListener('change', (e) => {
    const q = qualities[e.target.value];
    const a = audioOptions[document.getElementById('ps-audio').value];
    if (q) setStream(q, a);
  });

  document.getElementById('ps-audio').addEventListener('change', (e) => {
    const q = qualities[document.getElementById('ps-quality').value];
    const a = audioOptions[e.target.value];
    if (q?.type === 'audio_direct') {
      const match = directAudioFor(a, audioQuality) || a;
      if (match?.url) {
        q.url = match.url;
        q.mimeType = match.mimeType;
        setStream(q, match);
      }
    } else if (q?.type === 'sabr' || (q?.type === 'adaptive' && window.sabrPlayerInstance)) {
      setStream(q, a);
    } else if (q?.type === 'adaptive') {
      audioTrackPlayer.src = proxyStreamUrl(a.url);
      audioTrackPlayer.addEventListener('loadedmetadata', () => {
        audioTrackPlayer.currentTime = vjsPlayer.currentTime();
        if (!vjsPlayer.paused()) audioTrackPlayer.play().catch(() => {});
      }, { once: true });
    }
  });

  document.getElementById('ps-audio-quality').addEventListener('change', (e) => {
    audioQuality = e.target.value;
    document.getElementById('ps-audio').dispatchEvent(new Event('change'));
  });

  const reloadAt = (time) => {
    const [path, query = ''] = location.hash.slice(1).split('?');
    const q = new URLSearchParams(query);
    if (time > 0) q.set('t', String(time)); else q.delete('t');
    history.replaceState(null, '', `#${path}?${q}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  };
  for (const [id, key] of [['ps-vcodec', 'preferredVideoCodec'], ['ps-acodec', 'preferredAudioCodec']]) {
    document.getElementById(id).addEventListener('change', (e) => {
      if (getSettings()[key] === e.target.value) return;
      saveSettings({ ...getSettings(), [key]: e.target.value });
      reloadAt(Math.floor(vjsPlayer.currentTime() || 0));
    });
  }

  document.getElementById('ps-autoplay').addEventListener('change', (e) => {
    saveSettings({ ...getSettings(), autoplayMode: e.target.value });
  });

  vjsPlayer.loop(!!appSettings.loopVideo);
  document.getElementById('ps-loop').addEventListener('change', (e) => {
    vjsPlayer.loop(e.target.checked);
    saveSettings({ ...getSettings(), loopVideo: e.target.checked });
  });

  vjsPlayer.ready(() => {
    const saved = getSettings().playbackSpeed;
    if (saved && saved !== 1) vjsPlayer.playbackRate(saved);
  });
  vjsPlayer.on('ratechange', () => {
    const rate = vjsPlayer.playbackRate();
    if (getSettings().playbackSpeed !== rate) saveSettings({ ...getSettings(), playbackSpeed: rate });
  });

  const listenToggle = document.getElementById('listen-mode-toggle');
  if (listenToggle) {
    listenToggle.addEventListener('click', () => {
      let target = `#/watch?v=${videoId}${listId ? '&list=' + listId : ''}${clientParam}`;
      if (!isAudioOnly) target += '&audio=1';
      window.location.hash = target;
    });
  }

  const savePlBtn = document.getElementById('save-pl-btn');
  if (savePlBtn) {
    savePlBtn.addEventListener('click', () => {
      openSavePlaylistModal({
        videoId,
        title: detailObj.title || '',
        author: detailObj.author?.name || '',
        authorId: detailObj.author?.id || '',
        authorUrl: detailObj.author?.id ? `/channel/${detailObj.author.id}` : '',
        views: detailObj.views || '',
        publishDate: detailObj.publishDate || '',
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
        duration: detailObj.duration || '',
      });
    });
  }

  const downloadBtn = document.getElementById('download-btn');
  if (downloadBtn) {
    if (detailObj.isLivestream) {
      downloadBtn.style.display = 'none';
    } else {
      downloadBtn.addEventListener('click', () => {
        openDownloadModal({
          videoId,
          title: detailObj.title || '',
          author: detailObj.author?.name || '',
          thumbnailUrl: detailObj.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
          duration: detailObj.duration || 0,
        }, streamsObj, currentActiveStream, forceClient);
      });
    }
  }

  const watchSubBtn = document.getElementById('watch-sub-btn');
  const authorId = detailObj.author?.id;
  if (watchSubBtn && authorId) {
    const updateSubBtn = () => {
      const subs = JSON.parse(localStorage.getItem('vivid_subs') || '[]');
      const isSub = subs.includes(authorId);
      watchSubBtn.textContent = isSub ? 'Subscribed' : 'Subscribe';
      watchSubBtn.classList.toggle('subscribed', isSub);
    };
    updateSubBtn();
    watchSubBtn.addEventListener('click', async () => {
      let subs = JSON.parse(localStorage.getItem('vivid_subs') || '[]');
      if (subs.includes(authorId)) {
        subs = subs.filter(id => id !== authorId);
      } else {
        subs.push(authorId);
      }
      localStorage.setItem('vivid_subs', JSON.stringify(subs));
      updateSubBtn();
      const token = localStorage.getItem('vivid_auth_token');
      if (token) {
        try {
          await syncAccount(token, { subscriptions: subs, playlists: getPlaylists() });
        } catch {}
      }
    });
  }

  const shareBtn = document.getElementById('share-btn');
  if (shareBtn) {
    shareBtn.addEventListener('click', () => {
      const shareUrl = `${window.location.origin}${window.location.pathname}#/watch?v=${videoId}${listId ? '&list=' + listId : ''}${clientParam}`;
      const shareText = `Check out: ${detailObj.title}`;

      if (navigator.share) {
        navigator.share({
          title: detailObj.title,
          text: shareText,
          url: shareUrl
        }).catch(err => console.log('Error sharing:', err));
      } else {
        navigator.clipboard.writeText(shareUrl).then(() => {
          shareBtn.innerHTML = `${icon('check', 16)}<span>Copied!</span>`;
          setTimeout(() => {
            shareBtn.innerHTML = `${icon('share', 16)}<span>Share</span>`;
          }, 2000);
        });
      }
    });
  }

  const loadCommentsBtn = isEmbed ? null : document.getElementById('load-comments');
  if (loadCommentsBtn) {
    let commentToken = detailObj.comments?.continuationToken || '';
    let commentType = detailObj.comments?.type ?? 1;
    const authorIcon = detailObj.author?.iconUrl || '';
    loadCommentsBtn.addEventListener('click', async () => {
      loadCommentsBtn.textContent = 'Loading...';
      loadCommentsBtn.disabled = true;
      if (!detailObj.isLivestream) {
        try {
          const data = await getComments(videoId, commentToken || undefined, commentType);
          if (!loadCommentsBtn.isConnected) return;
          const list = document.getElementById('comments-list');
          for (const c of data.comments || []) {
            list.insertAdjacentHTML('beforeend', renderComment(c, videoId, false, authorIcon));
          }
          commentToken = data.continuationToken || '';
          commentType = data.type ?? -1;
          if (!commentToken || commentType === -1) loadCommentsBtn.remove();
          else loadCommentsBtn.textContent = 'Load more';
          attachReplyListeners(videoId, authorIcon);
        } catch (e) {
          loadCommentsBtn.textContent = 'Error, retry';
        } finally {
          loadCommentsBtn.disabled = false;
        }
      } else {
        loadCommentsBtn.remove();
        document.getElementById('comments-section').querySelector('h3').textContent = 'Top Chat';
      }
    });
    loadCommentsBtn.click();
  }

  const commentsSection = document.getElementById('comments-section');
  if (commentsSection && !isEmbed && isPhone()) {
    commentsSection.classList.add('collapsible', 'collapsed');
    const head = commentsSection.querySelector('h3');
    head.setAttribute('role', 'button');
    head.tabIndex = 0;
    const flip = () => commentsSection.classList.toggle('collapsed');
    head.addEventListener('click', flip);
    head.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  }

  const watchHash = `#/watch?v=${videoId}${listId ? '&list=' + listId : ''}${clientParam}${audioParam}`;
  const playerWrapperEl = document.querySelector('.watch-player-wrapper');
  const leave = () => {
    const live = vjsPlayer && !isEmbed && isPhone() && !location.hash.startsWith('#/watch')
      && !location.hash.startsWith('#/embed') && vjsPlayer.currentSrc();
    if (!live) return stopPlayback();
    if (stopChat) { stopChat(); stopChat = null; }
    openMini({
      player: vjsPlayer,
      meta: { title: detailObj.title, author: detailObj.author?.name },
      watchHash,
      videoId,
      listId,
      page: app,
      wrapper: playerWrapperEl,
      leave,
      onClose: stopPlayback,
    });
  };
  return leave;
}

function renderDescriptionSections(sections = []) {
  return sections.map(sec => `
    <div class="watch-extra">
      <h3 class="watch-extra-title">${escapeHtml(sec.title || '')}</h3>
      ${sec.subtitle ? `<p class="watch-extra-sub">${escapeHtml(sec.subtitle)}</p>` : ''}
      <div class="watch-attributes">
        ${sec.items.map(i => {
          const inner = `
            ${i.imageUrl ? `<img src="${proxyImageUrl(i.imageUrl)}" alt="" loading="lazy">` : ''}
            <div class="watch-attribute-info">
              <div>${escapeHtml(i.title)}</div>
              ${[i.subtitle, i.secondarySubtitle].filter(Boolean).map(t => `<div class="watch-attribute-sub">${escapeHtml(t)}</div>`).join('')}
            </div>`;
          return i.url ? `<a href="#${i.url}" class="watch-attribute">${inner}</a>` : `<div class="watch-attribute">${inner}</div>`;
        }).join('')}
      </div>
    </div>
  `).join('');
}

export function attachReplyListeners(videoId, authorIcon = '', web = false) {
  document.querySelectorAll('.load-replies-btn:not(.bound)').forEach(btn => {
    btn.classList.add('bound');
    btn.addEventListener('click', async () => {
      const token = btn.getAttribute('data-token');
      const target = document.getElementById(btn.getAttribute('data-target'));
      btn.textContent = 'Loading...';
      btn.disabled = true;
      try {
        const data = await getCommentReplies(videoId, token, web);
        if (!btn.isConnected) return;
        for (const r of data.replies || []) {
          target.insertAdjacentHTML('beforeend', renderComment(r, videoId, true, authorIcon));
        }
        if (data.continuationToken) {
          btn.setAttribute('data-token', data.continuationToken);
          btn.textContent = 'Load more replies';
        } else {
          btn.remove();
        }
        attachReplyListeners(videoId, authorIcon, web);
      } catch(e) {
        btn.textContent = 'Error';
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function renderSuggestion(s, listId, i, currentIdx, forceClient = '', audioParam = '') {
  if (!s) return '';
  const videoId = s.videoId || s.id;
  if (!videoId) return '';
  const clientParam = forceClient ? `&forceclient=${encodeURIComponent(forceClient)}` : '';
  const href = `#/watch?v=${videoId}${listId ? '&list=' + listId : ''}${clientParam}${audioParam}`;
  const isPlaying = listId && i === currentIdx;
  const isNext = listId ? i === currentIdx + 1 : i === 0;

  const authorName = s.author || s.authorName || '';
  const channelHref = s.authorId
    ? `#/channel/${encodeURIComponent(s.authorId)}`
    : (s.authorUrl ? `#${s.authorUrl.startsWith('/') ? s.authorUrl : '/' + s.authorUrl}` : '');

  const authorHtml = authorName
    ? (channelHref
        ? `<a href="${channelHref}" class="suggestion-author" onclick="event.stopPropagation();">${escapeHtml(authorName)}${verifiedBadge(s.verified)}</a>`
        : `<span class="suggestion-author">${escapeHtml(authorName)}${verifiedBadge(s.verified)}</span>`)
    : '';

  const statsHtml = s.views ? `<span class="suggestion-stats">${escapeHtml(formatViews(s.views))}</span>` : '';

  return `
    <div class="suggestion-item${isPlaying ? ' suggestion-playing' : ''}${isNext ? ' suggestion-next' : ''}" onclick="if (!event.target.closest('a, .video-menu-btn, .video-menu')) location.hash = '${href}';">
      <a href="${href}" class="suggestion-thumb" tabindex="-1">
        <img src="${proxyImageUrl(s.thumbnailUrl || '')}" alt="" loading="lazy">
        ${s.duration ? `<span class="video-card-duration">${escapeHtml(s.duration)}</span>` : ''}
      </a>
      <div class="suggestion-info">
        <a href="${href}" class="suggestion-title">${escapeHtml(s.title || '')}</a>
        <div class="suggestion-meta">
          ${authorHtml}
          ${statsHtml}
        </div>
      </div>
      ${videoMenuButton(s, s.thumbnailUrl || '')}
    </div>
  `;
}

export function renderComment(c, videoId, isReply = false, channelAuthorIcon = '') {
  const ownerHtml = c.authorIsChannelOwner
    ? `<span class="comment-badge owner">Owner</span>`
    : '';
  const pinHtml = c.isPinned
    ? `<span class="comment-badge pinned">${ICONS.pin} Pinned</span>`
    : '';
  const heartHtml = c.creatorHeart
    ? `<span class="creator-heart-badge" title="Liked by creator">
        <img src="${proxyImageUrl(c.creatorHeartIcon || channelAuthorIcon || '')}" class="creator-heart-avatar" alt="" loading="lazy">
        <span class="creator-heart-icon">${ICONS.heart}</span>
       </span>`
    : '';
  const rid = 'replies-' + Math.random().toString(36).substr(2, 9);

  let authorLink = '';
  if (c.authorId) {
    authorLink = `href="#/channel/${c.authorId}"`;
  } else if (c.authorChannelId) {
    authorLink = `href="#/channel/${c.authorChannelId}"`;
  } else if (c.authorUrl) {
    const raw = c.authorUrl.startsWith('/') ? c.authorUrl.slice(1) : c.authorUrl;
    authorLink = `href="#/${raw}"`;
  }

  return `
    <div class="comment ${isReply ? 'comment-reply' : ''}">
      <div class="comment-avatar">
        <img src="${proxyImageUrl(c.authorIconUrl || '')}" alt="" loading="lazy">
      </div>
      <div class="comment-content">
        <div class="comment-header">
          ${authorLink
            ? `<a ${authorLink} class="comment-author">${escapeHtml(c.authorName || '')}${ownerHtml}</a>`
            : `<span class="comment-author">${escapeHtml(c.authorName || '')}${ownerHtml}</span>`
          }
          ${pinHtml}
          <span class="comment-date">${escapeHtml(c.publishDate || '')}</span>
        </div>
        <div class="comment-text">${linkifyComment(c.content || '')}</div>
        <div class="comment-footer">
          ${c.upvotes ? `<span class="comment-stat">${ICONS.thumbUp} ${escapeHtml(c.upvotes)}</span>` : ''}
          ${c.replyCount ? `<span class="comment-stat">${ICONS.comment} ${c.replyCount}</span>` : ''}
          ${heartHtml}
        </div>
        <div class="comment-replies-list" id="${rid}"></div>
        ${c.repliesContinuationToken ? `
          <button class="load-replies-btn" data-token="${c.repliesContinuationToken}" data-target="${rid}">View replies</button>
        ` : ''}
      </div>
    </div>
  `;
}

export function openSavePlaylistModal(videoObj) {
  const existing = document.getElementById('save-playlist-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'save-playlist-modal';
  modal.className = 'modal-backdrop';

  const renderContent = () => {
    const playlists = getPlaylists();
    const listHtml = playlists.length === 0
      ? '<p class="empty-note compact">No playlists yet. Create one below!</p>'
      : playlists.map(pl => {
          const inPl = isVideoInPlaylist(pl.id, videoObj.videoId);
          return `
            <label class="pl-pick-row">
              <input type="checkbox" data-pl-id="${pl.id}" ${inPl ? 'checked' : ''}>
              <span class="pl-pick-name">${escapeHtml(pl.name)}</span>
              <span class="pl-pick-count">${pl.videos?.length || 0}</span>
            </label>
          `;
        }).join('');

    modal.innerHTML = `
      <div class="modal-box modal-sm" role="dialog" aria-modal="true" aria-label="Save to playlist">
        <div class="modal-header">
          <h2 class="modal-title">Save to Playlist</h2>
          <button class="modal-close-btn" id="save-pl-close" aria-label="Close">${icon('close', 20, { stroke: 2.5 })}</button>
        </div>
        <div class="modal-body">
          <div id="save-pl-items" class="pl-pick-list">
            ${listHtml}
          </div>
          <div class="pl-create-row">
            <input type="text" id="new-pl-input" class="form-input" placeholder="New playlist name...">
            <button id="new-pl-btn" class="modal-btn-primary">Create</button>
          </div>
        </div>
      </div>
    `;

    modal.querySelector('#save-pl-close').addEventListener('click', () => modal.remove());
    modal.querySelectorAll('input[data-pl-id]').forEach(input => {
      input.addEventListener('change', (e) => {
        const plId = e.target.getAttribute('data-pl-id');
        if (e.target.checked) {
          addVideoToPlaylist(plId, videoObj);
        } else {
          removeVideoFromPlaylist(plId, videoObj.videoId);
        }
      });
    });

    const createBtn = modal.querySelector('#new-pl-btn');
    const createInput = modal.querySelector('#new-pl-input');
    createInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') createBtn.click(); });
    createBtn.addEventListener('click', () => {
      const name = createInput.value.trim();
      if (!name) return;
      const newPlId = createPlaylist(name);
      addVideoToPlaylist(newPlId, videoObj);
      renderContent();
    });
  };

  renderContent();
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.remove();
  });
  document.body.appendChild(modal);
}

function formatBytes(bytes) {
  if (!bytes || isNaN(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let val = Number(bytes);
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(val >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function openDownloadModal(videoObj, streamsObj, currentActiveStream, forceClient = '') {
  const existing = document.getElementById('download-video-modal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'download-video-modal';
  modal.className = 'modal-backdrop';

  const safeTitle = (videoObj.title || 'video').replace(/[/\\?%*:|"<>]/g, '_').trim();
  const vidId = videoObj.videoId || '';
  let audioQuality = getSettings().defaultAudioQuality;

  const isSabrMode = currentActiveStream?.type === 'sabr'
    || (typeof SabrMediaSourcePlayer !== 'undefined' && window.sabrPlayerInstance instanceof SabrMediaSourcePlayer)
    || (streamsObj?.sabr?.available && !streamsObj?.videoStreams?.some(s => s.url && !s.isSabr));

  modal.innerHTML = `
    <div class="modal-box modal-md" role="dialog" aria-modal="true" aria-label="Download video">
      <div class="modal-header">
        <h2 class="modal-title modal-title-icon">
          ${icon('download', 20)}
          Download Video
        </h2>
        <button class="modal-close-btn" id="dl-modal-close" aria-label="Close">${icon('close', 20, { stroke: 2.5 })}</button>
      </div>
      <div class="modal-body">
        <div id="dl-content-container">
          <div class="dl-loading">
            <div class="spinner"></div>
            <span>Loading stream options...</span>
          </div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  let abortCtrl = null;
  const close = () => {
    if (abortCtrl) {
      abortCtrl.abort();
      abortCtrl = null;
    }
    modal.remove();
  };
  modal.querySelector('#dl-modal-close').addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });

  const gatherStreams = async () => {
    let direct = streamsObj?.videoStreams?.some(s => s.url) ? streamsObj : null;
    let sabr = streamsObj?.sabr?.available ? streamsObj : null;

    const fetches = [];
    if (isSabrMode) {
      if (!sabr) {
        fetches.push(
          getStreams(vidId, true, forceClient || null)
            .then(s => { if (s && !s.error && s.sabr?.available) sabr = s; })
            .catch(() => {})
        );
      }
      if (!direct?.combinedStreams?.length && !direct?.videoStreams?.some(s => s.itag === 18 && s.url)) {
        fetches.push(
          getStreams(vidId, false, forceClient || null)
            .then(d => { if (d && !d.error) direct = d; })
            .catch(() => {})
        );
      }
    } else {
      if (!direct) {
        fetches.push(
          getStreams(vidId, false, forceClient || null)
            .then(d => { if (d && !d.error) direct = d; })
            .catch(() => {})
        );
      }
    }
    if (fetches.length) {
      await Promise.all(fetches);
    }

    return { direct, sabr };
  };

  const fitsFormat = (stream, format) => {
    const mime = (stream.mimeType || '').toLowerCase();
    if (format === 'mp4') return mime.includes('mp4');
    if (format === 'webm') return mime.includes('webm');
    return true;
  };

  const pickAudio = (list, format) => {
    const main = list.filter(a => a.isDefault);
    const pool = main.length ? main : list;
    if (format === 'mkv' || format === 'mp3') return pickAudioByQuality(pool, audioQuality);
    return pickAudioByQuality(pool.filter(a => fitsFormat(a, format)), audioQuality) || (format === 'mp4' ? pickAudioByQuality(pool, audioQuality) : null);
  };

  const buildOptions = (format, { direct, sabr }) => {
    const { ext, audioExt } = DOWNLOAD_FORMATS[format];
    const options = [];

    if (format === 'mp4') {
      const itag18 = direct?.combinedStreams?.find(f => f.itag === 18 && f.url)
        || streamsObj?.combinedStreams?.find(f => f.itag === 18 && f.url)
        || direct?.videoStreams?.find(f => f.itag === 18 && f.url);

      if (itag18?.url) {
        options.push({
          id: 'itag18',
          group: 'Direct',
          label: '360p (MP4)',
          type: 'direct',
          stream: itag18,
          filename: `${safeTitle} [${vidId}] (360p).mp4`,
        });
      }
    }

    if (format !== 'mp3') {
      const seenRes = new Set();
      const uniqueByRes = (videos) => [...videos]
        .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.bitrate || 0) - (a.bitrate || 0))
        .filter(v => {
          const res = v.height || parseInt(v.qualityLabel, 10) || 0;
          if (!res) return true;
          if (seenRes.has(res)) return false;
          seenRes.add(res);
          return true;
        });

      if (isSabrMode) {
        if (sabr?.sabr?.available && sabr.videoStreams?.length) {
          const sabrAudio = pickAudio(sabr.audioStreams || [], format);
          for (const v of uniqueByRes(sabr.videoStreams.filter(x => fitsFormat(x, format)))) {
            const qLabel = v.qualityLabel || `${v.height}p`;
            options.push({
              id: `sabr-${v.itag}`,
              group: 'SABR',
              label: qLabel,
              type: 'sabr',
              format,
              sabrInfo: { ...sabr.sabr, clientName: sabr.sabr?.clientName || (forceClient ? forceClient.toUpperCase() : 'WEB') },
              videoFmt: v,
              audioFmt: sabrAudio,
              filename: `${safeTitle} [${vidId}] (${qLabel}).${ext}`,
            });
          }
        }
      } else if (direct?.videoStreams?.length) {
        const directAudio = pickAudio((direct.audioStreams || []).filter(a => a.url), format);
        const aBytes = directAudio ? (directAudio.contentLength || (directAudio.bitrate && videoObj.duration ? Math.round((directAudio.bitrate * videoObj.duration) / 8) : 0)) : 0;
        const videos = direct.videoStreams.filter(v => v.url && !v.isSabr && fitsFormat(v, format));
        for (const v of uniqueByRes(videos)) {
          const vBytes = v.contentLength || (v.bitrate && videoObj.duration ? Math.round((v.bitrate * videoObj.duration) / 8) : 0);
          const qLabel = v.qualityLabel || `${v.height}p`;
          options.push({
            id: `adaptive-${v.itag}`,
            group: 'DASH',
            label: qLabel,
            type: 'adaptive',
            format,
            videoStream: v,
            audioStream: directAudio,
            filename: `${safeTitle} [${vidId}] (${qLabel}).${ext}`,
            vBytes,
            aBytes,
          });
        }
      }
    }

    const audioPool = [...(direct?.audioStreams || []), ...(sabr?.audioStreams || [])].filter(a => a.url);
    const anyAudio = pickAudio(audioPool, format);
    if (anyAudio?.url) {
      options.push({
        id: 'audio-only',
        group: 'Audio',
        label: 'Audio',
        type: 'audio',
        format,
        audioStream: anyAudio,
        filename: `${safeTitle} [${vidId}] (Audio).${audioExt}`,
      });
    }

    return options;
  };

  gatherStreams().then(sources => {
    const container = modal.querySelector('#dl-content-container');
    if (!container) return;

    let format = Object.keys(DOWNLOAD_FORMATS).find(f => buildOptions(f, sources).length);
    let options = format ? buildOptions(format, sources) : [];

    if (!options.length) {
      container.innerHTML = `
        <div class="dl-empty">
          <p class="dl-empty-title">No download streams available</p>
          <p class="dl-empty-text">Could not resolve any downloadable stream for this video.</p>
          <button id="dl-err-close" class="modal-btn-primary">Close</button>
        </div>
      `;
      modal.querySelector('#dl-err-close')?.addEventListener('click', close);
      return;
    }

    let selected = options[0];

    const renderSelectOptions = () => {
      let html = '';
      const groups = {};
      for (const opt of options) {
        const grp = opt.group || 'Options';
        (groups[grp] ||= []).push(opt);
      }
      for (const [grpName, grpOpts] of Object.entries(groups)) {
        html += `<optgroup label="${escapeHtml(grpName)}">`;
        for (const opt of grpOpts) {
          const sel = opt.id === selected?.id ? 'selected' : '';
          html += `<option value="${escapeHtml(opt.id)}" ${sel}>${escapeHtml(opt.label)}</option>`;
        }
        html += `</optgroup>`;
      }
      return html;
    };

    container.innerHTML = `
      <div class="dl-preview">
        <img src="${proxyImageUrl(videoObj.thumbnailUrl || '')}" class="dl-preview-thumb" alt="">
        <div class="dl-preview-info">
          <div class="dl-preview-title">${escapeHtml(videoObj.title)}</div>
          <div class="dl-preview-author">${escapeHtml(videoObj.author || '')}</div>
        </div>
      </div>

      <div class="form-group">
        <label for="dl-container-select">Format</label>
        <select id="dl-container-select" class="form-select">
          ${Object.entries(DOWNLOAD_FORMATS).map(([key, f]) => `<option value="${key}" ${key === format ? 'selected' : ''}>${f.label}</option>`).join('')}
        </select>
      </div>

      <div class="form-group">
        <label for="dl-audio-quality">Audio quality</label>
        <select id="dl-audio-quality" class="form-select">
          ${Object.entries(AUDIO_QUALITIES).map(([k, v]) => `<option value="${k}" ${k === audioQuality ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>

      <div class="form-group">
        <label for="dl-format-select">Quality</label>
        <select id="dl-format-select" class="form-select">
          ${renderSelectOptions()}
        </select>
      </div>

      <div id="dl-status-area">
        <div id="dl-progress-box" class="dl-progress" style="display:none;">
          <div class="dl-progress-head">
            <span id="dl-progress-label">Downloading...</span>
            <span id="dl-progress-percent">0%</span>
          </div>
          <div class="dl-progress-track">
            <div id="dl-progress-bar" class="dl-progress-bar" style="width:0%;"></div>
          </div>
          <div class="dl-progress-foot">
            <span id="dl-progress-bytes">0 MB</span>
            <span id="dl-progress-speed"></span>
          </div>
        </div>
        <div id="dl-status-msg" class="dl-status-msg" style="display:none;"></div>
      </div>

      <div class="dl-actions">
        <button id="dl-cancel-btn" class="modal-btn-secondary" style="display:none;">Cancel</button>
        <a id="dl-direct-btn" href="#" download="" class="modal-btn-secondary">
          Direct Download
        </a>
        <button id="dl-start-btn" class="modal-btn-primary">
          ${icon('download', 16, { stroke: 2.5 })}
          <span id="dl-start-btn-text">Download</span>
        </button>
        <button id="dl-done-btn" class="modal-btn-primary" style="display:none;">Done</button>
      </div>
    `;

    const selectEl = container.querySelector('#dl-format-select');
    const formatEl = container.querySelector('#dl-container-select');
    const audioQualityEl = container.querySelector('#dl-audio-quality');
    const startBtn = container.querySelector('#dl-start-btn');
    const startBtnText = container.querySelector('#dl-start-btn-text');
    const directBtn = container.querySelector('#dl-direct-btn');
    const cancelBtn = container.querySelector('#dl-cancel-btn');
    const doneBtn = container.querySelector('#dl-done-btn');
    const progressBox = container.querySelector('#dl-progress-box');
    const progressBar = container.querySelector('#dl-progress-bar');
    const progressPercent = container.querySelector('#dl-progress-percent');
    const progressLabel = container.querySelector('#dl-progress-label');
    const progressBytes = container.querySelector('#dl-progress-bytes');
    const progressSpeed = container.querySelector('#dl-progress-speed');
    const statusMsg = container.querySelector('#dl-status-msg');

    const updateSelectedUI = () => {
      startBtn.disabled = !selected;
      if (selected?.type === 'direct') {
        directBtn.style.display = 'inline-flex';
        directBtn.href = proxyStreamUrl(selected.stream.url, selected.filename);
        directBtn.download = selected.filename;
        startBtnText.textContent = 'Download';
      } else {
        directBtn.style.display = 'none';
        startBtnText.textContent = 'Download';
      }
    };

    updateSelectedUI();

    const rebuildOptions = () => {
      format = formatEl.value;
      audioQuality = audioQualityEl.value;
      options = buildOptions(format, sources);
      selected = options[0] || null;
      selectEl.innerHTML = options.length ? renderSelectOptions() : '<option>No streams for this format</option>';
      updateSelectedUI();
    };
    formatEl.addEventListener('change', rebuildOptions);
    audioQualityEl.addEventListener('change', rebuildOptions);

    selectEl.addEventListener('change', () => {
      const match = options.find(o => o.id === selectEl.value);
      if (match) {
        selected = match;
        updateSelectedUI();
      }
    });

    doneBtn.addEventListener('click', close);

    cancelBtn.addEventListener('click', () => {
      if (abortCtrl) {
        abortCtrl.abort();
        abortCtrl = null;
      }
      progressBox.style.display = 'none';
      selectEl.disabled = formatEl.disabled = audioQualityEl.disabled = false;
      startBtn.style.display = 'inline-flex';
      cancelBtn.style.display = 'none';
      if (selected.type === 'direct') directBtn.style.display = 'inline-flex';
      statusMsg.textContent = 'Download cancelled.';
      statusMsg.style.color = 'var(--text-muted)';
      statusMsg.style.display = 'block';
    });

    const triggerSave = (blob, filename) => {
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(blobUrl);
      }, 3000);
    };

    startBtn.addEventListener('click', async () => {
      selectEl.disabled = formatEl.disabled = audioQualityEl.disabled = true;
      startBtn.style.display = 'none';
      directBtn.style.display = 'none';
      cancelBtn.style.display = 'inline-block';
      progressBox.style.display = 'block';
      statusMsg.style.display = 'none';
      progressBar.style.width = '0%';
      progressBar.style.background = 'var(--accent)';
      progressPercent.textContent = '0%';
      progressLabel.textContent = 'Starting download...';
      progressBytes.textContent = '';
      progressSpeed.textContent = '';

      abortCtrl = new AbortController();
      const startTime = Date.now();

      try {
        if (selected.type === 'direct') {
          progressLabel.textContent = 'Downloading stream...';
          const proxyDownloadUrl = proxyStreamUrl(selected.stream.url, selected.filename);
          const blob = await fetchStreamBlob(proxyDownloadUrl, selected.approxBytes, (received, total) => {
            const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
            progressBar.style.width = total > 0 ? `${pct}%` : '100%';
            progressPercent.textContent = total > 0 ? `${pct}%` : formatBytes(received);
            progressBytes.textContent = total > 0 ? `${formatBytes(received)} / ${formatBytes(total)}` : formatBytes(received);
            const elapsed = (Date.now() - startTime) / 1000;
            if (elapsed > 0.5) progressSpeed.textContent = `${formatBytes(received / elapsed)}/s`;
          }, abortCtrl.signal);
          triggerSave(blob, selected.filename);
        } else if (selected.type === 'adaptive') {
          const videoUrl = proxyStreamUrl(selected.videoStream.url);
          const audioUrl = selected.audioStream?.url ? proxyStreamUrl(selected.audioStream.url) : null;

          const blob = await downloadAdaptive({
            format: selected.format,
            videoUrl,
            audioUrl,
            approxVideoBytes: selected.vBytes,
            approxAudioBytes: selected.aBytes,
            onProgress: (p) => {
              if (p.phase === 'downloading') {
                progressLabel.textContent = 'Downloading video & audio streams...';
                progressBar.style.width = `${p.percent}%`;
                progressPercent.textContent = `${p.percent}%`;
                progressBytes.textContent = p.total > 0 ? `${formatBytes(p.bytes)} / ${formatBytes(p.total)}` : formatBytes(p.bytes);
                const elapsed = (Date.now() - startTime) / 1000;
                if (elapsed > 0.5) progressSpeed.textContent = `${formatBytes(p.bytes / elapsed)}/s`;
              } else if (p.phase === 'merging') {
                progressLabel.textContent = `Merging streams into ${selected.format.toUpperCase()} in browser...`;
                progressBar.style.width = `${p.percent}%`;
                progressPercent.textContent = `${p.percent}%`;
                progressSpeed.textContent = 'Muxing...';
              }
            },
            abortSignal: abortCtrl.signal,
          });

          triggerSave(blob, selected.filename);
        } else if (selected.type === 'sabr') {
          const blob = await downloadSabr({
            format: selected.format,
            videoId: vidId,
            sabrInfo: selected.sabrInfo,
            videoFmt: selected.videoFmt,
            audioFmt: selected.audioFmt,
            duration: videoObj.duration,
            onProgress: (p) => {
              if (p.phase === 'downloading') {
                progressLabel.textContent = 'Downloading streams via SABR...';
                progressBar.style.width = `${p.percent}%`;
                progressPercent.textContent = `${p.percent}%`;
                progressBytes.textContent = formatBytes(p.bytes);
                const elapsed = (Date.now() - startTime) / 1000;
                if (elapsed > 0.5) progressSpeed.textContent = `${formatBytes(p.bytes / elapsed)}/s`;
              } else if (p.phase === 'merging') {
                progressLabel.textContent = `Merging SABR streams into ${selected.format.toUpperCase()} in browser...`;
                progressBar.style.width = `${p.percent}%`;
                progressPercent.textContent = `${p.percent}%`;
                progressSpeed.textContent = 'Muxing...';
              }
            },
            abortSignal: abortCtrl.signal,
          });

          triggerSave(blob, selected.filename);
        } else if (selected.type === 'audio') {
          const audioUrl = proxyStreamUrl(selected.audioStream.url);
          const audioBlob = await fetchStreamBlob(audioUrl, selected.approxBytes, (rec, tot) => {
            const pct = tot > 0 ? Math.min(100, Math.round((rec / tot) * 100)) : 0;
            progressLabel.textContent = 'Downloading audio track...';
            progressBar.style.width = `${pct}%`;
            progressPercent.textContent = `${pct}%`;
            progressBytes.textContent = tot > 0 ? `${formatBytes(rec)} / ${formatBytes(tot)}` : formatBytes(rec);
            const elapsed = (Date.now() - startTime) / 1000;
            if (elapsed > 0.5) progressSpeed.textContent = `${formatBytes(rec / elapsed)}/s`;
          }, abortCtrl.signal);

          progressLabel.textContent = `Converting to ${selected.format.toUpperCase()} in browser...`;
          const blob = await muxBlobs(null, audioBlob, selected.format, (p) => {
            progressBar.style.width = `${Math.round(p * 100)}%`;
            progressPercent.textContent = `${Math.round(p * 100)}%`;
          });
          triggerSave(blob, selected.filename);
        }

        progressBar.style.width = '100%';
        progressBar.style.background = 'var(--success)';
        progressLabel.textContent = 'Complete!';
        progressPercent.textContent = '100%';
        progressSpeed.textContent = '';
        cancelBtn.style.display = 'none';
        doneBtn.style.display = 'inline-block';
      } catch (err) {
        if (err.name === 'AbortError') return;
        progressBox.style.display = 'none';
        selectEl.disabled = formatEl.disabled = audioQualityEl.disabled = false;
        startBtn.style.display = 'inline-flex';
        if (selected.type === 'direct') directBtn.style.display = 'inline-flex';
        cancelBtn.style.display = 'none';
        statusMsg.textContent = `Download error: ${err.message}`;
        statusMsg.style.color = 'var(--danger)';
        statusMsg.style.display = 'block';
      }
    });
  });
}
