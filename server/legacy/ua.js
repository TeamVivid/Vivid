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


const num = (v, d) => (v !== undefined && v !== '' && !isNaN(Number(v)) ? Number(v) : d);
const MIN = {
  chrome: num(process.env.VIVID_LITE_MIN_CHROME, 80),
  firefox: num(process.env.VIVID_LITE_MIN_FIREFOX, 74),
  safari: num(process.env.VIVID_LITE_MIN_SAFARI, 13.1),
  ios: num(process.env.VIVID_LITE_MIN_IOS, 13.4),
  android: num(process.env.VIVID_LITE_MIN_ANDROID, 5),
};
const ver = (m, i = 1) => (m && m[i] !== undefined ? parseFloat(m[i]) : NaN);
const majorMinor = (s) => { const m = /(\d+)[._](\d+)/.exec(s); return m ? parseFloat(m[1] + '.' + m[2]) : parseFloat(s); };

const LINK_ONLY = [
  [/Opera Mini/i, 'Opera Mini'],
  [/NetSurf/i, 'NetSurf'],
  [/Lynx|w3m|ELinks|\bLinks\b|Dillo|Browsex|retawq|Emacs-W3/i, 'text mode / minimal browser'],
  [/Nintendo (?:DSi|DS)\b/i, 'Nintendo DS'],
  [/Nintendo 3DS/i, 'Nintendo 3DS'],
  [/PlayStation Portable/i, 'PlayStation Portable'],
  [/Symbian|SymbOS|Series ?60|S60|NokiaN|Nokia\d|NokiaBrowser|\bNokia\b|Maemo Browser/i, 'Nokia / Symbian'],
  [/UP\.Browser|UP\.Link|Openwave|DoCoMo|Teleca|MIDP|J2ME|\bWAP\b|SonyEricsson(?!.*Android)|\bSAMSUNG-(?!.*Android)|\bMOT-|\bLGE?-|Nokia-|PANTECH|SHARP-|Minimo/i, 'feature phone / WAP browser'],
  [/BlackBerry(?!.*BB10)|RIM Tablet OS 1/i, 'BlackBerry (pre BB10)'],
  [/webOS|hpwOS|Palm|Blazer|PalmSource|Netfront|NetFront(?!.*Android)/i, 'Palm / NetFront'],
  [/WebTV|MSNTV|AmigaVoyager|IBrowse|Voyager|AWeb|Mosaic|Arachne|Cyberdog/i, 'set top / vintage browser'],
  [/Kindle\/[123]|Kindle Fire.*Silk\/[12]\./i, 'old Kindle browser'],
];

export function parseWindows(ua) {
  const nt = /Windows NT (\d+)\.(\d+)/i.exec(ua);
  if (nt) return parseFloat(nt[1] + '.' + nt[2]);
  if (/Windows (?:95|98|ME|2000|XP)|Win95|Win98|WinNT4|Windows NT 4|Windows CE|Windows Mobile|Windows Phone OS/i.test(ua)) return 4.0;
  return null;
}

export function classify(rawUa) {
  const ua = String(rawUa || '');
  const out = { legacy: false, reason: '', wii: false, player: 'video', family: '', version: 0 };
  const hit = (reason, player) => {
    out.legacy = true;
    if (!out.reason) out.reason = reason;
    if (player && out.player !== 'wii') out.player = player;
    return out;
  };
  if (!ua) return out;

  if (/Nintendo Wii(?!U)/i.test(ua) || /\bWii\b.*Opera|Opera.*\bWii\b/i.test(ua)) {
    out.wii = true; out.player = 'wii'; out.family = 'Wii';
    return hit('Nintendo Wii Internet Channel', 'wii');
  }
  for (const [re, name] of LINK_ONLY) {
    if (re.test(ua)) {
      if (/New Nintendo 3DS/i.test(ua)) break;
      out.family = name;
      return hit(name, 'link');
    }
  }
  const msie = /MSIE (\d+)\.(\d+)/.exec(ua) || /Trident\/\d+\.\d+;.*rv:(\d+)\.(\d+)/.exec(ua);
  if (msie) {
    const v = parseFloat(msie[1]);
    out.family = 'Internet Explorer'; out.version = v;
    return hit(`Internet Explorer ${v}`, v <= 8 ? 'flash' : 'video');
  }
  if (/IEMobile|Windows Phone (?:OS )?[78]/i.test(ua)) return hit('Windows Phone 7/8 (IE Mobile)', 'video');

  if (/Opera\/|Opera [0-9]/i.test(ua) && !/OPR\//.test(ua)) {
    const v = ver(/Version\/(\d+(?:\.\d+)?)/.exec(ua)) || ver(/Opera[\/ ](\d+(?:\.\d+)?)/.exec(ua));
    out.family = 'Opera (Presto)'; out.version = v;
    const mobile = /Opera Mobi|Android|Symbian|Windows CE|Opera Tablet/i.test(ua);
    return hit(`Opera ${v} (Presto engine)`, mobile ? 'video' : 'flash');
  }
  const edge = /\bEdge\/(\d+)/.exec(ua);
  if (edge) {
    out.family = 'Edge'; out.version = ver(edge);
    if (ver(edge) < 79) return hit(`Edge ${ver(edge)} (EdgeHTML)`, 'video');
  }
  const win = parseWindows(ua);
  if (win !== null && win < 6.1) {
    const name = win >= 6.0 ? 'Windows Vista' : win >= 5.1 ? 'Windows XP' : win >= 5.0 ? 'Windows 2000' : 'Windows 9x / NT 4 / CE';
    return hit(name, 'flash');
  }
  if (/Mac_PowerPC|Mac_68K|Macintosh; PPC|PPC Mac OS X|Mac OS 9/i.test(ua)) return hit('PowerPC / classic Mac', 'flash');
  const osx = /Mac OS X 10[._](\d+)/.exec(ua);
  if (osx && ver(osx) <= 6) return hit(`Mac OS X 10.${osx[1]}`, 'flash');

  if (/^Mozilla\/[1-4]\.\d+ \[[a-z]{2}\]|^Mozilla\/[1-3]\.|Netscape\/|Navigator\//.test(ua) && !/MSIE|Trident/.test(ua) && !/AppleWebKit|Gecko\/\d{8}/.test(ua)) return hit('Netscape / Mozilla 4 era browser', 'flash');
  if (/AOL [0-9]|America Online Browser|Konqueror\/[1-3]\./i.test(ua)) return hit('AOL / Konqueror 3', 'flash');
  if (/Maxthon\/[123]\.|Maxthon 2|MyIE2|Avant Browser|GreenBrowser|SlimBrowser|TheWorld/i.test(ua)) return hit('old IE shell browser', 'flash');
  if (/UCBrowser\/(?:[0-9]|10|11)\./.test(ua) || /UCWEB/.test(ua)) return hit('UC Browser (old)', 'video');
  if (/MQQBrowser\/[1-4]\./.test(ua)) return hit('QQ Browser (old)', 'video');
  if (/PlayBook|RIM Tablet OS [2-9]|BlackBerry.*Version\/[67]/.test(ua)) return hit('BlackBerry tablet / OS 6-7', 'video');
  if (/KAIOS\/[12]\./i.test(ua)) return hit('KaiOS 2.x', 'video');
  if (/Tizen [12]\.|bada|MeeGo|NetCast|Opera TV|OperaTV|Maple|HbbTV\/1\.[01]|HbbTV\/1\.2\.1|Viera|AquosBrowser|Roku/i.test(ua)) return hit('older TV / embedded browser', 'video');
  if (/Nintendo WiiU|PlayStation (?:3|Vita)|PLAYSTATION 3/i.test(ua)) return hit('older game console browser', 'video');
  if (/Nintendo Switch.*NintendoBrowser\/[0-4]\./.test(ua)) return hit('Nintendo browser', 'video');

  const and = /Android[ \/-](\d+)(?:\.(\d+))?/.exec(ua);
  if (and) {
    const v = parseFloat(and[1] + '.' + (and[2] || 0));
    out.family = 'Android'; out.version = v;
    if (v < MIN.android) return hit(`Android ${v}`, 'video');
    if (!/Chrome\/(\d+)/.test(ua) && /Version\/\d\.\d.*Mobile Safari/.test(ua) && !/Firefox|SamsungBrowser|OPR|Opera|Silk/.test(ua)) return hit('Android stock browser', 'video');
  }
  const ios = /(?:CPU (?:iPhone )?OS|iPhone OS|CPU OS) (\d+)[._](\d+)/.exec(ua);
  if (ios) {
    const v = parseFloat(ios[1] + '.' + ios[2]);
    out.family = 'iOS'; out.version = v;
    if (v < MIN.ios) return hit(`iOS ${v}`, 'video');
  }
  const ff = /Firefox\/(\d+(?:\.\d+)?)/.exec(ua);
  const gecko = /rv:(\d+(?:\.\d+)?)\).*Gecko\/\d+/.exec(ua);
  if (ff || gecko) {
    const v = ff ? ver(ff) : ver(gecko);
    out.family = ff ? 'Firefox' : 'Gecko'; out.version = v;
    if (!/Android/.test(ua) && v < MIN.firefox) return hit(`${out.family} ${v}`, v < 21 || (/Linux|X11/.test(ua) && v < 26) ? 'flash' : 'video');
  }
  const chrome = /Chrome\/(\d+)/.exec(ua) || /CriOS\/(\d+)/.exec(ua);
  if (chrome && !edge) {
    const v = ver(chrome);
    out.family = out.family || 'Chrome'; out.version = v;
    if (!ios && v < MIN.chrome) return hit(`Chrome ${v}`, v < 4 ? 'flash' : 'video');
  }
  const safari = /Version\/(\d+(?:\.\d+)?)[^]*Safari\//.exec(ua);
  if (safari && !chrome && !ios && !and) {
    const v = majorMinor(safari[1]);
    out.family = 'Safari'; out.version = v;
    if (v < MIN.safari) return hit(`Safari ${safari[1]}`, v < 3.1 ? 'flash' : 'video');
  }
  const webkit = /AppleWebKit\/(\d+)/.exec(ua);
  if (webkit && !chrome && !safari && !ios && !and && ver(webkit) < 530) return hit(`WebKit ${webkit[1]}`, 'video');
  const konq = /Konqueror\/(\d+)/.exec(ua);
  if (konq && ver(konq) < 5) return hit(`Konqueror ${konq[1]}`, 'flash');
  return out;
}

export function shouldUseLite({ ua, query = {}, cookies = {} }) {
  const mode = (process.env.VIVID_LITE || 'auto').toLowerCase();
  const info = classify(ua);
  if (mode === 'off') return { use: false, info };
  if (mode === 'always') { info.legacy = true; info.reason = info.reason || 'VIVID_LITE=always'; return { use: true, info }; }
  const forced = query.lite !== undefined ? String(query.lite) : cookies.vivid_lite;
  if (forced === '1') { if (!info.reason) info.reason = 'lite version selected'; return { use: true, info }; }
  if (forced === '0') return { use: false, info };
  return { use: info.legacy, info };
}
