// Shared Supabase client + data-access helpers used by app.js and admin.js.
//
// Imported as an ES module. Requires window.ARCADE_CONFIG to be set first
// (loaded via <script src="config.js"> in the HTML).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cfg = window.ARCADE_CONFIG;
if (!cfg || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
  throw new Error('Missing config.js — copy config.example.js and fill in your Supabase URL and anon key.');
}

export const supa = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, storageKey: 'arcade-auth' },
  realtime: { params: { eventsPerSecond: 5 } }
});

export const ADMIN_EMAIL = cfg.ADMIN_EMAIL || '';

// ---------- content ----------

/**
 * Load all content (stations + questions + options + presents) in one shot.
 * Returns a structure shaped for the legacy render functions.
 */
export async function loadContent() {
  const [stationsRes, questionsRes, optionsRes, presentsRes] = await Promise.all([
    supa.from('stations').select('*').order('sort_order'),
    supa.from('questions').select('*').order('sort_order'),
    supa.from('options').select('*').order('sort_order'),
    supa.from('presents').select('*').eq('visible', true).order('sort_order')
  ]);
  for (const r of [stationsRes, questionsRes, optionsRes, presentsRes]) {
    if (r.error) throw r.error;
  }
  const optsByQ = {};
  for (const o of optionsRes.data) {
    (optsByQ[o.question_id] ||= []).push(o);
  }
  const qsByStation = {};
  for (const q of questionsRes.data) {
    (qsByStation[q.station_id] ||= []).push({ ...q, options: optsByQ[q.id] || [] });
  }
  const stations = stationsRes.data.map(s => ({
    ...s,
    questions: qsByStation[s.id] || []
  }));
  return { stations, presents: presentsRes.data };
}

// ---------- player ----------

const PLAYER_KEY = 'arcade-player-id';

export function currentPlayerId() {
  return localStorage.getItem(PLAYER_KEY);
}
export function setCurrentPlayerId(id) {
  localStorage.setItem(PLAYER_KEY, id);
}
export function clearCurrentPlayer() {
  localStorage.removeItem(PLAYER_KEY);
}

export async function createPlayer(displayName, emoji) {
  const { data, error } = await supa.from('players')
    .insert({ display_name: displayName, emoji: emoji || '🎉' })
    .select().single();
  if (error) throw error;
  setCurrentPlayerId(data.id);
  return data;
}

export async function getPlayer(id) {
  const { data, error } = await supa.from('players').select('*').eq('id', id).single();
  if (error) return null;
  return data;
}

export async function listPlayers() {
  const { data } = await supa.from('players').select('*').order('created_at');
  return data || [];
}

// ---------- player state ----------

/** Returns { coins, completed: {stationId: {score, coins_awarded}}, owned: {presentId: true} } */
export async function loadPlayerState(playerId) {
  const [coinsRes, attemptsRes, purchasesRes] = await Promise.all([
    supa.from('player_coins').select('coins').eq('player_id', playerId).single(),
    supa.from('attempts').select('*').eq('player_id', playerId),
    supa.from('purchases').select('*').eq('player_id', playerId)
  ]);
  const completed = {};
  for (const a of (attemptsRes.data || [])) {
    completed[a.station_id] = { score: a.score, coins_awarded: a.coins_awarded, attempt_id: a.id };
  }
  const owned = {};
  for (const p of (purchasesRes.data || [])) {
    owned[p.present_id] = { purchase_id: p.id, redeemed_at: p.redeemed_at };
  }
  return {
    coins: coinsRes.data?.coins || 0,
    completed,
    owned
  };
}

/** Record a station attempt. Idempotent per (player, station). */
export async function recordAttempt(playerId, stationId, score, coinsAwarded, details, responses) {
  // upsert attempt
  const { data: existing } = await supa.from('attempts')
    .select('id').eq('player_id', playerId).eq('station_id', stationId).maybeSingle();
  let attempt;
  if (existing) {
    const { data, error } = await supa.from('attempts')
      .update({ score, coins_awarded: coinsAwarded, details })
      .eq('id', existing.id).select().single();
    if (error) throw error;
    attempt = data;
    // wipe old responses, will re-insert
    await supa.from('responses').delete().eq('attempt_id', attempt.id);
  } else {
    const { data, error } = await supa.from('attempts')
      .insert({ player_id: playerId, station_id: stationId, score, coins_awarded: coinsAwarded, details })
      .select().single();
    if (error) throw error;
    attempt = data;
  }
  if (responses && responses.length) {
    const rows = responses.map(r => ({
      attempt_id: attempt.id,
      question_id: r.question_id || null,
      option_id: r.option_id || null,
      raw: r.raw || null
    }));
    const { error } = await supa.from('responses').insert(rows);
    if (error) console.warn('responses insert:', error);
  }
  return attempt;
}

/** Delete the attempt so player can replay. */
export async function clearAttempt(playerId, stationId) {
  await supa.from('attempts').delete()
    .eq('player_id', playerId).eq('station_id', stationId);
}

// ---------- presents ----------

export async function buyPresent(playerId, presentId) {
  const { data, error } = await supa.from('purchases')
    .insert({ player_id: playerId, present_id: presentId })
    .select().single();
  if (error) throw error;
  return data;
}

// ---------- leaderboard ----------

export async function loadLeaderboard() {
  const { data, error } = await supa.from('leaderboard').select('*');
  if (error) throw error;
  return data || [];
}

/** Subscribes to attempts + purchases changes; calls cb() on any. */
export function subscribeLeaderboard(cb) {
  const channel = supa
    .channel('lb')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'attempts' },  () => cb())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'purchases' }, () => cb())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'players' },   () => cb())
    .subscribe();
  return () => supa.removeChannel(channel);
}
