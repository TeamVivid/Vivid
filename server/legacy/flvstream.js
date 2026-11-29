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

import { spawn } from 'child_process';

const PAD_MIN = 28;
const MAX_TAG = 16 * 1024 * 1024 - 64;

export function sizeBound(duration, vbps, abps) {
  return Math.ceil(duration * (vbps + abps) / 8 * 1.07) + 8192;
}

function writeDouble(buf, key, value) {
  const k = Buffer.concat([Buffer.from([0x00, key.length]), Buffer.from(key, 'latin1'), Buffer.from([0x00])]);
  const i = buf.indexOf(k);
  if (i >= 0 && i + k.length + 8 <= buf.length) buf.writeDoubleBE(value, i + k.length);
}

function padHeader(len) {
  const dataSize = 8 + 5 + len;
  const h = Buffer.alloc(11 + 8 + 5);
  h[0] = 0x12;
  h.writeUIntBE(dataSize, 1, 3);
  h[11] = 0x02; h.writeUInt16BE(5, 12); h.write('onPad', 14, 'latin1');
  h[19] = 0x0c; h.writeUInt32BE(len, 20);
  return h;
}

function writeAll(res, buf) {
  return new Promise((resolve) => {
    if (res.destroyed || res.writableEnded) return resolve();
    if (res.write(buf)) return resolve();
    res.once('drain', resolve);
    res.once('close', resolve);
  });
}

async function writePad(res, remaining) {
  while (remaining > 0) {
    let tag = Math.min(remaining, MAX_TAG + 28);
    if (remaining - tag > 0 && remaining - tag < PAD_MIN) tag = remaining - PAD_MIN;
    const len = tag - 28;
    await writeAll(res, padHeader(len));
    let left = len;
    const zeros = Buffer.alloc(65536);
    while (left > 0) {
      const n = Math.min(left, zeros.length);
      await writeAll(res, n === zeros.length ? zeros : zeros.subarray(0, n));
      left -= n;
    }
    const prev = Buffer.alloc(4);
    prev.writeUInt32BE(11 + (8 + 5 + len), 0);
    await writeAll(res, prev);
    remaining -= tag;
  }
}

export function streamFlv(res, { ffmpeg, input, args, duration, bound, onDone }) {
  const ff = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-i', input, ...args, '-f', 'flv', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const limit = bound - PAD_MIN;
  let written = 0;
  let head = Buffer.alloc(0);
  let headDone = false;
  let finished = false;

  res.writeHead(200, { 'Content-Type': 'video/x-flv', 'Content-Length': String(bound), 'Cache-Control': 'no-store', 'Accept-Ranges': 'none' });

  const end = async () => {
    if (finished) return;
    finished = true;
    if (!written && !head.length) { onDone && onDone(); return res.destroy(); }
    if (!headDone && head.length) { writeDouble(head, 'duration', duration); writeDouble(head, 'filesize', bound); written += head.length; await writeAll(res, head); }
    if (written < bound) await writePad(res, bound - written);
    res.end();
    onDone && onDone();
  };

  ff.stderr.on('data', (d) => console.warn('[flv]', String(d).trim().split('\n')[0]));
  ff.on('error', () => { finished = true; onDone && onDone(); res.destroy(); });
  ff.on('close', () => { end(); });
  res.on('close', () => { try { ff.kill('SIGKILL'); } catch (e) {} if (!finished) { finished = true; onDone && onDone(); } });

  ff.stdout.on('data', (chunk) => {
    if (finished) return;
    if (!headDone) {
      head = Buffer.concat([head, chunk]);
      if (head.length < 2048) return;
      headDone = true;
      writeDouble(head, 'duration', duration);
      writeDouble(head, 'filesize', bound);
      chunk = head; head = Buffer.alloc(0);
    }
    if (written + chunk.length > limit) {
      chunk = chunk.subarray(0, Math.max(0, limit - written));
      ff.kill('SIGKILL');
    }
    written += chunk.length;
    if (chunk.length && !res.write(chunk)) { ff.stdout.pause(); res.once('drain', () => ff.stdout.resume()); }
  });
}
