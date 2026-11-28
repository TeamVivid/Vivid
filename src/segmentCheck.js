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

export const SEGMENT_RETRIES = 3;

export function isValidFmp4Segment(buf) {
  if (!buf || buf.length < 16) return false;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let pos = 0;
  let moof = false;
  let mdat = false;
  while (pos < buf.length) {
    if (pos + 8 > buf.length) return false;
    let size = view.getUint32(pos);
    let head = 8;
    const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
    if (size === 1) {
      if (pos + 16 > buf.length) return false;
      size = Number(view.getBigUint64(pos + 8));
      head = 16;
    } else if (size === 0) {
      size = buf.length - pos;
    }
    if (size < head || pos + size > buf.length) return false;
    if (type === 'moof') moof = true;
    else if (type === 'mdat') mdat = true;
    pos += size;
  }
  return moof && mdat;
}

export const isMp4Mime = (mime) => /mp4/i.test(mime || '');

export function corruptError(message) {
  const err = new Error(message);
  err.corrupt = true;
  return err;
}
