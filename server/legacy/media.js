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
import { tmpdir } from 'os';
import { join } from 'path';
import { createReadStream, promises as fsp, existsSync } from 'fs';
import { randomBytes } from 'crypto';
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
  const pick = (r) => {
    const l = (r && r.combinedStreams) || [];
    return { s: r, f: l.find((x) => Number(x.itag) === 18 && x.url) || l.find((x) => x && x.url) };
  };
  const primary = await extractor.getStreamUrls(id, {}).catch((e) => ({ error: e.message }));
  let { s, f } = pick(primary);
  if (!f && typeof extractor.getItag18Fallback === 'function') {
    const firstErr = s && s.error;
    const fb = pick(await extractor.getItag18Fallback(id).catch((e) => ({ error: e.message })));
    if (fb.f) ({ s, f } = fb);
    else console.warn('[media] itag18 failed for', id, '|', firstErr, '|', fb.s && fb.s.error);
  }
  if (!f || !f.url) {
    const err = new Error((s && s.error) || 'No combined (itag 18) stream available');
    err.streams = primary;
    throw err;
  }
  let duration = (Number(s.duration) || 0) / 1000;
  if (!duration && f.approxDurationMs) duration = Number(f.approxDurationMs) / 1000;
  const info = { url: f.url, duration, exp: Date.now() + 10 * 60 * 1000 };
  cache.set(id, info);
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return info;
}
export const getItag18 = async (extractor, id) => (await getItag18Info(extractor, id)).url;

export const proxyStreamPath = (url) => '/api/v1/proxy/stream?url=' + q(url);

const MERGE_ON = process.env.VIVID_MERGE_FALLBACK !== '0';
const MERGE_FRAG = process.env.VIVID_MERGE_FRAG === '1';
const MERGE_PREFIX = 'vivid-mp4-';
const MERGE_TTL = 30 * 60 * 1000;
const MERGE_MAX_FILES = 20;
const merged = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function pickMergeStreams(st) {
  const vids = (st && st.videoStreams) || [];
  const auds = (st && st.audioStreams) || [];
  if (!vids.length || !auds.length) return null;
  const h = (v) => Number(v.height) || 0;
  const avc = vids.filter((v) => /avc1/.test(v.mimeType || ''));
  const pool = avc.length ? avc : vids;
  const video = pool.find((v) => h(v) === 360) ||
    [...pool].sort((a, b) => Math.abs(h(a) - 360) - Math.abs(h(b) - 360) || h(b) - h(a))[0];
  const aac = auds.filter((a) => /mp4a/.test(a.mimeType || ''));
  const audio = (aac.length ? aac : auds).slice().sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0))[0];
  return { video, audio };
}
function sizeBoundFor(st, video, audio, copy) {
  const vl = Number(video.contentLength) || 0;
  const al = Number(audio.contentLength) || 0;
  if (copy && vl && al) return Math.ceil((vl + al) * 1.03) + 262144;
  const dur = (Number(st.duration) || Number(video.approxDurationMs) || 0) / 1000;
  if (!dur) return 0;
  return Math.ceil(dur * (1200000 + 96000) / 8 * 1.05) + 524288;
}

function startMerge(id, st) {
  const pick = pickMergeStreams(st);
  if (!pick) throw new Error('No video/audio streams to merge');
  const { video, audio } = pick;
  if (jobs >= MAX_JOBS) throw new Error('Too many encodes running, try again in a moment');
  const vCopy = /avc1/.test(video.mimeType || '') && Number(video.height) === 360;
  const aCopy = /mp4a/.test(audio.mimeType || '');
  const total = MERGE_FRAG ? sizeBoundFor(st, video, audio, vCopy && aCopy) : 0;
  const vArgs = vCopy ? ['-c:v', 'copy'] : [
    '-vf', 'scale=-2:360', '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main',
    '-pix_fmt', 'yuv420p', '-crf', '26', '-maxrate', '1200k', '-bufsize', '2400k'];
  const aArgs = aCopy ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '96k', '-ar', '44100', '-ac', '2'];
  const file = join(tmpdir(), MERGE_PREFIX + id + '-' + randomBytes(4).toString('hex') + '.mp4');
  const inp = (u) => `http://127.0.0.1:${PORT()}${proxyStreamPath(u)}`;
  const mux = total
    ? ['-movflags', 'frag_keyframe+empty_moov+default_base_moof']
    : ['-movflags', '+faststart'];
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-i', inp(video.url), '-i', inp(audio.url), '-map', '0:v:0', '-map', '1:a:0',
    ...vArgs, ...aArgs, '-shortest', ...mux, '-f', 'mp4', file];
  const entry = { file, total, done: false, actual: 0, error: null, exp: Date.now() + MERGE_TTL };
  let resolveP; let rejectP;
  entry.promise = new Promise((rs, rj) => { resolveP = rs; rejectP = rj; });
  entry.promise.catch(() => {});
  jobs++;
  let err = '';
  let ff;
  const fail = (e) => { entry.error = e; merged.delete(id); fsp.unlink(file).catch(() => {}); rejectP(e); };
  try { ff = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) { jobs--; throw new Error('ffmpeg missing'); }
  const kill = setTimeout(() => { try { ff.kill('SIGKILL'); } catch (e) {} }, 15 * 60 * 1000);
  ff.stderr.on('data', (d) => { err = String(d).trim().split('\n')[0]; console.warn('[merge]', err); });
  ff.on('error', () => { clearTimeout(kill); jobs--; fail(new Error('ffmpeg missing')); });
  ff.on('close', async (code) => {
    clearTimeout(kill);
    jobs--;
    try {
      const size = (await fsp.stat(file)).size;
      if (code !== 0 || !size) throw new Error(err || 'merge failed');
      if (entry.total && size > entry.total) console.warn('[merge] output larger than declared size', id, size, entry.total);
      entry.actual = size;
      entry.done = true;
      entry.exp = Date.now() + MERGE_TTL;
      resolveP(file);
    } catch (e) { fail(e); }
  });
  return entry;
}

function getMerged(id, st) {
  const now = Date.now();
  for (const [k, v] of merged) if (v.exp < now && v.done) { merged.delete(k); fsp.unlink(v.file).catch(() => {}); }
  const hit = merged.get(id);
  if (hit && (!hit.done || existsSync(hit.file))) return hit;
  const entry = startMerge(id, st);
  merged.set(id, entry);
  while (merged.size > MERGE_MAX_FILES) {
    const [k, v] = merged.entries().next().value;
    merged.delete(k);
    if (v.done) fsp.unlink(v.file).catch(() => {});
  }
  return entry;
}
function serveGrowing(req, res, entry, id) {
  const total = entry.total;
  let start = 0;
  let end = total - 1;
  let status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (m && (m[1] || m[2])) {
    if (m[1] === '') start = Math.max(0, total - Number(m[2]));
    else { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
    if (start > end || start >= total) {
      res.writeHead(416, { 'Content-Range': `bytes */${total}` });
      return res.end();
    }
    status = 206;
  }
  const headers = {
    'Content-Type': 'video/mp4',
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
    'Content-Disposition': `inline; filename="${id}.mp4"`,
  };
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${total}`;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  let closed = false;
  res.on('close', () => { closed = true; });
  (async () => {
    let fh = null;
    try {
      let pos = start;
      for (let i = 0; !fh && !closed; i++) {
        try { fh = await fsp.open(entry.file, 'r'); } catch (e) {
          if (entry.error || i > 600) throw e;
          await sleep(50);
        }
      }
      while (!closed && pos <= end) {
        if (entry.error) throw entry.error;
        const avail = entry.done ? Math.min(entry.actual, total) : (await fh.stat()).size;
        let chunk = null;
        if (pos < avail) {
          const n = Math.min(avail - pos, end - pos + 1, 256 * 1024);
          const buf = Buffer.allocUnsafe(n);
          const { bytesRead } = await fh.read(buf, 0, n, pos);
          if (bytesRead) chunk = buf.subarray(0, bytesRead);
        } else if (entry.done) {
          const off = pos - entry.actual;
          const padLen = total - entry.actual;
          const n = Math.min(end - pos + 1, 64 * 1024);
          const buf = Buffer.alloc(n);
          if (padLen >= 8) {
            for (let i = 0; i < n; i++) {
              const o = off + i;
              if (o < 4) buf[i] = (padLen >>> (8 * (3 - o))) & 255;
              else if (o < 8) buf[i] = 'free'.charCodeAt(o - 4);
            }
          }
          chunk = buf;
        }
        if (!chunk) { await sleep(40); continue; }
        pos += chunk.length;
        if (!res.write(chunk) && !closed) await new Promise((r) => { res.once('drain', r); res.once('close', r); });
      }
      if (!closed) res.end();
    } catch (e) {
      res.destroy();
    } finally {
      if (fh) fh.close().catch(() => {});
    }
  })();
}

router.get('/media/:file', async (req, res) => {
  const id = String(req.params.file).replace(/\.mp4$/, '');
  if (!isVideoId(id)) return res.status(400).send('Bad id');
  try {
    const url = await getItag18(req.extractor, id);
    return pipeLocal(PORT(), proxyStreamPath(url), req, res, { filename: id + '.mp4' });
  } catch (e) {
    if (!MERGE_ON || !e.streams) return res.status(502).send(e.message);
    try {
      const entry = getMerged(id, e.streams);
      if (entry.total) return serveGrowing(req, res, entry, id);
      const file = await entry.promise;
      res.sendFile(file, {
        acceptRanges: true, etag: false, lastModified: false,
        headers: { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store', 'Content-Disposition': `inline; filename="${id}.mp4"` },
      }, (err) => { if (err && !res.headersSent) res.status(502).send('Stream failed'); });
    } catch (e2) {
      res.status(e2.message.startsWith('Too many') ? 503 : 502).send(e.message + ' | merge: ' + e2.message);
    }
  }
});

const PRESETS = {
  wii: { h: WII_HEIGHT, v: '350k', ab: '64k', ar: '22050', ac: '1', fps: '15' },
  flv: { h: Number(process.env.VIVID_FLV_HEIGHT) || 360, v: '900k', ab: '96k', ar: '44100', ac: '2', fps: '25', sized: true },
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


const PORT = () => Number(process.env.PORT) || 3067;
const WMV_ON = process.env.VIVID_WMV !== '0';
const VIDEO_WMV2 = ['-vf', 'scale=640:-2', '-c:v', 'wmv2', '-vtag', 'WMV2', '-b:v', '1000k', '-r', '25'];
const TMP_PREFIX = 'vivid-wmv-';

const downloadName = (title, id, ext) => {
  const base = String(title || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return (base || id) + ext;
};
const disposition = (name) => {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const utf = encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf}`;
};

async function prepareDownload(req, res, id) {
  if (!WMV_ON) { res.status(404).send('Disabled'); return null; }
  if (!isVideoId(id)) { res.status(400).send('Bad id'); return null; }
  if (jobs >= MAX_JOBS) { res.status(503).send('Too many encodes running, try again in a moment'); return null; }
  jobs++;
  let released = false;
  const release = () => { if (!released) { released = true; jobs--; } };
  try {
    const { url } = await getItag18Info(req.extractor, id);
    return { input: `http://127.0.0.1:${PORT()}${proxyStreamPath(url)}`, release };
  } catch (e) {
    release();
    res.status(502).send(e.message);
    return null;
  }
}

router.get('/wmv/:file', async (req, res) => {
  const id = String(req.params.file).replace(/\.wmv$/, '');
  const job = await prepareDownload(req, res, id);
  if (!job) return;
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', job.input, ...VIDEO_WMV2,
  '-c:a', 'wmav2', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-f', 'asf', 'pipe:1'];
  let ff;
  try { ff = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { job.release(); return res.status(500).send('ffmpeg missing'); }
  ff.on('error', () => { job.release(); if (!res.headersSent) res.status(500).send('ffmpeg missing'); else res.end(); });
  ff.on('close', () => { job.release(); res.end(); });
  ff.stderr.on('data', (d) => console.warn('[wmv]', String(d).trim().split('\n')[0]));
  res.writeHead(200, {
    'Content-Type': 'video/x-ms-wmv',
    'Content-Disposition': disposition(downloadName(req.query.n, id, '.wmv')),
                'Cache-Control': 'no-store', 'Accept-Ranges': 'none',
  });
  ff.stdout.pipe(res);
  res.on('close', () => { try { ff.kill('SIGKILL'); } catch (e) {} });
});


router.get('/avi/:file', async (req, res) => {
  const id = String(req.params.file).replace(/\.avi$/, '');
  const job = await prepareDownload(req, res, id);
  if (!job) return;
  const tmp = join(tmpdir(), TMP_PREFIX + randomBytes(8).toString('hex') + '.avi');
  const cleanup = () => { fsp.unlink(tmp).catch(() => {}); };
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', job.input, ...VIDEO_WMV2,
  '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', '-ac', '2', '-f', 'avi', tmp];
  let ff;
  try { ff = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] }); } catch (e) { job.release(); return res.status(500).send('ffmpeg missing'); }
  let gone = false;
  res.on('close', () => { gone = true; try { ff.kill('SIGKILL'); } catch (e) {} });
  ff.stderr.on('data', (d) => console.warn('[avi]', String(d).trim().split('\n')[0]));
  ff.on('error', () => { job.release(); cleanup(); if (!res.headersSent) res.status(500).send('ffmpeg missing'); });
  ff.on('close', async (code) => {
    job.release();
    if (gone) return cleanup();
    try {
      const st = await fsp.stat(tmp);
      if (code !== 0 || !st.size) throw new Error('encode failed');
      res.writeHead(200, {
        'Content-Type': 'video/x-msvideo',
        'Content-Length': String(st.size),
                    'Content-Disposition': disposition(downloadName(req.query.n, id, '.avi')),
                    'Cache-Control': 'no-store', 'Accept-Ranges': 'none',
      });
      const rs = createReadStream(tmp);
      rs.on('error', () => res.destroy());
      rs.on('close', cleanup);
      res.on('close', () => rs.destroy());
      rs.pipe(res);
    } catch (e) {
      cleanup();
      if (!res.headersSent) res.status(502).send('Encoding failed');
    }
  });
});

fsp.readdir(tmpdir()).then((names) => Promise.all(names.filter((n) => n.startsWith(TMP_PREFIX) || n.startsWith(MERGE_PREFIX)).map(async (n) => {
  try { const p = join(tmpdir(), n); if (Date.now() - (await fsp.stat(p)).mtimeMs > 3600000) await fsp.unlink(p); } catch (e) {}
}))).catch(() => {});

export default router;
