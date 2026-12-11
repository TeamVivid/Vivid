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

const UNITS = [
  [/second|sekunde|seconde|second[oi]|segundo|秒/, 1],
  [/minute|minuto|minuti|分/, 60],
  [/hour|stunde|heure|\bor[ae]\b|hora|時間/, 3600],
  [/day|\btag|jour|giorn|d[ií]a|日/, 86400],
  [/week|woche|semaine|settiman|semana|週間/, 604800],
  [/month|monat|mois|mes[ei]|\bmes\b|か月|ヶ月|カ月/, 2629800],
  [/year|jahr|\bans?\b|ann[oi]|años?|年/, 31557600],
];

export function ageSeconds(text) {
  const str = String(text || '').toLowerCase();
  const match = str.match(/(\d+)\s*(\D+)/);
  if (match) {
    const unit = UNITS.find(([re]) => re.test(match[2]));
    if (unit) return Number(match[1]) * unit[1];
  }
  const date = Date.parse(str.replace(/^[a-z ]*?(?=[a-z]{3,9}\.? \d)/, ''));
  return Number.isNaN(date) ? null : Math.max(0, (Date.now() - date) / 1000);
}

async function inBatches(items, size, task) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(task));
  }
}

export function createSubsFeed(channelIds, { getChannel, getMore }) {
  const channels = channelIds.map(id => ({ id, queue: [], token: '', author: {}, age: 0, started: false }));
  const seen = new Set();
  let failed = 0;

  const add = (channel, videos) => {
    for (const video of videos) {
      const id = video?.videoId || video?.id;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const age = ageSeconds(video.publishDate);
      if (age !== null) channel.age = Math.max(channel.age, age);
      for (const [key, value] of Object.entries(channel.author)) video[key] ||= value;
      video.authorUrl ||= `/channel/${video.authorId}`;
      channel.queue.push({ video, age: age ?? channel.age });
    }
    channel.queue.sort((a, b) => a.age - b.age);
  };

  const refill = async (channel) => {
    try {
      if (!channel.started) {
        channel.started = true;
        const data = await getChannel(channel.id);
        if (data.error && !data.videos?.length) failed++;
        channel.author = { author: data.name, authorId: data.id || channel.id, verified: data.verified };
        channel.token = data.videosContinuationToken || '';
        add(channel, data.videos || []);
      } else {
        const token = channel.token;
        channel.token = '';
        const data = await getMore(channel.id, token);
        channel.token = data.continuationToken !== token ? data.continuationToken || '' : '';
        add(channel, data.items || []);
      }
    } catch {
      failed++;
    }
  };

  const needsData = () => channels.filter(c => !c.queue.length && (!c.started || c.token));

  return {
    async next(count) {
      const out = [];
      while (out.length < count) {
        const empty = needsData();
        if (empty.length) {
          await inBatches(empty, 6, refill);
          continue;
        }
        let best = null;
        for (const c of channels) {
          if (c.queue.length && (!best || c.queue[0].age < best.queue[0].age)) best = c;
        }
        if (!best) break;
        out.push(best.queue.shift().video);
      }
      return out;
    },
    hasMore: () => channels.some(c => c.queue.length || c.token || !c.started),
    failedCount: () => failed,
  };
}
