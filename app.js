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
  document.querySelectorAll('.speaking-syllable').forEach((n) => n.classList.remove('speaking-syllable'));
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
  const b = button(label, () => speakTTS(text, speed), 'secondary icon-btn');
  b.setAttribute('aria-label', (speed === 'normal' ? '正常速度：' : '慢速：') + text);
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
  card.append(el('span', entry.source === 'local' ? '本地 500 字' : '網上字典', 'source-tag'));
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
  } else {
    card.append(el('p', '呢個係本地生活字庫條目，可離線用。', 'caution'));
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

function renderSuggestions(q) {
  const box = $('suggestions');
  const query = keyOf(q);
  if (!query || query.length < 1) { box.hidden = true; box.replaceChildren(); return; }
  const hits = builtins.filter((w) => keyOf(w.word).startsWith(query) || keyOf(w.word).includes(query)).slice(0, 8);
  if (!hits.length) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.replaceChildren(...hits.map((w) => {
    const b = button('', () => {
      $('query').value = w.word;
      showLocal(w.word);
    }, 'suggestion');
    b.append(el('strong', w.word), el('span', w.meaning || ''));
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

async function lookup(e) {
  e && e.preventDefault && e.preventDefault();
  const raw = $('query').value.trim();
  if (!raw || raw.length > 100) {
    setStatus('請輸入英文生字（最多 100 字元）。', true);
    return;
  }
  $('suggestions').hidden = true;
  // Prefer local
  if (showLocal(raw)) {
    setStatus('本地字庫找到。');
    // still ensure pron loaded for engine fallbacks
    loadPron().catch(() => {});
    return;
  }

  setStatus('網上查緊…');
  $('search-btn').disabled = true;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    await loadPron().catch(() => {});
    const url = 'https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(raw);
    const r = await fetch(url, { signal: controller.signal });
    if (r.status === 404) {
      // Still show a phonics-only stub if CMU has it
      const an = pronMap ? analyzeWord(raw) : null;
      if (an && an.source !== 'none' && an.syllables?.length) {
        const stub = {
          id: 'o_' + keyOf(raw).replace(/[^a-z0-9]+/g, '_').slice(0, 40),
          word: raw,
          ipa: an.ipa ? '/' + an.ipa + '/' : '',
          pos: '',
          meaning: '（字典未有解釋；下面仍可聽同拆音節）',
          example: '',
          translation: '',
          category: '只有讀音',
          phonics: null,
          source: 'online',
          audio: ''
        };
        renderEntry(stub);
        setStatus('Free Dictionary 冇呢個字；顯示讀音拆法。', true);
        return;
      }
      setStatus('搵唔到呢個字。', true);
      $('result').hidden = true;
      const hint = document.querySelector('.hint-card');
      if (hint) hint.hidden = false;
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
    const entry = onlineToEntry(parsed, zhHead, zhDef || '');
    if (!entry.meaning && entry.meaningEn) entry.meaning = entry.meaningEn;
    if (zhHead) entry.meaning = zhHead;
    pushRecent(entry.word);
    renderEntry(entry);
    setStatus(zhHead ? '已查到（中文為機器翻譯，可能唔準）。' : '已查到英文解釋。');
  } catch (err) {
    if (err.name === 'AbortError') setStatus('查詢逾時或已取消，請再試。', true);
    else setStatus('而家連唔到字典（可能冇網）。本地 500 字仍可用。', true);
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
      renderEntry(local || {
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
  speakTTS(w.word, 'normal');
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
  updateBadges();
  navigate('home');
}

boot();
})();
