// app.js — guest game logic.
// Architecture: on load, fetch all content from Supabase once, hydrate into
// legacy-shaped in-memory constants, then run the render functions (mostly
// unchanged from the original HTML). State (coins / completed / owned) is
// always derived from the DB; we just keep a cached snapshot in `state`.

import {
  loadContent, currentPlayerId, createPlayer, getPlayer, listPlayers, setCurrentPlayerId, clearCurrentPlayer,
  loadPlayerState, recordAttempt, clearAttempt, buyPresent, loadLeaderboard, subscribeLeaderboard
} from './supabase.js';

// ---------- in-memory content (hydrated from DB at startup) ----------
let STATIONS = [];
let PRESENTS = [];
let LYRICS_QS = [];
let EGGIE_QS = [];
let BILBAO_QS = [];
let COLOR_QS = [];

// 24-colour palette for the synesthesia challenge (8 hues × 3 shades).
// `id` is referenced by question.payload.correct.
const COLOR_PALETTE = [
  // Light row
  { id: 'pink-light',      label: 'Light pink',  hex: '#ffd6e0' },
  { id: 'red-coral',       label: 'Coral',       hex: '#ff8ea0' },
  { id: 'orange-peach',    label: 'Peach',       hex: '#ffc499' },
  { id: 'yellow-cream',    label: 'Cream',       hex: '#fff1b8' },
  { id: 'green-mint',      label: 'Mint',        hex: '#a8e6cf' },
  { id: 'blue-sky',        label: 'Sky blue',    hex: '#87ceeb' },
  { id: 'purple-lavender', label: 'Lavender',    hex: '#c9b8e8' },
  { id: 'grey-light',      label: 'Light grey',  hex: '#d6d6d6' },
  // Medium row
  { id: 'pink-medium',     label: 'Pink',        hex: '#ff5d8f' },
  { id: 'red-medium',      label: 'Red',         hex: '#e63946' },
  { id: 'orange-medium',   label: 'Orange',      hex: '#ff8c42' },
  { id: 'yellow-medium',   label: 'Yellow',      hex: '#ffd23f' },
  { id: 'green-medium',    label: 'Green',       hex: '#5fcfa3' },
  { id: 'blue-medium',     label: 'Blue',        hex: '#3a86ff' },
  { id: 'purple-medium',   label: 'Purple',      hex: '#9d4edd' },
  { id: 'grey-medium',     label: 'Grey',        hex: '#7a7a7a' },
  // Dark row
  { id: 'pink-magenta',    label: 'Magenta',     hex: '#c2185b' },
  { id: 'red-burgundy',    label: 'Burgundy',    hex: '#6a1a25' },
  { id: 'orange-amber',    label: 'Burnt amber', hex: '#b8410e' },
  { id: 'yellow-gold',     label: 'Gold',        hex: '#c8961a' },
  { id: 'green-forest',    label: 'Forest',      hex: '#1f5132' },
  { id: 'blue-navy',       label: 'Navy',        hex: '#0d2c5b' },
  { id: 'purple-eggplant', label: 'Eggplant',    hex: '#3a0e3d' },
  { id: 'grey-charcoal',   label: 'Charcoal',    hex: '#2a2a2a' }
];
let NIKLAS_TRAITS = [];
let FOODS = [];
let APP_QS = [];
let CAT_QS = [];
let AI_ROUNDS = [];
let FOOD_PHOTOS = [];
let HAILY_IMG = '', AVOCATO_IMG = '';
let POOL_NAMES = [], POOL_PHOTO_1 = '', POOL_PHOTO_2 = '', POOL_NOT_THERE_CORRECT = 2;
let NM_BOARD = [], NM_PHOTO = '', NM_CORRECT = { row: 0, col: 14 }, NM_COL_LABELS = [];
const AI_OPTIONS = [0, 1, 2, 3];
const AI_CORRECT_COUNT = 2;

// per-station question id maps so we can record responses
let qIdsByStation = {};   // { s1: [questionId, ...] }

// ---------- state & view ----------
let player = null;
let state = { coins: 0, completed: {}, owned: {} };
let view = { tab: 'map', station: null, data: {} };
let leaderboardCache = [];
let unsubscribeLB = null;

// ---------- entry ----------
boot();

async function boot() {
  try {
    await hydrateContent();
    startSlideshow();

    const pid = currentPlayerId();
    if (pid) {
      const p = await getPlayer(pid);
      if (p) { player = p; }
      else   { clearCurrentPlayer(); }
    }
    if (!player) {
      await showSplash();
    }
    await refreshState();
    subscribeLB();
    render();
  } catch (e) {
    console.error(e);
    document.getElementById('content').innerHTML =
      `<div class="error-box">Couldn't load the game: ${e.message}<br><br>Check that config.js is filled in and the seed script has been run.</div>`;
  }
}

// ---------- content hydration ----------
async function hydrateContent() {
  const { stations, presents } = await loadContent();

  STATIONS = stations.map(s => ({
    id: s.id, icon: s.icon, name: s.name, desc: s.description,
    ready: s.ready, config: s.config || {},
    questions: s.questions
  }));
  PRESENTS = presents.map(p => ({
    id: p.id, emoji: p.emoji, name: p.name, price: p.price,
    description: p.description, available: p.available
  }));

  qIdsByStation = Object.fromEntries(STATIONS.map(s => [s.id, s.questions.map(q => q.id)]));

  const byId = id => STATIONS.find(s => s.id === id);

  // s1 lyrics
  LYRICS_QS = (byId('s1')?.questions || []).map(q => ({
    lang: q.payload.lang, song: q.payload.song, sp: q.payload.spotify || q.media_url,
    q: q.prompt,
    opts: q.options.map(o => o.label),
    correct: q.options.findIndex(o => o.is_correct),
    _qid: q.id
  }));

  // s2 eggie
  EGGIE_QS = (byId('s2')?.questions || []).map(q => ({
    q: q.prompt, sub: q.sub,
    opts: q.options.map(o => o.label),
    correct: q.options.findIndex(o => o.is_correct),
    _qid: q.id
  }));

  // s11 bilbao / san sebastian
  BILBAO_QS = (byId('s11')?.questions || []).map(q => ({
    q: q.prompt, sub: q.sub,
    opts: q.options.map(o => o.label),
    correct: q.options.findIndex(o => o.is_correct),
    _qid: q.id
  }));

  // s12 synesthesia
  COLOR_QS = (byId('s12')?.questions || []).map(q => ({
    q: q.prompt, sub: q.sub,
    correct: q.payload?.correct,
    _qid: q.id
  }));

  // s3 traits — one question, options are traits. is_correct = good (the fake-good ones)
  const s3q = byId('s3')?.questions[0];
  NIKLAS_TRAITS = s3q ? s3q.options.map(o => ({ t: o.label, good: o.is_correct })) : [];
  const s3qid = s3q?.id;
  qIdsByStation.s3 = s3qid ? [s3qid] : [];

  // s4 blind food
  FOODS = byId('s4')?.config?.foods || [];

  // s5 applications — preserve type per question
  APP_QS = (byId('s5')?.questions || []).map(q => {
    if (q.type === 'mcq') {
      return {
        type: 'mcq', q: q.prompt,
        opts: q.options.map(o => o.label),
        correct: q.options.findIndex(o => o.is_correct),
        _qid: q.id
      };
    }
    return {
      type: 'slider', q: q.prompt,
      min: q.payload.min, max: q.payload.max, step: q.payload.step,
      start: q.payload.start, correct: q.payload.correct,
      tolerance: q.payload.tolerance, label: q.payload.label,
      _qid: q.id
    };
  });

  // s6 (used inline; FOOD_PHOTOS from photo-sort question payload)
  const s6 = byId('s6');
  FOOD_PHOTOS = (s6?.questions || []).find(q => q.type === 'photo-sort')?.payload?.photos || s6?.config?.food_photos || [];

  // s7 cats
  const s7cfg = byId('s7')?.config || {};
  HAILY_IMG = s7cfg.haily_img || '';
  AVOCATO_IMG = s7cfg.avocato_img || '';
  CAT_QS = (byId('s7')?.questions || []).map(q => {
    const correctOpt = q.options.find(o => o.is_correct);
    return { s: q.prompt, a: correctOpt?.payload?.value || 'haily', _qid: q.id };
  });

  // s8 pool
  const s8cfg = byId('s8')?.config || {};
  POOL_NAMES = s8cfg.names || [];
  POOL_PHOTO_1 = s8cfg.photos?.[0] || '';
  POOL_PHOTO_2 = s8cfg.photos?.[1] || '';
  POOL_NOT_THERE_CORRECT = s8cfg.not_there_correct ?? 2;

  // s9 ai
  AI_ROUNDS = (byId('s9')?.questions || []).map(q => ({
    name: q.payload.animal || q.prompt,
    animalLabel: q.payload.animal,
    sceneNote: q.prompt.replace(/^Spot the AI animal — /, ''),
    fake: q.payload.fake || q.media_url,
    real: q.payload.real,
    _qid: q.id
  }));

  // s10 noch mal
  const s10cfg = byId('s10')?.config || {};
  NM_BOARD = s10cfg.board || [];
  NM_PHOTO = s10cfg.photo || '';
  NM_CORRECT = s10cfg.correct || { row: 0, col: 14 };
  NM_COL_LABELS = s10cfg.col_labels || ['A','B','C','D','E','F','G','H','I','J','K','L','M','N','O'];
}

function startSlideshow() {
  const s1cfg = STATIONS.find(s => s.id === 's1')?.config || {};
  const slides = s1cfg.bg_photos || [];

  // Hide the legacy background slideshow — photos now live in the visible banner.
  const bg = document.getElementById('slideshow-bg');
  if (bg) bg.style.display = 'none';

  const banner = document.getElementById('photo-banner');
  if (!banner) return;
  if (slides.length === 0) { banner.style.display = 'none'; return; }
  banner.innerHTML =
    slides.map((url, i) => `
      <div class="ban-slide" data-i="${i}">
        <div class="ban-backdrop" style="background-image:url('${url}')"></div>
        <img class="ban-photo" src="${url}" alt="" loading="${i === 0 ? 'eager' : 'lazy'}">
      </div>`).join('');
  const els = banner.querySelectorAll('.ban-slide');
  els[0].classList.add('active');
  if (els.length < 2) return;
  let cur = 0;
  setTimeout(() => setInterval(() => {
    const next = (cur + 1) % els.length;
    els[next].classList.add('active');
    const prev = cur;
    setTimeout(() => els[prev].classList.remove('active'), 1800);
    cur = next;
  }, 6000), 2000);
}

// ---------- player splash ----------
const SPLASH_EMOJIS = ['💖','🎂','🌟','🎈','🦄','🍰','🎀','🌸','💜','🦋','🍓','🐱','🌈','✨','🎉','🐭'];

function showSplash() {
  return new Promise(async (resolve) => {
    const existing = await listPlayers();
    const root = document.body;
    const backdrop = document.createElement('div');
    backdrop.className = 'splash-backdrop';
    let chosenEmoji = '💖';

    const existingHtml = existing.length
      ? `<p class="splash-existing">Or pick an existing profile:</p>
         <div class="splash-existing-list">
           ${existing.map(p => `<button class="splash-existing-btn" data-id="${p.id}">${p.emoji||'🎉'} ${escapeHtml(p.display_name)}</button>`).join('')}
         </div>`
      : '';

    backdrop.innerHTML = `
      <div class="splash-box">
        <p class="splash-title">Welcome to Lu's Arcade 💖</p>
        <p class="splash-sub">Pick an avatar and tell us your name. Your progress saves automatically and shows up on the live leaderboard.</p>
        <div class="splash-emoji-row">
          ${SPLASH_EMOJIS.map(e => `<span class="splash-emoji${e==='💖'?' selected':''}" data-e="${e}">${e}</span>`).join('')}
        </div>
        <input class="splash-input" id="splash-name" maxlength="24" placeholder="Your name (e.g. Lu, Eggie, Gokce)">
        <button class="submit-btn" id="splash-go">Let's play</button>
        ${existingHtml}
      </div>`;
    root.appendChild(backdrop);

    backdrop.querySelectorAll('.splash-emoji').forEach(el => {
      el.onclick = () => {
        backdrop.querySelectorAll('.splash-emoji').forEach(x => x.classList.remove('selected'));
        el.classList.add('selected');
        chosenEmoji = el.dataset.e;
      };
    });
    backdrop.querySelectorAll('.splash-existing-btn').forEach(el => {
      el.onclick = async () => {
        setCurrentPlayerId(el.dataset.id);
        player = await getPlayer(el.dataset.id);
        backdrop.remove();
        resolve();
      };
    });
    document.getElementById('splash-go').onclick = async () => {
      const name = document.getElementById('splash-name').value.trim();
      if (!name) { document.getElementById('splash-name').focus(); return; }
      try {
        player = await createPlayer(name, chosenEmoji);
        backdrop.remove();
        resolve();
      } catch (e) {
        alert('Could not create profile: ' + e.message);
      }
    };
    setTimeout(() => document.getElementById('splash-name')?.focus(), 50);
  });
}

window.switchPlayer = function() {
  showModal('🔄', 'Switch player?', 'You can come back to your current profile any time.', [
    { label: 'Cancel', action: closeModal },
    { label: 'Switch', action: async () => {
        clearCurrentPlayer(); player = null; closeModal();
        await showSplash(); await refreshState(); render();
      }}
  ]);
};

// ---------- state ----------
async function refreshState() {
  if (!player) return;
  state = await loadPlayerState(player.id);
}

async function awardCoins(stationId, amount, details = {}, responses = []) {
  // record the attempt
  await recordAttempt(player.id, stationId, details.score ?? amount, amount, details, responses);
  await refreshState();
}

// ---------- top-level UI ----------
window.showTab = function(t) {
  view.tab = t; view.station = null;
  ['map','presents','leaderboard','card'].forEach(k =>
    document.getElementById('tab-'+k).classList.toggle('active', k === t));
  render();
};

window.openStation = function(id) {
  const s = STATIONS.find(x => x.id === id);
  if (!s.ready) { showModal('📸', 'Photos pending', 'This challenge needs photos from Eggie.', [{ label: 'OK', action: closeModal }]); return; }
  if (state.completed[id]) {
    showModal('✓', 'Already done', `You earned ${state.completed[id].coins_awarded} XP here. Replay for fun, no extra coins.`, [
      { label: 'Replay', action: async () => { await clearAttempt(player.id, id); await refreshState(); enterStation(id); }},
      { label: 'Back', action: closeModal }
    ]);
    return;
  }
  enterStation(id);
};
function enterStation(id) { view.station = id; view.data = {}; closeModal(); render(); }
window.exitStation = function() { view.station = null; render(); };

window.buyPresent = async function(id) {
  const p = PRESENTS.find(x => x.id === id);
  if (state.owned[id] || state.coins < p.price) return;
  try {
    await buyPresent(player.id, id);
    await refreshState();
    showModal(p.emoji, 'Unlocked!', `You earned: ${p.name}. Time to redeem with Eggie.`,
      [{ label: 'Yay', action: closeModal }]);
    render();
  } catch (e) {
    showModal('⚠️', 'Could not buy', e.message, [{ label: 'OK', action: closeModal }]);
  }
};

window.resetGame = function() {
  showModal('⚠️', 'Reset MY progress?', 'Your coins, completed stations and purchases will be cleared. Other players are unaffected.', [
    { label: 'Cancel', action: closeModal },
    { label: 'Reset', action: async () => {
        // delete all attempts + purchases for this player
        const { supa } = await import('./supabase.js');
        await supa.from('attempts').delete().eq('player_id', player.id);
        await supa.from('purchases').delete().eq('player_id', player.id);
        await refreshState();
        closeModal(); render();
      }}
  ]);
};

// ---------- modal ----------
function showModal(emoji, title, body, actions) {
  const root = document.getElementById('root');
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal-backdrop'; m.id = 'modal';
  const btnHtml = actions.map((a, i) =>
    `<button class="buy-btn" data-i="${i}" style="margin-top:8px;">${a.label}</button>`).join('');
  m.innerHTML = `<div class="modal-box"><div class="modal-emoji">${emoji}</div>
    <p style="font-size:16px;font-weight:500;margin:0 0 8px;">${title}</p>
    <p style="font-size:14px;color:var(--color-text-secondary);margin:0 0 12px;line-height:1.6;">${body}</p>${btnHtml}</div>`;
  root.appendChild(m);
  m.querySelectorAll('button').forEach(b => { b.onclick = () => actions[parseInt(b.dataset.i)].action(); });
}
function closeModal() { const m = document.getElementById('modal'); if (m) m.remove(); }

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// =====================================================================
// STATIONS — render functions (ported from original index.html)
// =====================================================================

// s1 — LYRICS
function renderLyrics() {
  const idx = view.data.idx || 0;
  const score = view.data.score || 0;
  if (idx >= LYRICS_QS.length) {
    const earned = score * 12;
    awardCoins('s1', earned, { score, total: LYRICS_QS.length }).then(() => {
      showModal('🎵', 'Lyrics complete!', `You got ${score} of ${LYRICS_QS.length} right. +${earned} XP.`,
        [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
    });
    return '<div class="challenge-view">Finishing…</div>';
  }
  const q = LYRICS_QS[idx];
  const picked = view.data.picked;
  const dots = LYRICS_QS.map((_,i) => `<div class="progress-dot ${i<idx?'done':i===idx?'active':''}"></div>`).join('');
  const opts = q.opts.map((o,i) => {
    let cls = 'opt-btn';
    if (picked != null) { if (i === q.correct) cls += ' correct'; else if (i === picked) cls += ' wrong'; }
    return `<button class="${cls}" ${picked != null ? 'disabled' : ''} onclick="pickLyric(${i})">${escapeHtml(o)}</button>`;
  }).join('');
  const next = picked != null ? '<button class="submit-btn" onclick="nextLyric()">Next</button>' : '';
  const player = q.sp ? `<div class="sp-wrap"><iframe src="https://open.spotify.com/embed/track/${q.sp}?utm_source=generator&theme=0" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe></div>` : '';
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <div class="progress-dots">${dots}</div>
    <p class="q-title">${escapeHtml(q.lang)} — ${escapeHtml(q.song)}</p>
    ${player}
    <p class="q-sub" style="margin-top:14px;">${escapeHtml(q.q)}</p>
    ${opts}${next}</div>`;
}
window.pickLyric = i => { view.data.picked = i; if (i === LYRICS_QS[view.data.idx||0].correct) view.data.score = (view.data.score||0)+1; render(); };
window.nextLyric = () => { view.data.idx = (view.data.idx||0)+1; view.data.picked = null; render(); };

// s2 — EGGIE
function renderJob() {
  const idx = view.data.idx || 0;
  const score = view.data.score || 0;
  if (idx >= EGGIE_QS.length) {
    const earned = score * 25;
    awardCoins('s2', earned, { score, total: EGGIE_QS.length }).then(() => {
      showModal(score === 3 ? '🎉' : score >= 2 ? '😊' : '😅',
        score === 3 ? 'You really know him!' : score >= 2 ? 'Not bad!' : 'Some homework needed',
        `You got ${score} of ${EGGIE_QS.length} right. +${earned} XP.`,
        [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
    });
    return '<div class="challenge-view">Finishing…</div>';
  }
  const q = EGGIE_QS[idx];
  const picked = view.data.picked;
  const dots = EGGIE_QS.map((_,i) => `<div class="progress-dot ${i<idx?'done':i===idx?'active':''}"></div>`).join('');
  const opts = q.opts.map((o,i) => {
    let cls = 'opt-btn';
    if (picked != null) { if (i === q.correct) cls += ' correct'; else if (i === picked) cls += ' wrong'; }
    return `<button class="${cls}" ${picked != null ? 'disabled' : ''} onclick="pickJob(${i})">${escapeHtml(o)}</button>`;
  }).join('');
  const next = picked != null ? `<button class="submit-btn" onclick="nextJob()">${idx === EGGIE_QS.length-1 ? 'See results' : 'Next'}</button>` : '';
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <div class="progress-dots">${dots}</div>
    <p class="q-title">💼 Eggie 101</p>
    <p class="q-sub" style="font-weight:600;color:var(--color-text-primary);">${escapeHtml(q.q)}</p>
    ${q.sub ? `<p class="q-sub">${escapeHtml(q.sub)}</p>` : ''}
    ${opts}${next}</div>`;
}
window.pickJob = i => { view.data.picked = i; if (i === EGGIE_QS[view.data.idx||0].correct) view.data.score = (view.data.score||0)+1; render(); };
window.nextJob = () => { view.data.idx = (view.data.idx||0)+1; view.data.picked = null; render(); };

// s3 — RED FLAG
function renderRedFlag() {
  const picks = view.data.picks || {};
  const submitted = view.data.submitted;
  const pills = NIKLAS_TRAITS.map((tr,i) => {
    let cls = 'trait-pill';
    if (submitted) { cls += tr.good ? ' locked-good' : ' locked-bad'; if (picks[i] && !tr.good) cls += ' picked'; }
    else if (picks[i]) cls += ' picked';
    return `<span class="${cls}" onclick="${submitted ? '' : `togglePick(${i})`}">${escapeHtml(tr.t)}${submitted && tr.good ? ' ✓' : submitted && picks[i] && !tr.good ? ' ✗' : ''}</span>`;
  }).join('');
  const submit = !submitted
    ? `<button class="submit-btn" onclick="submitRedFlag()" ${Object.keys(picks).length === 0 ? 'disabled' : ''}>Submit picks</button>`
    : `<button class="submit-btn" onclick="finishRedFlag()">Back to map</button>`;
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <p class="q-title">🚩 Red flag bingo</p>
    <p class="q-sub">Tap every trait that sounds nothing like Niklas. There are 3 fake-good qualities hidden — find them.</p>
    <p style="font-size:12px;color:var(--color-text-tertiary);font-style:italic;background:var(--color-background-secondary);padding:8px 12px;border-radius:var(--border-radius-md);margin:-6px 0 14px;line-height:1.5;">⚠️ Disclaimer: based on (mostly) fictional events. This challenge was written before we realised everything we'd heard about Niklas was actually true.</p>
    ${pills}${submit}</div>`;
}
window.togglePick = i => { const p = view.data.picks || {}; if (p[i]) delete p[i]; else p[i] = true; view.data.picks = p; render(); };
window.submitRedFlag = () => {
  const picks = view.data.picks || {};
  let correctPicks = 0, wrongPicks = 0;
  NIKLAS_TRAITS.forEach((tr,i) => { if (tr.good && picks[i]) correctPicks++; else if (!tr.good && picks[i]) wrongPicks++; });
  view.data.submitted = true; view.data.score = { correctPicks, wrongPicks }; render();
};
window.finishRedFlag = () => {
  const s = view.data.score;
  const earned = Math.max(0, s.correctPicks * 25 - s.wrongPicks * 10);
  awardCoins('s3', earned, s).then(() => {
    showModal('🚩', 'Red flag bingo done', `Fake-good traits spotted: ${s.correctPicks}/3. Wrong picks: ${s.wrongPicks}. +${earned} XP.`,
      [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
  });
};

// s4 — BLIND FOOD RANKING
function renderFood() {
  if (!view.data.order) {
    view.data.order = [...FOODS].map(f => ({f, r: Math.random()})).sort((a,b)=>a.r-b.r).map(x=>x.f);
    view.data.placements = new Array(FOODS.length).fill(null);
    view.data.foodIdx = 0;
  }
  const idx = view.data.foodIdx;
  const placements = view.data.placements;
  if (idx >= view.data.order.length) {
    const earned = 80;
    awardCoins('s4', earned, { placements }).then(() => {
      showModal('🥗', 'Blind ranking complete!', `Your final ranking is locked in. +${earned} XP.`,
        [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
    });
    return '<div class="challenge-view">Finishing…</div>';
  }
  const currentFood = view.data.order[idx];
  const slots = placements.map((p,i) => p
    ? `<div class="rank-num">${i+1}</div><div class="rank-slot filled">${escapeHtml(p)}</div>`
    : `<div class="rank-num">${i+1}</div><div class="rank-slot target" onclick="placeFood(${i})">— tap to place here —</div>`).join('');
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <p class="q-title">🥗 Blind food ranking</p>
    <p class="q-sub">Food ${idx+1} of ${FOODS.length}. You don't see what's coming. Place it from #1 (best) to #${FOODS.length} (worst).</p>
    <div class="current-food">Now placing: ${escapeHtml(currentFood)}</div>
    <div class="rank-grid">${slots}</div></div>`;
}
window.placeFood = slot => {
  if (view.data.placements[slot]) return;
  view.data.placements[slot] = view.data.order[view.data.foodIdx];
  view.data.foodIdx++;
  render();
};

// s5 — APPLICATIONS (mixed mcq + slider)
function renderApp() {
  const idx = view.data.idx || 0;
  const score = view.data.score || 0;
  if (idx >= APP_QS.length) {
    const earned = score * 15;
    awardCoins('s5', earned, { score, total: APP_QS.length }).then(() => {
      showModal('📄', 'Application nation done', `You got ${score} of ${APP_QS.length} right. +${earned} XP.`,
        [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
    });
    return '<div class="challenge-view">Finishing…</div>';
  }
  const q = APP_QS[idx];
  const dots = APP_QS.map((_,i) => `<div class="progress-dot ${i<idx?'done':i===idx?'active':''}"></div>`).join('');
  let body = '';
  if (q.type === 'mcq') {
    const picked = view.data.picked;
    const opts = q.opts.map((o,i) => {
      let cls = 'opt-btn';
      if (picked != null) { if (i === q.correct) cls += ' correct'; else if (i === picked) cls += ' wrong'; }
      return `<button class="${cls}" ${picked != null ? 'disabled' : ''} onclick="pickApp(${i})">${escapeHtml(o)}</button>`;
    }).join('');
    const next = picked != null ? '<button class="submit-btn" onclick="nextApp()">Next</button>' : '';
    body = opts + next;
  } else {
    const val = view.data.slider != null ? view.data.slider : q.start;
    const submitted = view.data.submitted;
    let result = '';
    if (submitted) {
      const diff = Math.abs(val - q.correct);
      const ok = diff <= q.tolerance;
      result = `<p style="text-align:center;margin-top:10px;font-size:13px;color:${ok?'var(--color-text-success)':'var(--color-text-danger)'};">${ok?'Close enough!':'Too far.'} Correct: ${q.correct} ${q.label}.</p>`;
    }
    body = `<div class="slider-row">
      <div class="slider-readout">${val} <span style="font-size:14px;color:var(--color-text-secondary);">${escapeHtml(q.label||'')}</span></div>
      <input type="range" min="${q.min}" max="${q.max}" step="${q.step}" value="${val}" ${submitted?'disabled':''} oninput="setSlider(this.value)" style="width:100%;">
      </div>${result}
      <button class="submit-btn" onclick="${submitted ? 'nextApp()' : 'submitSlider()'}">${submitted ? 'Next' : 'Submit'}</button>`;
  }
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <div class="progress-dots">${dots}</div>
    <p class="q-title">📄 Application nation</p>
    <p class="q-sub">${escapeHtml(q.q)}</p>
    ${body}</div>`;
}
window.pickApp = i => { view.data.picked = i; if (i === APP_QS[view.data.idx||0].correct) view.data.score = (view.data.score||0)+1; render(); };
window.setSlider = v => { view.data.slider = parseInt(v); render(); };
window.submitSlider = () => {
  const q = APP_QS[view.data.idx||0];
  const v = view.data.slider != null ? view.data.slider : q.start;
  if (Math.abs(v - q.correct) <= q.tolerance) view.data.score = (view.data.score||0)+1;
  view.data.submitted = true; render();
};
window.nextApp = () => { view.data.idx = (view.data.idx||0)+1; view.data.picked = null; view.data.submitted = false; view.data.slider = null; render(); };

// s6 — WHATSAPP (2 sliders + photo sort)
function renderWA() {
  const step = view.data.step || 0;
  if (step === 0) return renderWASlider({ q: 'How many WhatsApp group chats are Eggie and Lu BOTH in?', correct: 78, max: 200, tolerance: 8 }, 0);
  if (step === 1) return renderWASlider({ q: 'How many food ratings did we post in our 2-person food chat?', correct: 59, max: 150, tolerance: 7 }, 1);
  if (step === 2) return renderFoodSort();
  return '<div class="challenge-view">Finishing…</div>';
}
function renderWASlider(q, step) {
  const val = view.data.slider != null ? view.data.slider : 0;
  const submitted = view.data.submitted;
  let result = '';
  if (submitted) {
    const diff = Math.abs(val - q.correct);
    const ok = diff <= q.tolerance;
    result = `<p style="text-align:center;margin-top:10px;font-size:13px;color:${ok?'var(--color-text-success)':'var(--color-text-danger)'};">${ok?'Close enough!':`Off by ${diff}.`} Correct: ${q.correct}.</p>`;
  }
  const dots = `<div class="progress-dot ${step>0?'done':step===0?'active':''}"></div>
                <div class="progress-dot ${step>1?'done':step===1?'active':''}"></div>
                <div class="progress-dot ${step===2?'active':''}"></div>`;
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <div class="progress-dots">${dots}</div>
    <p class="q-title">💬 WhatsApp chronicles</p>
    <p class="q-sub">${escapeHtml(q.q)}</p>
    <div class="slider-row">
      <div class="slider-readout">${val}</div>
      <input type="range" min="0" max="${q.max}" step="1" value="${val}" ${submitted?'disabled':''} oninput="setWA(this.value)" style="width:100%;">
    </div>${result}
    <button class="submit-btn" onclick="${submitted ? 'nextWA()' : `submitWA(${q.correct},${q.tolerance})`}">${submitted ? 'Next' : 'Submit'}</button></div>`;
}
window.setWA = v => { view.data.slider = parseInt(v); render(); };
window.submitWA = (correct, tol) => {
  const v = view.data.slider != null ? view.data.slider : 0;
  if (Math.abs(v - correct) <= tol) view.data.score = (view.data.score||0)+1;
  view.data.submitted = true; render();
};
window.nextWA = () => { view.data.step = (view.data.step||0)+1; view.data.submitted = false; view.data.slider = null; render(); };

function renderFoodSort() {
  if (!view.data.shuffled) {
    view.data.shuffled = FOOD_PHOTOS.map((p, i) => ({...p, idx: i})).sort(() => Math.random() - 0.5);
    view.data.assignments = new Array(FOOD_PHOTOS.length).fill(null);
    view.data.activePick = null;
    view.data.sortSubmitted = false;
  }
  const submitted = view.data.sortSubmitted;
  const assignments = view.data.assignments;
  const activePick = view.data.activePick;
  if (submitted) {
    let totalErr = 0;
    const sortedByRank = [...FOOD_PHOTOS].sort((a,b) => a.rank - b.rank);
    const rows = sortedByRank.map(p => {
      const slot = assignments.findIndex(a => a != null && view.data.shuffled[a].rank === p.rank);
      const guessed = slot >= 0 ? slot + 1 : '?';
      const err = slot >= 0 ? Math.abs((slot+1) - p.rank) : FOOD_PHOTOS.length;
      totalErr += err;
      return `<div class="food-result-row"><img src="${p.src}" alt=""><div class="info">Score: ${p.score} / 10</div><div class="ranks">Real: #${p.rank} · Your guess: #${guessed}</div></div>`;
    }).join('');
    const maxErr = FOOD_PHOTOS.length * 4;
    const accuracy = Math.max(0, 1 - totalErr / maxErr);
    const earned = Math.round(accuracy * 100) + 30;
    return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
      <p class="q-title">Food ranking results</p>
      <p class="q-sub">Total rank error: ${totalErr}. Closer to 0 is better.</p>
      ${rows}<button class="submit-btn" onclick="finishFoodSort(${earned})">Finish station (+${earned} XP)</button></div>`;
  }
  const cards = view.data.shuffled.map((p, i) => {
    const assignedSlot = assignments.indexOf(i);
    let cls = 'food-photo-card';
    if (assignedSlot >= 0) cls += ' assigned';
    if (activePick === i) cls += ' active-pick';
    const rankBadge = assignedSlot >= 0 ? `<div class="food-photo-rank">${assignedSlot + 1}</div>` : '';
    return `<div class="${cls}" onclick="pickFoodPhoto(${i})"><img src="${p.src}" alt="food">${rankBadge}</div>`;
  }).join('');
  const slots = view.data.assignments.map((_, s) => {
    const photoIdx = assignments[s];
    const label = photoIdx != null ? 'Photo' : 'Place';
    const cls = photoIdx != null ? 'food-rank-slot filled' : 'food-rank-slot';
    return `<div class="${cls}" onclick="placeFoodSort(${s})">#${s+1}<br><span style="font-size:11px;">${label}</span></div>`;
  }).join('');
  const allDone = assignments.every(a => a != null);
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <p class="q-title">Food ranking sort</p>
    <p class="q-sub">Rank the food photos from #1 (best) to #${FOOD_PHOTOS.length} (worst). Tap a photo, then a rank slot.</p>
    <div class="food-rank-slots">${slots}</div>
    <div class="food-photo-grid">${cards}</div>
    <button class="submit-btn" onclick="submitFoodSort()" ${!allDone?'disabled':''}>Lock in ranking</button></div>`;
}
window.pickFoodPhoto = i => {
  const slot = view.data.assignments.indexOf(i);
  if (slot >= 0) { view.data.assignments[slot] = null; view.data.activePick = null; }
  else view.data.activePick = view.data.activePick === i ? null : i;
  render();
};
window.placeFoodSort = slot => {
  if (view.data.assignments[slot] != null) { view.data.assignments[slot] = null; render(); return; }
  if (view.data.activePick == null) return;
  view.data.assignments[slot] = view.data.activePick;
  view.data.activePick = null; render();
};
window.submitFoodSort = () => { view.data.sortSubmitted = true; render(); };
window.finishFoodSort = earned => {
  const sliderScore = view.data.score || 0;
  const total = earned + sliderScore * 35;
  awardCoins('s6', total, { sliderScore, sortBonus: earned }).then(() => {
    showModal('💬', 'WhatsApp chronicles done', `Sliders: ${sliderScore}/2. Sort accuracy: +${earned} XP. Total +${total} XP.`,
      [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
  });
};

// s7 — CATS
function renderCats() {
  const picks = view.data.picks || {};
  const submitted = view.data.submitted;
  const items = CAT_QS.map((c,i) => {
    const picked = picks[i];
    let h = 'cat-btn', a = 'cat-btn';
    if (submitted) {
      if (c.a === 'haily') h += ' correct-pick';
      if (c.a === 'avocato') a += ' correct-pick';
      if (picked === 'haily' && c.a !== 'haily') h += ' wrong-pick';
      if (picked === 'avocato' && c.a !== 'avocato') a += ' wrong-pick';
    } else {
      if (picked === 'haily') h += ' selected';
      if (picked === 'avocato') a += ' selected';
    }
    return `<div class="cat-statement">${escapeHtml(c.s)}
      <div class="cat-row">
        <button class="${h}" ${submitted?'disabled':''} onclick="pickCat(${i},'haily')"><img class="avatar" src="${HAILY_IMG}" alt=""/>Haily</button>
        <button class="${a}" ${submitted?'disabled':''} onclick="pickCat(${i},'avocato')"><img class="avatar" src="${AVOCATO_IMG}" alt=""/>Avocato</button>
      </div></div>`;
  }).join('');
  const intro = `<div class="cat-intro">
    <div class="cat-portrait"><img src="${HAILY_IMG}" alt="Haily"/><div class="name">Haily</div><div class="tag">talker, sunbather, skinny queen</div></div>
    <div class="cat-portrait"><img src="${AVOCATO_IMG}" alt="Avocato"/><div class="name">Avocato</div><div class="tag">cuddler, cool spots</div></div>
  </div>`;
  const allPicked = Object.keys(picks).length === CAT_QS.length;
  const action = !submitted
    ? `<button class="submit-btn" onclick="submitCats()" ${!allPicked?'disabled':''}>Submit</button>`
    : `<button class="submit-btn" onclick="finishCats()">Back to map</button>`;
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <p class="q-title">🐱 Haily or Avocato?</p>
    <p class="q-sub">Meet the contestants. For each behavior, tap which cat is more likely the culprit.</p>
    ${intro}${items}${action}</div>`;
}
window.pickCat = (i, cat) => { const p = view.data.picks || {}; p[i] = cat; view.data.picks = p; render(); };
window.submitCats = () => {
  const picks = view.data.picks || {};
  let correct = 0;
  CAT_QS.forEach((c,i) => { if (picks[i] === c.a) correct++; });
  view.data.score = correct; view.data.submitted = true; render();
};
window.finishCats = () => {
  const correct = view.data.score;
  const earned = correct * 14;
  awardCoins('s7', earned, { score: correct }).then(() => {
    showModal('🐱', 'Cat quiz done', `You got ${correct} of ${CAT_QS.length}. +${earned} XP.`,
      [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
  });
};

// s8 — POOL
function fuzzyMatchLiselotte(input) {
  const s = (input || '').toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return false;
  if (s.includes('liselotte') || s.includes('lieselotte')) return true;
  if (s === 'lise' || s === 'lotte') return true;
  if (s.includes('baby') || s.includes('thebaby')) return true;
  if (s.includes('lisel')) return true;
  return false;
}
function renderPool() {
  const step = view.data.step || 0;
  if (step === 0) {
    const picked = view.data.picked;
    const opts = POOL_NAMES.map((n,i) => {
      let cls = 'opt-btn';
      if (picked != null) { if (i === POOL_NOT_THERE_CORRECT) cls += ' correct'; else if (i === picked) cls += ' wrong'; }
      return `<button class="${cls}" ${picked != null ? 'disabled' : ''} onclick="pickPool(${i})">${escapeHtml(n)}</button>`;
    }).join('');
    const next = picked != null ? '<button class="submit-btn" onclick="nextPool()">Next</button>' : '';
    return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
      <div class="progress-dots"><div class="progress-dot active"></div><div class="progress-dot"></div></div>
      <p class="q-title">🍻 Pool party detective</p>
      <p class="q-sub">Who was NOT at the pool party?</p>
      <img src="${POOL_PHOTO_1}" style="width:100%;border-radius:var(--border-radius-md);margin-bottom:12px;" alt="pool"/>
      ${opts}${next}</div>`;
  }
  if (step === 1) {
    const submitted = view.data.textSubmitted;
    const answer = view.data.textAnswer || '';
    const ok = fuzzyMatchLiselotte(answer);
    let result = '';
    if (submitted) {
      result = `<p style="text-align:center;margin-top:10px;font-size:13px;color:${ok?'var(--color-text-success)':'var(--color-text-danger)'};">${ok?'Correct! Liselotte the 1-year-old baby drank zero beer. Sneaky trick.':'Nope — hint: think really small.'}</p>`;
    }
    return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
      <div class="progress-dots"><div class="progress-dot done"></div><div class="progress-dot active"></div></div>
      <p class="q-title">🍻 Pool party detective</p>
      <p class="q-sub">Who drank the LEAST amount of beer in rage cage?</p>
      <img src="${POOL_PHOTO_2}" style="width:100%;border-radius:var(--border-radius-md);margin-bottom:12px;" alt="pool"/>
      <input id="pool-text-input" type="text" placeholder="Type a name…" value="${escapeHtml(answer)}" ${submitted?'disabled':''}/>
      ${result}
      <button class="submit-btn" onclick="${submitted ? 'finishPool()' : 'submitPoolText()'}">${submitted ? 'Finish' : 'Submit'}</button></div>`;
  }
  return '<div class="challenge-view">Finishing…</div>';
}
window.pickPool = i => { view.data.picked = i; if (i === POOL_NOT_THERE_CORRECT) view.data.score = (view.data.score||0)+1; render(); };
window.nextPool = () => { view.data.step = 1; view.data.picked = null; render(); };
window.submitPoolText = () => {
  const el = document.getElementById('pool-text-input');
  if (el) view.data.textAnswer = el.value;
  if (fuzzyMatchLiselotte(view.data.textAnswer)) view.data.score = (view.data.score||0)+1;
  view.data.textSubmitted = true; render();
};
window.finishPool = () => {
  const score = view.data.score || 0;
  const earned = score === 2 ? 80 : score === 1 ? 40 : 10;
  awardCoins('s8', earned, { score }).then(() => {
    showModal('🍻', 'Pool party detective done', `You got ${score} of 2 right. +${earned} XP.`,
      [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
  });
};

// s9 — AI ANIMALS
function renderAnimals() {
  const idx = view.data.idx || 0;
  if (idx >= AI_ROUNDS.length) {
    const sc = view.data.score || 0;
    const earned = sc * 30;
    awardCoins('s9', earned, { score: sc }).then(() => {
      showModal('🤖', 'Spot the AI animal done', `You got ${sc} of ${AI_ROUNDS.length} right. +${earned} XP.`,
        [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
    });
    return '<div class="challenge-view">Finishing…</div>';
  }
  const round = AI_ROUNDS[idx];
  const picked = view.data.picked;
  const dots = AI_ROUNDS.map((_,i) => `<div class="progress-dot ${i<idx?'done':i===idx?'active':''}"></div>`).join('');
  if (picked == null) {
    const opts = AI_OPTIONS.map(n => `<button class="opt-btn" onclick="pickAnimal(${n})">${n} ${n===1?'is AI':'are AI'}</button>`).join('');
    return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
      <div class="progress-dots">${dots}</div>
      <p class="q-title">🤖 ${escapeHtml(round.sceneNote)}</p>
      <p class="q-sub">How many of the ${escapeHtml(round.animalLabel||'')} in this scene are AI?</p>
      <div class="ai-photo-wrap"><img src="${round.fake}" alt="scene"/></div>
      ${opts}</div>`;
  }
  const isCorrect = picked === AI_CORRECT_COUNT;
  const result = `<p style="text-align:center;margin-top:8px;font-size:14px;color:${isCorrect?'var(--color-text-success)':'var(--color-text-danger)'};font-weight:500;">${isCorrect?'Correct! 2 were AI.':'Not quite. The answer was 2.'}</p>`;
  const reveal = `<div class="ai-reveal-grid">
    <div class="ai-photo-wrap"><img src="${round.fake}" alt="fake"/><div class="ai-photo-caption ai-label-fake">With AI animals</div></div>
    <div class="ai-photo-wrap"><img src="${round.real}" alt="real"/><div class="ai-photo-caption ai-label-real">Real photo</div></div>
  </div>`;
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <div class="progress-dots">${dots}</div>
    <p class="q-title">🤖 ${escapeHtml(round.sceneNote)} — revealed</p>
    ${result}${reveal}
    <button class="submit-btn" onclick="nextAnimal()">${idx === AI_ROUNDS.length-1 ? 'See results' : 'Next'}</button></div>`;
}
window.pickAnimal = n => { view.data.picked = n; if (n === AI_CORRECT_COUNT) view.data.score = (view.data.score||0)+1; render(); };
window.nextAnimal = () => { view.data.idx = (view.data.idx||0)+1; view.data.picked = null; render(); };

// s10 — NOCH MAL
function renderNochMal() {
  const step = view.data.step || 0;
  if (step === 0) {
    const val = view.data.slider != null ? view.data.slider : 0;
    const submitted = view.data.scoreSubmitted;
    const correct = 90, tolerance = 8;
    let result = '';
    if (submitted) {
      const diff = Math.abs(val - correct);
      const ok = diff <= tolerance;
      result = `<p style="text-align:center;margin-top:10px;font-size:13px;color:${ok?'var(--color-text-success)':'var(--color-text-danger)'};">${ok?'Close enough!':`Off by ${diff}.`} Correct: ${correct} points.</p>`;
    }
    return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
      <div class="progress-dots"><div class="progress-dot active"></div><div class="progress-dot"></div></div>
      <p class="q-title">🎲 Noch Mal! memory</p>
      <p class="q-sub">First: Lu had one legendary clean run. How many points did she score?</p>
      <div class="slider-row">
        <div class="slider-readout">${val}</div>
        <input type="range" min="0" max="200" step="1" value="${val}" ${submitted?'disabled':''} oninput="setNmSlider(this.value)" style="width:100%;">
      </div>${result}
      <button class="submit-btn" onclick="${submitted ? 'nextNm()' : 'submitNmScore()'}">${submitted ? 'Next' : 'Submit'}</button></div>`;
  }
  if (step === 1) {
    const tries = view.data.tries || [];
    const pick = view.data.pick;
    const done = view.data.boardDone;
    const wrongCells = {};
    for (const t of tries) {
      if (!(t.row === NM_CORRECT.row && t.col === NM_CORRECT.col)) wrongCells[t.row + ',' + t.col] = true;
    }
    const foundIt = tries.some(t => t.row === NM_CORRECT.row && t.col === NM_CORRECT.col);
    const cols = NM_BOARD[0]?.length || 15;
    let gridCells = '';
    for (let r = 0; r < NM_BOARD.length; r++) {
      gridCells += `<div class="nm-rowlabel">${r+1}</div>`;
      for (let c = 0; c < NM_BOARD[r].length; c++) {
        const color = NM_BOARD[r][c];
        let cls = 'nm-cell ' + color;
        let clickable = !done;
        if (done) {
          if (r === NM_CORRECT.row && c === NM_CORRECT.col) cls += ' correct-cell';
          else if (wrongCells[r+','+c]) cls += ' wrong-cell';
        } else {
          if (wrongCells[r+','+c]) { cls += ' wrong-cell'; clickable = false; }
          else if (pick && pick.row === r && pick.col === c) cls += ' picked';
        }
        gridCells += `<div class="${cls}" ${clickable ? `onclick="pickNmCell(${r},${c})"` : ''}></div>`;
      }
    }
    const triesLeft = 3 - tries.length;
    let status;
    if (done) {
      if (foundIt) {
        const tryNum = tries.findIndex(t => t.row === NM_CORRECT.row && t.col === NM_CORRECT.col) + 1;
        status = `<p style="text-align:center;font-size:13px;color:var(--color-text-success);">Found it on try ${tryNum}!</p>`;
      } else {
        status = `<p style="text-align:center;font-size:13px;color:var(--color-text-danger);">Out of tries. The un-crossed square is highlighted green.</p>`;
      }
    } else {
      status = `<p style="text-align:center;font-size:13px;color:var(--color-text-secondary);">Tries left: ${triesLeft} of 3</p>`;
    }
    const btn = done
      ? '<button class="submit-btn" onclick="finishNm()">Finish station</button>'
      : `<button class="submit-btn" onclick="submitNmBoard()" ${!pick?'disabled':''}>Lock in answer (${triesLeft} left)</button>`;
    const headerCells = `<div></div>` + NM_COL_LABELS.map(l => `<div>${l}</div>`).join('');
    return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
      <div class="progress-dots"><div class="progress-dot done"></div><div class="progress-dot active"></div></div>
      <p class="q-title">🎲 Find the un-crossed square</p>
      <p class="q-sub">Eggie almost crossed every square in one run. Find the one un-crossed square. Up to 3 tries.</p>
      <img src="${NM_PHOTO}" style="width:100%;border-radius:var(--border-radius-md);margin-bottom:10px;" alt="board"/>
      <div class="nm-collabels">${headerCells}</div>
      <div class="nm-grid">${gridCells}</div>
      ${status}${btn}</div>`;
  }
  return '<div class="challenge-view">Finishing…</div>';
}
window.setNmSlider = v => { view.data.slider = parseInt(v); render(); };
window.submitNmScore = () => {
  const v = view.data.slider != null ? view.data.slider : 0;
  if (Math.abs(v - 90) <= 8) view.data.score = (view.data.score||0)+1;
  view.data.scoreSubmitted = true; render();
};
window.nextNm = () => { view.data.step = 1; render(); };
window.pickNmCell = (r, c) => { view.data.pick = { row: r, col: c }; render(); };
window.submitNmBoard = () => {
  if (!view.data.pick) return;
  const tries = view.data.tries || [];
  tries.push({ row: view.data.pick.row, col: view.data.pick.col });
  view.data.tries = tries;
  const isCorrect = view.data.pick.row === NM_CORRECT.row && view.data.pick.col === NM_CORRECT.col;
  view.data.pick = null;
  if (isCorrect || tries.length >= 3) view.data.boardDone = true;
  render();
};
window.finishNm = () => {
  const sliderScore = view.data.score || 0;
  const sliderXP = sliderScore * 35;
  const tries = view.data.tries || [];
  let foundIdx = tries.findIndex(t => t.row === NM_CORRECT.row && t.col === NM_CORRECT.col);
  let boardXP = 0, boardMsg = 'no win (+0)';
  if (foundIdx === 0) { boardXP = 80; boardMsg = '1st try (+80)'; }
  else if (foundIdx === 1) { boardXP = 40; boardMsg = '2nd try (+40)'; }
  else if (foundIdx === 2) { boardXP = 15; boardMsg = '3rd try (+15)'; }
  const total = sliderXP + boardXP;
  awardCoins('s10', total, { sliderScore, boardMsg, tries }).then(() => {
    showModal('🎲', 'Noch Mal! memory done', `Score guess: +${sliderXP} XP. Board: ${boardMsg}. Total: +${total} XP.`,
      [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
  });
};

// s11 — BILBAO & SAN SEBASTIAN
function renderBilbao() {
  const idx = view.data.idx || 0;
  const score = view.data.score || 0;
  if (idx >= BILBAO_QS.length) {
    const earned = score * 15;
    awardCoins('s11', earned, { score, total: BILBAO_QS.length }).then(() => {
      showModal(score === BILBAO_QS.length ? '🏆' : score >= 3 ? '😋' : '🥲',
        score === BILBAO_QS.length ? '¡Perfecto!' : score >= 3 ? '¡Muy bien!' : 'Time for more pintxos',
        `You got ${score} of ${BILBAO_QS.length} right. +${earned} XP.`,
        [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
    });
    return '<div class="challenge-view">Finishing…</div>';
  }
  const q = BILBAO_QS[idx];
  const picked = view.data.picked;
  const dots = BILBAO_QS.map((_,i) => `<div class="progress-dot ${i<idx?'done':i===idx?'active':''}"></div>`).join('');
  const opts = q.opts.map((o,i) => {
    let cls = 'opt-btn';
    if (picked != null) { if (i === q.correct) cls += ' correct'; else if (i === picked) cls += ' wrong'; }
    return `<button class="${cls}" ${picked != null ? 'disabled' : ''} onclick="pickBilbao(${i})">${escapeHtml(o)}</button>`;
  }).join('');
  const next = picked != null ? `<button class="submit-btn" onclick="nextBilbao()">${idx === BILBAO_QS.length-1 ? 'See results' : 'Next'}</button>` : '';
  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <div class="progress-dots">${dots}</div>
    <p class="q-title">🇪🇸 Bilbao & San Sebastián</p>
    <p class="q-sub" style="font-weight:600;color:var(--color-text-primary);">${escapeHtml(q.q)}</p>
    ${q.sub ? `<p class="q-sub">${escapeHtml(q.sub)}</p>` : ''}
    ${opts}${next}</div>`;
}
window.pickBilbao = i => { view.data.picked = i; if (i === BILBAO_QS[view.data.idx||0].correct) view.data.score = (view.data.score||0)+1; render(); };
window.nextBilbao = () => { view.data.idx = (view.data.idx||0)+1; view.data.picked = null; render(); };

// s12 — DEMONSTRATE SYNESTHESIA
function renderColors() {
  const idx = view.data.idx || 0;
  const score = view.data.score || 0;
  if (COLOR_QS.length === 0) {
    return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
      <p class="q-title">🎨 Demonstrate synesthesia</p>
      <div class="error-box">No questions loaded for this station yet. Run <code>add-synesthesia.sql</code> in Supabase and refresh.</div></div>`;
  }
  if (idx >= COLOR_QS.length) {
    const earned = score * 25;
    awardCoins('s12', earned, { score, total: COLOR_QS.length }).then(() => {
      showModal(score === COLOR_QS.length ? '🎨' : score >= 2 ? '👁️' : '😵‍💫',
        score === COLOR_QS.length ? 'Perfect synesthesia!' : score >= 2 ? 'Your wires are mostly crossed.' : 'No synesthesia detected.',
        `You got ${score} of ${COLOR_QS.length} right. +${earned} XP.`,
        [{ label: 'Back to map', action: () => { closeModal(); exitStation(); } }]);
    });
    return '<div class="challenge-view">Finishing…</div>';
  }
  const q = COLOR_QS[idx];
  const picked = view.data.picked;
  const showResult = view.data.showResult;
  const dots = COLOR_QS.map((_,i) => `<div class="progress-dot ${i<idx?'done':i===idx?'active':''}"></div>`).join('');

  const cells = COLOR_PALETTE.map(c => {
    let cls = 'color-cell';
    if (showResult) {
      if (c.id === q.correct) cls += ' correct-cell';
      else if (c.id === picked && picked !== q.correct) cls += ' wrong-cell';
    } else if (picked === c.id) {
      cls += ' selected';
    }
    const handler = !showResult ? `onclick="pickColor('${c.id}')"` : '';
    return `<div class="${cls}" style="background:${c.hex};" title="${escapeHtml(c.label)}" ${handler}></div>`;
  }).join('');

  let result = '';
  if (showResult) {
    const correctColor = COLOR_PALETTE.find(c => c.id === q.correct);
    const isCorrect = picked === q.correct;
    result = `<p style="text-align:center;margin:14px 0;font-size:14px;font-weight:600;color:${isCorrect?'var(--color-text-success)':'var(--color-text-danger)'};">${isCorrect ? '✓ Correct!' : `Not quite. The answer was ${correctColor?.label}.`}</p>`;
  }

  let action;
  if (showResult) {
    action = `<button class="submit-btn" onclick="nextColor()">${idx === COLOR_QS.length-1 ? 'See results' : 'Next'}</button>`;
  } else {
    action = `<button class="submit-btn" onclick="submitColor()" ${!picked?'disabled':''}>Submit</button>`;
  }

  return `<div class="challenge-view"><button class="back-btn" onclick="exitStation()">← Map</button>
    <div class="progress-dots">${dots}</div>
    <p class="q-title">🎨 Demonstrate synesthesia</p>
    <p class="q-sub">What colour do you feel when you see…</p>
    <div class="color-object">${escapeHtml(q.q)}</div>
    ${q.sub ? `<p class="q-sub" style="text-align:center;margin-top:-8px;">${escapeHtml(q.sub)}</p>` : ''}
    <div class="color-grid">${cells}</div>
    ${result}${action}</div>`;
}
window.pickColor = id => { view.data.picked = id; render(); };
window.submitColor = () => {
  const q = COLOR_QS[view.data.idx || 0];
  if (view.data.picked === q.correct) view.data.score = (view.data.score || 0) + 1;
  view.data.showResult = true;
  render();
};
window.nextColor = () => {
  view.data.idx = (view.data.idx || 0) + 1;
  view.data.picked = null;
  view.data.showResult = false;
  render();
};

// =====================================================================
// leaderboard
// =====================================================================
async function refreshLeaderboard() {
  leaderboardCache = await loadLeaderboard();
}
function subscribeLB() {
  if (unsubscribeLB) unsubscribeLB();
  unsubscribeLB = subscribeLeaderboard(async () => {
    await refreshLeaderboard();
    if (view.tab === 'leaderboard' && !view.station) render();
    // also refresh own state in case it was a self-change
    if (player) {
      const fresh = await loadPlayerState(player.id);
      state = fresh;
      document.getElementById('coin-count').textContent = state.coins;
    }
  });
  refreshLeaderboard();
}

function renderLeaderboard() {
  if (!leaderboardCache.length) return '<div class="loading">No players yet. Be the first!</div>';
  return leaderboardCache.map((p, i) => {
    const isMe = player && p.id === player.id;
    const rankCls = i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : '';
    return `<div class="lb-row ${isMe?'me':''}">
      <div class="lb-rank ${rankCls}">#${i+1}</div>
      <div class="lb-emoji">${p.emoji||'🎉'}</div>
      <div class="lb-info">
        <div class="lb-name">${escapeHtml(p.display_name)}${isMe?' (you)':''}</div>
        <div class="lb-stations">${p.stations_done} of ${STATIONS.length} stations done</div>
      </div>
      <div class="lb-coins">${p.coins} XP</div>
    </div>`;
  }).join('');
}

// =====================================================================
// top-level render
// =====================================================================
const renderers = {
  s1: renderLyrics, s2: renderJob, s3: renderRedFlag, s4: renderFood,
  s5: renderApp,    s6: renderWA,  s7: renderCats,    s8: renderPool,
  s9: renderAnimals, s10: renderNochMal, s11: renderBilbao, s12: renderColors
};

function render() {
  document.getElementById('coin-count').textContent = state.coins;
  const done = Object.keys(state.completed).length;
  document.getElementById('greeting').textContent = done === 0
    ? `Hi ${player?.display_name || ''}! Tap a station to play.`
    : `${done} of ${STATIONS.length} challenges done`;

  const pill = document.getElementById('player-pill');
  if (player) {
    pill.style.display = '';
    pill.innerHTML = `${player.emoji||'🎉'} ${escapeHtml(player.display_name)} · switch?`;
  } else {
    pill.style.display = 'none';
  }

  const c = document.getElementById('content');
  if (view.station) { c.innerHTML = renderers[view.station]?.() || ''; return; }
  if (view.tab === 'map') {
    c.innerHTML = '<div class="station-grid">' + STATIONS.map((s, i) => {
      const num = String(i + 1).padStart(2, '0');
      return `<div class="station-card ${state.completed[s.id]?'done':''} ${!s.ready?'locked':''}" data-num="${num}" onclick="openStation('${s.id}')">
        <div class="station-icon">${s.icon}</div>
        <p class="station-name">${escapeHtml(s.name)}</p>
        <p class="station-desc">${escapeHtml(s.desc||'')}</p>
      </div>`;
    }).join('') + '</div>';
  } else if (view.tab === 'presents') {
    c.innerHTML = '<div class="present-grid">' + PRESENTS.map(p => {
      const owned = state.owned[p.id];
      const unavailable = p.available === false;
      const canBuy = state.coins >= p.price && !owned && !unavailable;
      const redeemed = owned?.redeemed_at;
      const cls = `present-card ${owned?'owned':''} ${unavailable?'unavailable':''}`;
      const label = owned
        ? (redeemed ? '✓ Redeemed' : '✓ Unlocked')
        : unavailable ? 'Coming soon™' : 'Unlock';
      return `<div class="${cls}">
        <div class="present-emoji">${p.emoji}</div>
        <p class="present-name">${escapeHtml(p.name)}</p>
        ${p.description ? `<p class="present-desc">${escapeHtml(p.description)}</p>` : ''}
        <p class="present-price">${p.price} XP</p>
        <button class="buy-btn ${owned?'owned-btn':''}" ${owned||!canBuy?'disabled':''} onclick="${owned||unavailable?'':`buyPresent('${p.id}')`}">${label}</button>
      </div>`;
    }).join('') + '</div>';
  } else if (view.tab === 'leaderboard') {
    c.innerHTML = renderLeaderboard();
  } else if (view.tab === 'card') {
    c.innerHTML = renderCard();
  }
}

function renderCard() {
  return `<div class="card-view">
    <p class="card-greeting">Happy Birthday, Fıstık 💖</p>
    <p class="card-sub">Another year full of love and beautiful memories is ahead of you. Keep spreading your shiny happiness to everyone around you.</p>
    <img src="./card.jpg" alt="Birthday card" onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
    <p style="display:none;color:var(--color-text-danger);font-size:13px;margin-top:10px;">Card image not found. Drop <code>card.jpg</code> into the project root.</p>
    <p class="card-footer">— with looooooooooooots of love, Askisi 🎂</p>
  </div>`;
}
