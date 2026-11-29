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
import { spawn } from 'child_process';
import { isVideoId, q } from './html.js';
import { pipeLocal } from './pipe.js';
import { streamFlv, sizeBound } from './flvstream.js';

const router = Router();
const cache = new Map();
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const WII_HEIGHT = Number(process.env.VIVID_WII_HEIGHT) || 140;
const MAX_JOBS = Number(process.env.VIVID_WII_MAX_JOBS) || 3;
const MAX_SIZED_BYTES = 1024 * 1024 * 1024;
let jobs = 0;

export async function getItag18Info(extractor, id) {
  const hit = cache.get(id);
  if (hit && hit.exp > Date.now()) return hit;
  const s = await extractor.getStreamUrls(id, {});
  const list = (s && s.combinedStreams) || [];
  const f = list.find((x) => Number(x.itag) === 18) || list[0];
  if (!f || !f.url) throw new Error((s && s.error) || 'No combined (itag 18) stream available');
  let duration = (Number(s.duration) || 0) / 1000;
  if (!duration && f.approxDurationMs) duration = Number(f.approxDurationMs) / 1000;
  const info = { url: f.url, duration, exp: Date.now() + 10 * 60 * 1000 };
  cache.set(id, info);
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return info;
}
export const getItag18 = async (extractor, id) => (await getItag18Info(extractor, id)).url;

export const proxyStreamPath = (url) => '/api/v1/proxy/stream?url=' + q(url);

router.get('/media/:file', async (req, res) => {
  const id = String(req.params.file).replace(/\.mp4$/, '');
  if (!isVideoId(id)) return res.status(400).send('Bad id');
  try {
    const url = await getItag18(req.extractor, id);
    pipeLocal(Number(process.env.PORT) || 3067, proxyStreamPath(url), req, res, { filename: id + '.mp4' });
  } catch (e) {
    res.status(502).send(e.message);
  }
});

const PRESETS = {
  wii: { h: WII_HEIGHT, v: '350k', ab: '64k', ar: '22050', ac: '1', fps: '15' },
  flv: { h: Number(process.env.VIVID_FLV_HEIGHT) || 360, v: '900k', ab: '96k', ar: '44100', ac: '2', fps: '25', sized: process.env.VIVID_FLV_SIZED === '1' },
};

async function transcode(req, res, id, preset) {
  if (!isVideoId(id)) return res.status(400).send('Bad id');
  if (jobs >= MAX_JOBS) return res.status(503).send('Too many encodes running, try again in a moment');
  let url;
  let duration = 0;
  try { ({ url, duration } = await getItag18Info(req.extractor, id)); } catch (e) { return res.status(502).send(e.message); }

  const input = `http://127.0.0.1:${Number(process.env.PORT) || 3067}${proxyStreamPath(url)}`;
  const enc = [
    '-vf', `scale=-2:${preset.h}`, '-r', preset.fps,
    '-c:v', 'flv1', '-b:v', preset.v, '-g', '30',
    '-c:a', 'libmp3lame', '-b:a', preset.ab, '-ar', preset.ar, '-ac', preset.ac,
  ];
  const vb = parseInt(preset.v, 10) * 1000;
  const ab = parseInt(preset.ab, 10) * 1000;
  const sizedBound = preset.sized && duration > 0 ? sizeBound(duration, vb, ab) : 0;
  if (sizedBound > 0 && sizedBound <= MAX_SIZED_BYTES) {
    jobs++;
    let released = false;
    const release = () => { if (!released) { released = true; jobs--; } };
    return streamFlv(res, {
      ffmpeg: FFMPEG, input, duration, bound: sizedBound, onDone: release,
      args: [...enc, '-minrate', preset.v, '-maxrate', preset.v, '-bufsize', String(Math.round(vb * 1.0))],
    });
  }
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', input, ...enc, '-f', 'flv', '-flvflags', 'no_duration_filesize', 'pipe:1'];
  let ff;
  try { ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { return res.status(500).send('ffmpeg missing'); }
  jobs++;
  let done = false;
  const finish = () => { if (!done) { done = true; jobs--; } };
  ff.on('error', () => { finish(); if (!res.headersSent) res.status(500).send('ffmpeg missing'); else res.end(); });
  ff.on('close', () => { finish(); res.end(); });
  ff.stderr.on('data', (d) => console.warn('[flv]', String(d).trim()));
  res.writeHead(200, { 'Content-Type': 'video/x-flv', 'Cache-Control': 'no-store', 'Accept-Ranges': 'none' });
  ff.stdout.pipe(res);
  res.on('close', () => { try { ff.kill('SIGKILL'); } catch (e) {} });
}

router.get('/wii/:file', (req, res) => transcode(req, res, String(req.params.file).replace(/\.flv$/, ''), PRESETS.wii));
router.get('/flv/:file', (req, res) => transcode(req, res, String(req.params.file).replace(/\.flv$/, ''), PRESETS.flv));

export default router;
