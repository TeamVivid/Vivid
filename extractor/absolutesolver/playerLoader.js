import fetch from 'node-fetch';
import { getProxyAgent } from '../proxyManager.js';
import { decipherStream, getSignatureTimestamp } from './decipher.js';

const PLAYER_TTL = 12 * 60 * 60 * 1000;
const playerCache = new Map();
const inflight = new Map();

const CLIENT_PAGES = {
  mweb: {
    pageUrl: 'https://m.youtube.com/',
    defaultUa: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36',
    defaultPath: '/s/player/mweb/player_ias.vflset/en_US/base.js'
  },
  web: {
    pageUrl: 'https://www.youtube.com/',
    defaultUa: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:94.0) Gecko/20100101 Firefox/94.0',
    defaultPath: '/s/player/desktop/player_ias.vflset/en_US/base.js'
  },
  tv: {
    pageUrl: 'https://www.youtube.com/tv',
    defaultUa: 'Mozilla/5.0 (PlayStation; PlayStation 4/12.00) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.00 Safari/605.1.15',
    defaultPath: '/s/player/tv-player-ias.vflset/tv-player-ias.js'
  },
  tv_simply: {
    pageUrl: 'https://www.youtube.com/tv',
    defaultUa: 'Mozilla/5.0 (PlayStation 4 5.55) AppleWebKit/601.2 (KHTML, like Gecko)',
    defaultPath: '/s/player/tv-player-ias.vflset/tv-player-ias.js'
  }
};

const SOLVER_VARIANTS = [
  'player_ias_tcl.vflset/en_US/base.js',
  'tv-player-ias-tcl.vflset/tv-player-ias-tcl.js',
  'player-plasma-ias-phone-tcl-en_US.vflset/base.js'
];

const IAS_VARIANT = 'player_ias.vflset/en_US/base.js';
const usesIas = (clientKey) => clientKey === 'mweb' || clientKey === 'web' || clientKey === 'tv_simply';
const variantsFor = (clientKey) => (usesIas(clientKey) ? [IAS_VARIANT, ...SOLVER_VARIANTS] : SOLVER_VARIANTS);

let playerIdCache = null;

async function discoverPlayerId(clientKey = 'web', userAgent = null) {
  if (playerIdCache && playerIdCache.expires > Date.now()) return playerIdCache.id;
  const agent = getProxyAgent();
  const pages = [
    ['https://www.youtube.com/iframe_api', CLIENT_PAGES.web.defaultUa],
    [(CLIENT_PAGES[clientKey] || CLIENT_PAGES.web).pageUrl, userAgent || (CLIENT_PAGES[clientKey] || CLIENT_PAGES.web).defaultUa],
    ['https://www.youtube.com/', CLIENT_PAGES.web.defaultUa]
  ];
  for (const [url, ua] of pages) {
    try {
      const args = { headers: { 'User-Agent': ua, 'Accept-Language': 'en' } };
      if (agent) args.agent = agent;
      const res = await fetch(url, args);
      if (!res.ok) continue;
      const txt = (await res.text()).replace(/\\\//g, '/');
      const m = txt.match(/\/s\/player\/([0-9a-zA-Z_-]{6,})\//);
      if (m) {
        playerIdCache = { id: m[1], expires: Date.now() + 30 * 60 * 1000 };
        return m[1];
      }
    } catch {}
  }
  return null;
}

export async function discoverPlayerJsPath(clientKey = 'mweb', userAgent = null) {
  const id = await discoverPlayerId(clientKey, userAgent);
  if (id) return `/s/player/${id}/${SOLVER_VARIANTS[0]}`;
  return (CLIENT_PAGES[clientKey] || CLIENT_PAGES.mweb).defaultPath;
}

export async function getPlayerCode(clientKey = 'mweb', userAgent = null) {
  const id = await discoverPlayerId(clientKey, userAgent);
  const cacheKey = `player_code_${id || clientKey}_${usesIas(clientKey) ? 'ias' : 'tcl'}`;
  const cached = playerCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.result;

  if (!inflight.has(cacheKey)) {
    inflight.set(cacheKey, loadPlayerCode(id, clientKey, userAgent, cacheKey).finally(() => inflight.delete(cacheKey)));
  }
  return inflight.get(cacheKey);
}

async function loadPlayerCode(id, clientKey, userAgent, cacheKey) {
  const paths = id
    ? variantsFor(clientKey).map((v) => `/s/player/${id}/${v}`)
    : [(CLIENT_PAGES[clientKey] || CLIENT_PAGES.mweb).defaultPath];
  const agent = getProxyAgent();
  let lastErr = null;
  for (const jsPath of paths) {
    const fullUrl = jsPath.startsWith('http') ? jsPath : `https://www.youtube.com${jsPath}`;
    const fetchArgs = { headers: { 'User-Agent': CLIENT_PAGES.web.defaultUa } };
    if (agent) fetchArgs.agent = agent;
    try {
      const res = await fetch(fullUrl, fetchArgs);
      if (!res.ok) throw new Error(`Fetch player js failed (${res.status}): ${fullUrl}`);
      const code = await res.text();
      const sts = getSignatureTimestamp(code);
      const result = { code, url: fullUrl, path: jsPath, sts, playerId: id };
      playerCache.set(cacheKey, { result, expires: Date.now() + PLAYER_TTL });
      return result;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Could not load player js');
}

export async function decipherFormat(clientKey, fmt, cynToken = null, clientVersion = null) {
  const player = await getPlayerCode(clientKey);
  return decipherStream(clientKey, player.code, fmt, cynToken, clientVersion);
}

export default {
  discoverPlayerJsPath,
  getPlayerCode,
  decipherFormat
};
