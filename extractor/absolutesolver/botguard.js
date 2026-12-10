import { Agent, setGlobalDispatcher } from 'undici';
import { JSDOM } from 'jsdom';
import { getCachedItem, setCachedItem } from '../storage.js';
import { getProxyAgent } from '../proxyManager.js';
import { getCookieHeader, getAuthHeader } from '../cookies.js';
import { WEB, MWEB, TVHTML5, TVHTML5_SIMPLY } from '../constants.js';

try {
  setGlobalDispatcher(new Agent({ maxHeaderSize: 65536 }));
} catch {}

const GOOG_API_KEY = 'AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw';
const BG_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36(KHTML, like Gecko)';

export function base64ToU8(base64) {
  let mod = base64.replace(/-/g, '+').replace(/_/g, '/');
  while (mod.length % 4) mod += '=';
  const binary = atob(mod);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function u8ToBase64(u8, websafe = true) {
  let binary = '';
  for (let i = 0; i < u8.length; i++) binary += String.fromCharCode(u8[i]);
  let b64 = btoa(binary);
  if (websafe) {
    b64 = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  return b64;
}

export function createColdStartCynToken(contentBinding = '', clientState = 1) {
  const cbBytes = new TextEncoder().encode(contentBinding);
  const ts = Math.floor(Date.now() / 1000);
  const r0 = Math.floor(Math.random() * 256);
  const r1 = Math.floor(Math.random() * 256);
  const header = [
    r0, r1,
    0, clientState & 0xFF,
    (ts >> 24) & 0xFF,
    (ts >> 16) & 0xFF,
    (ts >> 8) & 0xFF,
    ts & 0xFF
  ];
  const packet = new Uint8Array(2 + header.length + cbBytes.length);
  packet[0] = 34;
  packet[1] = header.length + cbBytes.length;
  packet.set(header, 2);
  packet.set(cbBytes, 2 + header.length);
  const keys = [r0, r1];
  for (let i = 2; i < packet.length; i++) {
    packet[i] ^= keys[(i - 2) % 2];
  }
  return u8ToBase64(packet, true);
}

export function descrambleChallenge(scrambledChallenge) {
  const buffer = base64ToU8(scrambledChallenge);
  if (buffer.length) return new TextDecoder().decode(buffer.map((b) => b + 97));
}

export function parseChallengeData(rawData) {
  let challengeData = [];
  if (rawData.length > 1 && typeof rawData[1] === 'string') {
    const descrambled = descrambleChallenge(rawData[1]);
    challengeData = JSON.parse(descrambled || '[]');
  } else if (rawData.length && typeof rawData[0] === 'object') {
    challengeData = rawData[0];
  }
  const [messageId, wrappedScript, wrappedUrl, interpreterHash, program, globalName] = challengeData;
  const script = Array.isArray(wrappedScript) ? wrappedScript.find(v => v && typeof v === 'string') : wrappedScript;
  return { messageId, interpreterHash, program, globalName, script };
}

async function getChallenge(clientKey, clientVersion, userAgent) {
  const isTv = clientKey === 'tv' || clientKey === 'tvhtml5' || clientKey === 'tv_simply' || clientKey === 'tvhtml5_simply';
  const isMweb = clientKey === 'mweb';
  const agent = getProxyAgent();
  const cookieHeader = getCookieHeader() || process.env.YT_COOKIE_HEADER || '';

  if (isTv) {
    const tvUa = 'Mozilla/5.0 (Linux arm64-v8a; Android 10) Cobalt/25.lts.30.1034958-gold (unlike Gecko) v8/8.8.278.17-jit gles Starboard/15, Sony_ATV_sdm845_13140765/52.1.C.0.268 (KDDI, SOV38) com.google.android.youtube.tv/5.30.301';
    const effectiveTvUa = userAgent && userAgent.includes('Cobalt') ? userAgent : tvUa;
    const tvHdrs = {
      'User-Agent': effectiveTvUa,
      'Origin': 'https://www.youtube.com',
      'Referer': 'https://www.youtube.com/tv'
    };
    if (cookieHeader) {
      tvHdrs['Cookie'] = cookieHeader;
    }
    const fetchArgs = { headers: tvHdrs };
    if (agent) fetchArgs.agent = agent;

    const res = await fetch('https://www.youtube.com/tv_config?action_get_config=true&client=lb4&theme=cl', fetchArgs);
    if (!res.ok) throw new Error(`tv_config failed: ${res.status}`);
    let txt = await res.text();
    if (txt.startsWith(")]}'")) txt = txt.slice(4).trim();
    const data = JSON.parse(txt);
    if (!data.challengeParams?.R) throw new Error('No challengeParams.R in tv_config');
    const r = JSON.parse(data.challengeParams.R);
    const bg = r.bgChallenge;
    if (!bg) throw new Error('No bgChallenge in tv_config');

    const reqKey = data.challengeRequestKey || 'O43z0dpjhgX20SCx4KAo';
    const interpUrl = 'https:' + (bg.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue || '');
    let scriptText = await getCachedItem(`bg_interp_${bg.interpreterHash}`);
    if (!scriptText) {
      const sArgs = {};
      if (agent) sArgs.agent = agent;
      const scriptRes = await fetch(interpUrl, sArgs);
      if (!scriptRes.ok) throw new Error(`Fetch interpreter script failed: ${scriptRes.status}`);
      scriptText = await scriptRes.text();
      await setCachedItem(`bg_interp_${bg.interpreterHash}`, scriptText, 7 * 86400 * 1000);
    }

    return {
      interpreterHash: bg.interpreterHash,
      program: bg.program,
      globalName: bg.globalName,
      script: scriptText,
      challenge: r.challenge,
      requestKey: reqKey
    };
  }

  const clientName = isMweb ? 'MWEB' : 'WEB';
  const clientId = isMweb ? '2' : '1';
  const origin = isMweb ? 'https://m.youtube.com' : 'https://www.youtube.com';

  if (!isMweb) {
    try {
      const pageFetchArgs = {
        headers: {
          'User-Agent': userAgent,
          'Accept-Language': 'en-US,en;q=0.9',
          'Origin': origin,
          'Referer': origin + '/',
        }
      };
      if (agent) pageFetchArgs.agent = agent;
      const pageRes = await fetch('https://www.youtube.com', pageFetchArgs);
      if (pageRes.ok) {
        const pageHtml = await pageRes.text();
        const ytcfgMatch = pageHtml.match(/ytcfg\.set\(({.+?})\);/s);
        const attMatch = pageHtml.match(/window\.ytAtN\(\s*({[\s\S]*?})\s*\)/);
        if (attMatch) {
          const raw = new Function('return ' + attMatch[1])();
          const r = typeof raw.R === 'string' ? JSON.parse(raw.R) : raw.R;
          const bg = r?.bgChallenge;
          if (bg?.program && bg?.interpreterUrl) {
            const ytcfg = ytcfgMatch ? JSON.parse(ytcfgMatch[1]) : null;
            const interpUrl = 'https:' + (bg.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue || '');
            let scriptText = await getCachedItem(`bg_interp_${bg.interpreterHash}`);
            if (!scriptText) {
              const sArgs = {};
              if (agent) sArgs.agent = agent;
              const scriptRes = await fetch(interpUrl, sArgs);
              if (scriptRes.ok) {
                scriptText = await scriptRes.text();
                await setCachedItem(`bg_interp_${bg.interpreterHash}`, scriptText, 7 * 86400 * 1000);
              }
            }
            if (scriptText) {
              return {
                interpreterHash: bg.interpreterHash,
                program: bg.program,
                globalName: bg.globalName,
                script: scriptText,
                challenge: r.challenge,
                requestKey: raw.challengeRequestKey || 'O43z0dpjhgX20SCx4KAo',
                ytcfg
              };
            }
          }
        }
      }
    } catch {}
  }

  const attHdrs = {
    'Content-Type': 'application/json',
    'User-Agent': userAgent,
    'X-YouTube-Client-Name': clientId,
    'X-YouTube-Client-Version': clientVersion,
    'Origin': origin,
    'Referer': origin + '/',
  };
  if (cookieHeader) {
    attHdrs['Cookie'] = cookieHeader;
  }
  const authHeader = getAuthHeader(origin) || process.env.YT_AUTH_HEADER;
  if (authHeader) {
    attHdrs['Authorization'] = authHeader;
    attHdrs['X-Origin'] = origin;
    attHdrs['X-Goog-AuthUser'] = '0';
  }

  const fetchArgs = {
    method: 'POST',
    headers: attHdrs,
    body: JSON.stringify({
      context: { client: { clientName, clientVersion, hl: 'en', gl: 'US' } },
      engagementType: 'ENGAGEMENT_TYPE_UNBOUND'
    })
  };
  if (agent) fetchArgs.agent = agent;

  const attRes = await fetch(`${origin}/youtubei/v1/att/get?prettyPrint=false`, fetchArgs);
  if (!attRes.ok) throw new Error(`att/get failed: ${attRes.status}`);
  const attData = await attRes.json();
  const bg = attData.bgChallenge;
  if (!bg) throw new Error('No bgChallenge in att/get');

  const interpUrl = 'https:' + (bg.interpreterUrl?.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue || '');
  let scriptText = await getCachedItem(`bg_interp_${bg.interpreterHash}`);
  if (!scriptText) {
    const sArgs = {};
    if (agent) sArgs.agent = agent;
    const scriptRes = await fetch(interpUrl, sArgs);
    if (!scriptRes.ok) throw new Error(`Fetch interpreter script failed: ${scriptRes.status}`);
    scriptText = await scriptRes.text();
    await setCachedItem(`bg_interp_${bg.interpreterHash}`, scriptText, 7 * 86400 * 1000);
  }

  return {
    interpreterHash: bg.interpreterHash,
    program: bg.program,
    globalName: bg.globalName,
    script: scriptText,
    challenge: attData.challenge,
    requestKey: 'O43z0dpjhgX20SCx4KAo'
  };
}

let mintQueue = Promise.resolve();

function serializeMint(fn) {
  const run = mintQueue.then(() => fn());
  mintQueue = run.catch(() => {});
  return run;
}

export function mintCynTokens(...args) {
  return serializeMint(() => mintCynTokens0(...args));
}

async function mintCynTokens0(videoId = '', visitorData = '', options = {}) {
  const clientKey = (options.clientKey || 'mweb').toLowerCase();
  const isTv = clientKey === 'tv' || clientKey === 'tvhtml5' || clientKey === 'tv_simply' || clientKey === 'tvhtml5_simply';
  const isTvSimply = clientKey === 'tv_simply' || clientKey === 'tvhtml5_simply';
  const clientConfig = clientKey === 'mweb' ? MWEB : (isTvSimply ? TVHTML5_SIMPLY : (isTv ? TVHTML5 : (clientKey === 'web' ? WEB : MWEB)));
  const clientVersion = options.clientVersion || clientConfig.clientVersion;
  const userAgent = isTv ? TVHTML5.userAgent : BG_USER_AGENT;

  const forceRefresh = options.forceRefresh || options.bypassCache;
  const cookieHeader = getCookieHeader() || process.env.YT_COOKIE_HEADER || '';
  const cacheKey = `cyn_tokens_v6_${clientKey}_${videoId}_${visitorData || 'none'}${cookieHeader ? '_auth' : ''}`;
  const cached = await getCachedItem(cacheKey);

  if (!forceRefresh && cached && cached.expiresAt && Date.now() < cached.expiresAt) {
    const pot = cached.playerCynToken || cached.poToken || '';
    const gvs = cached.sabrCynToken || cached.gvsPoToken || cached.sabrPoToken || '';
    let isValid = false;
    if (clientKey === 'web') {
      isValid = Boolean(pot && gvs && gvs.startsWith('M'));
    } else if (clientKey === 'mweb' || isTv) {
      isValid = Boolean(pot && pot.startsWith('M'));
    } else {
      isValid = Boolean(pot);
    }
    if (isValid) return cached;
  }

  const origin = 'https://www.youtube.com';
  const pageUrl = isTv ? 'https://www.youtube.com/tv' : origin + '/';

  const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title></title></head><body></body></html>', {
    url: pageUrl,
    referrer: pageUrl,
    userAgent
  });

  if (cookieHeader) {
    try {
      for (const part of cookieHeader.split(';')) {
        if (part.trim()) dom.window.document.cookie = part.trim();
      }
    } catch {}
  }

  const previousGlobal = {
    window: globalThis.window,
    document: globalThis.document,
    location: globalThis.location,
    origin: globalThis.origin,
    navigator: globalThis.navigator,
    addEventListener: globalThis.addEventListener,
    removeEventListener: globalThis.removeEventListener,
    dispatchEvent: globalThis.dispatchEvent,
  };

  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    origin: dom.window.origin,
    addEventListener: dom.window.addEventListener.bind(dom.window),
    removeEventListener: dom.window.removeEventListener.bind(dom.window),
    dispatchEvent: dom.window.dispatchEvent.bind(dom.window),
  });

  try {
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
  } catch {
    globalThis.navigator = dom.window.navigator;
  }

  try {
    const challenge = await getChallenge(isTv ? clientKey : 'web', isTv ? clientVersion : WEB.clientVersion, userAgent);
    const requestKey = challenge.requestKey || 'O43z0dpjhgX20SCx4KAo';

    if (challenge.ytcfg) {
      const ytObj = { config_: challenge.ytcfg };
      globalThis.yt = ytObj;
      if (dom.window) dom.window.yt = ytObj;
    }

    new Function(challenge.script)();

    let globalName = challenge.globalName;
    if (!globalName || !globalThis[globalName] || !globalThis[globalName].a) {
      globalName = Object.keys(globalThis).find(k => globalThis[k] && typeof globalThis[k].a === 'function');
    }
    const vm = globalThis[globalName];
    if (!vm || !vm.a) throw new Error(`BotGuard VM Init failed (globalName=${globalName})`);

    const vmFunctions = {};
    const vmSetupCallback = (asyncSnapshotFunction, shutdownFunction, passEventFunction, checkCameraFunction) => {
      Object.assign(vmFunctions, { asyncSnapshotFunction, shutdownFunction, passEventFunction, checkCameraFunction });
    };

    const noop = () => {};
    await vm.a(challenge.program, vmSetupCallback, true, undefined, noop, [[], []], undefined, false, [noop, noop, noop, noop, noop]);

    let waitLoops = 0;
    while (!vmFunctions.asyncSnapshotFunction && waitLoops++ < 100) {
      await new Promise(r => setTimeout(r, 5));
    }
    if (!vmFunctions.asyncSnapshotFunction) throw new Error('VM snapshot function timeout');

    const webPoSignalOutput = [];
    const snapshotArg = [undefined, undefined, webPoSignalOutput, undefined];

    const botguardResponse = await new Promise((resolve) => {
      vmFunctions.asyncSnapshotFunction(resolve, snapshotArg);
    });

    const agent = getProxyAgent();
    const itHdrs = {
      'content-type': 'application/json+protobuf',
      'x-goog-api-key': GOOG_API_KEY,
      'x-user-agent': 'grpc-web-javascript/0.1',
      'user-agent': userAgent
    };
    if (isTv) {
      itHdrs.origin = origin;
      itHdrs.referer = pageUrl;
    }
    const itFetchArgs = {
      method: 'POST',
      headers: itHdrs,
      body: JSON.stringify([requestKey, botguardResponse])
    };
    if (agent) itFetchArgs.agent = agent;

    const itRes = await fetch(`${origin}/api/jnn/v1/GenerateIT`, itFetchArgs);
    if (!itRes.ok) throw new Error(`GenerateIT failed: ${itRes.status}`);
    const itData = await itRes.json();
    const integrityToken = itData[0];
    const ttl = Number(itData[1] || 43200);

    if (!integrityToken || !webPoSignalOutput[0]) {
      const fallback = typeof itData[3] === 'string' ? itData[3] : '';
      if (!fallback) {
        throw new Error(integrityToken ? 'WebPoSignal minter factory not produced' : 'BotGuard attestation rejected (no integrity token)');
      }
      const fbResult = {
        playerCynToken: fallback,
        sabrCynToken: fallback,
        cynToken: fallback,
        gvsCynToken: fallback,
        poToken: fallback,
        gvsPoToken: fallback,
        sabrPoToken: fallback,
        ttl: 300,
        integrityToken: null,
        fallback: true,
        expiresAt: Date.now() + 300 * 1000
      };
      await setCachedItem(cacheKey, fbResult, 300 * 1000);
      return fbResult;
    }

    const getMinter = webPoSignalOutput[0];
    const minter = await getMinter(base64ToU8(integrityToken));

    let playerCynToken = '';
    let sabrCynToken = '';

    const playerBytes = await minter(new TextEncoder().encode(videoId || visitorData || ''));
    playerCynToken = u8ToBase64(playerBytes, true);
    if (videoId && !(isTv && visitorData)) {
      sabrCynToken = playerCynToken;
    } else if (visitorData) {
      const gvsBytes = await minter(new TextEncoder().encode(visitorData));
      sabrCynToken = u8ToBase64(gvsBytes, true);
    } else {
      sabrCynToken = playerCynToken;
    }

    const result = {
      playerCynToken,
      sabrCynToken,
      cynToken: playerCynToken,
      gvsCynToken: sabrCynToken,
      poToken: playerCynToken,
      gvsPoToken: sabrCynToken,
      sabrPoToken: sabrCynToken,
      ttl,
      integrityToken,
      expiresAt: Date.now() + Math.max(300, ttl - 60) * 1000
    };

    await setCachedItem(cacheKey, result, Math.max(300, ttl - 60) * 1000);
    return result;
  } finally {
    delete globalThis.yt;
    Object.assign(globalThis, previousGlobal);
  }
}

export default {
  mintCynTokens,
  createColdStartCynToken,
  base64ToU8,
  u8ToBase64
};
