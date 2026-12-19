/* 查字卡 Dict Cards v1 — local dictionary + spaced-repetition flashcards.
   Reuses VocabSpell (spell.js) + VocabPhonics (phonics.js) from 日日識字 v1.6.0.
   Storage key dict-cards.v1 — does NOT touch everyday-vocab-v1 / vocab-mission.v1. */
(() => {
'use strict';

const STORAGE_KEY = 'dict-cards.v1';
const DAY = 86400000;
const S = () => window.VocabSpell;
const P = () => window.VocabPhonics;

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null && text !== '') n.textContent = text;
  return n;
};
const button = (label, onClick, cls = 'secondary') => {
  const b = el('button', label, cls);
  b.type = 'button';
  if (onClick) b.onclick = onClick;
  return b;
};
const keyOf = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const dayKey = (now = Date.now()) => {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;
const hasCJK = (t) => CJK.test(String(t || ''));
const usableTranslation = (source, translated) => {
  const t = String(translated || '').trim();
  if (!t || !hasCJK(t)) return '';
  if (keyOf(t) === keyOf(source)) return '';
  return t;
};

function defaultState() {
  return {
    schema: 1,
    cards: {}, // id -> schedule
    bank: {},  // id -> word record
    activity: {},
    settings: { speed: 'normal', voice: '' },
    recent: []
  };
}

function schedule(previous, grade, now = Date.now()) {
  if (!['again', 'hard', 'good', 'easy'].includes(grade)) throw Error('Unknown grade');
  const p = previous || { ease: 2.5, interval: 0, reps: 0, lapses: 0, reviews: 0 };
  let ease = p.ease, interval, reps = p.reps, lapses = p.lapses;
  if (grade === 'again') {
    ease = Math.max(1.3, ease - 0.2);
    interval = 0;
    reps = 0;
    lapses++;
  } else {
    reps++;
    if (grade === 'hard') {
      ease = Math.max(1.3, ease - 0.15);
      interval = Math.max(1, Math.round((p.interval || 1) * 1.2));
    } else if (grade === 'easy') {
      ease = Math.min(3.5, ease + 0.15);
      interval = p.interval ? Math.max(p.interval + 1, Math.round(p.interval * p.ease * 1.3)) : 4;
    } else {
      interval = p.interval ? Math.max(p.interval + 1, Math.round(p.interval * p.ease)) : 1;
    }
  }
  interval = Math.min(3650, interval);
  return {
    ease, interval, reps, lapses,
    reviews: (p.reviews || 0) + 1,
    due: grade === 'again' ? now + 60000 : now + interval * DAY,
    introduced: p.introduced || dayKey(now),
    last: now
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultState();
    const out = defaultState();
    if (parsed.cards && typeof parsed.cards === 'object') out.cards = parsed.cards;
    if (parsed.bank && typeof parsed.bank === 'object') out.bank = parsed.bank;
    if (parsed.activity && typeof parsed.activity === 'object') out.activity = parsed.activity;
    if (parsed.settings && typeof parsed.settings === 'object') {
      if (['normal', 'slow', 'slower'].includes(parsed.settings.speed)) out.settings.speed = parsed.settings.speed;
      if (typeof parsed.settings.voice === 'string') out.settings.voice = parsed.settings.voice;
    }
    if (Array.isArray(parsed.recent)) out.recent = parsed.recent.filter((x) => typeof x === 'string').slice(0, 12);
    return out;
  } catch (e) {
    return defaultState();
  }
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { toast('儲存失敗（可能空間已滿）'); }
}

let state = loadState();
let builtins = [];
let builtinsByKey = new Map();
let pronMap = null;
let offlineDict = null; // v1.1.0: 本地詞庫 word -> 繁體中文解釋
let offlineLoading = null;
let lookupToken = 0;
let pronLoading = null;
let pronRev = null;
let tab = 'home';
let currentEntry = null;
let session = null;
let revealed = false;
let speechToken = 0;
let lastCancel = 0;
let speechTimer = null;
let blendToken = 0;
const SPEECH_GAP = 250;

function toast(msg) {
  const n = $('toast');
  n.hidden = false;
  n.textContent = msg;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { n.hidden = true; }, 2200);
}

function setStatus(msg, isErr = false) {
  const n = $('status');
  n.textContent = msg || '';
  n.classList.toggle('err', !!isErr);
}

function cancelSpeech() {
  const s = window.speechSynthesis;
  if (!s) return;
  if (s.speaking || s.pending) lastCancel = Date.now();
  s.cancel();
}
function stopSpeech() {
  speechToken++;
  if (speechTimer) { clearTimeout(speechTimer); speechTimer = null; }
  cancelSpeech();
  stopClip();
  document.querySelectorAll('.speaking-syllable').forEach((n) => n.classList.remove('speaking-syllable'));
}


  /* ---- 錄音慢速播放 (v1.1.0) ----
   「正常速度／慢速／更慢」播放本地 audio/*.mp3（真人優先，精選字若無真人則保留 Piper 合成），
   用 HTMLAudioElement.playbackRate（1 / 0.6 / 0.4）並 preservesPitch。
   audio/index.json 每項可為字串或 {file, kind: human|synthetic, accent, source}。
   未打包嘅字有網時試 Wikimedia Commons；冇錄音就 TTS；慢速／更慢冇錄音時逐音節讀。 */
  const CLIP_RATE = { normal: 1, slow: 0.6, slower: 0.4 };
  const SPEED_LABEL = { normal: '正常速度', slow: '慢速', slower: '更慢' };
  const CLIP_CACHE = 'dict-cards-pron-audio';
  const CLIP_LOAD_TIMEOUT = 6000;
  let clipIndex = null;
  let clipIndexLoading = null;
  let clipAudio = null;
  let clipFinish = null;
  let audioUnlocked = false;
  const commonsMemo = new Map(); // key -> Promise<string|null> (object URL or null)
  window.__dictCardsAudioLog = window.__dictCardsAudioLog || [];

function logAudio(entry) {
  try {
  window.__dictCardsAudioLog.push({ t: Math.round(performance.now()), ...entry });
  if (window.__dictCardsAudioLog.length > 200) window.__dictCardsAudioLog.shift();
  } catch (e) {}
}

function stopClip() {
  if (clipAudio) {
  try { clipAudio.pause(); } catch (e) {}
}
  if (clipFinish) { const f = clipFinish; clipFinish = null; f(false); }
}

  // iOS 只容許喺用戶點擊入面開始播放。第一次點擊時靜音播一下，之後非同步載入完都可以播。
  const SILENT_WAV = 'data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  try {
  if (!clipAudio) clipAudio = new Audio();
  clipAudio.src = SILENT_WAV;
  const pr = clipAudio.play();
  if (pr && pr.then) pr.then(() => { try { clipAudio.pause(); } catch (e) {} }).catch(() => { audioUnlocked = false; });
  } catch (e) { audioUnlocked = false; }
}
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('touchend', unlockAudio, true);
  document.addEventListener('click', unlockAudio, true);

function loadClipIndex() {
  if (clipIndex) return Promise.resolve(clipIndex);
  if (!clipIndexLoading) {
  clipIndexLoading = fetch('./audio/index.json')
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => { clipIndex = j && typeof j === 'object' ? j : {}; return clipIndex; })
    .catch(() => { clipIndexLoading = null; return {}; });
}
  return clipIndexLoading;
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), ms);
  promise.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(null); });
  });
}

function audioCanPlay(type) {
  try { return !!document.createElement('audio').canPlayType(type); } catch (e) { return false; }
}

function encodeWav(buffer) {
  const ch = buffer.numberOfChannels > 1 ? 2 : 1;
  const len = buffer.length;
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
  const str = (o, t) => { for (let i = 0; i < t.length; i++) out.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, buffer.sampleRate, true); out.setUint32(28, buffer.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const data = [];
  for (let c = 0; c < ch; c++) data.push(buffer.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
  const v = Math.max(-1, Math.min(1, data[c][i]));
  out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2;
}
  return new Blob([out.buffer], { type: 'audio/wav' });
}

  // 舊版 iOS 唔識播 Ogg Vorbis：解碼後轉做 WAV。
  async function playableBlob(blob) {
  const type = blob.type || '';
  if (!/ogg/i.test(type) || audioCanPlay('audio/ogg; codecs="vorbis"')) return blob;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  try {
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  return encodeWav(buf);
  } catch (e) {
  return null;
  } finally {
  try { ctx.close(); } catch (e) {}
}
}

  // MD5（只用嚟計 Wikimedia 檔案路徑，唔係安全用途）
  function md5(str) {
    const bytes = Array.from(new TextEncoder().encode(str));
    const K = [];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
    const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let i = 0; i < 4; i++) bytes.push((bitLen >>> (8 * i)) & 0xff);
    for (let i = 0; i < 4; i++) bytes.push(0);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const rotl = (x, c) => ((x << c) | (x >>> (32 - c))) >>> 0;
    for (let off = 0; off < bytes.length; off += 64) {
      const M = [];
      for (let i = 0; i < 16; i++) M[i] = (bytes[off + i * 4] | (bytes[off + i * 4 + 1] << 8) | (bytes[off + i * 4 + 2] << 16) | (bytes[off + i * 4 + 3] << 24)) >>> 0;
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + K[i] + M[g]) >>> 0;
        A = D; D = C; C = B;
        B = (B + rotl(F, S[i])) >>> 0;
      }
      a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
    }
    return [a0, b0, c0, d0].map((n) => [0, 8, 16, 24].map((sh) => ((n >>> sh) & 0xff).toString(16).padStart(2, '0')).join('')).join('');
  }

  // 直接用 upload.wikimedia.org（有 CORS *），唔經 commons 的 API／轉址（轉址冇 CORS，API 容易 429）。
  async function commonsLookup(word) {
    const raw = keyOf(word).replace(/\s+/g, '_');
    if (!/^[a-z][a-z_'-]*$/.test(raw)) return null;
    const cap = raw[0].toUpperCase() + raw.slice(1);
    const names = [];
    for (const w of [raw, cap]) for (const pre of ['En-us-', 'En-ca-', 'En-uk-', 'En-au-']) names.push(pre + w + '.ogg');
    for (const name of names) {
      const h = md5(name);
      const url = 'https://upload.wikimedia.org/wikipedia/commons/' + h[0] + '/' + h.slice(0, 2) + '/' + encodeURIComponent(name);
      try {
        const r = await fetch(url, { method: 'HEAD' });
        if (r.ok && /ogg|audio/i.test(r.headers.get('content-type') || '')) return url;
      } catch (e) { return null; }
    }
    return null;
  }

  async function commonsClip(word) {
  const key = keyOf(word);
  if (commonsMemo.has(key)) return commonsMemo.get(key);
  const job = (async () => {
  let cache = null;
  const cacheKey = './__pron/' + encodeURIComponent(key);
  try {
    if (window.caches) {
      cache = await caches.open(CLIP_CACHE);
      const hit = await cache.match(cacheKey);
      if (hit) {
        const b = await playableBlob(await hit.blob());
        if (b) return URL.createObjectURL(b);
      }
    }
  } catch (e) {}
  if (navigator.onLine === false) return null;
  const fileUrl = await commonsLookup(word);
  if (!fileUrl) return null;
  const r = await fetch(fileUrl);
  if (!r.ok) return null;
  const blob = await r.blob();
  if (!blob.size || /html/i.test(blob.type)) return null;
  try { if (cache) await cache.put(cacheKey, new Response(blob, { headers: { 'Content-Type': blob.type || 'application/ogg' } })); } catch (e) {}
  const b = await playableBlob(blob);
  return b ? URL.createObjectURL(b) : null;
  })().catch(() => null);
  commonsMemo.set(key, job);
  const res = await job;
  if (!res) commonsMemo.delete(key); // 容許下次再試（例如啱啱冇網）
  return res;
}

  async function resolveClip(word) {
  const key = keyOf(word);
  const idx = await withTimeout(loadClipIndex(), 3000);
  if (idx && idx[key]) {
    const ent = idx[key];
    const file = typeof ent === 'string' ? ent : (ent && ent.file);
    const kind = typeof ent === 'string' ? 'bundled' : ((ent && ent.kind) || 'bundled');
    if (file) return { src: './audio/' + file + '.mp3', kind };
  }
  const remote = await withTimeout(commonsClip(word), CLIP_LOAD_TIMEOUT);
  if (remote) return { src: remote, kind: 'commons' };
  return null;
}

function playClip(src, speed, token, word, kind) {
  return new Promise((resolve) => {
  if (token !== speechToken) { resolve(false); return; }
  if (!clipAudio) clipAudio = new Audio();
  const a = clipAudio;
  const rate = CLIP_RATE[speed] ?? 1;
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    if (clipFinish === finish) clipFinish = null;
    a.onended = null; a.onerror = null;
    resolve(ok);
  };
  clipFinish = finish;
  try {
    a.src = src;
    a.preservesPitch = true;
    a.webkitPreservesPitch = true;
    a.mozPreservesPitch = true;
    a.defaultPlaybackRate = rate;
    a.playbackRate = rate;
    a.onended = () => {
      logAudio({ event: 'ended', word, speed, kind, playbackRate: a.playbackRate, mediaDuration: a.duration, playedMs: Math.round(performance.now() - started) });
      finish(token === speechToken);
    };
    a.onerror = () => {
      logAudio({ event: 'error', word, speed, kind });
      finish(false);
    };
    let started = performance.now();
    const pr = a.play();
    started = performance.now();
    logAudio({ event: 'play', word, speed, kind, playbackRate: a.playbackRate, preservesPitch: a.preservesPitch });
    if (pr && pr.catch) pr.catch(() => { logAudio({ event: 'play-rejected', word, speed, kind }); finish(false); });
    setTimeout(() => { if (!done && token === speechToken) { try { a.pause(); } catch (e) {} finish(true); } }, 30000);
  } catch (e) {
    finish(false);
}
  });
}

function syllablePieces(word) {
  const local = localEntry(word);
  const curated = curatedPhonics(local);
  if (curated) return curated.syllables.map((s) => s.cue || s.text);
  try {
  const an = pronMap ? analyzeWord(word) : null;
  if (an && Array.isArray(an.syllables) && an.syllables.length > 1) return an.syllables.map((s) => syllableSay(s));
  } catch (e) {}
  const parts = String(word).split(/[\s-]+/).filter(Boolean);
  return parts.length > 1 ? parts : null;
}

  // 冇錄音時嘅慢速後備：逐個音節讀，中間停頓。每個音節本身可能仍然係正常速度。
  async function speakSyllablesSlowly(word, speed) {
  const pieces = syllablePieces(word);
  if (!pieces || pieces.length < 2) return speakTTS(word, speed);
  const gap = speed === 'slower' ? 650 : 350;
  logAudio({ event: 'fallback-syllables', word, speed, pieces, gap });
  const steps = [];
  pieces.forEach((t) => steps.push({ text: t, speed, pause: gap }));
  steps.push({ text: word, speed, pause: 0 });
  return speakSequence(steps);
}

  async function playWord(word, speed = 'normal') {
  stopSpeech();
  unlockAudio();
  const token = speechToken;
  const clip = await resolveClip(word);
  if (token !== speechToken) return;
  if (clip) {
  const ok = await playClip(clip.src, speed, token, word, clip.kind);
  if (ok || token !== speechToken) return;
}
  if (speed === 'normal') {
  logAudio({ event: 'fallback-tts', word, speed });
  return speakTTS(word, 'normal');
}
  return speakSyllablesSlowly(word, speed);
}

function voices() {
  return window.speechSynthesis
    ? window.speechSynthesis.getVoices().filter((v) => /^en(?:[-_]|$)/i.test(v.lang))
    : [];
}
function chooseVoice() {
  const list = voices();
  if (!list.length) return null;
  if (state.settings.voice) {
    const hit = list.find((v) => v.name === state.settings.voice);
    if (hit) return hit;
  }
  return list.find((v) => /en-US|en_US|en-CA|en_CA/i.test(v.lang)) || list[0];
}

function utter(text, speed, token) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      if (speechTimer) { clearTimeout(speechTimer); speechTimer = null; }
      resolve(ok);
    };
    try {
      const u = new SpeechSynthesisUtterance(text);
      const chosen = chooseVoice();
      if (chosen) u.voice = chosen;
      u.lang = chosen?.lang || 'en-US';
      u.rate = P().rate(speed, P().isIOS(navigator));
      u.onend = () => finish(token === speechToken);
      u.onerror = (e) => {
        if (token === speechToken && !['interrupted', 'canceled'].includes(e.error)) {
          toast('發音未能完成，可以再撳一次。');
        }
        finish(false);
      };
      speechTimer = setTimeout(() => {
        if (token === speechToken) { cancelSpeech(); toast('聲線冇回應，已停止。'); }
        finish(false);
      }, 30000);
      const go = () => {
        if (token === speechToken) window.speechSynthesis.speak(u);
      };
      const gap = P().needsSpeechGap(navigator) ? Math.max(0, SPEECH_GAP - (Date.now() - lastCancel)) : 0;
      if (gap) setTimeout(go, gap); else go();
    } catch (e) {
      finish(false);
    }
  });
}

async function speakSequence(steps) {
  stopSpeech();
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    toast('呢個瀏覽器冇系統發音功能，請用 Safari。');
    return;
  }
  const token = speechToken;
  for (const step of steps) {
    if (token !== speechToken) break;
    document.querySelectorAll('.speaking-syllable').forEach((n) => n.classList.remove('speaking-syllable'));
    if (step.index !== undefined) {
      document.querySelectorAll(`[data-syll-index="${step.index}"]`).forEach((n) => n.classList.add('speaking-syllable'));
    }
    if (!(await utter(step.text, step.speed || 'slow', token))) break;
    if (step.pause) {
      await new Promise((r) => {
        const t = setTimeout(r, step.pause);
        if (token !== speechToken) { clearTimeout(t); r(); }
      });
    }
  }
  document.querySelectorAll('.speaking-syllable').forEach((n) => n.classList.remove('speaking-syllable'));
}

function speakTTS(text, speed = 'normal') {
  return speakSequence([{ text, speed }]);
}

function loadPron() {
  if (pronMap) return Promise.resolve(pronMap);
  if (!pronLoading) {
    pronLoading = fetch('./data/pron.txt')
      .then((r) => { if (!r.ok) throw Error('pron'); return r.text(); })
      .then((t) => { pronMap = S().parsePron(t); return pronMap; })
      .catch((e) => { pronLoading = null; throw e; });
  }
  return pronLoading;
}

function syllableSay(s) {
  if (!pronRev) {
    pronRev = new Map();
    for (const [w, ph] of pronMap) {
      if (w.length < 2) continue;
      const k = ph.replace(/[012]/g, '');
      const old = pronRev.get(k);
      if (!old || w.length < old.length) pronRev.set(k, w);
    }
  }
  const k = s.ph.map((p) => p.p).join(' ');
  return pronRev.get(k) || s.cue || s.text;
}

function analyzeWord(word) {
  const base = String(word || '').split(/['’]/)[0];
  return S().analyze(base, pronMap);
}

function curatedPhonics(local) {
  const ph = local?.phonics;
  if (!ph || !Array.isArray(ph.syllables) || !ph.syllables.length) return null;
  return ph;
}

function pickPhonetics(list) {
  let ipa = '', audio = '';
  for (const e of list) {
    for (const p of Array.isArray(e.phonetics) ? e.phonetics : []) {
      if (!ipa && typeof p.text === 'string' && p.text.trim()) ipa = p.text.trim();
      if (!audio && typeof p.audio === 'string' && /\.mp3|\.ogg|\.wav/i.test(p.audio)) {
        // Prefer US-ish
        if (/us/i.test(p.audio) || !audio) audio = p.audio;
      }
    }
  }
  return { ipa, audio };
}

function parseDictionary(entries, query) {
  const list = (Array.isArray(entries) ? entries : []).filter((e) => e && typeof e === 'object');
  if (!list.length) return null;
  const d = list[0];
  const word = (typeof d.word === 'string' && d.word.trim()) ? d.word.trim() : String(query || '').trim();
  if (!word) return null;
  const ph = pickPhonetics(list);
  const meanings = [];
  for (const m of list.flatMap((e) => Array.isArray(e.meanings) ? e.meanings : [])) {
    const pos = typeof m.partOfSpeech === 'string' ? m.partOfSpeech.trim() : '';
    const defs = [];
    for (const def of Array.isArray(m.definitions) ? m.definitions : []) {
      const definition = typeof def.definition === 'string' ? def.definition.trim() : '';
      const example = typeof def.example === 'string' ? def.example.trim() : '';
      if (definition) defs.push({ definition, example });
    }
    if (defs.length) meanings.push({ pos, definitions: defs.slice(0, 4) });
  }
  if (!meanings.length) return null;
  return { word, phonetics: ph, meanings: meanings.slice(0, 4) };
}

async function translate(text, signal) {
  const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=en|zh-TW';
  const r = await fetch(url, { signal });
  if (!r.ok) throw Error('translate');
  const j = await r.json();
  return j?.responseData?.translatedText || '';
}

// v1.1.0: 本地詞庫（ECDICT 子集，已轉繁體），對齊 pron.txt
function loadOffline() {
  if (offlineDict) return Promise.resolve(offlineDict);
  if (!offlineLoading) {
    offlineLoading = fetch('./data/offline-dict.txt')
      .then((r) => { if (!r.ok) throw Error('offline-dict'); return r.text(); })
      .then((t) => {
        const map = new Map();
        for (const line of t.split('\n')) {
          const i = line.indexOf('\t');
          if (i <= 0) continue;
          map.set(line.slice(0, i), line.slice(i + 1).replace(/\\n/g, '\n'));
        }
        offlineDict = map;
        return map;
      })
      .catch((e) => { offlineLoading = null; throw e; });
  }
  return offlineLoading;
}

function offlineCountText() {
  return offlineDict ? offlineDict.size.toLocaleString('en-US') : '17,489';
}

function offlineEntry(word) {
  if (!offlineDict) return null;
  const k = keyOf(word);
  const meaning = offlineDict.get(k);
  if (!meaning) return null;
  return {
    id: 'd_' + k.replace(/[^a-z0-9]+/g, '_').slice(0, 40),
    word: k,
    ipa: '',
    pos: '',
    meaning,
    example: '',
    translation: '',
    category: '本地詞庫',
    phonics: null,
    source: 'offline-dict',
    audio: ''
  };
}

function showOffline(word) {
  const entry = offlineEntry(word);
  if (!entry) return false;
  $('suggestions').hidden = true;
  pushRecent(entry.word);
  renderEntry(entry);
  setStatus('本地詞庫找到（可離線用）。');
  return true;
}

function localEntry(word) {
  const hit = builtinsByKey.get(keyOf(word));
  if (!hit) return null;
  return {
    id: hit.id,
    word: hit.word,
    ipa: hit.ipa || '',
    pos: hit.pos || '',
    meaning: hit.meaning || '',
    example: hit.example || '',
    translation: hit.translation || '',
    category: hit.category || '',
    phonics: hit.phonics || null,
    source: 'local',
    audio: ''
  };
}

function onlineToEntry(parsed, zhHead = '', zhDef = '') {
  const m0 = parsed.meanings[0];
  const d0 = m0?.definitions?.[0];
  return {
    id: 'o_' + keyOf(parsed.word).replace(/[^a-z0-9]+/g, '_').slice(0, 40),
    word: parsed.word,
    ipa: parsed.phonetics.ipa || '',
    pos: m0?.pos || '',
    meaning: zhHead || zhDef || d0?.definition || '',
    meaningEn: d0?.definition || '',
    example: d0?.example || '',
    translation: zhHead || '',
    category: '網上查到',
    phonics: null,
    source: 'online',
    audio: parsed.phonetics.audio || '',
    meanings: parsed.meanings,
    mtNote: !!(zhHead || zhDef)
  };
}

function cardIdFor(entry) {
  return entry.id || ('u_' + keyOf(entry.word));
}

function isSaved(entry) {
  const id = cardIdFor(entry);
  return !!state.bank[id] || Object.values(state.bank).some((w) => keyOf(w.word) === keyOf(entry.word));
}

function dueCards(now = Date.now()) {
  return Object.keys(state.cards)
    .filter((id) => state.bank[id] && state.cards[id].due <= now)
    .sort((a, b) => state.cards[a].due - state.cards[b].due);
}

function allCardIds() {
  return Object.keys(state.bank);
}

function formatDue(ts) {
  const now = Date.now();
  if (ts <= now) return '而家到期';
  const days = Math.round((ts - now) / DAY);
  if (days <= 0) return '今日稍後';
  if (days === 1) return '明日';
  if (days < 30) return days + ' 日後';
  return Math.round(days / 30) + ' 個月後';
}

function navigate(next) {
  stopSpeech();
  blendToken++;
  if (next !== 'review') {
    session = null;
    revealed = false;
    $('review-session').hidden = true;
    $('review-idle').hidden = false;
  }
  tab = next;
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== next; });
  document.querySelectorAll('.tabbar [data-tab]').forEach((b) => {
    const on = b.dataset.tab === next;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (next === 'cards') renderCards();
  if (next === 'review') renderReviewIdle();
  updateBadges();
  window.scrollTo(0, 0);
}

function updateBadges() {
  const n = allCardIds().length;
  const due = dueCards().length;
  const bc = $('badge-cards');
  const bd = $('badge-due');
  bc.hidden = !n;
  bc.textContent = String(n);
  bd.hidden = !due;
  bd.textContent = String(due);
}

function playBtn(text, label, speed = 'normal') {
  const b = button(label, () => playWord(text, speed), 'secondary icon-btn');
  b.dataset.speed = speed;
  b.setAttribute('aria-label', (SPEED_LABEL[speed] || '正常速度') + '：' + text);
  return b;
}

function renderSyllables(host, entry) {
  host.replaceChildren();
  host.append(el('h3', '音節同拼法', ''));
  const curated = curatedPhonics(entry);
  if (curated) {
    host.append(el('p', (entry.ipa || '') + ' · ' + curated.syllables.length + ' 個音節', 'fine'));
    const line = el('div', undefined, 'syllable-line');
    curated.syllables.forEach((s, i) => {
      if (i) line.append(el('span', s.before || '·', 'syllable-divider'));
      const cue = s.cue || s.text;
      const b = button(s.text, () => speakTTS(cue, 'slow'), 'syllable stress-' + (s.stress || 0));
      b.dataset.syllIndex = String(i);
      b.lang = 'en';
      b.setAttribute('aria-label', s.text + (s.stress === 1 ? '，主重音' : ''));
      line.append(b);
    });
    host.append(line);
    const groups = el('div', undefined, 'groups');
    curated.syllables.forEach((s) => {
      (s.groups || []).forEach((g) => {
        const box = el('div', undefined, 'group' + (g.kind === 'silent' ? ' silent' : ''));
        box.append(el('span', g.letters, 'letters'));
        box.append(el('span', g.ipa ? '/' + g.ipa + '/' : '∅', 'g-ipa'));
        box.title = g.rule || '';
        groups.append(box);
      });
    });
    host.append(groups);
    host.append(el('p', '粗體／底色係主重音。音節音訊係裝置 TTS 近似，唔係真人錄音。', 'caution'));
    return;
  }

  // Engine-based breakdown
  if (!pronMap) {
    host.append(el('p', '讀音字典載入中…', 'fine'));
    loadPron().then(() => {
      if (currentEntry && keyOf(currentEntry.word) === keyOf(entry.word)) renderEntry(currentEntry);
    }).catch(() => {
      host.append(el('p', '讀音字典載入唔到，暫時唔顯示拆音節。', 'fine'));
    });
    return;
  }

  const an = analyzeWord(entry.word);
  if (!an || an.source === 'none' || !an.syllables.length) {
    host.append(el('p', '讀音字典未有呢個字，唔會亂估拆法。仍可用正常／慢速聽成個字。', 'fine'));
    return;
  }
  host.append(el('p', '/' + an.ipa + '/ · ' + an.syllables.length + ' 個音節' + (an.variant ? ' · 用美式串法查讀音' : ''), 'fine'));
  if (an.irregular) host.append(el('p', '⚠ 例外字：有部份唔跟一般規則。', 'spell-flag'));
  const line = el('div', undefined, 'syllable-line');
  an.syllables.forEach((s, i) => {
    if (i) line.append(el('span', '·', 'syllable-divider'));
    const b = button(s.text, () => speakTTS(syllableSay(s), 'slow'), 'syllable stress-' + (s.stress || 0));
    b.dataset.syllIndex = String(i);
    b.lang = 'en';
    line.append(b);
  });
  host.append(line);

  // letter-group tiles
  const tiles = el('div', undefined, 'spell-tiles');
  an.syllables.forEach((s, k) => {
    const g = el('span', undefined, 'spell-syl' + (s.stress === 1 ? ' strong' : ''));
    g.dataset.syllIndex = String(k);
    s.chunks.forEach((c) => {
      const b = el('button', undefined, 'spell-tile' + (c.ph.length ? '' : ' silent'));
      b.type = 'button';
      b.lang = 'en';
      b.append(el('span', c.letters, 't-letters'));
      b.append(el('span', c.ph.length ? '/' + S().ipaOf(c.ph) + '/' : '∅', 't-ipa'));
      b.onclick = () => {
        if (!c.ph.length) { speakTTS(entry.word, 'slow'); return; }
        if (c.ph.length === 1) {
          const sound = S().SOUNDS[S().soundKey(c.ph[0])];
          if (sound) { speakSequence([{ text: sound[1], speed: 'slow' }]); return; }
        }
        const lab = S().optionLabel(c.ph.map((p) => p.p).join(' '));
        speakSequence([{ text: lab.anchor || c.letters, speed: 'slow' }]);
      };
      g.append(b);
    });
    tiles.append(g);
  });
  host.append(tiles);

  const blendRow = el('div', undefined, 'btn-row');
  blendRow.append(button('▶ 逐音節拼埋', async () => {
    const my = ++blendToken;
    const steps = [];
    if (an.syllables.length > 1) {
      an.syllables.forEach((s, k) => steps.push({ text: syllableSay(s), speed: 'slow', pause: 180, index: k }));
    }
    steps.push({ text: an.word, speed: 'slow', pause: 350 }, { text: an.word, speed: 'normal' });
    if (my === blendToken) await speakSequence(steps);
  }, 'primary'));
  host.append(blendRow);

  const types = el('p', an.syllables.map((s) => s.text + '：' + (S().TYPE_ZH[s.type] || s.type) + (s.stress === 1 ? '（重）' : '')).join(' · '), 'fine');
  types.lang = 'en';
  host.append(types);
  host.append(el('p', '讀音：CMU Pronouncing Dictionary（美式）。音節／字母組音訊係裝置 TTS 近似，唔係真人錄音。', 'caution'));
}

function renderEntry(entry) {
  currentEntry = entry;
  const host = $('result');
  host.hidden = false;
  const hint = document.querySelector('.hint-card');
  if (hint) hint.hidden = true;
  host.replaceChildren();
  const card = el('article');
  const sourceLabel = entry.source === 'local' ? '本地精選 500 字' : entry.source === 'offline-dict' ? '本地詞庫' : '網上字典';
  card.append(el('span', sourceLabel, 'source-tag' + (entry.source === 'offline-dict' ? ' dict' : '')));
  const h = el('h2', entry.word, 'word-title');
  h.lang = 'en';
  card.append(h);
  card.append(el('p', [entry.ipa, entry.pos].filter(Boolean).join(' · '), 'meta-line'));
  if (entry.meaning) card.append(el('p', entry.meaning, 'meaning'));
  if (entry.meaningEn && entry.meaningEn !== entry.meaning) {
    const en = el('p', entry.meaningEn, 'fine');
    en.lang = 'en';
    card.append(en);
  }
  if (entry.example) {
    const ex = el('p', '“' + entry.example + '”', 'example');
    ex.lang = 'en';
    card.append(ex);
  }
  if (entry.translation && entry.translation !== entry.meaning) {
    card.append(el('p', entry.translation, 'fine'));
  }

  const audio = el('div', undefined, 'btn-row');
  audio.append(playBtn(entry.word, '🔊 正常速度', 'normal'));
  audio.append(playBtn(entry.word, '🐢 慢速', 'slow'));
  audio.append(playBtn(entry.word, '🐢🐢 更慢', 'slower'));
  card.append(audio);

  const syll = el('div', undefined, 'syllable-panel');
  card.append(syll);
  renderSyllables(syll, entry);

  const actions = el('div', undefined, 'btn-row');
  const saved = isSaved(entry);
  const saveBtn = button(saved ? '已加入生字卡' : '📇 加入生字卡', () => {
    if (isSaved(entry)) { navigate('cards'); return; }
    addCard(entry);
    renderEntry(entry);
    toast('已加入生字卡');
    updateBadges();
  }, saved ? 'secondary' : 'primary');
  actions.append(saveBtn);
  card.append(actions);

  if (entry.source === 'online') {
    card.append(el('p', '英文解釋來自 Free Dictionary API（dictionaryapi.dev）。中文若來自 MyMemory 機器翻譯（en→zh-TW），可能唔準，請自行核對。', 'caution'));
  } else if (entry.source === 'offline-dict') {
    card.append(el('p', '解釋來自本地詞庫（ECDICT，原為簡體，已轉繁體），可離線用。冇例句；部分解釋偏書面或專門範疇，請自行核對。', 'caution'));
  } else {
    card.append(el('p', '呢個係本地精選生活字庫條目，可離線用。', 'caution'));
  }
  host.append(card);
}

function addCard(entry) {
  const id = cardIdFor(entry);
  state.bank[id] = {
    id,
    word: entry.word,
    ipa: entry.ipa || '',
    pos: entry.pos || '',
    meaning: entry.meaning || entry.meaningEn || '',
    example: entry.example || '',
    translation: entry.translation || '',
    category: entry.category || '',
    phonics: entry.phonics || null,
    source: entry.source || 'local',
    added: Date.now()
  };
  if (!state.cards[id]) {
    // New card is due now so it can be reviewed immediately
    state.cards[id] = {
      ease: 2.5, interval: 0, reps: 0, lapses: 0, reviews: 0,
      due: Date.now(), introduced: dayKey(), last: 0
    };
  }
  pushRecent(entry.word);
  save();
}

function pushRecent(word) {
  const k = keyOf(word);
  state.recent = [word, ...state.recent.filter((w) => keyOf(w) !== k)].slice(0, 12);
  save();
}

function shortMeaning(m) {
  const first = String(m || '').split('\n')[0].trim();
  return first.length > 28 ? first.slice(0, 28) + '…' : first;
}

function renderSuggestions(q) {
  const box = $('suggestions');
  const query = keyOf(q);
  if (!query || query.length < 1) { box.hidden = true; box.replaceChildren(); return; }
  const LIMIT = 8;
  const hits = builtins
    .filter((w) => keyOf(w.word).startsWith(query) || keyOf(w.word).includes(query))
    .slice(0, LIMIT)
    .map((w) => ({ word: w.word, meaning: w.meaning || '', kind: 'curated' }));
  const seen = new Set(hits.map((h) => keyOf(h.word)));
  if (offlineDict && hits.length < LIMIT && !hasCJK(query)) {
    // 本地詞庫已按字母排好：先列以輸入開頭嘅字
    for (const [w, m] of offlineDict) {
      if (hits.length >= LIMIT) break;
      if (w < query) continue;
      if (!w.startsWith(query)) { if (w > query) break; continue; }
      if (seen.has(w) || builtinsByKey.has(w)) continue;
      seen.add(w);
      hits.push({ word: w, meaning: shortMeaning(m), kind: 'dict' });
    }
  }
  if (!hits.length) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.replaceChildren(...hits.map((h) => {
    const b = button('', () => {
      $('query').value = h.word;
      lookupToken++;
      if (h.kind === 'curated') showLocal(h.word);
      else showOffline(h.word);
    }, 'suggestion');
    b.dataset.kind = h.kind;
    const strong = el('strong', h.word);
    strong.lang = 'en';
    b.append(strong, el('span', h.meaning || ''));
    if (h.kind === 'dict') b.append(el('small', '詞庫', 'sugg-tag'));
    return b;
  }));
}

function showLocal(word) {
  const entry = localEntry(word);
  if (!entry) return false;
  $('suggestions').hidden = true;
  setStatus('');
  pushRecent(entry.word);
  renderEntry(entry);
  return true;
}

function notFoundLocally(raw, reason) {
  $('result').hidden = true;
  const hint = document.querySelector('.hint-card');
  if (hint) hint.hidden = false;
  const dictNote = offlineDict
    ? '本地詞庫（精選 500 字 + ' + offlineCountText() + ' 個詞庫字）'
    : '本地精選 500 字（本地詞庫載入唔到）';
  setStatus('「' + raw + '」唔喺' + dictNote + '入面。' + reason, true);
}

async function lookup(e) {
  e && e.preventDefault && e.preventDefault();
  const raw = $('query').value.trim();
  if (!raw || raw.length > 100) {
    setStatus('請輸入英文生字（最多 100 字元）。', true);
    return;
  }
  const my = ++lookupToken;
  $('suggestions').hidden = true;
  // 1. 本地精選 500 字
  if (showLocal(raw)) {
    setStatus('本地精選 500 字找到。');
    // still ensure pron loaded for engine fallbacks
    loadPron().catch(() => {});
    return;
  }

  // 2. 本地詞庫（離線可用）
  $('search-btn').disabled = true;
  await Promise.all([loadPron().catch(() => {}), loadOffline().catch(() => {})]);
  if (my !== lookupToken) { $('search-btn').disabled = false; return; }
  if (showOffline(raw)) {
    $('search-btn').disabled = false;
    return;
  }

  // 3. 網上
  setStatus('本地冇呢個字，網上查緊…');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const url = 'https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(raw);
    const r = await fetch(url, { signal: controller.signal });
    if (my !== lookupToken) return;
    if (r.status === 404) {
      // Still show a phonics-only stub if CMU has it
      const an = pronMap ? analyzeWord(raw) : null;
      if (an && an.source !== 'none' && an.syllables?.length) {
        const stub = {
          id: 'o_' + keyOf(raw).replace(/[^a-z0-9]+/g, '_').slice(0, 40),
          word: raw,
          ipa: an.ipa ? '/' + an.ipa + '/' : '',
          pos: '',
          meaning: '（本地詞庫同網上字典都未有解釋；下面仍可聽同拆音節）',
          example: '',
          translation: '',
          category: '只有讀音',
          phonics: null,
          source: 'online',
          audio: ''
        };
        renderEntry(stub);
        setStatus('本地詞庫冇呢個字；Free Dictionary 都冇；顯示讀音拆法。', true);
        return;
      }
      notFoundLocally(raw, '網上字典都搵唔到。');
      return;
    }
    if (!r.ok) throw Error('dict');
    const data = await r.json();
    const parsed = parseDictionary(data, raw);
    if (!parsed) {
      setStatus('字典回傳格式異常。', true);
      return;
    }
    let zhHead = '', zhDef = '';
    try {
      const firstDef = parsed.meanings[0]?.definitions?.[0]?.definition || '';
      const jobs = [
        translate(parsed.word, controller.signal).then((t) => { zhHead = usableTranslation(parsed.word, t); }).catch(() => {}),
      ];
      if (firstDef) jobs.push(translate(firstDef, controller.signal).then((t) => { zhDef = usableTranslation(firstDef, t); }).catch(() => {}));
      await Promise.all(jobs);
    } catch (e) { /* ignore MT failures */ }
    if (my !== lookupToken) return;
    const entry = onlineToEntry(parsed, zhHead, zhDef || '');
    if (!entry.meaning && entry.meaningEn) entry.meaning = entry.meaningEn;
    if (zhHead) entry.meaning = zhHead;
    pushRecent(entry.word);
    renderEntry(entry);
    setStatus(zhHead ? '已查到（中文為機器翻譯，可能唔準）。' : '已查到英文解釋。');
  } catch (err) {
    if (my !== lookupToken) return;
    const why = err.name === 'AbortError' ? '網上查詢逾時。' : '而家連唔到網上字典（可能冇網）。';
    notFoundLocally(raw, why);
  } finally {
    clearTimeout(timer);
    $('search-btn').disabled = false;
  }
}

function renderCards() {
  const ids = allCardIds().sort((a, b) => (state.bank[b].added || 0) - (state.bank[a].added || 0));
  const due = dueCards().length;
  $('cards-summary').textContent = ids.length ? `共 ${ids.length} 張 · 今日到期 ${due} 張` : '';
  $('cards-empty').hidden = ids.length > 0;
  const list = $('cards-list');
  list.replaceChildren(...ids.map((id) => {
    const w = state.bank[id];
    const c = state.cards[id];
    const dueNow = c && c.due <= Date.now();
    const b = button('', () => {
      $('query').value = w.word;
      navigate('home');
      const local = localEntry(w.word);
      renderEntry(local || offlineEntry(w.word) || {
        ...w,
        source: w.source || 'local',
        audio: ''
      });
      setStatus('');
    }, 'card-row' + (dueNow ? ' due-now' : ''));
    const left = el('div');
    const title = el('strong', w.word);
    title.lang = 'en';
    left.append(title, el('div', w.meaning || '', 'fine'));
    b.append(left, el('span', formatDue(c?.due || Date.now()), 'due'));
    return b;
  }));
}

function renderReviewIdle() {
  const due = dueCards();
  $('due-count').textContent = String(due.length);
  $('review-summary').textContent = allCardIds().length
    ? `生字卡 ${allCardIds().length} 張`
    : '未有生字卡';
  const btn = $('start-review');
  btn.disabled = due.length === 0;
  btn.textContent = due.length ? '開始溫書' : '暫時冇到期卡';
  $('review-session').hidden = true;
  $('review-idle').hidden = false;
}

function startReview() {
  const ids = dueCards();
  if (!ids.length) return;
  session = { ids: [...ids], index: 0 };
  revealed = false;
  $('review-idle').hidden = true;
  $('review-session').hidden = false;
  renderCard();
}

function renderCard() {
  stopSpeech();
  if (!session || session.index >= session.ids.length) {
    toast('今輪溫書完成');
    session = null;
    renderReviewIdle();
    updateBadges();
    return;
  }
  revealed = false;
  const id = session.ids[session.index];
  const w = state.bank[id];
  if (!w) { session.index++; renderCard(); return; }
  $('review-progress').textContent = `第 ${session.index + 1} / ${session.ids.length} 張`;
  $('card-meta').textContent = (w.category || '生字') + (w.pos ? ' · ' + w.pos : '');
  $('card-prompt').textContent = w.word;
  $('card-ipa').textContent = w.ipa || '';
  $('card-front').hidden = false;
  $('card-back').hidden = true;
  $('grades').hidden = true;
  $('reveal-btn').hidden = false;
}

function revealCard() {
  if (!session) return;
  const id = session.ids[session.index];
  const w = state.bank[id];
  if (!w) return;
  revealed = true;
  $('card-front').hidden = false;
  $('reveal-btn').hidden = true;
  $('card-back').hidden = false;
  $('card-meaning').textContent = w.meaning || '（未有解釋）';
  $('card-example').textContent = w.example ? '“' + w.example + '”' : '';
  const audio = $('card-audio');
  audio.replaceChildren(playBtn(w.word, '🔊 正常', 'normal'), playBtn(w.word, '🐢 慢速', 'slow'));
  const syll = $('card-syllables');
  renderSyllables(syll, w);
  $('grades').hidden = false;
    playWord(w.word, 'normal');
}

function gradeCard(grade) {
  if (!session || !revealed) return;
  const id = session.ids[session.index];
  state.cards[id] = schedule(state.cards[id], grade);
  const d = dayKey();
  state.activity[d] = (state.activity[d] || 0) + 1;
  save();
  session.index++;
  revealed = false;
  renderCard();
  updateBadges();
}

function exportBackup() {
  const blob = new Blob([JSON.stringify({
    app: 'dict-cards',
    version: 1,
    exportedAt: new Date().toISOString(),
    state
  }, null, 2)], { type: 'application/json' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'dict-cards-backup-' + dayKey() + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('已匯出備份');
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result || ''));
      const incoming = data.state || data;
      if (!incoming || typeof incoming !== 'object' || !incoming.bank || !incoming.cards) {
        throw Error('格式唔啱');
      }
      state = {
        ...defaultState(),
        cards: incoming.cards,
        bank: incoming.bank,
        activity: incoming.activity || {},
        settings: incoming.settings || defaultState().settings,
        recent: Array.isArray(incoming.recent) ? incoming.recent : []
      };
      save();
      updateBadges();
      if (tab === 'cards') renderCards();
      if (tab === 'review') renderReviewIdle();
      toast('已匯入備份');
    } catch (e) {
      toast('匯入失敗：檔案唔正確');
    }
  };
  reader.readAsText(file);
}

async function boot() {
  document.querySelectorAll('.tabbar [data-tab]').forEach((b) => {
    b.onclick = () => navigate(b.dataset.tab);
  });
  $('search-form').onsubmit = lookup;
  $('query').addEventListener('input', () => renderSuggestions($('query').value));
  $('start-review').onclick = startReview;
  $('reveal-btn').onclick = revealCard;
  $('grades').onclick = (e) => {
    const g = e.target.closest('[data-grade]');
    if (g) gradeCard(g.dataset.grade);
  };
  $('backup-btn').onclick = () => $('backup-dialog').showModal();
  $('export-btn').onclick = exportBackup;
  $('import-file').onchange = (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) importBackup(f);
    e.target.value = '';
  };

  if (window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = () => {};
    try { window.speechSynthesis.getVoices(); } catch (e) {}
  }

  try {
    const r = await fetch('./data/words.json');
    if (!r.ok) throw Error('words');
    builtins = await r.json();
    builtinsByKey = new Map(builtins.map((w) => [keyOf(w.word), w]));
  } catch (e) {
    setStatus('本地字庫載入失敗。', true);
  }

  loadPron().catch(() => {});
  loadOffline().catch(() => {});
  loadClipIndex();
  updateBadges();
  navigate('home');
}

boot();
})();
