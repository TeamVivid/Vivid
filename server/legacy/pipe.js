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

import http from 'http';

export function pipeLocal(port, path, req, res, { filename = 'video.mp4' } = {}) {
  const headers = {};
  if (req.headers.range) headers.range = req.headers.range;
  const up = http.get({ host: '127.0.0.1', port, path, headers }, (r) => {
    const out = {
      'Content-Type': 'video/mp4',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Cache-Control': 'no-store',
      'Accept-Ranges': r.headers['accept-ranges'] || 'bytes',
    };
    if (r.headers['content-length']) out['Content-Length'] = r.headers['content-length'];
    if (r.headers['content-range']) out['Content-Range'] = r.headers['content-range'];
    res.writeHead(r.statusCode === 206 ? 206 : r.statusCode >= 400 ? 502 : 200, out);
    r.pipe(res);
    res.on('close', () => r.destroy());
  });
  up.on('error', () => { if (!res.headersSent) res.status(502).send('Stream failed'); else res.end(); });
  res.on('close', () => up.destroy());
}
