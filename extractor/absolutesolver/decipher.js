import vm from 'node:vm';
import crypto from 'node:crypto';
import { WEB, MWEB, TVHTML5_SIMPLY } from '../constants.js';

function resolveClientVersion(c, clientKey) {
  const normC = (c || '').toUpperCase();
  const normKey = (clientKey || '').toLowerCase();
  if (normC === 'TVHTML5_SIMPLY' || normKey === 'tvhtml5_simply' || normKey === 'tv_simply' || normKey === 'tv') {
    return TVHTML5_SIMPLY.clientVersion || '1.0';
  }
  if (normC === 'MWEB' || normKey === 'mweb') {
    return MWEB.clientVersion;
  }
  if (normC === 'WEB' || normKey === 'web') {
    return WEB.clientVersion;
  }
  return null;
}

const playerCache = new Map();

export function loadPlayer(src) {
  let patched;
  const tailReWeb = /\}\)\(_yt_player\);\s*$/;
  const tailReTv = /\}\)\.call\(this\);\s*$/;
  if (tailReWeb.test(src)) {
    patched = src.replace(tailReWeb, 'g.__e=function(c){return eval(c)};})(_yt_player);');
  } else if (tailReTv.test(src)) {
    patched = src.replace(tailReTv, 'this.__e=function(c){return eval(c)};}).call(this);');
  } else {
    throw new Error('Unknown base.js structure: neither _yt_player nor call(this) found at the end');
  }

  const proxy = new Proxy(function () { return proxy; }, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => '' : proxy),
    apply: () => proxy,
    construct: () => proxy,
    set: () => true,
  });

  const loc = { href: 'https://www.youtube.com/', hostname: 'www.youtube.com', protocol: 'https:' };
  const win = { location: loc, window: null, self: null, document: proxy };
  win.window = win;
  win.self = win;

  const ctx = {
    window: win,
    self: win,
    document: proxy,
    location: loc,
    navigator: { userAgent: 'Mozilla/5.0', language: 'en' },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    performance,
    XMLHttpRequest: function () {},
    fetch: proxy,
    Request: function () {},
    Response: function () {},
    Headers: function () {},
    MutationObserver: function () {},
    requestAnimationFrame: setTimeout,
    Image: function () {},
    Event: function () {},
    CustomEvent: function () {},
    HTMLElement: function () {},
    Element: function () {},
    Node: function () {},
    WeakRef,
    Intl,
    crypto: crypto.webcrypto,
    TextEncoder,
    TextDecoder,
    URL,
    URLSearchParams,
    Uint8Array,
    atob,
    btoa,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(patched, ctx, { timeout: 30000 });

  const ev = (c) => (ctx._yt_player && ctx._yt_player.__e ? ctx._yt_player.__e(c) : (ctx.__e || win.__e)(c));
  if (!ev) throw new Error('Player closure access could not be established');
  return { src, ctx, ev };
}

function callIn(ctx, fn, thisArg, args, timeout = 2000) {
  ctx.__fn = fn;
  ctx.__this = thisArg;
  ctx.__args = args;
  return vm.runInContext('__fn.apply(__this,__args)', ctx, { timeout });
}

export function findSigCalls(src) {
  const out = [];
  const layerRe = /([\w$]+)\((\d+),(\d+),/y;
  const parseChain = (text) => {
    const layers = [];
    let pos = 0;
    for (;;) {
      layerRe.lastIndex = pos;
      const m = layerRe.exec(text);
      if (!m) break;
      layers.push({ fn: m[1], a: +m[2], b: +m[3] });
      pos = layerRe.lastIndex;
    }
    return layers;
  };
  const re = /(?:([\w$]+)=)?((?:[\w$]+\(\d+,\d+,)+)[\w$.]*?\.s\)+/g;
  let m;
  while ((m = re.exec(src))) {
    let layers = parseChain(m[2]);
    if (!layers.length) continue;
    if (m[1]) {
      const v = m[1].replace(/\$/g, '\\$');
      const tail = src.slice(m.index + m[0].length, m.index + m[0].length + 200);
      const wrap = tail.match(new RegExp('([\\w$]+)\\((\\d+),(\\d+),' + v + '\\)'));
      if (wrap) layers = [{ fn: wrap[1], a: +wrap[2], b: +wrap[3] }, ...layers];
    }
    out.push({ layers, pos: m.index });
  }
  return out;
}

export function makeSigDecoder(p) {
  const calls = findSigCalls(p.src);
  if (!calls.length) throw new Error('Signature call chain (…(a,b,X(c,d,k.s))) not found');
  for (const c of calls) {
    const fns = c.layers.map((l) => ({ ...l, f: p.ev(l.fn) })).reverse();
    if (fns.some((l) => typeof l.f !== 'function')) continue;
    const decode = (s) => fns.reduce((acc, l) => callIn(p.ctx, l.f, undefined, [l.a, l.b, acc]), s);
    decode.info = c.layers.map((l) => `${l.fn}(${l.a},${l.b},`).join('') + 's' + ')'.repeat(c.layers.length);
    return decode;
  }
  throw new Error('Signature call chain found but its functions are not callable');
}

export function parseTable(src) {
  const re = /([\w$]+)="((?:[^"\\]|\\.)*)"\.split\(["\x27]([^"\x27]+)["\x27]\)/g;
  let match;
  while ((match = re.exec(src))) {
    const varName = match[1];
    const rawStr = match[2];
    const delim = match[3];
    let arr;
    try {
      arr = JSON.parse('"' + rawStr + '"').split(delim);
    } catch {
      arr = rawStr.split(delim);
    }
    const idx = arr.findIndex((x) => /_w8_$/.test(x) || /enhanced_except/.test(x));
    if (idx >= 0) return { name: varName, table: arr, fallbackIdx: idx, marker: arr[idx], delim };
  }
  throw new Error('String table not found');
}

export function topLevelFunctions(src) {
  const starts = [];
  const re = /(?:^|\n|;|,|var\s+)((?:g\.)?[\w$]+)=function\(([^)]*)\)\{/g;
  let m;
  while ((m = re.exec(src))) {
    starts.push({ name: m[1], params: m[2].split(',').map((x) => x.trim()), pos: m.index });
  }
  const out = [];
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1].pos : src.length;
    out.push({ ...starts[i], body: src.slice(starts[i].pos, end) });
  }
  return out;
}

export function makeNDecoder(p) {
  const t = parseTable(p.src);
  const tn = t.name.replace(/\$/g, '\\$');
  const probe = ['rL0MPqw_EDnWQ09-', 'JCdehKC42ZTATz-O'];
  const valid = (r, inp) => typeof r === 'string' && r !== inp && !r.startsWith(t.marker.slice(0, 8)) &&
    /^[A-Za-z0-9_-]+$/.test(r) && Math.abs(r.length - inp.length) <= 6;

  const cands = topLevelFunctions(p.src).filter((f) => f.params.length >= 3 && /catch\(/.test(f.body) &&
    new RegExp(tn + '\\[[\\w$]+\\^\\d+\\]').test(f.body));

  for (const f of cands) {
    const [N, L] = f.params;
    const cm = f.body.match(new RegExp('var ([\\w$]+)=' + L + '\\^' + N + '\\b')) ||
               f.body.match(new RegExp('var ([\\w$]+)=' + N + '\\^' + L + '\\b'));
    if (!cm) continue;
    const Cv = cm[1].replace(/\$/g, '\\$');
    const Ks = new Set([...f.body.matchAll(new RegExp(tn + '\\[' + Cv + '\\^(\\d+)\\]', 'g'))].map((x) => +x[1]));
    const needed = [...Ks].map((k) => k ^ t.fallbackIdx);
    if (!needed.length) continue;
    let fn;
    try {
      fn = p.ev(f.name);
    } catch {
      continue;
    }
    if (typeof fn !== 'function') continue;
    for (const C of new Set(needed)) {
      for (let n = 0; n < 256; n++) {
        const l = n ^ C;
        let r1, r2, r3;
        try {
          r1 = callIn(p.ctx, fn, {}, [n, l, probe[0]], 300);
          if (!valid(r1, probe[0])) continue;
          r2 = callIn(p.ctx, fn, {}, [n, l, probe[0]], 300);
          r3 = callIn(p.ctx, fn, {}, [n, l, probe[1]], 300);
        } catch {
          continue;
        }
        if (r1 === r2 && valid(r3, probe[1]) && r3 !== r1) {
          const dec = (v) => {
            const r = callIn(p.ctx, fn, {}, [n, l, v], 3000);
            if (typeof r !== 'string' || r.startsWith(t.marker.slice(0, 8))) {
              throw new Error('n-function returned fallback for ' + v);
            }
            return r;
          };
          dec.info = `${f.name}.call({}, ${n}, ${l}, n)  (Marker "${t.marker}" @ Table[${t.fallbackIdx}])`;
          return dec;
        }
      }
    }
  }
  throw new Error('n-function not found (' + cands.length + ' candidates checked)');
}

export function findUrlCtor(p) {
  const m = p.src.match(/(?:function\s+([\w$]+)|([\w$]+)=function)\s*\(([a-zA-Z0-9_$]+),\s*([a-zA-Z0-9_$]+)[^)]*\)\s*\{[^}]*?\3=new\s+[^;]+;\s*\3\.set\(["\x27]alr["\x27],\s*["\x27]yes["\x27]\)/);
  if (!m) return null;
  const fnName = m[1] || m[2];
  try {
    const fn = p.ev(fnName);
    if (typeof fn === 'function') return { fn, name: fnName };
  } catch {}
  return null;
}


export function findPlayerUrlClass(p) {
  const m = p.src.match(/new ([\w$.]+)\(([\w$]+)\.url,!0\);if\(\2\.s\)\{var ([\w$]+)=[\w$]+,([\w$]+)=\2\.sp,[\w$]+=[^;]*;\3\[([\w$.]+)\[(\d+)\]\]\(/);
  if (!m) return null;
  let Cls;
  let setName;
  try {
    Cls = p.ev(m[1]);
    setName = p.ev(`${m[5]}[${m[6]}]`);
  } catch {
    return null;
  }
  if (typeof Cls !== 'function' || typeof setName !== 'string' || !Cls.prototype) return null;

  const build = (rawUrl) => {
    p.ctx.__C = Cls;
    p.ctx.__u = rawUrl;
    return vm.runInContext('new __C(__u, true)', p.ctx, { timeout: 3000 });
  };

  const others = Object.getOwnPropertyNames(Cls.prototype)
    .filter((name) => !['constructor', 'get', 'clone', setName].includes(name) && typeof Cls.prototype[name] === 'function');
  if (others.length !== 1) return null;
  const strName = others[0];

  const run = (rawUrl, sp, s, sigDec) => {
    const u = build(rawUrl);
    if (s) {
      if (!sigDec) throw new Error('signature decoder unavailable');
      u[setName](sp || 'sig', sigDec(s));
    }
    return u[strName]();
  };
  run.info = `new ${m[1]}(url,true) -> .${setName}(sp, sig) -> .${strName}()`;
  return run;
}

export function findStringTable(src) {
  const re = /([\w$.]+)=(['"])((?:(?!\2)[^\\]|\\.)*)\2\.split\((['"])(.{1,3}?)\4\)/g;
  let best = null;
  let m;
  while ((m = re.exec(src))) {
    if (!best || m[3].length > best.raw.length) {
      best = { name: m[1], raw: m[3], quote: m[2], delim: m[5] };
    }
  }
  if (!best || best.raw.length < 2000) return null;
  return best;
}

function escRe(s) {
  return s.replace(/[$.\\^*+?()[\]{}|]/g, '\\$&');
}

function enclosingFunction(src, pos) {
  const head = src.slice(Math.max(0, pos - 200000), pos);
  const re = /(?:^|[;,\n{}\s])((?:[\w$]+\.)*[\w$]+)=function\(([^)]*)\)\{|function ([\w$]+)\(([^)]*)\)\{/g;
  let last = null;
  let m;
  while ((m = re.exec(head))) last = m;
  if (!last) return null;
  return {
    name: last[1] || last[3],
    params: (last[2] ?? last[4]).split(',').map((x) => x.trim()).filter(Boolean),
    bodyStart: Math.max(0, pos - 200000) + last.index + last[0].length
  };
}

function enclosingIfCondition(src, start, pos) {
  const seg = src.slice(start, pos);
  const idxs = [];
  const re = /if\(/g;
  let m;
  while ((m = re.exec(seg))) idxs.push(m.index);
  for (let i = idxs.length - 1; i >= 0; i--) {
    let depth = 0;
    let j = idxs[i] + 2;
    for (; j < seg.length; j++) {
      const ch = seg[j];
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    if (seg[j + 1] !== '{') continue;
    let bd = 0;
    for (let q = j + 1; q < seg.length; q++) {
      if (seg[q] === '{') bd++;
      else if (seg[q] === '}') bd--;
    }
    if (bd > 0) return seg.slice(idxs[i] + 3, j);
  }
  return null;
}

export function findXorUrlBuilder(p) {
  const src = p.src;
  const tbl = findStringTable(src);
  if (!tbl) return null;
  let T;
  try {
    T = p.ev(tbl.name);
  } catch {
    return null;
  }
  if (!Array.isArray(T) && !(T && typeof T.length === 'number')) return null;
  T = Array.from(T);
  const iAlr = T.indexOf('alr');
  const iYes = T.indexOf('yes');
  const iSet = T.indexOf('set');
  if (iAlr < 0 || iYes < 0) return null;

  const tn = escRe(tbl.name);
  const ref = (k) => `${tn}\\[(?:${k}\\^)?(\\d+)\\]`;
  const re = new RegExp(
    `([\\w$]+)=new ([\\w$.]+)\\(([\\w$]+),!0\\);\\1\\[${tn}\\[([\\w$]+)\\^(\\d+)\\]\\]\\(${ref('\\4')},${ref('\\4')}\\)`,
    'g'
  );
  let m;
  while ((m = re.exec(src))) {
    const k = iAlr ^ +m[6];
    if ((iYes ^ +m[7]) !== k) continue;
    if (iSet >= 0 && (iSet ^ +m[5]) !== k) continue;
    const fnInfo = enclosingFunction(src, m.index);
    if (!fnInfo) continue;
    const kVar = m[4];
    const urlVar = m[3];
    const kDecl = src.slice(fnInfo.bodyStart, fnInfo.bodyStart + 200)
      .match(new RegExp(`var ${escRe(kVar)}=([\\w$]+)\\^([\\w$]+)`));
    if (!kDecl) continue;
    const after = src.slice(m.index + m[0].length, m.index + m[0].length + 300);
    const call = after.match(/^;if\(([\w$]+)\)(?:var [\w$]+=)?[\w$.]+\([^,()]+,[^,()]+,([\w$]+),\1,/);
    const params = fnInfo.params;
    const posUrl = params.indexOf(urlVar);
    const posS = call ? params.indexOf(call[1]) : posUrl + 2;
    const posSp = call ? params.indexOf(call[2]) : posUrl + 1;
    const posA = params.indexOf(kDecl[2]);
    const posB = params.indexOf(kDecl[1]);
    if (posUrl < 0 || posA < 0 || posB < 0 || posS < 0 || posSp < 0) continue;

    let fn;
    try {
      fn = p.ev(fnInfo.name);
    } catch {
      continue;
    }
    if (typeof fn !== 'function') continue;

    const mk = (a, url, sp, s) => {
      const args = new Array(params.length).fill(undefined);
      args[posA] = a;
      args[posB] = k ^ a;
      args[posUrl] = url;
      args[posSp] = sp;
      args[posS] = s;
      return callIn(p.ctx, fn, undefined, args, 3000);
    };

    const testUrl = 'https://rr1---sn-aigl6nek.googlevideo.com/videoplayback?expire=1&n=rL0MPqw_EDnWQ09-&c=WEB';
    const isGood = (r) => r && typeof r === 'object' && typeof r.get === 'function' &&
      (() => {
        try {
          const n = r.get('n');
          return typeof n === 'string' && n && n !== 'rL0MPqw_EDnWQ09-' && /^[\w-]+$/.test(n);
        } catch {
          return false;
        }
      })();

    const candidates = [];
    const cond = enclosingIfCondition(src, fnInfo.bodyStart, m.index);
    if (cond) {
      try {
        const test = new Function(kDecl[2], `return (${cond});`);
        for (let a = 0; a < 4096; a++) {
          try {
            if (test(a)) candidates.push(a);
          } catch {}
          if (candidates.length >= 8) break;
        }
      } catch {}
    }
    if (!candidates.length) for (let a = 0; a < 512; a++) candidates.push(a);

    for (const a of candidates) {
      let r;
      try {
        r = mk(a, testUrl, '', '');
      } catch {
        continue;
      }
      if (!isGood(r)) continue;
      const build = (url, sp, s) => mk(a, url, sp || '', s || '');
      build.info = `${fnInfo.name}(${a}, ${k ^ a}, url, sp, s) [table ${tbl.name}]`;
      return build;
    }
  }
  return null;
}

function makeBuilderEngine(builder) {
  const N_PROBE_URL = 'https://rr1---sn-aigl6nek.googlevideo.com/videoplayback?expire=1';
  const getN = () => {
    const dec = (v) => {
      const r = builder(`${N_PROBE_URL}&n=${encodeURIComponent(v)}`, '', '');
      const out = r.get('n');
      if (typeof out !== 'string' || !out) throw new Error('n-function returned nothing for ' + v);
      return decodeURIComponent(out);
    };
    dec.info = builder.info;
    return dec;
  };
  const getSig = () => {
    const dec = (s) => {
      const r = builder(N_PROBE_URL, 'sig', s);
      const out = r.get('sig');
      if (typeof out !== 'string' || !out) throw new Error('sig-function returned nothing');
      return decodeURIComponent(out);
    };
    dec.info = builder.info;
    return dec;
  };
  const decipher = (rawUrl, sp, s) => {
    const spKey = sp || 'signature';
    const r = builder(rawUrl, s ? spKey : '', s || '');
    const u = new URL(rawUrl);
    if (s) {
      const sig = r.get(spKey);
      if (sig) u.searchParams.set(spKey, decodeURIComponent(sig));
    }
    if (u.searchParams.get('n')) {
      const n = r.get('n');
      if (n) u.searchParams.set('n', decodeURIComponent(n));
    } else {
      const pm = u.pathname.match(/\/n\/([^/]+)/);
      if (pm) {
        const n = getN()(decodeURIComponent(pm[1]));
        u.pathname = u.pathname.replace('/n/' + pm[1], '/n/' + encodeURIComponent(n));
      }
    }
    return u.toString();
  };
  return { getN, getSig, decipher };
}

export function decipherWithUrlCtor(urlCtorFn, rawUrl, sp, s) {
  const urlCtor = urlCtorFn(rawUrl, sp || '', s || '');
  const proto = Object.getPrototypeOf(urlCtor);
  for (const prop of Object.getOwnPropertyNames(proto)) {
    if (['constructor', 'clone', 'set', 'get'].includes(prop)) continue;
    if (typeof urlCtor[prop] === 'function') {
      try { urlCtor[prop](); } catch {}
    }
  }
  const u = new URL(rawUrl);
  if (s) {
    const rawSig = urlCtor.get(sp || 'sig');
    if (rawSig) u.searchParams.set(sp || 'signature', decodeURIComponent(rawSig));
  }
  const rawN = urlCtor.get('n');
  if (rawN) {
    u.searchParams.set('n', decodeURIComponent(rawN));
  }
  const c = u.searchParams.get('c');
  if (c && !u.searchParams.get('cver')) {
    const ver = resolveClientVersion(c);
    if (ver) u.searchParams.set('cver', ver);
  }
  return u.toString();
}

export function parseCipher(str) {
  const q = new URLSearchParams(str);
  const rawUrl = q.get('url');
  if (!rawUrl) return { url: '', s: null, sp: 'signature' };
  const u = new URL(rawUrl);
  for (const [k, v] of q.entries()) {
    if (k !== 'url' && k !== 's' && k !== 'sp') {
      u.searchParams.set(k, v);
    }
  }
  return { url: u.toString(), s: q.get('s'), sp: q.get('sp') || 'signature' };
}

export function finishUrl(urlStr, sigDec, nDec, s, sp) {
  const u = new URL(urlStr);
  if (s && sigDec) u.searchParams.set(sp || 'signature', decodeURIComponent(sigDec(s)));
  const n = u.searchParams.get('n');
  if (n && nDec) {
    u.searchParams.set('n', decodeURIComponent(nDec(n)));
  } else if (nDec) {
    const m = u.pathname.match(/\/n\/([^/]+)/);
    if (m) {
      u.pathname = u.pathname.replace('/n/' + m[1], '/n/' + decodeURIComponent(nDec(decodeURIComponent(m[1]))));
    }
  }
  const c = u.searchParams.get('c');
  if (c && !u.searchParams.get('cver')) {
    const ver = resolveClientVersion(c);
    if (ver) u.searchParams.set('cver', ver);
  }
  return u.toString();
}

export function withPot(url, poToken) {
  if (!poToken) return url;
  if (url.includes('&pot=')) {
    return url.replace(/&pot=[^&]*/, `&pot=${poToken}`);
  }
  return url + (url.includes('?') ? '&' : '?') + `pot=${poToken}`;
}

export function getSignatureTimestamp(playerCode) {
  const patterns = [
    /signatureTimestamp["']?\s*[:=]\s*(\d{4,6})\b/,
    /playbackSignatureTimestamp["']?\s*[:=]\s*(\d{4,6})\b/,
    /\bsts["']?\s*[:=]\s*(\d{4,6})\b/,
  ];
  for (const p of patterns) {
    const m = p.exec(playerCode);
    if (m) return parseInt(m[1], 10);
  }
  return 20802;
}

export function getPlayerEngine(playerKeyIn, playerCode) {
  const playerKey = `${playerKeyIn}:${playerCode.length}:${crypto.createHash('sha1').update(playerCode).digest('hex').slice(0, 16)}`;
  let engine = playerCache.get(playerKey);
  if (engine) return engine;

  const player = loadPlayer(playerCode);

  let builder = null;
  try {
    builder = findXorUrlBuilder(player);
  } catch {}
  if (builder) {
    const be = makeBuilderEngine(builder);
    let sigDec = null;
    let nDec = null;
    engine = {
      player,
      urlCtor: null,
      builder,
      getSig: () => (sigDec ||= be.getSig()),
      getN: () => (nDec ||= be.getN()),
      sts: getSignatureTimestamp(playerCode),
      decipher(urlOrCipher) {
        const isCipher = urlOrCipher.includes('&url=') || urlOrCipher.startsWith('s=') || urlOrCipher.startsWith('url=');
        const c = isCipher ? parseCipher(urlOrCipher) : { url: urlOrCipher, s: null, sp: null };
        let out = be.decipher(c.url, c.sp, c.s);
        const u = new URL(out);
        const cc = u.searchParams.get('c');
        if (cc && !u.searchParams.get('cver')) {
          const ver = resolveClientVersion(cc);
          if (ver) u.searchParams.set('cver', ver);
          out = u.toString();
        }
        return out;
      }
    };
    playerCache.set(playerKey, engine);
    return engine;
  }

  let classRun = null;
  try {
    classRun = findPlayerUrlClass(player);
  } catch {}
  if (classRun) {
    let sigDec = null;
    let nDec = null;
    const getSigDec = () => (sigDec ||= makeSigDecoder(player));
    engine = {
      player,
      urlCtor: null,
      urlClass: classRun,
      getSig: getSigDec,
      getN: () => (nDec ||= makeNDecoder(player)),
      sts: getSignatureTimestamp(playerCode),
      decipher(urlOrCipher) {
        const isCipher = urlOrCipher.includes('&url=') || urlOrCipher.startsWith('s=') || urlOrCipher.startsWith('url=');
        const c = isCipher ? parseCipher(urlOrCipher) : { url: urlOrCipher, s: null, sp: null };
        const sig = c.s ? getSigDec() : null;
        let out = classRun(c.url, c.sp, c.s, sig);
        const u = new URL(out);
        const cc = u.searchParams.get('c');
        if (cc && !u.searchParams.get('cver')) {
          const ver = resolveClientVersion(cc);
          if (ver) {
            u.searchParams.set('cver', ver);
            out = u.toString();
          }
        }
        return out;
      }
    };
    playerCache.set(playerKey, engine);
    return engine;
  }

  const urlCtor = findUrlCtor(player);
  let sigDec = null;
  let nDec = null;

  const getSig = () => {
    if (!sigDec) sigDec = makeSigDecoder(player);
    return sigDec;
  };

  const getN = () => {
    if (!nDec) nDec = makeNDecoder(player);
    return nDec;
  };

  engine = {
    player,
    urlCtor,
    getSig,
    getN,
    sts: getSignatureTimestamp(playerCode),
    decipher(urlOrCipher) {
      const isCipher = urlOrCipher.includes('&url=') || urlOrCipher.startsWith('s=') || urlOrCipher.startsWith('url=');
      const c = isCipher ? parseCipher(urlOrCipher) : { url: urlOrCipher, s: null, sp: null };
      if (urlCtor) {
        return decipherWithUrlCtor(urlCtor.fn, c.url, c.sp, c.s);
      }
      return finishUrl(c.url, c.s ? getSig() : null, getN(), c.s, c.sp);
    }
  };

  playerCache.set(playerKey, engine);
  return engine;
}

export function decipherStream(playerKey, playerCode, fmt, cynToken = null, clientKey = 'web', addPot = true) {
  const raw = typeof fmt === 'string' ? fmt : (fmt.url || fmt.signatureCipher || fmt.cipher);
  if (!raw) return '';

  const engine = getPlayerEngine(playerKey, playerCode);
  let finalUrl = engine.decipher(raw);

  try {
    const u = new URL(finalUrl);
    if (u.searchParams.has('c') && !u.searchParams.has('cver')) {
      const c = u.searchParams.get('c');
      const ver = resolveClientVersion(c, clientKey);
      if (ver) u.searchParams.set('cver', ver);
      finalUrl = u.toString();
    }
  } catch {}

  if (cynToken && addPot) {
    finalUrl = withPot(finalUrl, cynToken);
  }

  return finalUrl;
}

export default {
  loadPlayer,
  findSigCalls,
  makeSigDecoder,
  parseTable,
  topLevelFunctions,
  makeNDecoder,
  findUrlCtor,
  findPlayerUrlClass,
  decipherWithUrlCtor,
  parseCipher,
  finishUrl,
  withPot,
  getSignatureTimestamp,
  getPlayerEngine,
  decipherStream,
};
